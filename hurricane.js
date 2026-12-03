(() => {
  "use strict";

  // Seite «Weltraum: Stürme» (gehört zu «Basiswechsel – Drehende Systeme», hängt sich an coriolis.js an).
  //
  // Physik (vereinfacht, aber echt gerechnet): Um ein Zentrum fällt der Luftdruck (Profil nach Holland).
  // Jedes Luftpaket spürt in der Ebene drei Kräfte (pro Masse):
  //   Druckkraft      −(1/ρ)·∇p, zum Zentrum hin
  //   Corioliskraft   −f·k×u mit f = 2Ω·sin φ  (Nordhalbkugel nach rechts, Südhalbkugel nach links)
  //   Reibung         −(k₁ + k₂·|u|)·u  (Bodenreibung; ohne sie würde die Luft nur kreisen statt einzuströmen)
  // So strömt die Luft spiralförmig ein: gegen den Uhrzeigersinn im Norden, im Uhrzeigersinn im Süden,
  // ohne Erddrehung (oder am Äquator) gerade ins Zentrum. In der Augenwand steigt die Luft auf: Die Pakete
  // verschwinden dort und strömen am Rand neu ein.
  // Ablauf (Modellzeit 72 h): ruhige Luft → Tief entsteht → Einströmen → Spirale wächst → voller Hurrikan.
  // Die Rechnung ist deterministisch (fester Zufallsstartwert); zurückspulen = von vorne neu rechnen.

  const C = window.LinlabCoriolis;
  if (!C || !C.kit) return;
  const { THREE, K, R, W, txt, makeArrow, makeStars, onSphere, segments, ICON_PLAY, ICON_PAUSE } = C.kit;
  const root = document.getElementById("linlab-app");
  const $ = id => root.querySelector(`#${id}`);

  // ---------- Modell ----------
  const OM = 7.2921e-5;
  const RE = 6371e3;
  const DEG = Math.PI / 180;
  const HOURS = 72;
  const DT = 180;                       // Rechenschritt in s
  const NSTEP = (HOURS * 3600) / DT;
  const DP_MAX = 7000;                  // Druckabfall im Zentrum: 70 hPa
  const P_ENV = 1010;                   // Umgebungsdruck in hPa
  const RM = 45e3;                      // Radius des stärksten Windes
  const RHO = 1.15;
  const KL = 5e-6;                      // lineare Reibung (1/s)
  const KQ = 3e-8;                      // quadratische Reibung (1/m)
  const R_OUT = 900e3;                  // Gebiet
  const R_SPAWN = [600e3, 900e3];       // hier strömt neue Luft ein
  const R_EYE = 25e3;
  const R_SINK = 70e3;                  // Augenwand: hier steigt Luft auf
  const SINK_RATE = 1 / (2 * 3600);
  const NP = 3200;                      // Luftpakete
  const NT = 40;                        // davon mit ganzer Bahn (Trajektorien)
  const TRAIL = 30;                     // Schweif: so viele Rechenschritte (1.5 h)
  const OLD_FADE = 10 * 3600;           // abgeschlossene Bahnen blenden in 10 h aus
  const PLAY_SECONDS = 45;              // 72 h dauern im Bild 45 s (Tempo ×1)
  const SPEEDS = [0.5, 1, 2, 4];
  const NB = 48;                        // Radien für die Drehung der Wolken
  const CLOUD_CYCLE = 3 * 3600;         // Wolkenmuster: jede Schicht dreht 3 h mit dem Wind, dann Überblendung
  const OM_CAP = 4e-4;                  // höchstens so schnell drehen die Wolken (rad/s), sonst wickeln sie sich zu Ringen
  const R_CLOUD = 700e3;
  const DRAW = 3;                       // im Bild 3× vergrössert (gerechnet wird in echter Grösse)
  const U = DRAW / RE;                  // Meter → Bildeinheiten (Erdradius = 1)
  const TRACK_LON = 40;                 // Zugbahn: 40° Länge nach Westen (Kapverden → Karibik)
  const CORI_EVERY = 15;                // Corioliskraft-Pfeil an jedem 15. Paket
  const PHASES = [[0, "Ruhige Luft"], [6, "Tief entsteht"], [20, "Einströmen"], [32, "Spirale wächst"], [54, "Voller *"]];

  const smooth = (a, b, x) => { const t = K.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const dpAt = t => DP_MAX * smooth(6 * 3600, 54 * 3600, t);

  // ---------- Zustand (wird nicht gespeichert) ----------
  const defaults = () => ({ lat: 15, lon: -45, track: false, rot: true, speed: 1,
    vis: { parts: true, traj: true, clouds: true, isobars: true, cori: true, forces: false, hud: true } });
  const st = defaults();
  let tPlay = 0;              // angezeigte Zeit (s)
  let playing = false;
  let needRebuild = true;
  let rebuildAt = 0;                     // Ort-Regler: erst neu rechnen, wenn man kurz innehält
  let scrubTo = null;

  // ---------- Zugbahn ----------
  // Ohne Zugbahn bleibt das Zentrum fest. Mit Zugbahn zieht es in 72 h gleichmässig 40° Länge nach Westen,
  // entlang des Breitengrads (beim Einschalten: Start vor Afrika bei den Kapverden, Ziel Karibik).
  const startBasis = () => {
    const c = onSphere(st.lat * DEG, st.lon * DEG);
    let e = new THREE.Vector3(0, 1, 0).cross(c);
    if (e.lengthSq() < 1e-9) e = new THREE.Vector3(1, 0, 0);
    e.normalize();
    const n = new THREE.Vector3().crossVectors(c, e);
    return { c, e, n };
  };
  // Zentrum zur Zeit t (Einheitsvektor) und seine geografische Breite
  function centerAt(t) {
    if (!st.track) return startBasis().c;
    const lon = st.lon - TRACK_LON * K.clamp(t / (HOURS * 3600), 0, 1);
    return onSphere(st.lat * DEG, lon * DEG);
  }
  const latOf = v => Math.asin(K.clamp(v.y, -1, 1));
  const fAt = t => (st.rot ? 2 * OM * Math.sin(latOf(centerAt(t))) : 0);

  // ---------- Simulation ----------
  let seed = 1;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let z = seed;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
  const px = new Float64Array(NP);
  const py = new Float64Array(NP);
  const pu = new Float64Array(NP);
  const pv = new Float64Array(NP);
  const qx = new Float64Array(NP);      // Lage vor dem letzten Schritt (für weiche Bewegung zwischen den Schritten)
  const qy = new Float64Array(NP);
  const sp = new Float32Array(NP);      // Tempo (m/s)
  const trX = new Float32Array(NP * TRAIL);
  const trY = new Float32Array(NP * TRAIL);
  const trS = new Float32Array(NP * TRAIL);
  let step = 0;                          // Anzahl gerechneter Schritte
  let probe = 0;                         // Paket, an dem die Kräfte gezeigt werden
  let tSim = 0;
  // Trajektorien: laufende und abgeschlossene Bahn pro markiertem Paket
  const tracers = Array.from({ length: NT }, () => ({ cur: [], old: null, oldEnd: 0 }));
  // Winkelgeschwindigkeit der Wolken pro Radius (aus dem mittleren Tangentialwind der Pakete)
  const cloudOm = new Float32Array(NB);
  const binSum = new Float64Array(NB);
  const binCnt = new Float64Array(NB);

  function fillTrail(i) {
    for (let k = 0; k < TRAIL; k += 1) {
      trX[i * TRAIL + k] = px[i];
      trY[i * TRAIL + k] = py[i];
      trS[i * TRAIL + k] = 0;
    }
  }
  function spawn(i, rMin, rMax, ang) {
    const a = ang ?? rnd() * Math.PI * 2;
    const r = Math.sqrt(rMin * rMin + rnd() * (rMax * rMax - rMin * rMin));
    px[i] = qx[i] = r * Math.cos(a);
    py[i] = qy[i] = r * Math.sin(a);
    pu[i] = pv[i] = 0;
    sp[i] = 0;
    fillTrail(i);
  }
  function startTracer(i) {
    const tr = tracers[i];
    if (tr.cur.length > 1) { tr.old = tr.cur; tr.oldEnd = tSim; }
    tr.cur = [px[i], py[i], 0];
    tr.dirty = true;
  }
  // Momentaufnahmen alle 6 h: Zurückspulen setzt bei der letzten davor ein, statt von vorne zu rechnen
  const SNAP_EVERY = (6 * 3600) / DT;
  let snaps = [];
  function takeSnap() {
    snaps[step / SNAP_EVERY] = {
      step, tSim, seed, probe,
      px: px.slice(), py: py.slice(), pu: pu.slice(), pv: pv.slice(), qx: qx.slice(), qy: qy.slice(), sp: sp.slice(),
      trX: trX.slice(), trY: trY.slice(), trS: trS.slice(), cloudOm: cloudOm.slice(),
      tracers: tracers.map(tr => ({ cur: tr.cur.slice(), old: tr.old ? tr.old.slice() : null, oldEnd: tr.oldEnd }))
    };
  }
  function restoreSnap(sn) {
    ({ step, tSim, seed, probe } = sn);
    px.set(sn.px); py.set(sn.py); pu.set(sn.pu); pv.set(sn.pv); qx.set(sn.qx); qy.set(sn.qy); sp.set(sn.sp);
    trX.set(sn.trX); trY.set(sn.trY); trS.set(sn.trS); cloudOm.set(sn.cloudOm);
    sn.tracers.forEach((t, i) => {
      tracers[i].cur = t.cur.slice();
      tracers[i].old = t.old ? t.old.slice() : null;
      tracers[i].oldEnd = t.oldEnd;
      tracers[i].dirty = true;
    });
  }
  function resetSim() {
    seed = 20261203;
    step = 0;
    tSim = 0;
    for (let i = 0; i < NP; i += 1) {
      if (i < NT) {
        // Trajektorien: gleichmässig verteilt auf einem Ring, damit schöne Spiralarme entstehen
        const r = 330e3 + (420e3 * ((i * 7) % NT)) / NT;
        spawn(i, r, r, (i / NT) * Math.PI * 2);
      } else {
        spawn(i, 0, R_OUT);
      }
    }
    tracers.forEach((tr, i) => { tr.cur = [px[i], py[i], 0]; tr.old = null; tr.dirty = true; });
    cloudOm.fill(0);
    probe = 0;
    snaps = [];
    takeSnap();
  }
  function simStep() {
    const f = fAt(tSim + DT / 2);
    const d0 = dpAt(tSim) / RHO;
    const d1 = dpAt(tSim + DT / 2) / RHO;
    const head = (step + 1) % TRAIL;
    binSum.fill(0);
    binCnt.fill(0);
    for (let i = 0; i < NP; i += 1) {
      let x = px[i];
      let y = py[i];
      let u = pu[i];
      let v = pv[i];
      qx[i] = x;
      qy[i] = y;
      // Mittelpunktsverfahren: erst ein halber Schritt, dann mit der Beschleunigung dort den ganzen
      let r = Math.sqrt(x * x + y * y) + 1;
      let a = RM / r;
      let F = (d0 * a * Math.exp(-a)) / r;
      let s = Math.sqrt(u * u + v * v);
      let k = KL + KQ * s;
      let ax = (-F * x) / r + f * v - k * u;
      let ay = (-F * y) / r - f * u - k * v;
      const um = u + 0.5 * DT * ax;
      const vm = v + 0.5 * DT * ay;
      const xm = x + 0.5 * DT * u;
      const ym = y + 0.5 * DT * v;
      r = Math.sqrt(xm * xm + ym * ym) + 1;
      a = RM / r;
      F = (d1 * a * Math.exp(-a)) / r;
      s = Math.sqrt(um * um + vm * vm);
      k = KL + KQ * s;
      ax = (-F * xm) / r + f * vm - k * um;
      ay = (-F * ym) / r - f * um - k * vm;
      u += DT * ax;
      v += DT * ay;
      x += DT * um;
      y += DT * vm;
      px[i] = x;
      py[i] = y;
      pu[i] = u;
      pv[i] = v;
      sp[i] = Math.sqrt(u * u + v * v);
      const rr = Math.sqrt(x * x + y * y);
      // Tangentialwind für die Drehung der Wolken
      if (rr < R_CLOUD && rr > 1) {
        const b = Math.min(NB - 1, Math.floor((rr / R_CLOUD) * NB));
        binSum[b] += (x * v - y * u) / rr;
        binCnt[b] += 1;
      }
      // Aufsteigen im Auge und in der Augenwand: am Rand neu einströmen
      if (rr < R_EYE || (rr < R_SINK && d0 > 0 && rnd() < SINK_RATE * DT) || rr > 1.4 * R_OUT) {
        spawn(i, R_SPAWN[0], R_SPAWN[1]);
        if (i < NT) startTracer(i);
        continue;
      }
      trX[i * TRAIL + head] = x;
      trY[i * TRAIL + head] = y;
      trS[i * TRAIL + head] = sp[i];
      if (i < NT) {
        tracers[i].cur.push(x, y, sp[i]);
        tracers[i].dirty = true;
      }
    }
    // Wolken drehen mit dem mittleren Tangentialwind (glatt über die Nachbarn)
    for (let b = 0; b < NB; b += 1) {
      let sum = 0;
      let cnt = 0;
      for (let j = Math.max(0, b - 1); j <= Math.min(NB - 1, b + 1); j += 1) { sum += binSum[j]; cnt += binCnt[j]; }
      const vt = cnt > 3 ? sum / cnt : 0;
      const rb = ((b + 0.5) / NB) * R_CLOUD;
      cloudOm[b] += (K.clamp(vt / rb, -OM_CAP, OM_CAP) - cloudOm[b]) * 0.2;
    }
    step += 1;
    tSim += DT;
    if (step % SNAP_EVERY === 0 && !snaps[step / SNAP_EVERY]) takeSnap();
  }
  // Rechnet bis zur Zeit t (wenn nötig von vorne)
  function simulateTo(t) {
    const target = Math.min(NSTEP, Math.floor(t / DT));
    if (target === step) return;
    // letzte Momentaufnahme vor dem Ziel nehmen, wenn sie weiter ist als der jetzige Stand oder wir zurück müssen
    const k = Math.floor(target / SNAP_EVERY);
    for (let j = k; j >= 0; j -= 1) {
      const sn = snaps[j];
      if (sn && (target < step || sn.step > step)) { restoreSnap(sn); break; }
      if (sn && sn.step <= step && target >= step) break;
    }
    if (target < step) resetSim();
    while (step < target) simStep();
  }

  // ---------- Szene ----------
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(40, 1, 0.002, 1e6);
  scene.add(makeStars(2600, true));
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const headLight = new THREE.DirectionalLight(0xffffff, 1.3);
  scene.add(headLight);
  const earth = new THREE.Group();
  scene.add(earth);
  earth.add(new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.MeshLambertMaterial({ color: 0x1f5672 })));
  (() => {
    const v = [];
    const push = (a, b) => v.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let la = -75; la <= 75; la += 15) {
      for (let i = 0; i < 180; i += 1) push(onSphere(la * DEG, (i / 180) * 2 * Math.PI, 1.0015), onSphere(la * DEG, ((i + 1) / 180) * 2 * Math.PI, 1.0015));
    }
    for (let lo = 0; lo < 360; lo += 15) {
      for (let i = 0; i < 90; i += 1) push(onSphere(-Math.PI / 2 + (i / 90) * Math.PI, lo * DEG, 1.0015), onSphere(-Math.PI / 2 + ((i + 1) / 90) * Math.PI, lo * DEG, 1.0015));
    }
    earth.add(segments(v, 0x7fb0c4, 0.28));
    const c = [];
    (window.LinlabCoastline || []).forEach(line => {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const a = onSphere(line[i + 1] * DEG, line[i] * DEG, 1.002);
        const b = onSphere(line[i + 3] * DEG, line[i + 2] * DEG, 1.002);
        c.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    });
    earth.add(segments(c, 0xeef6f8, 0.9));
  })();

  // Sturm: alles in einem Rahmen auf der Erdoberfläche (x Ost, y Nord, z oben; Einheit = Erdradius),
  // der mit dem Zentrum mitwandert. Die Krümmung der Erde wird in z nachgebildet.
  const storm = new THREE.Group();
  storm.matrixAutoUpdate = false;
  scene.add(storm);
  const H_CLOUD = 0.0026;
  const H_ISO = 0.0029;
  const H_PART = 0.0034;
  const H_TRAJ = 0.0037;
  const H_FORCE = 0.0042;
  const H_CORI = 0.0046;
  // Höhe im Rahmen so, dass der Punkt genau h über der Kugel liegt (bei 3× Grösse reicht die Näherung nicht mehr)
  const lz = (X, Y, h) => Math.sqrt(Math.max(0, (1 + h) * (1 + h) - X * X - Y * Y)) - 1;

  // Farbe nach Tempo: ruhig dunkelblau, dann türkis, weiss, schnell orange
  const RAMP = [[0, [0.10, 0.22, 0.48]], [8, [0.12, 0.56, 0.78]], [20, [0.37, 0.85, 0.83]], [35, [0.95, 0.97, 1.0]], [55, [1.0, 0.66, 0.3]]];
  function speedColor(s, out, o, b) {
    let i = 0;
    while (i < RAMP.length - 2 && s > RAMP[i + 1][0]) i += 1;
    const t = K.clamp((s - RAMP[i][0]) / (RAMP[i + 1][0] - RAMP[i][0]), 0, 1);
    const a = RAMP[i][1];
    const c = RAMP[i + 1][1];
    out[o] = (a[0] + (c[0] - a[0]) * t) * b;
    out[o + 1] = (a[1] + (c[1] - a[1]) * t) * b;
    out[o + 2] = (a[2] + (c[2] - a[2]) * t) * b;
  }

  // Partikel: weiche, leuchtende Punkte
  const partGeo = new THREE.BufferGeometry();
  const partPos = new Float32Array(NP * 3);
  const partCol = new Float32Array(NP * 3);
  partGeo.setAttribute("position", new THREE.BufferAttribute(partPos, 3));
  partGeo.setAttribute("color", new THREE.BufferAttribute(partCol, 3));
  const partMat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 4 } },
    // Der Renderer nutzt einen logarithmischen Tiefenpuffer: eigene Shader brauchen die passenden Bausteine,
    // sonst stimmt der Tiefenvergleich mit der Erde nicht.
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 color;
      varying vec3 vColor;
      uniform float uSize;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uSize;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 d = gl_PointCoord - 0.5;
        float a = 1.0 - smoothstep(0.0, 0.5, length(d));
        gl_FragColor = vec4(vColor * a * 1.4, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const parts = new THREE.Points(partGeo, partMat);
  parts.frustumCulled = false;
  storm.add(parts);

  // Schweife: pro Paket die letzten Schritte als Linienstücke, nach hinten dunkler (additiv = leuchtend)
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new Float32Array(NP * TRAIL * 2 * 3);
  const trailCol = new Float32Array(NP * TRAIL * 2 * 3);
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(trailCol, 3));
  const trails = new THREE.LineSegments(trailGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  trails.frustumCulled = false;
  storm.add(trails);

  // Trajektorien: ganze Bahn ausgewählter Pakete als feine Linie (laufende und zuletzt abgeschlossene)
  const MAXPTS = NSTEP + 2;
  function makeTrajLine() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAXPTS * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(MAXPTS * 3), 3));
    g.setDrawRange(0, 0);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    l.frustumCulled = false;
    return l;
  }
  const trajGroup = new THREE.Group();
  storm.add(trajGroup);
  const trajLines = tracers.map(() => {
    const cur = makeTrajLine();
    const old = makeTrajLine();
    trajGroup.add(cur, old);
    return { cur, old, oldRef: null };
  });
  function fillLine(line, pts, bright) {
    const pos = line.geometry.attributes.position;
    const col = line.geometry.attributes.color;
    const n = Math.min(MAXPTS, pts.length / 3);
    for (let k = 0; k < n; k += 1) {
      const X = pts[k * 3] * U;
      const Y = pts[k * 3 + 1] * U;
      pos.array[k * 3] = X;
      pos.array[k * 3 + 1] = Y;
      pos.array[k * 3 + 2] = lz(X, Y, H_TRAJ);
      speedColor(pts[k * 3 + 2], col.array, k * 3, bright);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    line.geometry.setDrawRange(0, n);
  }

  // Wolken: Shader mit Spiralbändern, Rauschen, dichtem Kern und Auge; dreht pro Radius mit dem Wind
  // fein unterteilte Scheibe (Ringe × Sektoren), damit sie der gekrümmten Erde folgt
  const cloudGeo = (() => {
    const RAD = R_CLOUD * U;
    const NRG = 56;
    const NSG = 160;
    const pos = [];
    const idx = [];
    for (let j = 0; j <= NRG; j += 1) {
      const r = (RAD * j) / NRG;
      for (let k = 0; k <= NSG; k += 1) {
        const a = (k / NSG) * Math.PI * 2;
        const X = r * Math.cos(a);
        const Y = r * Math.sin(a);
        pos.push(X, Y, lz(X, Y, H_CLOUD));
      }
    }
    for (let j = 0; j < NRG; j += 1) {
      for (let k = 0; k < NSG; k += 1) {
        const a = j * (NSG + 1) + k;
        const b = a + NSG + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  })();
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uOm: { value: new Float32Array(NB) },
      uTau: { value: new THREE.Vector2() },
      uCyc: { value: new THREE.Vector2() },
      uWA: { value: 1 },
      uDev: { value: 0 },
      uBand: { value: 0 },
      uDir: { value: 1 },
      uR: { value: R_CLOUD * U }
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vP;
      uniform float uR;
      void main() {
        vP = position.xy / uR;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #define NB ${NB}
      #include <logdepthbuf_pars_fragment>
      varying vec2 vP;
      uniform float uOm[NB];
      uniform vec2 uTau;
      uniform vec2 uCyc;
      uniform float uWA;
      uniform float uDev;
      uniform float uBand;
      uniform float uDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int k = 0; k < 5; k++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
        return v;
      }
      float omAt(float r) {
        float x = clamp(r, 0.0, 0.999) * float(NB) - 0.5;
        int i = int(clamp(floor(x), 0.0, float(NB - 1)));
        int j = min(i + 1, NB - 1);
        return mix(uOm[i], uOm[j], clamp(x - float(i), 0.0, 1.0));
      }
      // Eine Wolkenschicht, die seit tau Sekunden mit dem Wind dreht; x = Spiralwolken, y = ungeordnete Wolken.
      // (smoothstep nur mit aufsteigenden Grenzen: andersherum ist es in GLSL nicht definiert)
      vec2 layer(float r, float th0, float tau, float cyc) {
        float th = th0 - omAt(r) * tau;
        vec2 q = r * vec2(cos(th), sin(th));
        vec2 off = vec2(cyc * 5.31, cyc * 2.97);
        float n1 = fbm(q * 5.0 + 3.1 + off);
        float n2 = fbm(q * 13.0 + 7.3 + off);
        float s = th * uDir + 2.6 * log(max(r, 0.015));     // logarithmische Spirale, Drehsinn je nach Halbkugel
        float bands = 0.5 + 0.5 * cos(3.0 * s + 5.0 * n1);
        bands = smoothstep(0.3, 0.95, bands) * (1.0 - smoothstep(0.3, 1.0, r));
        float core = 1.0 - smoothstep(0.07, 0.3, r);        // dichter Kern
        float cloud = max(bands, core) * (0.45 + 0.75 * n2);
        float blob = (1.0 - smoothstep(0.0, 0.55, r)) * (0.3 + 0.7 * n1) * 0.55;
        return vec2(cloud, blob);
      }
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vP);
        if (r > 1.0) discard;
        float th0 = atan(vP.y, vP.x);
        vec2 c2 = layer(r, th0, uTau.x, uCyc.x) * uWA + layer(r, th0, uTau.y, uCyc.y) * (1.0 - uWA);
        float cloud = c2.x;
        float eye = smoothstep(0.03, 0.058, r);             // Auge frei
        float dw = (r - 0.068) / 0.022;
        float wall = exp(-dw * dw);                         // helle Augenwand
        cloud = cloud * mix(1.0, eye, uBand) + wall * 0.6 * uBand;
        float c = clamp(mix(c2.y, cloud, uBand) * uDev, 0.0, 1.0);
        vec3 col = mix(vec3(0.58, 0.66, 0.76), vec3(1.0), smoothstep(0.15, 0.85, c));
        gl_FragColor = vec4(col, c * 0.88);
      }`,
    transparent: true, depthWrite: false
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.frustumCulled = false;
  storm.add(clouds);

  // Isobaren: Ringe gleichen Drucks mit Beschriftung (Profil nach Holland: p = pc + Δp·exp(−Rm/r))
  const isoGroup = new THREE.Group();
  storm.add(isoGroup);
  const ISO_LEVELS = [1005, 1000, 990, 980, 970, 960, 950, 945];
  const isoRings = ISO_LEVELS.map(L => {
    const n = 160;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((n + 1) * 3), 3));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.55, depthWrite: false }));
    line.frustumCulled = false;
    const label = txt(`${L} hPa`, "#CFE6FF", 1);
    isoGroup.add(line, label);
    return { L, line, label, n };
  });
  function updateIsobars(t) {
    const dp = dpAt(t) / 100;              // in hPa
    const pc = P_ENV - dp;
    isoRings.forEach(ring => {
      const q = dp > 0.5 ? (ring.L - pc) / dp : 0;
      const ok = q > 0.02 && q < 0.995;
      ring.line.visible = ring.label.visible = ok;
      if (!ok) return;
      const r = (RM / -Math.log(q)) * U;
      const pos = ring.line.geometry.attributes.position;
      for (let k = 0; k <= ring.n; k += 1) {
        const a = (k / ring.n) * Math.PI * 2;
        const X = r * Math.cos(a);
        const Y = r * Math.sin(a);
        pos.setXYZ(k, X, Y, lz(X, Y, H_ISO));
      }
      pos.needsUpdate = true;
      // Beschriftung rechts oben auf dem Ring; Grösse wächst etwas mit dem Ring
      const a = 0.6;
      ring.label.position.set(r * Math.cos(a), r * Math.sin(a), lz(r * Math.cos(a), r * Math.sin(a), H_ISO + 0.003));
      const hgt = K.clamp(r * 0.16, 0.014, 0.034);
      const img = ring.label.material.map.image;
      ring.label.scale.set((hgt * img.width) / 128, hgt, 1);
    });
  }

  // Kräfte an einem Luftpaket: Geschwindigkeit, Druckkraft, Corioliskraft
  const forceGroup = new THREE.Group();
  storm.add(forceGroup);
  const fV = makeArrow(0xf0997b, 0.0013, 0.0045, 0.013);
  const fP = makeArrow(0x9ad1ff, 0.0013, 0.0045, 0.013);
  const fC = makeArrow(0xc3a6ff, 0.0013, 0.0045, 0.013);
  const lV = txt("v", "#F0997B", 0.02);
  const lP = txt("Druck", "#9AD1FF", 0.02);
  const lC = txt("F", "#C3A6FF", 0.02);
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.006, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  forceGroup.add(fV, fP, fC, lV, lP, lC, marker);
  function updateForces(t, frac) {
    // ein markiertes Paket zwischen 150 und 450 km wählen; behalten, solange es dort bleibt (etwas Spielraum)
    const r0 = Math.hypot(px[probe] || 0, py[probe] || 0);
    const inRange = i => { const r = Math.hypot(px[i], py[i]); return r > 150e3 && r < 450e3; };
    if (probe >= 0 && r0 > 110e3 && r0 < 500e3) { /* behalten */ } else probe = -1;
    if (probe < 0) for (let i = 0; i < NT; i += 1) if (inRange(i)) { probe = i; break; }
    forceGroup.visible = st.vis.forces && probe >= 0;
    if (!forceGroup.visible) return;
    const i = probe;
    const x = qx[i] + (px[i] - qx[i]) * frac;
    const y = qy[i] + (py[i] - qy[i]) * frac;
    const r = Math.hypot(x, y) + 1;
    const a = RM / r;
    const F = (dpAt(t) / RHO) * a * Math.exp(-a) / r;
    const f = fAt(t);
    const X = x * U;
    const Y = y * U;
    const o = new THREE.Vector3(X, Y, lz(X, Y, H_FORCE));
    const SCALE_A = 0.045 / 1e-3;          // 1 mm/s² → 0.045 Erdradien (gut sichtbar)
    const SCALE_V = 0.05 / 40;             // 40 m/s → 0.05
    const cap = vec => { const L = vec.length(); if (L > 0.11) vec.multiplyScalar(0.11 / L); return vec; };
    const vV = cap(new THREE.Vector3(pu[i], pv[i], 0).multiplyScalar(SCALE_V));
    const vP = cap(new THREE.Vector3((-F * x) / r, (-F * y) / r, 0).multiplyScalar(SCALE_A));
    const vC = cap(new THREE.Vector3(f * pv[i], -f * pu[i], 0).multiplyScalar(SCALE_A));
    [[fV, lV, vV], [fP, lP, vP], [fC, lC, vC]].forEach(([arr, lab, vec]) => {
      const show = vec.length() > 0.004;
      arr.visible = lab.visible = show;
      if (!show) return;
      arr.userData.set(o, vec);
      lab.position.copy(o).add(vec).addScaledVector(vec.clone().normalize(), 0.012);
    });
    marker.position.copy(o);
  }

  // Corioliskraft an jedem 15. Paket: flache violette Pfeile auf der Oberfläche, alle in einem Zeichenaufruf.
  // Länge ∝ |F| = |f|·|v| (pro Masse), Richtung senkrecht zur Bewegung (Nordhalbkugel rechts, Süden links).
  const coriIdx = [];
  for (let i = 7; i < NP; i += CORI_EVERY) coriIdx.push(i);
  const coriPos = new Float32Array(coriIdx.length * 9 * 3);
  const coriGeo = new THREE.BufferGeometry();
  coriGeo.setAttribute("position", new THREE.BufferAttribute(coriPos, 3));
  const cori = new THREE.Mesh(coriGeo, new THREE.MeshBasicMaterial({
    color: 0xc3a6ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false
  }));
  cori.frustumCulled = false;
  storm.add(cori);
  const C_SCALE = 0.03 / 1e-3;            // 1 mm/s² → 0.03 Erdradien
  const C_CAP = 0.05;
  const C_INNER = 130e3;                   // im Kern sammeln sich die Pakete: dort keine Pfeile (sonst ein Klumpen)
  function updateCori(t, frac) {
    cori.visible = st.vis.cori;
    if (!cori.visible) return;
    const f = fAt(t);
    let o = 0;
    const put = (x, y) => { coriPos[o] = x; coriPos[o + 1] = y; coriPos[o + 2] = lz(x, y, H_CORI); o += 3; };
    coriIdx.forEach(i => {
      const x = (qx[i] + (px[i] - qx[i]) * frac) * U;
      const y = (qy[i] + (py[i] - qy[i]) * frac) * U;
      const ax = f * pv[i];
      const ay = -f * pu[i];
      const a = Math.hypot(ax, ay);
      const L = Math.min(C_CAP, a * C_SCALE);
      const r = Math.hypot(x, y);
      if (L < 0.006 || r > 0.85 * R_OUT * U || r < C_INNER * U) {
        for (let k = 0; k < 9; k += 1) put(x, y);      // unsichtbar (alle Ecken am selben Ort)
        return;
      }
      const dx = ax / a;
      const dy = ay / a;
      const nx = -dy;
      const ny = dx;
      const w = 0.0011;                                 // halbe Schaftbreite
      const hw = 0.0042;                                // halbe Spitzenbreite
      const hl = Math.min(0.45 * L, 0.014);             // Spitzenlänge
      const ex = x + dx * (L - hl);
      const ey = y + dy * (L - hl);
      put(x + nx * w, y + ny * w); put(x - nx * w, y - ny * w); put(ex - nx * w, ey - ny * w);
      put(x + nx * w, y + ny * w); put(ex - nx * w, ey - ny * w); put(ex + nx * w, ey + ny * w);
      put(ex + nx * hw, ey + ny * hw); put(ex - nx * hw, ey - ny * hw); put(x + dx * L, y + dy * L);
    });
    coriGeo.attributes.position.needsUpdate = true;
  }

  // Zugbahn als Linie auf der Erde
  const trackLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xef9f27, transparent: true, opacity: 0.85 }));
  trackLine.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array((HOURS * 4 + 2) * 3), 3));
  trackLine.frustumCulled = false;
  scene.add(trackLine);
  function updateTrack(t) {
    trackLine.visible = st.track;
    if (!st.track) return;
    const pos = trackLine.geometry.attributes.position;
    const n = Math.max(2, Math.floor((t / 3600) * 4) + 1);
    for (let k = 0; k < n; k += 1) {
      const c = centerAt(Math.min(t, (k / 4) * 3600)).multiplyScalar(1.005);
      pos.setXYZ(k, c.x, c.y, c.z);
    }
    pos.needsUpdate = true;
    trackLine.geometry.setDrawRange(0, n);
  }

  // ---------- Kamera (frei: ziehen dreht, Rad zoomt) ----------
  let yawOff = 0;
  let pitchOff = 0;
  const DIST0 = 2.6;
  let dist = DIST0;
  let dist0 = dist;
  // Bezugspunkt der Kamera: das Zentrum, mit Zugbahn die Mitte der Bahn (so ist der ganze Weg im Bild)
  // Nach einem Klick auf den Sturm schwebt die Kamera über ihm und folgt ihm (follow).
  let follow = false;
  let flight = null;                       // laufender Flug der Kamera über den Sturm
  const HOVER_DIST = 2.25;                 // Abstand über dem Sturm: ganz im Bild, gut gross
  const HOVER_MS = 1400;
  const camRef = () => (follow ? centerAt(tPlay)
    : st.track ? onSphere(st.lat * DEG, (st.lon - TRACK_LON / 2) * DEG) : startBasis().c);
  const latLon = v => [Math.asin(K.clamp(v.y / v.length(), -1, 1)), Math.atan2(-v.z, v.x)];
  const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
  function hoverStorm() {
    // vom jetzigen Blick aus (kein Sprung) weich senkrecht über das Zentrum fliegen
    const [cLat, cLon] = latLon(cam.position);
    follow = true;
    const [rLat, rLon] = latLon(camRef());
    pitchOff = cLat - rLat;
    yawOff = wrapPi(cLon - rLon);
    flight = { start: performance.now(), p0: pitchOff, y0: yawOff, d0: dist };
  }
  function stepFlight() {
    if (!flight) return;
    const k = K.ease(Math.min(1, (performance.now() - flight.start) / HOVER_MS));
    pitchOff = flight.p0 * (1 - k);
    yawOff = flight.y0 * (1 - k);
    dist = flight.d0 + (HOVER_DIST - flight.d0) * k;
    if (k >= 1) flight = null;
  }
  function placeCamera() {
    const c = camRef();
    const lat = Math.asin(K.clamp(c.y, -1, 1)) + pitchOff;
    const lon = Math.atan2(-c.z, c.x) + yawOff;
    const la = K.clamp(lat, -1.5, 1.5);
    cam.position.copy(onSphere(la, lon, dist));
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
    headLight.position.copy(cam.position);
  }

  // ---------- Bedienelemente ----------
  const els = {
    play: $("hur-play"), tm: $("hur-tm"), tmO: $("hur-tmO"), speed: $("hur-speed"), speedO: $("hur-speedO"),
    lat: $("hur-lat"), latO: $("hur-latO"), lon: $("hur-lon"), lonO: $("hur-lonO"), track: $("hur-track"), rot: $("hur-rot"),
    vis: [...root.querySelectorAll("[data-hur-v]")]
  };
  const fmtTime = t => {
    const h = Math.floor(t / 3600 + 1e-6);
    return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d ${h % 24} h`;
  };
  function setPlay(v) {
    playing = v;
    els.play.innerHTML = v ? ICON_PAUSE : ICON_PLAY;
    els.play.setAttribute("aria-label", v ? "Pause" : "Abspielen");
    els.play.title = v ? "Pause" : "Abspielen";
  }
  // Name je nach Halbkugel: Nordhalbkugel Hurrikan, Südhalbkugel Zyklon (in der Live-Anzeige)
  const stormName = () => (st.lat < 0 ? "Zyklon" : "Hurrikan");
  function labels() {
    els.latO.textContent = `${Math.abs(st.lat)}°${st.lat > 0 ? " N" : st.lat < 0 ? " S" : ""}`;
    els.lonO.textContent = `${Math.abs(st.lon)}°${st.lon > 0 ? " O" : st.lon < 0 ? " W" : ""}`;
    els.lat.value = st.lat;
    els.lon.value = st.lon;
    els.speedO.textContent = `×${st.speed}`;
    els.speed.value = SPEEDS.indexOf(st.speed);
    els.track.checked = st.track;
    els.rot.checked = st.rot;
    els.vis.forEach(inp => { inp.checked = st.vis[inp.dataset.hurV]; });
    els.tm.value = Math.round((tPlay / (HOURS * 3600)) * 1000);
    els.tmO.textContent = fmtTime(tPlay);
  }
  els.play.addEventListener("click", () => {
    if (!playing && tPlay >= HOURS * 3600) { tPlay = 0; scrubTo = 0; }
    setPlay(!playing);
  });
  els.tm.addEventListener("input", () => {
    setPlay(false);
    tPlay = (Number(els.tm.value) / 1000) * HOURS * 3600;
    scrubTo = tPlay;
    els.tmO.textContent = fmtTime(tPlay);
  });
  els.speed.addEventListener("input", () => { st.speed = SPEEDS[Number(els.speed.value)]; labels(); });
  [["lat", els.lat], ["lon", els.lon]].forEach(([key, inp]) => inp.addEventListener("input", () => {
    st[key] = Number(inp.value);
    follow = false;
    flight = null;
    yawOff = 0;
    pitchOff = 0;
    needRebuild = true;
    rebuildAt = performance.now() + 160;
    labels();
  }));
  // Zugbahn einschalten: Start vor Afrika (Kapverden), die Kamera schaut auf die Mitte der Bahn
  els.track.addEventListener("change", () => {
    st.track = els.track.checked;
    if (st.track) { st.lat = 15; st.lon = -20; }
    follow = false;
    flight = null;
    yawOff = 0;
    pitchOff = 0;
    dist = st.track ? 3.1 : DIST0;          // mit Zugbahn etwas weiter weg, damit Start und Ziel im Bild sind
    needRebuild = true;
    labels();
  });
  els.rot.addEventListener("change", () => { st.rot = els.rot.checked; needRebuild = true; });
  els.vis.forEach(inp => inp.addEventListener("change", () => {
    st.vis[inp.dataset.hurV] = inp.checked;
    C.refreshVis();
  }));

  // Klick (ohne Ziehen) auf die Erde setzt das Zentrum dorthin
  let down = null;
  W.addEventListener("pointerdown", e => {
    if (!C.kit.active()) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  W.addEventListener("pointerup", e => {
    if (!down || !C.kit.active() || e.pointerId !== down.id) { down = null; return; }
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5) return;
    const rect = W.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, cam);
    // Schnittpunkt mit der Einheitskugel
    const o = ray.ray.origin;
    const d = ray.ray.direction;
    const b = o.dot(d);
    const disc = b * b - (o.lengthSq() - 1);
    if (disc < 0) return;
    const hit = o.clone().addScaledVector(d, -b - Math.sqrt(disc)).normalize();
    // Klick auf den Sturm selbst: darüber schweben
    if (hit.angleTo(centerAt(tPlay)) < 0.75 * R_OUT * U) { hoverStorm(); return; }
    // sonst wird das Zentrum dorthin versetzt; die Kamera bleibt, wo sie ist (Offsets so anpassen,
    // dass sich der Blick nicht ändert)
    const old = camRef();
    follow = false;
    flight = null;
    const oLat = Math.asin(K.clamp(old.y, -1, 1));
    const oLon = Math.atan2(-old.z, old.x);
    st.lat = Math.round(K.clamp(Math.asin(K.clamp(hit.y, -1, 1)) / DEG, -60, 60));
    st.lon = Math.round(Math.atan2(-hit.z, hit.x) / DEG);
    const nw = camRef();
    pitchOff += oLat - Math.asin(K.clamp(nw.y, -1, 1));
    yawOff += oLon - Math.atan2(-nw.z, nw.x);
    needRebuild = true;
    labels();
  });

  // ---------- Live-Anzeige ----------
  function hud(t) {
    if (!st.vis.hud) return;
    const el = C.kit.hud();
    const phase = PHASES.reduce((p, q) => (t / 3600 >= q[0] ? q[1] : p), PHASES[0][1]).replace("*", stormName());
    let vmax = 0;
    for (let i = 0; i < NP; i += 1) if (sp[i] > vmax) vmax = sp[i];
    const c = centerAt(t);
    const lat = latOf(c) / DEG;
    const f = fAt(t);
    const turn = Math.abs(f) < 1e-5 ? "keine Drehung" : f > 0 ? "gegen den Uhrzeigersinn" : "im Uhrzeigersinn";
    const m = '<span class="cor-dim">';
    el.innerHTML = `Zeit ${fmtTime(t)} ${m}· ${phase}</span><br>`
      + `Kerndruck ${Math.round(P_ENV - dpAt(t) / 100)} hPa<br>`
      + `Max. Wind ${Math.round(vmax * 3.6)} km/h<br>`
      + `Breite ${Math.abs(lat).toFixed(1)}° ${lat > 0.05 ? "N" : lat < -0.05 ? "S" : ""} ${m}· f = 2Ω·sin φ = ${(f * 1e5).toFixed(2)}·10⁻⁵ /s</span><br>`
      + `Drehsinn ${turn}<br>`
      + `${m}Im Bild ${DRAW}× vergrössert</span>`;
  }

  // ---------- Zeichnen ----------
  const basisM = new THREE.Matrix4();
  let lastFill = "";
  let rebuilds = 0;
  function placeStorm(t) {
    const c = centerAt(t);
    let e = new THREE.Vector3(0, 1, 0).cross(c);
    if (e.lengthSq() < 1e-9) e = new THREE.Vector3(1, 0, 0);
    e.normalize();
    const n = new THREE.Vector3().crossVectors(c, e);
    basisM.makeBasis(e, n, c).setPosition(c);
    storm.matrix.copy(basisM);
    storm.matrixWorldNeedsUpdate = true;
  }
  function draw(frac) {
    const t = tPlay;
    placeStorm(t);
    // Partikel
    parts.visible = st.vis.parts;
    trails.visible = st.vis.parts;
    const fillKey = `${step}|${frac.toFixed(4)}|${rebuilds}`;
    if (st.vis.parts && fillKey !== lastFill) {
      lastFill = fillKey;
      const head = step % TRAIL;
      let o = 0;
      for (let i = 0; i < NP; i += 1) {
        const x = (qx[i] + (px[i] - qx[i]) * frac) * U;
        const y = (qy[i] + (py[i] - qy[i]) * frac) * U;
        partPos[i * 3] = x;
        partPos[i * 3 + 1] = y;
        partPos[i * 3 + 2] = lz(x, y, H_PART);
        const edge = 1 - smooth(0.62 * R_OUT * U, R_OUT * U, Math.sqrt(x * x + y * y));   // weicher Rand
        speedColor(sp[i], partCol, i * 3, edge);
        // Schweif: von alt nach neu, dann zum aktuellen Punkt
        let lx = x;
        let ly = y;
        for (let k = 0; k < TRAIL; k += 1) {
          const idx = i * TRAIL + ((head - k + TRAIL) % TRAIL);
          const X = trX[idx] * U;
          const Y = trY[idx] * U;
          const b = (1 - k / TRAIL) ** 1.6 * edge;
          trailPos[o] = lx; trailPos[o + 1] = ly; trailPos[o + 2] = lz(lx, ly, H_PART);
          speedColor(trS[idx], trailCol, o, b * 0.9);
          trailPos[o + 3] = X; trailPos[o + 4] = Y; trailPos[o + 5] = lz(X, Y, H_PART);
          speedColor(trS[idx], trailCol, o + 3, b * 0.75);
          o += 6;
          lx = X;
          ly = Y;
        }
      }
      partGeo.attributes.position.needsUpdate = true;
      partGeo.attributes.color.needsUpdate = true;
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;
      partMat.uniforms.uSize.value = 3.4 * R.getPixelRatio();
    }
    // Trajektorien
    trajGroup.visible = st.vis.traj;
    if (st.vis.traj) {
      tracers.forEach((tr, i) => {
        const L = trajLines[i];
        if (tr.dirty) { fillLine(L.cur, tr.cur, 1); tr.dirty = false; }
        if (tr.old !== L.oldRef) { L.oldRef = tr.old; if (tr.old) fillLine(L.old, tr.old, 1); else L.old.geometry.setDrawRange(0, 0); }
        const age = tr.old ? (t - tr.oldEnd) / OLD_FADE : 1;
        L.old.visible = Boolean(tr.old) && age < 1;
        L.old.material.opacity = 0.95 * (1 - K.clamp(age, 0, 1));
      });
    }
    // Wolken: Entwicklung mit dem Druckabfall, Bänder und Auge nur mit Drehung
    clouds.visible = st.vis.clouds;
    if (st.vis.clouds) {
      const f = Math.abs(fAt(t));
      cloudMat.uniforms.uDev.value = smooth(14 * 3600, 56 * 3600, t);
      cloudMat.uniforms.uBand.value = smooth(28 * 3600, 60 * 3600, t) * K.clamp(f / 2.5e-5, 0, 1);
      cloudMat.uniforms.uDir.value = fAt(t) < 0 ? -1 : 1;
      cloudMat.uniforms.uOm.value.set(cloudOm);
      // zwei Schichten, um eine halbe Runde versetzt; jede blendet ein, dreht mit und blendet wieder aus
      const ta = t % CLOUD_CYCLE;
      const tb = (t + CLOUD_CYCLE / 2) % CLOUD_CYCLE;
      cloudMat.uniforms.uTau.value.set(ta, tb);
      cloudMat.uniforms.uCyc.value.set(Math.floor(t / CLOUD_CYCLE), Math.floor((t + CLOUD_CYCLE / 2) / CLOUD_CYCLE) + 0.5);
      cloudMat.uniforms.uWA.value = 1 - Math.abs((2 * ta) / CLOUD_CYCLE - 1);
    }
    isoGroup.visible = st.vis.isobars;
    if (st.vis.isobars) updateIsobars(t);
    updateForces(t, frac);
    updateCori(t, frac);
    updateTrack(t);
    stepFlight();
    placeCamera();
    R.render(scene, cam);
    hud(t);
    els.tm.value = Math.round((t / (HOURS * 3600)) * 1000);
    els.tmO.textContent = fmtTime(t);
  }

  function frame(dt) {
    if (needRebuild && performance.now() >= rebuildAt) {
      needRebuild = false;
      rebuilds += 1;
      resetSim();
      scrubTo = tPlay;
    }
    if (scrubTo !== null) {
      simulateTo(scrubTo);
      scrubTo = null;
    }
    if (playing) {
      tPlay = Math.min(HOURS * 3600, tPlay + (dt * st.speed * HOURS * 3600) / PLAY_SECONDS);
      if (tPlay >= HOURS * 3600) setPlay(false);
      simulateTo(tPlay);
    }
    // weich zwischen zwei Rechenschritten
    const frac = K.clamp((tPlay - (tSim - DT)) / DT, 0, 1);
    draw(step > 0 ? frac : 1);
  }

  function reset() {
    Object.assign(st, defaults());
    follow = false;
    flight = null;
    tPlay = 0;
    yawOff = 0;
    pitchOff = 0;
    dist = DIST0;
    setPlay(false);
    needRebuild = true;
    labels();
    C.refreshVis();
  }

  setPlay(false);
  labels();
  C.register("hurricane", {
    frame,
    reset,
    hud: () => st.vis.hud,
    resize(w, h) { cam.aspect = w / h; cam.updateProjectionMatrix(); },
    rotate(dx, dy) {
      flight = null;
      const k = 0.006 * K.clamp((dist - 1) / 1.2, 0.08, 1);
      yawOff -= dx * k;
      pitchOff = K.clamp(pitchOff + dy * k, -2.6, 2.6);
    },
    pinchStart() { flight = null; dist0 = dist; },
    pinch(ratio) { dist = K.clamp(dist0 * ratio, 1.03, 8); },
    wheel(dy) { flight = null; dist = 1 + K.clamp((dist - 1) * Math.exp(dy * 0.0012), 0.03, 7); }
  });
})();
