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
  // Über den ganzen Globus fliessen die globalen Winde (Passat, Westwinde, polare Ostwinde, wandernde Wellen
  // und Wirbel). Ablauf (Modellzeit 72 h): 24 h nur globale Winde → Störung im Passat → Tief entsteht →
  // Einströmen → Spirale wächst → voller Hurrikan → Übergang ins Wolkenbild. Der Sturm selbst wird ab 24 h
  // 48 h lang gerechnet.
  // Die Rechnung ist deterministisch (fester Zufallsstartwert); zurückspulen = ab Momentaufnahme neu rechnen.

  const C = window.LinlabCoriolis;
  if (!C || !C.kit) return;
  const { THREE, K, R, W, txt, makeArrow, makeStars, onSphere, segments, ICON_PLAY, ICON_PAUSE } = C.kit;
  const root = document.getElementById("linlab-app");
  const $ = id => root.querySelector(`#${id}`);

  // ---------- Modell ----------
  const OM = 7.2921e-5;
  const RE = 6371e3;
  const DEG = Math.PI / 180;
  const HOURS = 48;
  const DT = 180;                       // Rechenschritt in s
  const NSTEP = (HOURS * 3600) / DT;
  const DP_MAX = 8000;                  // Druckabfall im Zentrum: 80 hPa
  const P_ENV = 1010;                   // Umgebungsdruck in hPa
  const RM = 60e3;                      // Radius des stärksten Windes (grosser Kern: keine engen Umläufe)
  const RHO = 1.15;
  const KL = 5e-6;                      // lineare Reibung (1/s)
  const KQ = 1e-6;                      // quadratische Reibung am Boden (1/m): bremst Pendeln, Luft spiralt hinein
  const R_OUT = 900e3;                  // Gebiet
  const R_SPAWN = [600e3, 900e3];       // hier strömt neue Luft ein
  const R_EYE = 40e3;
  const R_SINK = 100e3;                 // Augenwand: hier steigt Luft auf
  const SINK_RATE = 1 / 3600;
  const W_FADE = 8;                     // Aufsteigen: Der Schweif läuft auf seiner Bahn weiter und verblasst dabei
                                        //   über so viele Rechenschritte (24 min) entlang seiner Länge
  const NP = 3200;                      // Luftpakete
  const NT = 40;                        // davon mit ganzer Bahn (Trajektorien)
  const TRAIL = 30;                     // Schweif: so viele Rechenschritte (1.5 h)
  const OLD_FADE = 10 * 3600;           // abgeschlossene Bahnen verschwinden in 10 h ins Tief (Wipe)
  const T0 = 24 * 3600;                 // ab hier entsteht der Sturm (vorher nur globale Winde)
  const T_TOTAL = T0 + HOURS * 3600;    // ganzer Ablauf: 72 h
  const PLAY_SECONDS = 45;              // 72 h dauern im Bild 45 s (Tempo ×1, ohne Zeitlupe)
  const SPEEDS = [0.5, 1, 2, 4];
  const NB = 48;                        // Radien für die Drehung der Wolken
  const CLOUD_CYCLE = 3 * 3600;         // Wolkenmuster: jede Schicht dreht 3 h mit dem Wind, dann Überblendung
  const OM_CAP = 4e-4;                  // höchstens so schnell drehen die Wolken (rad/s), sonst wickeln sie sich zu Ringen
  const R_CLOUD = 700e3;
  const DRAW = 3;                       // im Bild 3× vergrössert (gerechnet wird in echter Grösse)
  const U = DRAW / RE;                  // Meter → Bildeinheiten (Erdradius = 1)
  const TRACK_LON = 40;                 // der Sturm zieht im ganzen Ablauf 40° Länge nach Westen (Kapverden → Karibik)
  const CORI_EVERY = 15;                // Corioliskraft-Pfeil an jedem 15. Paket
  const PHASES = [[0, "Globale Winde"], [24, "Tief entsteht"], [32, "Einströmen"], [38, "Spirale wächst"], [52, "Voller *"]];
  const NPB = 36;                       // Radien für das Windprofil des Sturms (koppelt die globalen Winde an)

  const smooth = (a, b, x) => { const t = K.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const dpAt = tau => DP_MAX * smooth(0, 30 * 3600, tau);              // tau = Zeit seit Beginn des Sturms
  const stormTime = t => K.clamp(t - T0, 0, HOURS * 3600);
  // die Luftpakete des Sturms erscheinen erst, nachdem das Tief sichtbar entstanden ist
  const fadeIn = t => smooth(T0 + 3 * 3600, T0 + 9 * 3600, t);
  // gegen Ende blenden alle Linien und Pfeile aus: Am Schluss bleibt das gewohnte Bild aus Wolken
  const endFade = t => 1 - smooth(T_TOTAL - 18 * 3600, T_TOTAL - 6 * 3600, t);   // 2 d 6 h → 2 d 18 h
  // Zeitlupe während der Entstehung (Tief bis Spirale, 24–50 h): dort läuft die Uhr halb so schnell, damit man
  // das Einströmen und die Ablenkung in Ruhe verfolgen kann (bei Tempo ×1 etwa 32 s statt 16 s)
  const SLOW = 0.5;
  const slowW = t => smooth(T0 - 2 * 3600, T0 + 1 * 3600, t) * (1 - smooth(T0 + 24 * 3600, T0 + 28 * 3600, t));
  const rateAt = t => (T_TOTAL / PLAY_SECONDS) * (1 - (1 - SLOW) * slowW(t));

  // ---------- Zustand (wird nicht gespeichert) ----------
  const defaults = () => ({ lat: 15, lon: -20, rot: true, speed: 1,
    vis: { global: true, parts: true, traj: true, clouds: true, isobars: false, cori: false, forces: false, hud: false } });
  const st = defaults();
  let tPlay = 0;              // angezeigte Zeit (s)
  let playing = false;
  let needRebuild = true;
  let needWarm = true;                   // globale Linien vorrechnen (beim Öffnen, nach Änderungen)
  let rebuildAt = 0;                     // Ort-Regler: erst neu rechnen, wenn man kurz innehält
  let scrubTo = null;

  // ---------- Zug des Sturms ----------
  // Der Sturm (anfangs eine Störung im Passat) zieht immer: in 72 h gleichmässig 40° Länge nach Westen.
  // Breite und Länge der Regler sind der Startort (Standard: vor Afrika bei den Kapverden, Ziel Karibik).
  const startBasis = () => {
    const c = onSphere(st.lat * DEG, st.lon * DEG);
    let e = new THREE.Vector3(0, 1, 0).cross(c);
    if (e.lengthSq() < 1e-9) e = new THREE.Vector3(1, 0, 0);
    e.normalize();
    const n = new THREE.Vector3().crossVectors(c, e);
    return { c, e, n };
  };
  // Zentrum zur Zeit t (Einheitsvektor) und seine geografische Breite
  const lonShift = t => TRACK_LON * K.clamp(t / T_TOTAL, 0, 1);
  function centerAt(t) {
    const lon = st.lon - lonShift(t);
    return onSphere(st.lat * DEG, lon * DEG);
  }
  const latOf = v => Math.asin(K.clamp(v.y, -1, 1));
  const fAt = t => (st.rot ? 2 * OM * Math.sin(latOf(centerAt(t))) : 0);   // t = Zeit im ganzen Ablauf
  const fSim = tau => fAt(tau + T0);                                          // für die Rechnung des Sturms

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
  const gone = new Int32Array(NP).fill(-1); // Schritt, an dem das Paket aufgestiegen ist (−1 = unterwegs)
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
  // Windprofil des Sturms (mittlerer Tangential- und Radialwind pro Radius) für die globalen Winde
  const profT = new Float32Array(NPB);
  const profR = new Float32Array(NPB);
  const pbT = new Float64Array(NPB);
  const pbR = new Float64Array(NPB);
  const pbC = new Float64Array(NPB);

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
      px: px.slice(), py: py.slice(), pu: pu.slice(), pv: pv.slice(), qx: qx.slice(), qy: qy.slice(), sp: sp.slice(), gone: gone.slice(),
      trX: trX.slice(), trY: trY.slice(), trS: trS.slice(), cloudOm: cloudOm.slice(), profT: profT.slice(), profR: profR.slice(),
      tracers: tracers.map(tr => ({ cur: tr.cur.slice(), old: tr.old ? tr.old.slice() : null, oldEnd: tr.oldEnd }))
    };
  }
  function restoreSnap(sn) {
    ({ step, tSim, seed, probe } = sn);
    px.set(sn.px); py.set(sn.py); pu.set(sn.pu); pv.set(sn.pv); qx.set(sn.qx); qy.set(sn.qy); sp.set(sn.sp); gone.set(sn.gone);
    trX.set(sn.trX); trY.set(sn.trY); trS.set(sn.trS); cloudOm.set(sn.cloudOm); profT.set(sn.profT); profR.set(sn.profR);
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
    gone.fill(-1);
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
    profT.fill(0);
    profR.fill(0);
    probe = 0;
    snaps = [];
    takeSnap();
  }
  function simStep() {
    const f = fSim(tSim + DT / 2);
    const d0 = dpAt(tSim) / RHO;
    const d1 = dpAt(tSim + DT / 2) / RHO;
    const head = (step + 1) % TRAIL;
    binSum.fill(0);
    binCnt.fill(0);
    pbT.fill(0);
    pbR.fill(0);
    pbC.fill(0);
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
      const up = gone[i] >= 0;
      // Tangentialwind für die Drehung der Wolken (nur Pakete, die noch nicht aufgestiegen sind)
      if (!up && rr < R_CLOUD && rr > 1) {
        const b = Math.min(NB - 1, Math.floor((rr / R_CLOUD) * NB));
        binSum[b] += (x * v - y * u) / rr;
        binCnt[b] += 1;
      }
      if (!up && rr < R_OUT && rr > 1) {
        const b = Math.min(NPB - 1, Math.floor((rr / R_OUT) * NPB));
        pbT[b] += (x * v - y * u) / rr;
        pbR[b] += (x * u + y * v) / rr;
        pbC[b] += 1;
      }
      // aufgestiegen und Schweif ganz verblasst: am Rand neu einströmen; weit draussen ebenso
      if ((up && step + 1 - gone[i] >= TRAIL + W_FADE) || rr > 1.4 * R_OUT) {
        gone[i] = -1;
        spawn(i, R_SPAWN[0], R_SPAWN[1]);
        if (i < NT) { if (!up) startTracer(i); tracers[i].cur = [px[i], py[i], 0]; tracers[i].dirty = true; }
        continue;
      }
      // Schweif folgt weiter der Bahn (auch nach dem Aufsteigen, dort verblasst er beim Zeichnen)
      trX[i * TRAIL + head] = x;
      trY[i * TRAIL + head] = y;
      trS[i * TRAIL + head] = sp[i];
      if (up) continue;
      if (i < NT) {
        tracers[i].cur.push(x, y, sp[i]);
        tracers[i].dirty = true;
      }
      // Aufsteigen im Auge und in der Augenwand: Ab hier verblasst der Schweif (Bahn wird abgeschlossen)
      if (rr < R_EYE || (rr < R_SINK && d0 > 0 && rnd() < SINK_RATE * DT)) {
        gone[i] = step + 1;
        if (i < NT) { startTracer(i); tracers[i].cur = []; }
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
    for (let b = 0; b < NPB; b += 1) {
      let st2 = 0;
      let sr = 0;
      let cnt = 0;
      for (let j = Math.max(0, b - 1); j <= Math.min(NPB - 1, b + 1); j += 1) { st2 += pbT[j]; sr += pbR[j]; cnt += pbC[j]; }
      profT[b] += ((cnt > 3 ? st2 / cnt : 0) - profT[b]) * 0.25;
      profR[b] += ((cnt > 3 ? sr / cnt : 0) - profR[b]) * 0.25;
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

  // ---------- Globale Winde ----------
  // Windgürtel am Boden: Passat 0–30° (von Osten), Westwinde 30–60°, polare Ostwinde; dazu die Nord-Süd-Strömung
  // der Zirkulationszellen (zum Äquator hin bzw. in den mittleren Breiten polwärts). Die Ost-West-Winde
  // entstehen erst durch die Corioliskraft: Ohne Erddrehung strömt die Luft nur nord–süd zum Äquator.
  // Mit Erddrehung kommen wandernde Wellen und Wirbel dazu (aus einer Stromfunktion, also quellenfrei).
  // Das Feld liegt auf einem 2°-Gitter. Die Linien fliessen in Modellzeit und wie der Sturm 3× vergrössert, also
  // gleich schnell wie die Luft, die später zum Sturm wird; bei Pause stehen sie still.
  const GSTEP = 2 * DEG;
  const NLA = 91;                        // Breite −90 … 90°
  const NLO = 181;                       // Länge −180 … 180°
  const gU = new Float32Array(NLA * NLO);
  const gV = new Float32Array(NLA * NLO);
  const gPsi = new Float32Array(NLA * NLO);
  const gSinLat = new Float32Array(NLA);
  const gCosLat = new Float32Array(NLA);
  const gSinLon = new Float32Array(NLO);
  const gCosLon = new Float32Array(NLO);
  for (let j = 0; j < NLA; j += 1) { const ph = -Math.PI / 2 + j * GSTEP; gSinLat[j] = Math.sin(ph); gCosLat[j] = Math.cos(ph); }
  for (let i = 0; i < NLO; i += 1) { const la = -Math.PI + i * GSTEP; gSinLon[i] = Math.sin(la); gCosLon[i] = Math.cos(la); }
  // Wirbel der mittleren Breiten (fest ausgewürfelt): Breite, Startlänge, Stärke (Vorzeichen = Drehsinn), Grösse
  const VORTS = (() => {
    let sd = 11;
    const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 12 }, (_, i) => {
      const hemi = i % 2 ? -1 : 1;
      return { lat: hemi * (36 + 24 * r()) * DEG, lon: (r() * 360 - 180) * DEG, a: (r() < 0.6 ? 1 : -1) * (0.7 + 0.6 * r()), sig: (6 + 5 * r()) * DEG };
    });
  })();
  let fieldKey = "";
  function computeField(t) {
    const key = `${Math.round(t / 1200)}|${st.rot}`;
    if (key === fieldKey) return;
    fieldKey = key;
    const vs = VORTS.map(v => {
      const vl = v.lon + (9 / (RE * Math.cos(v.lat))) * t;     // ziehen mit den Westwinden nach Osten
      return { sl: Math.sin(v.lat), cl: Math.cos(v.lat), s: Math.sin(vl), c: Math.cos(vl), a: v.a, k: 2 / (v.sig * v.sig) };
    });
    const cw = 8 / (RE * 0.67);                  // Rossbywellen: 8 m/s nach Osten
    const ce = -7 / RE;                          // Ostwellen im Passat: 7 m/s nach Westen
    for (let j = 0; j < NLA; j += 1) {
      const d = Math.abs(-90 + j * 2);
      const sg = j < 45 ? -1 : 1;
      const env = Math.exp(-(((d - 48) / 13) ** 2));
      const envT = Math.exp(-(((d - 12) / 7) ** 2));
      for (let i = 0; i < NLO; i += 1) {
        let psi = 0;
        if (st.rot) {
          const lam = -Math.PI + i * GSTEP;
          psi += env * (0.9 * Math.cos(5 * (lam - cw * t)) + 0.5 * Math.cos(3 * (lam - 0.6 * cw * t) + 1.3 * sg));
          psi += envT * 0.18 * Math.cos(14 * (lam - ce * t) + 0.7 * sg);
          for (const v of vs) {
            // 2·(1 − cos Winkel) ≈ Winkel²: kein acos nötig
            const cosd = gSinLat[j] * v.sl + gCosLat[j] * v.cl * (gCosLon[i] * v.c + gSinLon[i] * v.s);
            psi += v.a * Math.exp(-v.k * (1 - cosd));
          }
        }
        gPsi[j * NLO + i] = psi;
      }
    }
    for (let j = 0; j < NLA; j += 1) {
      const phi = -Math.PI / 2 + j * GSTEP;
      const a = Math.abs(phi);
      const d = a / DEG;
      const sg = phi < 0 ? -1 : 1;
      const pole = 1 - smooth(80, 90, d);
      const amp = 7.5 + 3.5 * smooth(25, 38, d) - 6 * smooth(55, 68, d);
      const U0 = st.rot ? -amp * Math.sin(6 * a) * pole : 0;
      const V0 = (st.rot ? -sg * 1.8 * Math.sin(6 * a) : -sg * 4.5 * Math.sin(2 * a)) * pole;
      const cphi = Math.max(Math.cos(phi), 0.05);
      const jm = Math.max(0, j - 1);
      const jp = Math.min(NLA - 1, j + 1);
      for (let i = 0; i < NLO; i += 1) {
        const im = i === 0 ? NLO - 2 : i - 1;
        const ip = i === NLO - 1 ? 1 : i + 1;
        const dpsiPhi = (gPsi[jp * NLO + i] - gPsi[jm * NLO + i]) / ((jp - jm) * GSTEP);
        const dpsiLam = (gPsi[j * NLO + ip] - gPsi[j * NLO + im]) / (2 * GSTEP);
        gU[j * NLO + i] = U0 - dpsiPhi * pole;
        gV[j * NLO + i] = V0 + (dpsiLam / cphi) * pole;
      }
    }
  }
  function sampleField(lat, lon) {
    const fj = (lat + Math.PI / 2) / GSTEP;
    let fi = (lon + Math.PI) / GSTEP;
    fi -= Math.floor(fi / (NLO - 1)) * (NLO - 1);
    const j = Math.min(NLA - 2, Math.max(0, Math.floor(fj)));
    const i = Math.min(NLO - 2, Math.max(0, Math.floor(fi)));
    const a = fj - j;
    const b = fi - i;
    const k00 = j * NLO + i;
    const k01 = k00 + 1;
    const k10 = k00 + NLO;
    const k11 = k10 + 1;
    sU = (gU[k00] * (1 - b) + gU[k01] * b) * (1 - a) + (gU[k10] * (1 - b) + gU[k11] * b) * a;
    sV = (gV[k00] * (1 - b) + gV[k01] * b) * (1 - a) + (gV[k10] * (1 - b) + gV[k11] * b) * a;
  }
  let sU = 0;
  let sV = 0;

  // Fliessende Linien: viele Pakete, jedes zieht einen Schweif aus TG festen Stücken (je 15 min Modellzeit) und
  // einem Kopfstück, das in jedem Bild bis zur aktuellen Lage wächst: So bewegen sich die Linien flüssig, auch wenn
  // ein festes Stück nur alle 15 min Modellzeit dazukommt. Jede Ecke trägt ihre eigene Zeit, damit der Schweif
  // gleichmässig ausblendet (Speicher nach Stück-Nummer geordnet, so wird nur ein Block hochgeladen).
  const NG = 9000;                       // globale Linien (weniger = weniger Last für die Grafikkarte)
  const TG = 32;                         // Schweif aus 32 festen Stücken (8 h) plus Kopfstück
  const SEG_DT = 900;                    // ein festes Stück pro 15 min Modellzeit
  const H_GLOB = 0.0042;
  const NSLOT = TG + 1;                  // Platz TG ist das Kopfstück
  const CUT_W = 128;                     // Breite der Tabelle mit den Schnittzeiten (eine Zeile pro 128 Pakete)
  const CUT_H = Math.ceil(NG / CUT_W);
  const gLat = new Float64Array(NG);
  const gLon = new Float64Array(NG);
  const gCl = new Float64Array(NG);      // cos/sin von Breite und Länge (spart Rechnen)
  const gSl = new Float64Array(NG);
  const gCs = new Float64Array(NG);
  const gSn = new Float64Array(NG);
  const gLife = new Float32Array(NG);
  const gAge = new Float32Array(NG);
  const gBr = new Float32Array(NG);      // aktuelle Helligkeit und Tempo
  const gSp = new Float32Array(NG);
  const gPrev = new Float32Array(NG * 3); // letzte feste Ecke mit ihrer Helligkeit und ihrem Tempo
  const gPrevB = new Float32Array(NG);
  const gPrevS = new Float32Array(NG);
  // Im Sturm: Zeit, zu der das Paket hineingeflogen ist (−1 = draussen), und pro Paket die Zeit, vor der seine
  // Ecken unsichtbar sind (versteckt den alten Schweif nach dem Neustart; der Grafikchip liest sie aus einer Tabelle)
  const gIn = new Float32Array(NG).fill(-1);
  const gCut = new Float32Array(CUT_W * CUT_H).fill(-1e9);
  let cutDirty = false;
  const cutTex = new THREE.DataTexture(gCut, CUT_W, CUT_H, THREE.RedFormat, THREE.FloatType);
  cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter;
  cutTex.needsUpdate = true;
  const gSegPos = new Float32Array(NG * NSLOT * 2 * 3);
  const gSegBirth = new Float32Array(NG * NSLOT * 2).fill(-1e6);
  const gSegSpeed = new Float32Array(NG * NSLOT * 2);
  const gSegB = new Float32Array(NG * NSLOT * 2);
  const gSegIdx = new Float32Array(NG * NSLOT * 2);
  for (let s = 0; s < NSLOT; s += 1) for (let i = 0; i < NG; i += 1) gSegIdx[(s * NG + i) * 2] = gSegIdx[(s * NG + i) * 2 + 1] = i;
  let gC = 0;                            // Anzahl fester Stücke bisher (= Zeit in Stück-Einheiten)
  let gAcc = 0;                          // Modellzeit seit dem letzten festen Stück
  let gSeed = 99;
  const grnd = () => (gSeed = (gSeed * 16807) % 2147483647) / 2147483647;
  const gR = 1 + H_GLOB;
  function gPlace(i, lat, lon) {
    gLat[i] = lat;
    gLon[i] = lon;
    gCl[i] = Math.cos(lat);
    gSl[i] = Math.sin(lat);
    gCs[i] = Math.cos(lon);
    gSn[i] = Math.sin(lon);
  }
  function gRespawn(i) {
    gPlace(i, Math.asin(grnd() * 1.96 - 0.98), grnd() * 2 * Math.PI - Math.PI);
    gLife[i] = (10 + grnd() * 30) * 3600;          // Lebenszeit in Modellzeit
    gAge[i] = 0;
    gBr[i] = gPrevB[i] = 0;
    gSp[i] = gPrevS[i] = 0;
    gPrev[i * 3] = gR * gCl[i] * gCs[i];
    gPrev[i * 3 + 1] = gR * gSl[i];
    gPrev[i * 3 + 2] = -gR * gCl[i] * gSn[i];
  }
  for (let i = 0; i < NG; i += 1) { gRespawn(i); gLife[i] = grnd() * 40 * 3600; }
  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute("position", new THREE.BufferAttribute(gSegPos, 3));
  gGeo.setAttribute("aBirth", new THREE.BufferAttribute(gSegBirth, 1));
  gGeo.setAttribute("aSpeed", new THREE.BufferAttribute(gSegSpeed, 1));
  gGeo.setAttribute("aB", new THREE.BufferAttribute(gSegB, 1));
  gGeo.setAttribute("aIdx", new THREE.BufferAttribute(gSegIdx, 1));
  ["position", "aBirth", "aSpeed", "aB"].forEach(n => gGeo.attributes[n].setUsage(THREE.DynamicDrawUsage));
  const gMat = new THREE.ShaderMaterial({
    uniforms: {
      uFrame: { value: 0 }, uTG: { value: TG }, uCut: { value: cutTex },
      uStorm: { value: new THREE.Vector3(1, 0, 0) }, uClip: { value: new THREE.Vector2(2, 3) }, uAlpha: { value: 1 }
    },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aBirth;
      attribute float aSpeed;
      attribute float aB;
      attribute float aIdx;
      uniform float uFrame;
      uniform float uTG;
      uniform sampler2D uCut;
      varying vec3 vCol;
      varying float vA;
      varying vec3 vW;
      vec3 ramp(float s) {
        vec3 c0 = vec3(0.20, 0.40, 0.80);
        vec3 c1 = vec3(0.28, 0.76, 0.92);
        vec3 c2 = vec3(0.86, 0.95, 1.00);
        vec3 c3 = vec3(1.00, 0.70, 0.36);
        if (s < 6.0) return mix(c0, c1, s / 6.0);
        if (s < 14.0) return mix(c1, c2, (s - 6.0) / 8.0);
        return mix(c2, c3, clamp((s - 14.0) / 16.0, 0.0, 1.0));
      }
      void main() {
        float age = uFrame - aBirth;
        float a = clamp(1.0 - age / uTG, 0.0, 1.0);
        // Ecken vor der Schnittzeit des Pakets sind weg (alter Schweif nach dem Neustart)
        int id = int(aIdx + 0.5);
        float cut = texelFetch(uCut, ivec2(id % ${CUT_W}, id / ${CUT_W}), 0).r;
        float wipe = clamp(aBirth - cut, 0.0, 1.0);
        vW = position;
        // zum Rand der Kugel hin ausblenden (dort stapeln sich die Linien sonst zu einem hellen Saum)
        float facing = dot(normalize(position), normalize(cameraPosition - position));
        vA = pow(a, 1.3) * aB * wipe * smoothstep(0.0, 0.35, facing);
        vCol = ramp(aSpeed);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec3 vCol;
      varying float vA;
      varying vec3 vW;
      uniform vec3 uStorm;
      uniform vec2 uClip;
      uniform float uAlpha;
      void main() {
        #include <logdepthbuf_fragment>
        // Wipe am Rand des Sturms: was drinnen liegt, ist weg (weicher Rand); fliesst eine Linie hinein,
        // verschwindet sie Stück für Stück am Rand
        float vis = 1.0 - smoothstep(uClip.x, uClip.y, dot(normalize(vW), uStorm));
        gl_FragColor = vec4(vCol * vA * vis * uAlpha * 1.25, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const globalLines = new THREE.LineSegments(gGeo, gMat);
  globalLines.frustumCulled = false;
  scene.add(globalLines);
  // Die globalen Linien um h Sekunden Modellzeit weiterbewegen (u = Zeit danach in Stück-Einheiten).
  // Um den Sturm herum biegen sie sanft zu ihm hin (ein Teil seines Windprofils und ein leichter Sog). Am Rand des
  // Sturms werden sie wie bei einem Wipe weggeschnitten: Eine Linie fliesst mit ihrem Tempo hinein und verschwindet
  // dabei Stück für Stück, bis auch ihr Ende drin ist (dann startet das Paket anderswo neu). Drinnen übernehmen die
  // Luftpakete des Sturms. Der Rand ist dort, wo die Luft des Sturms sichtbar strömt (mehr als 3 m/s im Windprofil),
  // er wächst also mit dem Tief von der Mitte nach aussen.
  const stormC = new THREE.Vector3();
  const MV = DRAW / RE;                  // Meter → Winkel im Bild (wie beim Sturm 3× vergrössert)
  const R_WIPE = 0.85 * R_OUT;
  const R_SOFT = 0.05 * R_OUT;           // Breite des weichen Rands
  const PUSH = 10;                       // drinnen zusätzlich nach innen (m/s), damit die Linie ganz hineinfliesst
  let rwS = 0;                           // Rand des Sturms (geglättet, echte Grösse)
  let rwReset = true;
  // neu starten, nachdem das Paket im Sturm verschwunden ist: alten Schweif (drinnen) ganz verstecken
  function gRenewInside(i, u) {
    gCut[i] = u + 0.2;
    cutDirty = true;
    gRespawn(i);
    gIn[i] = -1;
  }
  function gAdvance(h, t, u) {
    const tau = stormTime(t);
    const born = t > T0;
    const dev = born ? dpAt(tau) / DP_MAX : 0;
    let rv = 0;
    for (let b = NPB - 1; b >= 0; b -= 1) {
      if (profT[b] * profT[b] + profR[b] * profR[b] > 9) { rv = ((b + 1) / NPB) * R_OUT; break; }
    }
    const rwT = born ? Math.min(R_WIPE, rv) * fadeIn(t) : 0;
    if (rwReset) { rwS = rwT; rwReset = false; } else rwS += (rwT - rwS) * Math.min(1, h / 3600);
    const rw = rwS;
    stormC.copy(centerAt(t));
    const cx = stormC.x;
    const cy = stormC.y;
    const cz = stormC.z;
    const COS_LIM = Math.cos((1.3 * R_OUT * DRAW) / RE);
    // Zug des Sturms (echt, nicht vergrössert): nach Westen
    const uTr = -(TRACK_LON * DEG * RE * Math.cos(latOf(stormC))) / T_TOTAL;
    const capture = smooth(0.03, 0.35, dev);
    for (let i = 0; i < NG; i += 1) {
      const inside = gIn[i] >= 0;
      // ganz hineingeflossen (auch das Ende des Schweifs ist drin): anderswo neu
      if (inside && u - gIn[i] > TG + 1) { gRenewInside(i, u); continue; }
      let lat = gLat[i];
      let lon = gLon[i];
      sampleField(lat, lon);
      let uE = sU;
      let vN = sV;
      const cl = gCl[i];
      const sl = gSl[i];
      const sn = gSn[i];
      const cs = gCs[i];
      const x = cl * cs;
      const y = sl;
      const z = -cl * sn;
      let deep = inside && u - gIn[i] > 6;           // nach 1.5 h drin sicher unsichtbar
      if (born) {
        const cd = x * cx + y * cy + z * cz;
        if (cd > COS_LIM) {
          const ang = Math.acos(Math.min(1, cd));
          const rs = (ang * RE) / DRAW;            // Abstand in der Rechnung des Sturms (dort echte Grösse)
          if (ang > 1e-6) {
            // nach aussen zeigende Richtung (in der Tangentialebene) und Drehrichtung gegen den Uhrzeigersinn
            const sa = Math.sin(ang);
            const ox = (x * cd - cx) / sa;
            const oy = (y * cd - cy) / sa;
            const oz = (z * cd - cz) / sa;
            const w = (1 - smooth(0.85 * R_OUT, 1.3 * R_OUT, rs)) * capture * 0.6;
            if (w > 0) {
              const fb = Math.min(NPB - 1.001, Math.max(0, (rs / R_OUT) * NPB - 0.5));
              const b0 = Math.floor(fb);
              const fr = fb - b0;
              const vt = profT[b0] * (1 - fr) + profT[b0 + 1] * fr;
              // leichter Sog nach innen, damit die Linien den Rand des Sturms erreichen
              const vr = profR[b0] * (1 - fr) + profR[b0 + 1] * fr - 4 * dev;
              const tx = y * oz - z * oy;
              const ty = z * ox - x * oz;
              const tz = x * oy - y * ox;
              const vx = vr * ox + vt * tx;
              const vy = vr * oy + vt * ty;
              const vz = vr * oz + vt * tz;
              // in Ost- und Nordkomponente zerlegen; dazu der Zug des Sturms (geteilt durch die Vergrösserung)
              const us = -sn * vx - cs * vz + uTr / DRAW;
              const vs = -sl * cs * vx + cl * vy + sl * sn * vz;
              uE = uE * (1 - w) + us * w;
              vN = vN * (1 - w) + vs * w;
            }
            if (rs < rw) {
              // hineingeflossen: Zeit merken und weiter nach innen schieben, bis die Linie ganz drin ist
              if (!inside) gIn[i] = u;
              if (rs < rw - R_SOFT) deep = true;
              uE -= PUSH * (-sn * ox - cs * oz);
              vN -= PUSH * (-sl * cs * ox + cl * oy + sl * sn * oz);
            }
          }
        }
      }
      lat += vN * MV * h;
      lon += (uE * MV * h) / Math.max(cl, 0.05);
      if (lon > Math.PI) lon -= 2 * Math.PI;
      if (lon < -Math.PI) lon += 2 * Math.PI;
      gAge[i] += h;
      if (gIn[i] < 0) {
        // draussen: Lebenszeit läuft ab (drinnen nicht, sonst verschwände der Rest der Linie draussen auf einmal)
        gLife[i] -= h;
        if (gLife[i] <= 0 || Math.abs(lat) > 1.45) { gRespawn(i); continue; }
      } else if (Math.abs(lat) > 1.45) { gRenewInside(i, u); continue; }
      gPlace(i, lat, lon);
      // weich ein- und ausblenden über die Lebenszeit; tief im Sturm dunkel (falls es wieder herauskäme)
      gBr[i] = deep ? 0 : Math.min(1, gLife[i] / (4 * 3600)) * Math.min(1, gAge[i] / (2 * 3600));
      gSp[i] = Math.sqrt(uE * uE + vN * vN);
    }
  }
  // Rand des Sturms für den Grafikchip: Mitte und Kosinus der Winkel (weicher Rand von rw − R_SOFT bis rw)
  function gClip(t) {
    gMat.uniforms.uStorm.value.copy(centerAt(t));
    if (rwS < 0.002 * R_OUT) { gMat.uniforms.uClip.value.set(2, 3); return; }
    gMat.uniforms.uClip.value.set(Math.cos((rwS * DRAW) / RE), Math.cos((Math.max(0, rwS - R_SOFT) * DRAW) / RE));
  }
  // Ein Stück von der letzten festen Ecke zur aktuellen Lage in Platz «slot» schreiben (Zeiten b0 → b1)
  function gWrite(slot, b0, b1, fix) {
    const base = slot * NG;
    for (let i = 0; i < NG; i += 1) {
      const seg = base + i;
      const o = seg * 6;
      const nx = gR * gCl[i] * gCs[i];
      const ny = gR * gSl[i];
      const nz = -gR * gCl[i] * gSn[i];
      gSegPos[o] = gPrev[i * 3];
      gSegPos[o + 1] = gPrev[i * 3 + 1];
      gSegPos[o + 2] = gPrev[i * 3 + 2];
      gSegPos[o + 3] = nx;
      gSegPos[o + 4] = ny;
      gSegPos[o + 5] = nz;
      gSegBirth[seg * 2] = b0;
      gSegBirth[seg * 2 + 1] = b1;
      gSegB[seg * 2] = gPrevB[i];
      gSegB[seg * 2 + 1] = gBr[i];
      gSegSpeed[seg * 2] = gPrevS[i];
      gSegSpeed[seg * 2 + 1] = gSp[i];
      if (fix) {
        gPrev[i * 3] = nx;
        gPrev[i * 3 + 1] = ny;
        gPrev[i * 3 + 2] = nz;
        gPrevB[i] = gBr[i];
        gPrevS[i] = gSp[i];
      }
    }
    const at = gGeo.attributes;
    at.position.addUpdateRange(base * 6, NG * 6);
    at.aBirth.addUpdateRange(base * 2, NG * 2);
    at.aSpeed.addUpdateRange(base * 2, NG * 2);
    at.aB.addUpdateRange(base * 2, NG * 2);
    at.position.needsUpdate = at.aBirth.needsUpdate = at.aSpeed.needsUpdate = at.aB.needsUpdate = true;
  }
  // festes Stück anhängen (alle 15 min Modellzeit)
  function gCommit() {
    gWrite(gC % TG, gC, gC + 1, true);
    gC += 1;
  }
  // Modellzeit dtModel weiterrechnen, in Schritten bis zum nächsten festen Stück; dann das Kopfstück nachziehen
  function gRun(dtModel, t, maxH) {
    let rem = dtModel;
    while (rem > 1e-6) {
      const h = Math.min(rem, SEG_DT - gAcc, maxH);
      gAdvance(h, t, gC + (gAcc + h) / SEG_DT);
      gAcc += h;
      rem -= h;
      if (gAcc >= SEG_DT - 1e-6) { gAcc = 0; gCommit(); }
    }
    const u = gC + gAcc / SEG_DT;
    gWrite(TG, gC, u, false);
    if (cutDirty) { cutTex.needsUpdate = true; cutDirty = false; }
    gClip(t);
    gMat.uniforms.uFrame.value = u;
  }
  // in jedem Bild so viel, wie Modellzeit vergangen ist (bei Pause nichts)
  function advectGlobal(dtModel, t) {
    const ef = endFade(t);
    gMat.uniforms.uAlpha.value = ef;
    globalLines.visible = st.vis.global && ef > 0;
    if (!st.vis.global || dtModel <= 0) return;
    computeField(t);
    gRun(Math.min(dtModel, 3 * SEG_DT), t, SEG_DT / 2);
  }
  // beim Öffnen und nach Änderungen: Schweife vorrechnen, damit sofort Linien zu sehen sind
  function prewarmGlobal(t) {
    computeField(t);
    rwReset = true;
    gRun(TG * SEG_DT, t, SEG_DT);
  }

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

  // Schweife: pro Paket ein leuchtendes Band (Dreiecksstreifen) aus der aktuellen Lage und den letzten
  // Rechenschritten; vorne breit, nach hinten schmaler und dunkler (additiv = leuchtend). Breiter als die
  // globalen Linien, damit die Luft, die ins Tief strömt, hervorsticht.
  const TV = TRAIL;                      // Punkte pro Band: aktuelle Lage plus TRAIL − 1 frühere
  const TW = 0.0007;                     // halbe Breite vorne (Erdradien)
  const trailGeo = new THREE.BufferGeometry();
  const trailPos = new Float32Array(NP * TV * 2 * 3);
  const trailCol = new Float32Array(NP * TV * 2 * 3);
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(trailCol, 3));
  (() => {
    const idx = new Uint32Array(NP * (TV - 1) * 6);
    let o = 0;
    for (let i = 0; i < NP; i += 1) {
      for (let j = 0; j < TV - 1; j += 1) {
        const a = (i * TV + j) * 2;
        idx[o] = a; idx[o + 1] = a + 1; idx[o + 2] = a + 2;
        idx[o + 3] = a + 1; idx[o + 4] = a + 3; idx[o + 5] = a + 2;
        o += 6;
      }
    }
    trailGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  })();
  const trails = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    forceSinglePass: true                // additiv: Reihenfolge egal, also nicht zweimal zeichnen (Rück- und Vorderseite)
  }));
  trails.frustumCulled = false;
  storm.add(trails);
  const ptX = new Float32Array(TV);
  const ptY = new Float32Array(TV);
  const ptS = new Float32Array(TV);
  // ruhende Pakete unsichtbar: So wächst der Sturm aus der Strömung heraus (keine stehende Scheibe)
  const moving = s => smooth(0.6, 5, s);
  // aufgestiegene Pakete: Punkte ihres Schweifs (Zeitpunkt T in Rechenschritten), die nach dem Aufsteigen
  // (Schritt g) liegen, verblassen weich; der Schweif fliesst auf seiner Bahn in diese Zone hinein
  const fadeUp = (g, T) => (g < 0 ? 1 : smooth(0, W_FADE, g + W_FADE - T));
  // Auge frei halten: Was ins Auge gerät (z. B. ein Paket, das nach dem Aufsteigen noch weiterfliegt),
  // verblasst weich an dessen Rand (X, Y in Bildeinheiten)
  const EYE_IN = 26e3 * U;
  const EYE_OUT = 46e3 * U;
  const eyeVis = (X, Y) => smooth(EYE_IN, EYE_OUT, Math.sqrt(X * X + Y * Y));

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
    return { cur, old, oldRef: null, oldAge: -1 };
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
      speedColor(pts[k * 3 + 2], col.array, k * 3, bright * eyeVis(X, Y));
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    line.geometry.setDrawRange(0, n);
  }
  // abgeschlossene Bahn: verschwindet vom Anfang her ins Tief hinein (Wipe mit weichem Rand)
  const WIPE_SOFT = 0.25;
  function wipeLine(line, pts, age) {
    const col = line.geometry.attributes.color;
    const n = Math.min(MAXPTS, pts.length / 3);
    const p = K.clamp(age, 0, 1) * (1 + WIPE_SOFT) - WIPE_SOFT;
    for (let k = 0; k < n; k += 1) {
      const w = smooth(p, p + WIPE_SOFT, n > 1 ? k / (n - 1) : 1);
      speedColor(pts[k * 3 + 2], col.array, k * 3, w * eyeVis(pts[k * 3] * U, pts[k * 3 + 1] * U));
    }
    col.needsUpdate = true;
  }

  // Wolken: Shader mit Spiralbändern, Rauschen, dichtem Kern und Auge; dreht pro Radius mit dem Wind
  // fein unterteilte Scheibe (Ringe × Sektoren), damit sie der gekrümmten Erde folgt
  function discGeo(RAD, hgt) {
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
        pos.push(X, Y, lz(X, Y, hgt));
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
  }
  const cloudGeo = discGeo(R_CLOUD * U, H_CLOUD);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uOm: { value: new Float32Array(NB) },
      uTau: { value: new THREE.Vector2() },
      uCyc: { value: new THREE.Vector2() },
      uWA: { value: 1 },
      uDev: { value: 0 },
      uBand: { value: 0 },
      uDir: { value: 1 },
      uEnd: { value: 0 },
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
      uniform float uEnd;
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
      // Eine Wolkenschicht, die seit tau Sekunden mit dem Wind dreht; x = Spiralwolken, y = ungeordnete Wolken,
      // z = Schlussbild (dichte Wolkenmasse mit fasrigen Spiralbändern), w = feine Fasern entlang der Spirale.
      // (smoothstep nur mit aufsteigenden Grenzen: andersherum ist es in GLSL nicht definiert)
      vec4 layer(float r, float th0, float tau, float cyc) {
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
        float endC = 0.0;
        float tex = 0.0;
        if (uEnd > 0.0) {   // nur im Übergang ins Schlussbild rechnen (spart viel Rechenarbeit)
          // Schlussbild wie auf Satellitenbildern: weisse Wolkenmasse um das Auge (CDO), aussen breite Spiralarme
          // aus Fasern. Fasern: Rauschen in Spiralkoordinaten (quer zur Spirale fein, entlang grob); zwei
          // Proben mit um 180° versetzter Winkelnaht, weich gemischt, damit bei ±180° keine Kante entsteht.
          float lr = log(max(r, 0.01));
          float a1 = mod(th + 3.14159265, 6.2831853) - 3.14159265;
          float a2 = mod(th, 6.2831853) - 3.14159265;
          float wS = 0.5 - 0.5 * cos(a1);
          float f1 = fbm(vec2((a1 * uDir + 2.2 * lr) * 7.0, a1 * 1.3 + r * 3.0) + off);
          float f2 = fbm(vec2((a2 * uDir + 2.2 * lr) * 7.0, a2 * 1.3 + r * 3.0) + off + 4.7);
          float fil = mix(f1, f2, wS);
          float sE = th * uDir + 2.2 * lr;
          float armE = smoothstep(0.12, 0.85, 0.5 + 0.5 * cos(4.0 * sE + 5.0 * n1)) * (1.0 - smoothstep(0.55, 1.0, r));
          float cdo = 1.0 - smoothstep(0.22, 0.48, r + 0.16 * (n1 - 0.5));
          float puff = fbm(q * 30.0 + off);                      // kleine Quellwolken auf der Wolkenmasse
          float arms = armE * smoothstep(0.25, 0.75, fil) * (0.7 + 0.7 * n2);
          float haze = (1.0 - smoothstep(0.3, 1.0, r)) * smoothstep(0.45, 0.85, n2) * 0.35;   // lockere Wolkenfelder
          endC = max(cdo * (0.86 + 0.14 * puff), max(arms, haze));
          tex = 0.6 * puff + 0.4 * fil;
        }
        return vec4(cloud, blob, endC, tex);
      }
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vP);
        if (r > 1.0) discard;
        float th0 = atan(vP.y, vP.x);
        vec4 c2 = layer(r, th0, uTau.x, uCyc.x) * uWA + layer(r, th0, uTau.y, uCyc.y) * (1.0 - uWA);
        float cloud = c2.x;
        float eye = smoothstep(0.04, 0.072, r);             // Auge frei
        float dw = (r - 0.086) / 0.026;
        float wall = exp(-dw * dw);                         // helle Augenwand
        cloud = cloud * mix(1.0, eye, uBand) + wall * 0.6 * uBand;
        float c = clamp(mix(c2.y, cloud, uBand) * uDev, 0.0, 1.0);
        vec3 col = mix(vec3(0.58, 0.66, 0.76), vec3(1.0), smoothstep(0.15, 0.85, c));
        // Übergang ins Schlussbild: Auge zieht sich zusammen, die Wolkenmasse schliesst sich darum
        float eyeE = smoothstep(0.014, 0.03, r);
        float dwE = (r - 0.034) / 0.012;
        float cE = clamp(c2.z * eyeE + exp(-dwE * dwE) * 0.25 * eyeE, 0.0, 1.0);
        vec3 colE = mix(vec3(0.60, 0.68, 0.78), vec3(1.0), smoothstep(0.2, 0.9, cE));
        colE *= (0.86 + 0.14 * c2.w) * mix(0.72, 1.0, smoothstep(0.02, 0.07, r));   // Fasern, grauer Rand am Auge
        c = mix(c, cE, uEnd);
        col = mix(col, colE, uEnd);
        gl_FragColor = vec4(col, c * mix(0.88, 0.97, uEnd));
      }`,
    transparent: true, depthWrite: false
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.frustumCulled = false;
  storm.add(clouds);

  // Tief: entsteht bei 24 h ausdrücklich: «T» springt auf, zwei Ringe laufen nach aussen, das Druckfeld färbt die
  // Umgebung dunkler (violett, je tiefer der Druck). Erst danach setzen sich die Luftpakete sichtbar in Bewegung.
  const tiefLabel = txt("T", "#F0997B", 1);
  tiefLabel.renderOrder = 10;
  storm.add(tiefLabel);
  // Ringe als breite, leuchtende Bänder (Dreiecksstreifen), damit sie in der Strömung auffallen
  const pulseRings = [0, 1].map(() => {
    const n = 160;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((n + 1) * 2 * 3), 3));
    const idx = [];
    for (let j = 0; j < n; j += 1) { const a = 2 * j; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const line = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xf0997b, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      forceSinglePass: true
    }));
    line.frustumCulled = false;
    storm.add(line);
    return { line, n };
  });
  // Startpunkt: Nach dem Setzen (Tippen auf die Erde oder Regler) zeigt ein Ring mit Punkt, wo der Sturm sitzt.
  // Beim Abspielen verschwindet er.
  const startMark = (() => {
    const n = 96;
    const R0 = 0.05;
    const R1 = 0.058;
    const pos = [];
    const idx = [];
    for (let j = 0; j <= n; j += 1) {
      const a = (j / n) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pos.push(R0 * ca, R0 * sa, lz(R0 * ca, R0 * sa, 0.005), R1 * ca, R1 * sa, lz(R1 * ca, R1 * sa, 0.005));
      if (j < n) { const b = 2 * j; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const c0 = pos.length / 3;
    pos.push(0, 0, lz(0, 0, 0.005));
    for (let j = 0; j <= 32; j += 1) {
      const a = (j / 32) * Math.PI * 2;
      pos.push(0.009 * Math.cos(a), 0.009 * Math.sin(a), lz(0, 0, 0.005));
      if (j < 32) idx.push(c0, c0 + 1 + j, c0 + 2 + j);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xf0997b, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true
    }));
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 9;
    storm.add(m);
    return m;
  })();
  let showStart = false;

  const shadeMat = new THREE.ShaderMaterial({
    uniforms: { uDev: { value: 0 }, uR: { value: R_OUT * U }, uRm: { value: RM / R_OUT } },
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
      #include <logdepthbuf_pars_fragment>
      varying vec2 vP;
      uniform float uDev;
      uniform float uRm;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vP);
        if (r > 1.0) discard;
        float d = 1.0 - exp(-uRm / max(r, 0.002));          // Druckdefizit (Holland), 0 … 1
        float a = pow(d, 0.42) * uDev * 0.6 * (1.0 - smoothstep(0.65, 1.0, r));
        gl_FragColor = vec4(0.30, 0.13, 0.50, a);
      }`,
    transparent: true, depthWrite: false
  });
  const shade = new THREE.Mesh(discGeo(R_OUT * U, 0.0018), shadeMat);
  shade.frustumCulled = false;
  storm.add(shade);
  const easeBack = x => { const c1 = 2.2; return 1 + (c1 + 1) * (x - 1) ** 3 + c1 * (x - 1) ** 2; };
  function updateTief(t) {
    const tau = t - T0;
    const born = tau >= 0;
    // «T»: springt auf, bleibt kurz und blendet dann aus (6–10 h nach dem Entstehen)
    const pop = born ? easeBack(K.clamp(tau / (2.5 * 3600), 0, 1)) : 0;
    const fade = 1 - smooth(6 * 3600, 10 * 3600, tau);
    tiefLabel.visible = born && fade > 0;
    if (tiefLabel.visible) {
      const hgt = 0.06 * Math.max(0.001, pop);
      const img = tiefLabel.material.map.image;
      tiefLabel.scale.set((hgt * img.width) / 128, hgt, 1);
      tiefLabel.material.opacity = fade;
      tiefLabel.position.set(0, 0, lz(0, 0, 0.01));
    }
    // zwei Ringe laufen nach aussen
    pulseRings.forEach((pr, k) => {
      const ph = (tau - k * 1.6 * 3600) / (5 * 3600);
      const show = born && ph > 0 && ph < 1;
      pr.line.visible = show;
      if (!show) return;
      const r = (0.04 + ph * 0.95) * R_OUT * U;
      const wdt = 0.006 * (1 - 0.5 * ph);
      const pos = pr.line.geometry.attributes.position;
      for (let j = 0; j <= pr.n; j += 1) {
        const a = (j / pr.n) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const r0 = r - wdt / 2;
        const r1 = r + wdt / 2;
        pos.setXYZ(2 * j, r0 * ca, r0 * sa, lz(r0 * ca, r0 * sa, 0.0045));
        pos.setXYZ(2 * j + 1, r1 * ca, r1 * sa, lz(r1 * ca, r1 * sa, 0.0045));
      }
      pos.needsUpdate = true;
      pr.line.material.opacity = 0.9 * (1 - ph) ** 1.2;
    });
    shade.visible = st.vis.isobars && born;
    shadeMat.uniforms.uDev.value = born ? dpAt(tau) / DP_MAX : 0;
  }

  // Isobaren: Ringe gleichen Drucks mit Beschriftung (Profil nach Holland: p = pc + Δp·exp(−Rm/r))
  const isoGroup = new THREE.Group();
  storm.add(isoGroup);
  const ISO_LEVELS = [1005, 1000, 990, 980, 970, 960, 950, 940];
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
    const dp = dpAt(stormTime(t)) / 100;   // in hPa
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
    const inRange = i => { const r = Math.hypot(px[i], py[i]); return gone[i] < 0 && r > 150e3 && r < 450e3; };
    if (probe >= 0 && gone[probe] < 0 && r0 > 110e3 && r0 < 500e3) { /* behalten */ } else probe = -1;
    if (probe < 0) for (let i = 0; i < NT; i += 1) if (inRange(i)) { probe = i; break; }
    forceGroup.visible = st.vis.forces && probe >= 0 && fadeIn(t) > 0.8 && endFade(t) > 0;
    if (!forceGroup.visible) return;
    fadeGroup(forceGroup, endFade(t));
    const i = probe;
    const x = qx[i] + (px[i] - qx[i]) * frac;
    const y = qy[i] + (py[i] - qy[i]) * frac;
    const r = Math.hypot(x, y) + 1;
    const a = RM / r;
    const F = (dpAt(stormTime(t)) / RHO) * a * Math.exp(-a) / r;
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
    color: 0xc3a6ff, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true
  }));
  cori.frustumCulled = false;
  storm.add(cori);
  const C_SCALE = 0.03 / 1e-3;            // 1 mm/s² → 0.03 Erdradien
  const C_CAP = 0.05;
  const C_INNER = 130e3;                   // im Kern sammeln sich die Pakete: dort keine Pfeile (sonst ein Klumpen)
  function updateCori(t, frac) {
    cori.visible = st.vis.cori && fadeIn(t) > 0.3 && endFade(t) > 0;
    if (!cori.visible) return;
    cori.material.opacity = 0.95 * endFade(t);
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

  // ---------- Kamera (frei: ziehen dreht, Rad zoomt) ----------
  let yawOff = 0;
  let pitchOff = 0;
  const DIST0 = 3.1;                       // weit genug, dass Start und Ziel im Bild sind
  let dist = DIST0;
  let dist0 = dist;
  // Bezugspunkt der Kamera: die Mitte der Bahn (so ist der ganze Weg im Bild); über dem Sturm: sein Zentrum
  // Nach einem Klick auf den Sturm schwebt die Kamera über ihm und folgt ihm (follow).
  let follow = false;
  let flight = null;                       // laufender Flug der Kamera über den Sturm
  const HOVER_DIST = 2.25;                 // Abstand über dem Sturm: ganz im Bild, gut gross
  const HOVER_MS = 1400;
  const camRef = () => (follow ? centerAt(tPlay)
    : onSphere(st.lat * DEG, (st.lon - TRACK_LON / 2) * DEG));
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
    lat: $("hur-lat"), latO: $("hur-latO"), lon: $("hur-lon"), lonO: $("hur-lonO"), rot: $("hur-rot"),
    vis: [...root.querySelectorAll("[data-hur-v]")]
  };
  const fmtTime = t => {
    const h = Math.floor(t / 3600 + 1e-6);
    return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d ${h % 24} h`;
  };
  function setPlay(v) {
    playing = v;
    if (v) showStart = false;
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
    els.rot.checked = st.rot;
    els.vis.forEach(inp => { inp.checked = st.vis[inp.dataset.hurV]; });
    els.tm.value = Math.round((tPlay / T_TOTAL) * 1000);
    els.tmO.textContent = fmtTime(tPlay);
  }
  els.play.addEventListener("click", () => {
    if (!playing && tPlay >= T_TOTAL) { tPlay = 0; scrubTo = 0; }
    setPlay(!playing);
  });
  els.tm.addEventListener("input", () => {
    setPlay(false);
    tPlay = (Number(els.tm.value) / 1000) * T_TOTAL;
    scrubTo = tPlay;
    needWarm = true;
    els.tmO.textContent = fmtTime(tPlay);
  });
  els.speed.addEventListener("input", () => { st.speed = SPEEDS[Number(els.speed.value)]; labels(); });
  [["lat", els.lat], ["lon", els.lon]].forEach(([key, inp]) => inp.addEventListener("input", () => {
    st[key] = Number(inp.value);
    showStart = true;
    follow = false;
    flight = null;
    yawOff = 0;
    pitchOff = 0;
    needRebuild = true;
    rebuildAt = performance.now() + 160;
    labels();
  }));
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
    // der Sturm soll jetzt dort sein, wo man klickt: Startort um die bisher gezogene Strecke weiter östlich
    st.lat = Math.round(K.clamp(Math.asin(K.clamp(hit.y, -1, 1)) / DEG, -60, 60));
    st.lon = Math.round(wrapPi(Math.atan2(-hit.z, hit.x) + lonShift(tPlay) * DEG) / DEG);
    showStart = true;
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
    const slow = playing && slowW(t) > 0.5 ? " · Zeitlupe" : "";
    el.innerHTML = `Zeit ${fmtTime(t)} ${m}· ${phase}${slow}</span><br>`
      + `Kerndruck ${Math.round(P_ENV - dpAt(stormTime(t)) / 100)} hPa<br>`
      + `Max. Wind ${t > T0 ? `${Math.round(vmax * 3.6)} km/h` : "–"}<br>`
      + `Breite ${Math.abs(lat).toFixed(1)}° ${lat > 0.05 ? "N" : lat < -0.05 ? "S" : ""} ${m}· f = 2Ω·sin φ = ${(f * 1e5).toFixed(2)}·10⁻⁵ /s</span><br>`
      + `Drehsinn ${turn}<br>`
      + `${m}Im Bild ${DRAW}× vergrössert</span>`;
  }

  // ---------- Zeichnen ----------
  // Deckkraft einer ganzen Gruppe mit f (0…1) skalieren; die ursprüngliche Deckkraft bleibt gemerkt
  function fadeGroup(obj, f) {
    obj.traverse(o => {
      if (!o.material) return;
      const m = o.material;
      if (m.userData.op0 === undefined) { m.userData.op0 = m.opacity; m.userData.tr0 = m.transparent; }
      m.opacity = m.userData.op0 * f;
      m.transparent = m.userData.tr0 || f < 1;
    });
  }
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
    const fin = fadeIn(t) * endFade(t);
    parts.visible = trails.visible = st.vis.parts && fin > 0;
    const fillKey = `${step}|${frac.toFixed(4)}|${rebuilds}|${fin.toFixed(3)}`;
    if (parts.visible && fillKey !== lastFill) {
      lastFill = fillKey;
      const head = step % TRAIL;
      let o = 0;
      for (let i = 0; i < NP; i += 1) {
        const x = (qx[i] + (px[i] - qx[i]) * frac) * U;
        const y = (qy[i] + (py[i] - qy[i]) * frac) * U;
        partPos[i * 3] = x;
        partPos[i * 3 + 1] = y;
        partPos[i * 3 + 2] = lz(x, y, H_PART);
        // nur ganz am Rand des Einzugsgebiets ausblenden: So sieht man die Luft von weit her kommen
        const edge = (1 - smooth(0.8 * R_OUT * U, R_OUT * U, Math.sqrt(x * x + y * y))) * fin;
        // aufgestiegen: Was nach dem Aufsteigen kommt, verblasst weich (Wipe entlang des Schweifs)
        const g = gone[i];
        speedColor(sp[i], partCol, i * 3, edge * moving(sp[i]) * fadeUp(g, step - 1 + frac) * eyeVis(x, y));
        // Band: aktuelle Lage, dann die früheren Schritte (der neueste Schritt liegt schon vor der Lage)
        ptX[0] = x; ptY[0] = y; ptS[0] = sp[i];
        for (let m = 1; m < TV; m += 1) {
          const idx = i * TRAIL + ((head - m + TRAIL) % TRAIL);
          ptX[m] = trX[idx] * U;
          ptY[m] = trY[idx] * U;
          ptS[m] = trS[idx];
        }
        for (let j = 0; j < TV; j += 1) {
          // Querrichtung aus den Nachbarpunkten; Alter in Schritten (stetig, damit nichts flackert)
          const jp = j > 0 ? j - 1 : 0;
          const jn = j < TV - 1 ? j + 1 : TV - 1;
          const tx = ptX[jp] - ptX[jn];
          const ty = ptY[jp] - ptY[jn];
          const L = Math.sqrt(tx * tx + ty * ty);
          const fa = Math.max(0, 1 - (j === 0 ? 0 : j - 1 + frac) / (TV - 1));
          const w = L > 1e-12 ? (TW * (0.3 + 0.7 * fa)) / L : 0;
          const X = ptX[j];
          const Y = ptY[j];
          const Z = lz(X, Y, H_PART);
          trailPos[o] = X - ty * w; trailPos[o + 1] = Y + tx * w; trailPos[o + 2] = Z;
          trailPos[o + 3] = X + ty * w; trailPos[o + 4] = Y - tx * w; trailPos[o + 5] = Z;
          speedColor(ptS[j], trailCol, o, fa ** 1.6 * edge * moving(ptS[j]) * fadeUp(g, j === 0 ? step - 1 + frac : step - j) * eyeVis(X, Y));
          trailCol[o + 3] = trailCol[o]; trailCol[o + 4] = trailCol[o + 1]; trailCol[o + 5] = trailCol[o + 2];
          o += 6;
        }
      }
      partGeo.attributes.position.needsUpdate = true;
      partGeo.attributes.color.needsUpdate = true;
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;
      partMat.uniforms.uSize.value = 3.4 * R.getPixelRatio();
    }
    // Trajektorien
    const tau = stormTime(t);
    trajGroup.visible = st.vis.traj && fin > 0;
    if (trajGroup.visible) {
      tracers.forEach((tr, i) => {
        const L = trajLines[i];
        if (tr.dirty) { fillLine(L.cur, tr.cur, 1); tr.dirty = false; }
        if (tr.old !== L.oldRef) { L.oldRef = tr.old; L.oldAge = -1; if (tr.old) fillLine(L.old, tr.old, 1); else L.old.geometry.setDrawRange(0, 0); }
        const age = tr.old ? (tau - tr.oldEnd) / OLD_FADE : 1;
        L.old.visible = Boolean(tr.old) && age < 1;
        if (L.old.visible && Math.abs(age - L.oldAge) > 0.003) { L.oldAge = age; wipeLine(L.old, tr.old, age); }
        L.old.material.opacity = 0.95 * fin;
        L.cur.material.opacity = 0.95 * fin;
      });
    }
    // Wolken: Entwicklung mit dem Druckabfall, Bänder und Auge nur mit Drehung
    clouds.visible = st.vis.clouds;
    if (st.vis.clouds) {
      const f = Math.abs(fAt(t));
      cloudMat.uniforms.uDev.value = smooth(9 * 3600, 35 * 3600, tau);
      cloudMat.uniforms.uBand.value = smooth(17 * 3600, 38 * 3600, tau) * K.clamp(f / 2.5e-5, 0, 1);
      cloudMat.uniforms.uDir.value = fAt(t) < 0 ? -1 : 1;
      // Schlussbild nur, wenn sich wirklich ein Wirbel bildet (ohne Erddrehung keine Spirale)
      cloudMat.uniforms.uEnd.value = (1 - endFade(t)) * K.clamp(f / 2.5e-5, 0, 1);
      cloudMat.uniforms.uOm.value.set(cloudOm);
      // zwei Schichten, um eine halbe Runde versetzt; jede blendet ein, dreht mit und blendet wieder aus
      const ta = tau % CLOUD_CYCLE;
      const tb = (tau + CLOUD_CYCLE / 2) % CLOUD_CYCLE;
      cloudMat.uniforms.uTau.value.set(ta, tb);
      cloudMat.uniforms.uCyc.value.set(Math.floor(tau / CLOUD_CYCLE), Math.floor((tau + CLOUD_CYCLE / 2) / CLOUD_CYCLE) + 0.5);
      cloudMat.uniforms.uWA.value = 1 - Math.abs((2 * ta) / CLOUD_CYCLE - 1);
    }
    isoGroup.visible = st.vis.isobars && endFade(t) > 0;
    if (isoGroup.visible) { updateIsobars(t); fadeGroup(isoGroup, endFade(t)); }
    updateTief(t);
    startMark.visible = showStart && !playing;
    updateForces(t, frac);
    updateCori(t, frac);
    stepFlight();
    placeCamera();
    R.render(scene, cam);
    hud(t);
    els.tm.value = Math.round((t / T_TOTAL) * 1000);
    els.tmO.textContent = fmtTime(t);
  }

  function frame(dt) {
    if (needRebuild && performance.now() >= rebuildAt) {
      needRebuild = false;
      rebuilds += 1;
      resetSim();
      scrubTo = tPlay;
      needWarm = true;
    }
    if (scrubTo !== null) {
      simulateTo(stormTime(scrubTo));
      scrubTo = null;
    }
    let dtModel = 0;
    if (playing) {
      const before = tPlay;
      tPlay = Math.min(T_TOTAL, tPlay + dt * st.speed * rateAt(tPlay));
      dtModel = tPlay - before;
      if (tPlay >= T_TOTAL) setPlay(false);
      // kurz bevor das Tief entsteht, fliegt die Kamera von selbst darüber (wie nach einem Klick auf den Sturm)
      const AUTO = T0 - 3600;
      if (!follow && before < AUTO && tPlay >= AUTO) hoverStorm();
      simulateTo(stormTime(tPlay));
    }
    if (needWarm) { needWarm = false; prewarmGlobal(tPlay); }
    // Pause ohne Änderung: Das Bild bleibt stehen, also nicht neu zeichnen (schont Grafikkarte und Akku).
    // Neu gezeichnet wird bei jeder Änderung von Zeit, Kamera, Einstellungen oder Grösse, wenn eine andere
    // Seite das Bild benutzt hat, und sicherheitshalber einmal pro Sekunde (z. B. nachgeladene Küstenlinien).
    const now = performance.now();
    const sig = `${tPlay}|${step}|${rebuilds}|${dist}|${yawOff}|${pitchOff}|${follow}|${showStart}|${cam.aspect}|`
      + `${R.domElement.width}x${R.domElement.height}|${JSON.stringify(st)}`;
    if (!playing && !flight && sig === lastSig && R.info.render.frame === lastFrameNo && now - lastDrawAt < 1000) return;
    advectGlobal(dtModel, tPlay);
    // weich zwischen zwei Rechenschritten
    const frac = K.clamp((stormTime(tPlay) - (tSim - DT)) / DT, 0, 1);
    draw(step > 0 ? frac : 1);
    lastSig = sig;
    lastFrameNo = R.info.render.frame;
    lastDrawAt = now;
  }
  let lastSig = "";
  let lastFrameNo = -1;
  let lastDrawAt = 0;

  function reset() {
    Object.assign(st, defaults());
    showStart = false;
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
