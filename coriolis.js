(() => {
  "use strict";

  // Coriolis aus Sicht eines Flugzeugs (Bahn und Zahlen wie bei einem Artilleriegeschoss)
  // Zwei Ansichten: Verfolgerkamera von hinten oder Blick aus dem Flugzeug.
  // Das Flugzeug fliegt raumfest geradeaus (Vakuum), die Erde dreht sich darunter um die Senkrechte
  // mit der Winkelgeschwindigkeit Ω·sin(φ). Gezeigt wird nur diese Komponente der Erddrehung.
  // Die Zahlen in der Live-Anzeige sind echt; im Bild sind Erddrehung (×k) und Höhe überhöht.
  // Ursprünglich eine eigenständige Seite (three.js r128 vom CDN), hier auf das lokale three.js r164 umgestellt.

  const THREE = window.THREE;
  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="coriolis"]');
  const $ = id => root.querySelector(`#${id}`);
  const saved = K.store("linlab-coriolis-v2");

  // ---------- Physik und Konstanten ----------
  const OM = 7.2921e-5;        // Erddrehung in rad/s
  const RE = 6371000;          // Erdradius in m
  const G = 9.81;
  const N = 240;               // Stützpunkte der Flugbahn
  const PLAY_SECONDS = 12;     // jeder Flug dauert im Bild 12 s
  // Artillerie: 30 km in 70 s. Bei anderer Flugweite bleibt der Abschusswinkel gleich, also T ∝ √D.
  const BASE = { D: 30000, T: 70 };
  // Echte Erddrehung 1/240 °/s, im Bild mit einem Faktor beschleunigt. Feste Stufen, damit runde Zahlen erscheinen.
  // ×3600 heisst: eine Sekunde im Bild ist eine Stunde, ein Tag dauert 24 s.
  const SCALE_GLOBE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 3600, 5000, 10000];
  const SCALE_EXAMPLE = [1, 2, 3, 5, 10, 20, 30, 50, 100];
  const SPEED_SPACE = [1, 2, 5, 10, 20, 50, 100, 200];   // Weltraum-Seite: Zeitraffer (×1 = Echtzeit)
  const nearest = (list, x) => list.reduce((a, b) => (Math.abs(Math.log(b / x)) < Math.abs(Math.log(a / x)) ? b : a));
  const COL = { sky: 0x0b1626, ground: 0x13211a, gmin: 0x22362a, gmaj: 0x3b5c46, amber: 0xef9f27, teal: 0x5dcaa5, coral: 0xf0997b, dist: 0xc3a6ff };
  const DIST_CSS = "#c3a6ff";
  const RING = [1.6, 2.3];       // Ziel (grün, liegt oben)
  const RING_LAND = [1.9, 2.6];  // Aufschlagpunkt (orange): etwas grösser, damit er unter dem Ziel als Rand sichtbar bleibt
  const AZN = { 0: "Nord", 45: "Nordost", 90: "Ost", 135: "Südost", 180: "Süd", 225: "Südwest", 270: "West", 315: "Nordwest" };
  const CHASE_YAW = (-25 * Math.PI) / 180;   // 3rd POV beim Start: Blick 25° links der Flugrichtung (bei Nord 335°)
  const VIEW_SECONDS = 0.9;                   // Dauer des weichen Wechsels zwischen 1st und 3rd POV
  const PMIN = (-55 * Math.PI) / 180;
  const PMAX = (85 * Math.PI) / 180;
  const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

  const nf = (x, d) => x.toFixed(d);
  const fmtLen = m => {
    const a = Math.abs(m);
    if (a < 1) return `${nf(a * 100, 1)} cm`;
    if (a < 10) return `${nf(a, 2)} m`;
    if (a < 1000) return `${Math.round(a)} m`;
    return `${nf(a / 1000, 2)} km`;
  };
  // Winkel in Grad, mit genug Stellen auch für kleine echte Drehungen
  const fmtDeg = r => {
    const d = (Math.abs(r) * 180) / Math.PI;
    return `${nf(d, d >= 1 ? 2 : d >= 0.1 ? 3 : 4)}°`;
  };
  const fmtK = k => Math.round(k).toLocaleString("de-CH");

  // ---------- Zustand ----------
  // Beim Öffnen sind nur Sternenhimmel und Flugzeugkompass an; die Anzeigen werden darum nicht gespeichert.
  // «Auf der Erde» startet immer mit 200 km, 8° Breite, Richtung Norden (wird nicht gespeichert).
  // «Weltraum: Flug» zeigt beim Öffnen nur Live-Anzeigen, Drehvektor Ω und Geschwindigkeit v.
  const defaults = () => ({
    page: "globe", dist: 200, scale: 100, lat: 8, az: 0, view: "chase",
    vis: { hud: false, earthCompass: false, compass: true, stars: true, target: false,
      omega: true, vel: true, acc: false, shud: true, sspeed: false, scarry: false, sground: false },   // ab omega: Seite «Weltraum: Flug»
    // Weltraum-Seite: eigene Breite, Flugrichtung und Flugweite (km), Zeitraffer. Wird nicht gespeichert:
    // Beim Laden der Seite startet sie immer am Äquator, Richtung Norden, 5200 km, in Echtzeit.
    space: { dist: 5200, lat: 0, az: 0, speed: 1 },
    globe: { scale: 3600, axis: true, basis: true, grid: true }
  });
  const state = defaults();
  (() => {
    const s = saved.load();
    if (!s) return;
    state.scale = nearest(SCALE_EXAMPLE, K.num(s.scale, 1, 100, state.scale));
    state.page = K.oneOf(s.page, ["globe", "space", "example", "hurricane"], state.page);
    if (s.globe) {
      state.globe.scale = nearest(SCALE_GLOBE, K.num(s.globe.scale, 1, 10000, state.globe.scale));
      ["axis", "basis", "grid"].forEach(key => { state.globe[key] = K.bool(s.globe[key], state.globe[key]); });
    }
  })();
  const persist = () => {
    const { vis, view, space, dist, lat, az, ...rest } = state;   // Anzeigen, Perspektive, Flug und Weltraum-Seite starten immer gleich
    saved.save(rest);
  };

  // Weitere Seiten in eigenen Dateien (z. B. hurricane.js) melden sich über LinlabCoriolis.register an
  const hooks = {};
  const hurricane = () => (state.page === "hurricane" ? hooks.hurricane : null);
  let tau = 0;
  let playing = true;
  let last = 0;
  let p;
  let trail;
  let gtrack;
  let fullPath;
  let tgt;
  let earthCompass;
  let launchPad;
  let landRing;
  let targetRing;
  let targetPost;
  let targetLine;
  let dropLine;
  let dropG;
  let yaw = CHASE_YAW;
  let pitch = 0.2;
  let dist = 16;
  let lookYaw = 0;
  let lookPitch = 0;
  let fov = 60;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let rebuildPending = false;
  // Wechsel 1st/3rd POV: Die Kamera gleitet von der alten Lage (viewFrom) zur neuen
  let viewBlend = 1;
  const viewFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 55 };
  const smooth = x => x * x * (3 - 2 * x);
  const cockpitShown = () => state.view === "cockpit" && viewBlend >= 0.7;   // Bahn, Flugzeug usw. erst kurz vor dem Ankommen ausblenden
  const cockpitMix = () => (state.view === "cockpit" ? smooth(viewBlend) : 1 - smooth(viewBlend));

  // ---------- Szene ----------
  const W = $("cor-wrap");
  const R = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  R.setPixelRatio(dpr);
  R.setClearColor(COL.sky, 1);
  R.domElement.className = "cor-gl";
  W.insertBefore(R.domElement, W.firstChild);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(COL.sky, 500, 2500);
  const cam = new THREE.PerspectiveCamera(55, 1, 0.05, 1e7);
  const earth = new THREE.Group();
  const inert = new THREE.Group();
  scene.add(earth, inert);
  const gS = new THREE.Group();
  const gD = new THREE.Group();
  const iS = new THREE.Group();
  const iD = new THREE.Group();
  earth.add(gS, gD);
  inert.add(iS, iD);
  const Y = new THREE.Vector3(0, 1, 0);

  function params() {
    const D = state.dist * 1000;
    const T = BASE.T * Math.sqrt(D / BASE.D);
    const lat = (state.lat * Math.PI) / 180;
    const A = (state.az * Math.PI) / 180;
    const k = state.scale;
    const vh = D / T;
    const vz = (G * T) / 2;
    const apex = (G * T * T) / 8;
    const u = D / 100;            // Massstab: Meter pro Szeneneinheit
    return { D, T, A, k, vh, vz, apex, u, hs: Math.max(1, (0.15 * D) / apex), Ru: RE / u, sl: Math.sin(lat) };
  }
  // Punkt auf der gekrümmten Erde: Richtung az (im Uhrzeigersinn ab Nord), Bodenabstand g, Höhe h
  function surf(az, g, h) {
    const b = g / RE;
    const hor = (RE + h) * Math.sin(b);
    return new THREE.Vector3((hor * Math.sin(az)) / p.u, (h * Math.cos(b) - 2 * RE * Math.sin(b / 2) ** 2) / p.u, (-hor * Math.cos(az)) / p.u);
  }
  const pl = (x, z, h) => surf(Math.atan2(x, -z), Math.hypot(x, z) * p.u, h);
  const hgt = t => Math.max(0, p.vz * t - (G * t * t) / 2);
  const pos = t => surf(p.A, p.vh * t, p.hs * hgt(t));
  const theta = (t, k) => k * OM * p.sl * t;
  const normalAt = (az, g) => surf(az, g, p.u).sub(surf(az, g, 0)).normalize();
  const geo = pts => new THREE.BufferGeometry().setFromPoints(pts);
  const geoPts = geo;

  function clean(g) {
    g.traverse(o => {
      if (o.geometry && !o.isSprite) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    g.clear();
  }
  // Beschriftung als Sprite; die Breite passt sich dem Text an, damit nichts abgeschnitten wird (z. B. «23.4°»)
  function txt(s, css, size) {
    const c = document.createElement("canvas");
    const font = `600 60px ${FONT}`;
    let x = c.getContext("2d");
    x.font = font;
    const w = Math.max(128, Math.ceil(x.measureText(s).width) + 28);
    c.width = w;
    c.height = 128;
    x = c.getContext("2d");
    x.fillStyle = css;
    x.font = font;
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillText(s, w / 2, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;   // seit three.js r152 nötig, sonst wirkt die Schrift blass
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, depthWrite: false }));
    sp.scale.set((size * w) / 128, size, 1);
    return sp;
  }
  function grid(step, Rc, col) {
    const v = [];
    const n0 = Math.floor(Rc / step);
    for (let i = -n0; i <= n0; i += 1) {
      const c = i * step;
      const L = Math.sqrt(Math.max(0, Rc * Rc - c * c));
      const n = Math.max(2, Math.ceil((4 * L) / step));
      for (let o = 0; o < 2; o += 1) {
        let pr = null;
        for (let j = 0; j <= n; j += 1) {
          const w = -L + (2 * L * j) / n;
          const q = o ? pl(c, w, 0.04 * p.u) : pl(w, c, 0.04 * p.u);
          if (pr) v.push(pr.x, pr.y, pr.z, q.x, q.y, q.z);
          pr = q;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: col }));
  }
  // Kompassring mit Strichen alle 5°; erdfest am Boden oder raumfest darüber
  function ticks(Rr, col, css, isEarth) {
    const grp = new THREE.Group();
    const v = [];
    const H = Rr * 0.05;
    const Hs = Rr * 0.035;
    const g = Rr * p.u;
    const LB = ["N", "30", "60", "O", "120", "150", "S", "210", "240", "W", "300", "330"];
    for (let d = 0; d < 360; d += 5) {
      const a = (d * Math.PI) / 180;
      const maj = d % 30 === 0;
      const B = surf(a, g, 0);
      const n = normalAt(a, g);
      const tv = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const w = (Rr * (maj ? 0.0075 : 0.0035)) / 2;
      const y0 = isEarth ? (maj ? 0 : 0.45 * H) : H;
      const y1 = isEarth ? H : (maj ? 2 * H : 1.55 * H);
      for (const [s, y] of [[-w, y0], [w, y0], [w, y1], [-w, y0], [w, y1], [-w, y1]]) {
        const q = B.clone().addScaledVector(tv, s).addScaledVector(n, y);
        v.push(q.x, q.y, q.z);
      }
      if (maj) {
        const sp = txt(LB[d / 30], css, Hs);
        sp.position.copy(isEarth
          ? B.clone().addScaledVector(n, Hs * 0.5).addScaledVector(tv, Hs * 0.62 + w)
          : B.clone().addScaledVector(n, 2 * H + Hs * 0.62));
        grp.add(sp);
      }
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    grp.add(new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, fog: false })));
    return grp;
  }
  function ringAt(az, g, col, lift, radii) {
    const P = surf(az, g, lift * p.u);
    const m = new THREE.Mesh(new THREE.RingGeometry(radii[0], radii[1], 48), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    m.position.copy(P);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normalAt(az, g));
    return m;
  }

  // Sternenhimmel: im Beispiel nur über dem Horizont, beim Globus rundum
  function makeStars(count, fullSphere) {
    const v = [];
    const c = [];
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const col = new THREE.Color();
    for (let i = 0; i < count; i += 1) {
      const z = fullSphere ? rnd() * 2 - 1 : rnd() * 1.1 - 0.1;
      const ph = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      v.push(r * Math.cos(ph) * 1e5, z * 1e5, r * Math.sin(ph) * 1e5);
      const b = 0.3 + 0.7 * rnd() ** 2;
      col.setRGB(b, b, Math.min(1, b * 1.08), THREE.SRGBColorSpace);
      c.push(col.r, col.g, col.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false }));
  }
  const stars = makeStars(1400, false);
  scene.add(stars);

  // ---------- Seite «Globales Koordinatensystem»: Erde mit geneigter Achse und erdfester Basis ----------
  const TILT = (23.44 * Math.PI) / 180;
  const gScene = new THREE.Scene();
  const gCam = new THREE.PerspectiveCamera(40, 1, 0.01, 1e6);
  const gStars = makeStars(2600, true);
  gScene.add(gStars);
  // Licht aus der Richtung der Sonne: Tag- und Nachtseite
  const ambient = new THREE.AmbientLight(0xffffff, 0.32);
  const sunLight = new THREE.DirectionalLight(0xffffff, 2.8);
  gScene.add(ambient, sunLight);

  // Sonne und Erdstellung für den jetzigen Moment (vereinfachte Formeln, auf Bruchteile eines Grads genau).
  // Szene: y zeigt zum Nordpol der Ekliptik, die Erdachse ist Richtung +x geneigt.
  // Damit liegt die Sonne zur Sommersonnenwende (ekliptikale Länge 90°) bei +x, der Frühlingspunkt (0°) bei +z.
  function skyNow() {
    const d = Date.now() / 86400000 + 2440587.5 - 2451545.0;          // Tage seit J2000.0
    const deg = Math.PI / 180;
    const g = (357.528 + 0.9856003 * d) * deg;                       // mittlere Anomalie der Sonne
    const lambda = (280.460 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * deg;
    const gmst = (((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360 * deg;   // Sternzeit Greenwich
    return {
      sunDir: new THREE.Vector3(Math.sin(lambda), 0, Math.cos(lambda)),
      // Nullmeridian steht um die Sternzeit östlich vom Frühlingspunkt
      spin: (((gmst - Math.PI / 2) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
      lambda
    };
  }
  const AU = 23455;                // Abstand zur Sonne in Erdradien
  const SUN_R = 109;               // Sonnenradius in Erdradien: von der Erde aus 0.53° gross
  const sunGroup = new THREE.Group();
  sunGroup.add(new THREE.Mesh(new THREE.SphereGeometry(SUN_R, 32, 16), new THREE.MeshBasicMaterial({ color: 0xfff4c8 })));
  // leichter Schein, damit man das kleine Scheibchen am Beamer findet
  const glow = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d");
    const grad = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,236,170,0.85)");
    grad.addColorStop(0.18, "rgba(255,214,120,0.45)");
    grad.addColorStop(1, "rgba(255,200,90,0)");
    x.fillStyle = grad;
    x.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(SUN_R * 9, SUN_R * 9, 1);
    return sp;
  })();
  sunGroup.add(glow);
  gScene.add(sunGroup);
  let sky = skyNow();
  function placeSun() {
    sunGroup.position.copy(sky.sunDir).multiplyScalar(AU);
    sunLight.position.copy(sky.sunDir).multiplyScalar(10);
  }
  placeSun();
  // Kamera beim Start: Erde etwa zu drei Vierteln beleuchtet, Neigungswinkel möglichst von vorne sichtbar
  function startYaw() {
    const a = sky.lambda + 0.95;
    const b = sky.lambda - 0.95;
    return Math.abs(Math.cos(a)) >= Math.abs(Math.cos(b)) ? a : b;
  }
  const tiltGroup = new THREE.Group();     // raumfest: trägt die geneigte Achse
  tiltGroup.rotation.z = -TILT;
  gScene.add(tiltGroup);
  const spin = new THREE.Group();          // erdfest: dreht um die Achse (lokale y-Achse)
  tiltGroup.add(spin);
  spin.add(new THREE.Mesh(
    new THREE.SphereGeometry(1, 72, 48),
    new THREE.MeshLambertMaterial({ color: 0x2e6f86, transparent: true, opacity: 0.78, depthWrite: false })
  ));
  // Gradnetz alle 30°, Äquator und Nullmeridian kräftiger
  const globeGrid = new THREE.Group();
  spin.add(globeGrid);
  const ringPoints = (latDeg, lonDeg, along) => {
    const pts = [];
    for (let i = 0; i <= 128; i += 1) {
      const a = (i / 128) * Math.PI * 2;
      const lat = along === "lat" ? (latDeg * Math.PI) / 180 : a;
      const lon = along === "lat" ? a : (lonDeg * Math.PI) / 180;
      pts.push(new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)).multiplyScalar(1.003));
    }
    return pts;
  };
  for (let lat = -60; lat <= 60; lat += 30) {
    const strong = lat === 0;
    globeGrid.add(new THREE.Line(geoPts(ringPoints(lat, 0, "lat")), new THREE.LineBasicMaterial({ color: strong ? 0xd7eef3 : 0x9cc7d3, transparent: true, opacity: strong ? 0.95 : 0.45 })));
  }
  for (let lon = 0; lon < 180; lon += 30) {
    const strong = lon === 0;
    globeGrid.add(new THREE.Line(geoPts(ringPoints(0, lon, "lon")), new THREE.LineBasicMaterial({ color: strong ? 0xf0997b : 0x9cc7d3, transparent: true, opacity: strong ? 0.95 : 0.45 })));
  }
  // Erdfeste Basis im Mittelpunkt: e₁ zum Nullmeridian am Äquator, e₂ 90° Ost, e₃ entlang der Erdachse (Nordpol)
  function arrow3(dir, length, color, radius) {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length * 0.86, 16), new THREE.MeshBasicMaterial({ color }));
    shaft.position.y = length * 0.43;
    const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.6, length * 0.14, 20), new THREE.MeshBasicMaterial({ color }));
    head.position.y = length * 0.93;
    g.add(shaft, head);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return g;
  }
  const globeBasis = new THREE.Group();
  spin.add(globeBasis);
  [[new THREE.Vector3(1, 0, 0), "e₁"], [new THREE.Vector3(0, 0, -1), "e₂"], [new THREE.Vector3(0, 1, 0), "e₃"]].forEach(([d, name]) => {
    globeBasis.add(arrow3(d, 1.55, COL.teal, 0.022));
    const label = txt(name, "#5DCAA5", 0.28);
    label.position.copy(d).multiplyScalar(1.72);
    globeBasis.add(label);
  });
  // Raumfeste Erdachse (geneigt) und senkrechte Bezugslinie mit dem Neigungswinkel
  const globeAxis = new THREE.Group();
  globeAxis.add(arrow3(new THREE.Vector3(0, 1, 0), 1.95, COL.amber, 0.008));
  globeAxis.add(arrow3(new THREE.Vector3(0, -1, 0), 1.6, COL.amber, 0.008));
  tiltGroup.add(globeAxis);
  const tiltRef = new THREE.Group();
  const refLine = new THREE.Line(geoPts([new THREE.Vector3(0, 1.02, 0), new THREE.Vector3(0, 1.95, 0)]), new THREE.LineDashedMaterial({ color: COL.amber, dashSize: 0.06, gapSize: 0.05, transparent: true, opacity: 0.8 }));
  refLine.computeLineDistances();
  tiltRef.add(refLine);
  const arcPts = [];
  for (let i = 0; i <= 24; i += 1) {
    const a = (TILT * i) / 24;
    arcPts.push(new THREE.Vector3(Math.sin(a), Math.cos(a), 0).multiplyScalar(1.6));
  }
  tiltRef.add(new THREE.Line(geoPts(arcPts), new THREE.LineBasicMaterial({ color: COL.amber })));
  const tiltLabel = txt("23.4°", "#EF9F27", 0.3);
  tiltLabel.position.set(Math.sin(TILT / 2) * 1.85, Math.cos(TILT / 2) * 1.85, 0);
  tiltRef.add(tiltLabel);
  gScene.add(tiltRef);
  let spinAngle = sky.spin;
  let gPlaying = true;
  let gYaw = startYaw();
  let gPitch = 0.28;
  let gDist = 6.2;

  // ---------- Seite «Weltraum: Flug»: Erde von aussen, echte Distanzen ----------
  // Geplant: Grosskreis vom Abschussort in Flugrichtung bis zum Ziel.
  // Tatsächlich: gleiche Geschwindigkeit, aber die Flugrichtung dreht laufend um 2Ω·sin φ (waagrechter Anteil der
  // Corioliskraft), φ = Breite unter dem Flugzeug. Nordhalbkugel nach rechts, Südhalbkugel nach links.
  // Für kurze Distanzen ist das genau das Modell der Seite «Auf der Erde».
  const DEG = Math.PI / 180;
  const HOME_LON = 8 * DEG;                 // Abschussort in der Schweiz; der Breitengrad kommt vom Regler
  const SN = 600;                           // Schritte der Bahn
  const sScene = new THREE.Scene();
  const sCam = new THREE.PerspectiveCamera(40, 1, 0.01, 1e6);
  const sStars = makeStars(2600, true);
  sScene.add(sStars);
  sScene.add(new THREE.AmbientLight(0xffffff, 0.9));
  const headLight = new THREE.DirectionalLight(0xffffff, 1.3);   // Licht von der Kamera her: Erde gleichmässig hell
  sScene.add(headLight);
  const sSpin = new THREE.Group();          // erdfest, dreht um die senkrechte Erdachse
  sScene.add(sSpin);
  sSpin.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshLambertMaterial({ color: 0x1f5672 })));
  const onSphere = (la, lo, r = 1) => new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)).multiplyScalar(r);
  const segments = (v, color, opacity) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
  };
  (() => {
    // Gradnetz alle 15°
    const v = [];
    const push = (a, b) => v.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let la = -75; la <= 75; la += 15) {
      for (let i = 0; i < 144; i += 1) push(onSphere(la * DEG, (i / 144) * 2 * Math.PI, 1.002), onSphere(la * DEG, ((i + 1) / 144) * 2 * Math.PI, 1.002));
    }
    for (let lo = 0; lo < 360; lo += 15) {
      for (let i = 0; i < 72; i += 1) push(onSphere(-Math.PI / 2 + (i / 72) * Math.PI, lo * DEG, 1.002), onSphere(-Math.PI / 2 + ((i + 1) / 72) * Math.PI, lo * DEG, 1.002));
    }
    sSpin.add(segments(v, 0x7fb0c4, 0.3));
    // Küstenlinien (Natural Earth, siehe vendor/coastline)
    const c = [];
    (window.LinlabCoastline || []).forEach(line => {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const a = onSphere(line[i + 1] * DEG, line[i] * DEG, 1.003);
        const b = onSphere(line[i + 3] * DEG, line[i + 2] * DEG, 1.003);
        c.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    });
    sSpin.add(segments(c, 0xeef6f8, 0.95));
  })();
  // Drehvektor entlang der Erdachse (Drehsinn nach der Rechte-Hand-Regel)
  const omegaGroup = new THREE.Group();
  sScene.add(omegaGroup);
  const omegaArrow = arrow3(new THREE.Vector3(0, 1, 0), 0.6, COL.amber, 0.005);
  omegaArrow.position.set(0, 1, 0);
  omegaGroup.add(omegaArrow);
  // Pfeil mit veränderlicher Länge (Schaft gestreckt, Spitze fest)
  const tmpDir = new THREE.Vector3();
  function makeArrow(color, radius, headR, headL) {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 10), mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(headR, 1, 16), mat);
    g.add(shaft, head);
    g.userData.set = (origin, vec) => {
      const L = vec.length();
      if (L < 1e-6) return;
      const hl = Math.min(L * 0.4, headL);
      shaft.scale.set(1, L - hl, 1);
      shaft.position.set(0, (L - hl) / 2, 0);
      head.scale.set(1, hl, 1);
      head.position.set(0, L - hl / 2, 0);
      g.position.copy(origin);
      g.quaternion.setFromUnitVectors(Y, tmpDir.copy(vec).normalize());
    };
    return g;
  }
  const flatMark = (geo, color, at, normal) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.copy(at);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    return m;
  };
  // Tempo der Breitenkreise: Ein Punkt auf der Breite φ bewegt sich mit v = Ω·R·cos φ ostwärts.
  // Auf jedem gezeichneten Breitenkreis ein Pfeil (Länge ∝ v) mit dem Wert in km/h. Pfeile und Werte stehen immer
  // auf der Seite der Erde, die man gerade sieht (etwas rechts der Bildmitte), und werden jedes Bild neu gesetzt.
  const SPEED_LATS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
  const speedGroup = new THREE.Group();
  sSpin.add(speedGroup);
  const speedMarks = SPEED_LATS.map(la => {
    const kmh = OM * RE * Math.cos(la * DEG) * 3.6;
    const arrow = makeArrow(COL.amber, 0.0035, 0.012, 0.036);
    const label = txt(`${Math.round(kmh).toLocaleString("de-CH")} km/h`, "#EF9F27", 0.1);
    speedGroup.add(arrow, label);
    return { la: la * DEG, arrow, label };
  });
  const SPEED_LEN = 0.26;                    // Pfeillänge am Äquator (Erdradius = 1)
  const camLocal = new THREE.Vector3();
  function placeSpeeds() {
    speedGroup.visible = state.vis.sspeed;
    if (!speedGroup.visible) return;
    sSpin.updateMatrixWorld();
    camLocal.copy(sCam.position);
    sSpin.worldToLocal(camLocal).normalize();
    const lo = Math.atan2(-camLocal.z, camLocal.x) + 32 * DEG;   // Länge des Pfeilanfangs: rechts der Bildmitte
    speedMarks.forEach(({ la, arrow, label }) => {
      const start = onSphere(la, lo, 1.01);
      const east = new THREE.Vector3(-Math.sin(lo), 0, -Math.cos(lo));
      const vec = east.clone().multiplyScalar(SPEED_LEN * Math.cos(la));
      // nur auf der sichtbaren Seite
      const shown = start.dot(camLocal) > 0.25;
      arrow.visible = label.visible = shown;
      if (!shown) return;
      arrow.userData.set(start, vec);
      // Wert direkt hinter der Pfeilspitze (Mitte des Schilds um die halbe Breite weiter)
      label.position.copy(start).add(vec).addScaledVector(east, label.scale.x / 2 + 0.015).addScaledVector(start, 0.01);
    });
  }
  // Mitgenommenes Tempo: Das Flugzeug behält das Osttempo seines Startorts (kräftiger Pfeil), der Boden darunter
  // dreht je nach Breite schneller oder langsamer (lokales Tempo, dünner Pfeil darüber). Der Längenunterschied ist
  // die Drift. Gleicher Massstab wie die Pfeile der Breitenkreise; beide Pfeile einzeln schaltbar.
  function liveLabel(css, size) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, depthWrite: false }));
    let shown = "";
    sp.userData.set = text => {
      if (text === shown) return;
      shown = text;
      const x = c.getContext("2d");
      x.clearRect(0, 0, c.width, c.height);
      x.font = `600 60px ${FONT}`;
      const w = Math.min(c.width, Math.ceil(x.measureText(text).width) + 28);
      x.fillStyle = css;
      x.textAlign = "center";
      x.textBaseline = "middle";
      x.fillText(text, w / 2, 66);
      tex.repeat.set(w / c.width, 1);
      tex.needsUpdate = true;
      sp.scale.set((size * w) / 128, size, 1);
    };
    return sp;
  }
  const carryGroup = new THREE.Group();
  sSpin.add(carryGroup);
  const carryArrow = makeArrow(COL.amber, 0.0055, 0.016, 0.045);
  const groundArrow = makeArrow(0xfff1d6, 0.0022, 0.009, 0.03);
  const carryLabel = liveLabel("#EF9F27", 0.1);
  const groundLabel = liveLabel("#FFF1D6", 0.085);
  carryGroup.add(carryArrow, groundArrow, carryLabel, groundLabel);
  const kmhAt = cosLat => `${Math.round(OM * RE * cosLat * 3.6).toLocaleString("de-CH")} km/h`;
  function placeCarry(pAt, at, flying) {
    carryGroup.visible = (state.vis.scarry || state.vis.sground) && flying;
    if (!carryGroup.visible) return;
    const east = new THREE.Vector3().crossVectors(Y, at);
    if (east.lengthSq() < 1e-9) { carryGroup.visible = false; return; }
    east.normalize();
    const north = new THREE.Vector3().crossVectors(at, east);
    const cos0 = Math.cos(state.space.lat * DEG);          // Startbreite: dieses Tempo nimmt das Flugzeug mit
    const cosNow = Math.sqrt(Math.max(0, 1 - at.y * at.y)); // Breite unter dem Punkt
    const vCarry = east.clone().multiplyScalar(SPEED_LEN * cos0);
    const vGround = east.clone().multiplyScalar(SPEED_LEN * cosNow);
    carryArrow.visible = state.vis.scarry && cos0 > 1e-3;
    groundArrow.visible = state.vis.sground && cosNow > 1e-3;
    carryLabel.visible = state.vis.scarry;
    groundLabel.visible = state.vis.sground;
    // direkt am Punkt; liegen sie auf dem Corioliskraft-Pfeil (der zeigt oft auch nach Osten), wird das in Kauf genommen
    const base = pAt;
    if (carryArrow.visible) carryArrow.userData.set(base, vCarry);
    if (groundArrow.visible) groundArrow.userData.set(base.clone().addScaledVector(at, 0.004), vGround);
    carryLabel.userData.set(kmhAt(cos0));
    groundLabel.userData.set(kmhAt(cosNow));
    // Werte hinter den Pfeilspitzen: mitgenommen auf Höhe des Pfeils, Boden darunter, damit sie sich nicht überdecken
    carryLabel.position.copy(base).add(vCarry).addScaledVector(east, carryLabel.scale.x / 2 + 0.015).addScaledVector(north, 0.012);
    groundLabel.position.copy(base).add(vGround).addScaledVector(east, groundLabel.scale.x / 2 + 0.015).addScaledVector(north, -0.05);
  }
  const sDyn = new THREE.Group();           // erdfest: Bahnen und Marken (neu bei jeder Einstellung)
  sSpin.add(sDyn);
  const projBall = new THREE.Mesh(new THREE.SphereGeometry(0.016, 20, 12), new THREE.MeshBasicMaterial({ color: COL.coral }));
  const vArrow = makeArrow(COL.coral, 0.0035, 0.012, 0.04);
  const fArrow = makeArrow(COL.dist, 0.0035, 0.012, 0.04);
  const vLabel = txt("v", "#F0997B", 0.15);
  const fLabel = txt("F", "#C3A6FF", 0.15);
  sSpin.add(projBall, vArrow, fArrow, vLabel, fLabel);
  // Aufschlag: Der Punkt «ploppt» am Ende in einen orangen Ring, so gross wie der grüne Zielring
  const POP_MS = 450;
  const sLandRing = flatMark(new THREE.RingGeometry(0.014, 0.022, 32), COL.coral, new THREE.Vector3(), Y);
  sLandRing.material.transparent = true;
  sLandRing.visible = false;
  sSpin.add(sLandRing);
  let landedAt = null;                      // Zeitpunkt des Aufschlags (für die Animation), null = noch unterwegs
  let sp = null;                            // Abschussort P mit Nord N und Ost E (erdfest)
  let sim = null;                           // berechnete Bahn
  let trackDashes = [];
  // Punkt im Winkelabstand sigma vom Abschussort in Richtung alpha (ab Nord im Uhrzeigersinn)
  function geoPoint(sigma, alpha, r = 1) {
    const d = sp.N.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(sp.E, Math.sin(alpha));
    return sp.P.clone().multiplyScalar(Math.cos(sigma)).addScaledVector(d, Math.sin(sigma)).multiplyScalar(r);
  }
  function dashedTube(points, color, radius, period, on) {
    const list = [];
    for (let i = 0; i + on < points.length; i += period) {
      const curve = new THREE.CatmullRomCurve3(points.slice(i, i + on + 1));
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(4, on), radius, 6), new THREE.MeshBasicMaterial({ color }));
      m.userData.end = i + on;
      list.push(m);
    }
    return list;
  }
  function rebuildSpace() {
    clean(sDyn);
    const la = state.space.lat * DEG;
    const lo = HOME_LON;
    sp = {
      P: onSphere(la, lo),
      N: new THREE.Vector3(-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)),
      E: new THREE.Vector3(-Math.sin(lo), 0, -Math.cos(lo))
    };
    const D = state.space.dist * 1000;
    const T = BASE.T * Math.sqrt(D / BASE.D);    // gleicher Abschusswinkel wie im Beispiel: T ∝ √D
    const A = (state.space.az * Math.PI) / 180;
    const k = 1;                                 // echte Erddrehung; schneller wird es nur mit dem Zeitraffer
    const sigma = D / RE;
    const ds = sigma / SN;
    const dt = T / SN;
    // Bahn Schritt für Schritt: ein Stück entlang des Grosskreises, dann die Richtung um 2kΩ·sin φ·dt drehen
    let q = sp.P.clone();
    let d = sp.N.clone().multiplyScalar(Math.cos(A)).addScaledVector(sp.E, Math.sin(A));
    const pos = [q.clone()];
    const dir = [d.clone()];
    const side = new THREE.Vector3();
    for (let i = 1; i <= SN; i += 1) {
      const nq = q.clone().multiplyScalar(Math.cos(ds)).addScaledVector(d, Math.sin(ds)).normalize();
      const nd = d.clone().multiplyScalar(Math.cos(ds)).addScaledVector(q, -Math.sin(ds));
      const turn = -2 * k * OM * ((q.y + nq.y) / 2) * dt;    // negativ = im Uhrzeigersinn = nach rechts
      side.crossVectors(nq, nd);
      d = nd.multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn)).normalize();
      q = nq;
      pos.push(q.clone());
      dir.push(d.clone());
    }
    const planned = [];
    for (let i = 0; i <= SN; i += 1) planned.push(geoPoint((sigma * i) / SN, A));
    sim = { D, T, A, k, sigma, pos, dir, planned };
    // beide Bahnen gestrichelt, Striche rund 190 km lang
    const period = Math.max(2, Math.round(0.03 / ds));
    const on = Math.max(1, Math.round(period / 2));
    trackDashes = dashedTube(pos.map(v => v.clone().multiplyScalar(1.004)), COL.coral, 0.0034, period, on);
    trackDashes.forEach(m => sDyn.add(m));
    dashedTube(planned.map(v => v.clone().multiplyScalar(1.0035)), COL.teal, 0.003, period, on).forEach(m => sDyn.add(m));
    const goal = planned[SN].clone().multiplyScalar(1.004);
    sDyn.add(flatMark(new THREE.RingGeometry(0.014, 0.022, 32), COL.teal, goal, goal.clone().normalize()));
    sDyn.add(flatMark(new THREE.CircleGeometry(0.014, 24), 0xd3d1c7, sp.P.clone().multiplyScalar(1.004), sp.P));
    // Aufschlagring: knapp über dem Zielring, damit er ihn verdeckt, wenn beide am selben Ort liegen
    const land = pos[SN].clone().normalize();
    sLandRing.position.copy(land).multiplyScalar(1.0045);
    sLandRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), land);
  }
  let sYawOff = 0;
  let sPitchOff = 0;
  let sDist = 4.4;

  // Flugzeug (fliegt die gleiche ballistische Bahn wie früher das Geschoss), etwa im Stil eines Kurzstrecken-Jets.
  // Modell: +y = Flugrichtung, +z = oben (Seitenleitwerk), +x = rechter Flügel; 1.8 Einheiten lang (Nase bei +0.88).
  // Heckbild: liegt eine Datei heck.png (oder .jpg/.jpeg/.webp) neben index.html, füllt sie das Seitenleitwerk
  // auf beiden Seiten (zentriert, unverzerrt, an den Rändern beschnitten). Nur über einen Server (lokal oder
  // GitHub Pages); per Doppelklick sperrt der Browser Bilder für 3D, dann bleibt das Leitwerk weiss.
  const projM = new THREE.Group();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x58626c, 1.5));
  const planeSun = new THREE.DirectionalLight(0xffffff, 1.6);
  planeSun.position.set(0.5, 1, 0.35);
  scene.add(planeSun);
  const phong = opts => new THREE.MeshPhongMaterial({ shininess: 45, specular: 0x2a2a2a, side: THREE.DoubleSide, ...opts });
  const PC = { white: 0xf6f8f9, wing: 0xcdd3d8, metal: 0xa9b1b8, dark: 0x262c33, fairing: 0xdfe3e6 };

  // Rotationskörper entlang y: stations = [{ y, r, c }] (c = Höhe der Mittelachse), uv = (Länge, Winkel)
  function revolve(stations, K, mat, at = [0, 0, 0]) {
    const pos = [];
    const uv = [];
    const idx = [];
    const y0 = stations[0].y;
    const y1 = stations[stations.length - 1].y;
    stations.forEach(st => {
      for (let k = 0; k <= K; k += 1) {
        const phi = (k / K) * Math.PI * 2;   // 0 = oben, π/2 = rechts
        pos.push(at[0] + st.r * Math.sin(phi), at[1] + st.y, at[2] + (st.c || 0) + st.r * Math.cos(phi));
        uv.push((st.y - y0) / ((y1 - y0) || 1), k / K);
      }
    });
    for (let j = 0; j < stations.length - 1; j += 1) {
      for (let k = 0; k < K; k += 1) {
        const a = j * (K + 1) + k;
        const b = a + K + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }

  // Tragfläche mit symmetrischem NACA-Profil: sections = [{ le: [x, y, z], c, t, ax }]
  // le = Vorderkante, c = Profiltiefe (nach hinten, −y), t = relative Dicke, ax = Richtung der Dicke
  const naca = (s, t) => 5 * t * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4);
  function surface(sections, mat, uvOf = null) {
    const NS = 20;
    const ss = Array.from({ length: NS + 1 }, (_, i) => (1 - Math.cos((Math.PI * i) / NS)) / 2);
    const pos = [];
    const uv = [];
    const idx = [];
    const pt = (sec, s, side) => {
      const h = naca(s, sec.t) * sec.c * side;
      return [sec.le[0] + sec.ax[0] * h, sec.le[1] - s * sec.c + sec.ax[1] * h, sec.le[2] + sec.ax[2] * h];
    };
    const put = (p, side) => { pos.push(...p); uv.push(...(uvOf ? uvOf(p, side) : [0, 0])); };
    // zwei Häute (side = +1 / −1), je eigene Punkte, damit jede Seite ihre eigenen Bildkoordinaten hat
    [1, -1].forEach(side => {
      const base = pos.length / 3;
      sections.forEach(sec => ss.forEach(s => put(pt(sec, s, side), side)));
      for (let j = 0; j < sections.length - 1; j += 1) {
        for (let i = 0; i < NS; i += 1) {
          const a = base + j * (NS + 1) + i;
          const c = a + NS + 1;
          idx.push(a, c, a + 1, a + 1, c, c + 1);
        }
      }
    });
    // Deckel an beiden Enden
    [0, sections.length - 1].forEach(j => {
      const base = pos.length / 3;
      ss.forEach(s => put(pt(sections[j], s, 1), 1));
      ss.forEach(s => put(pt(sections[j], s, -1), -1));
      for (let i = 0; i < NS; i += 1) {
        const a = base + i;
        const c = a + NS + 1;
        idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  }
  const UP = [0, 0, 1];
  const SIDE = [1, 0, 0];
  const mirrorX = secs => secs.map(s => ({ ...s, le: [-s.le[0], s.le[1], s.le[2]], ax: [-s.ax[0], s.ax[1], s.ax[2]] }));

  // ---------- Rumpf ----------
  const FR = 0.095;                     // Rumpfradius
  const NOSE_Y = 0.88;
  const TAIL_Y = -0.92;
  // Glatte, monotone Interpolation durch Stützpunkte (Fritsch–Carlson), für die Umrisse der Nase
  function pchip(xs, ys) {
    const n = xs.length;
    const h = xs.slice(1).map((v, i) => v - xs[i]);
    const d = h.map((hi, i) => (ys[i + 1] - ys[i]) / hi);
    const m = xs.map((_, i) => {
      if (i === 0) return d[0];
      if (i === n - 1) return d[n - 2];
      return d[i - 1] * d[i] <= 0 ? 0 : (3 * (h[i - 1] + h[i])) / ((2 * h[i] + h[i - 1]) / d[i - 1] + (h[i] + 2 * h[i - 1]) / d[i]);
    });
    return xv => {
      let i = 0;
      while (i < n - 2 && xv > xs[i + 1]) i += 1;
      const t = K.clamp((xv - xs[i]) / h[i], 0, 1);
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
    };
  }
  // Nase wie bei einem Airliner: Spitze tief, Oberseite steigt erst flach (Radom), dann steil (Frontscheibe),
  // dann das Dach; Unterseite gleichmässig gerundet. s = Abstand von der Spitze.
  const LN = 0.32;
  const noseTop = pchip([0, 0.005, 0.02, 0.06, 0.11, 0.16, 0.21, 0.27, LN], [-0.03, -0.016, 0, 0.018, 0.036, 0.062, 0.08, 0.091, FR]);
  const noseBot = pchip([0, 0.005, 0.02, 0.06, 0.12, 0.2, LN], [-0.03, -0.043, -0.058, -0.075, -0.087, -0.093, -FR]);
  const TAIL0 = -0.4;
  // Querschnitt an der Stelle y: Kreis mit Radius r um die Höhe c
  function profileAt(y) {
    if (y > NOSE_Y - LN) {
      const sv = Math.max(0, NOSE_Y - y);
      const tp = noseTop(sv);
      const bt = noseBot(sv);
      return { r: Math.max(0, (tp - bt) / 2), c: (tp + bt) / 2 };
    }
    if (y < TAIL0) {
      // Heck: verjüngt und nach oben gezogen (oben fast gerade, unten steil)
      const q = (TAIL0 - y) / (TAIL0 - TAIL_Y);
      return { r: FR * (1 - 0.8 * Math.pow(q, 1.35)), c: 0.058 * Math.pow(q, 1.6) };
    }
    return { r: FR, c: 0 };
  }
  const fuselageStations = (() => {
    const ys = [];
    for (let i = 0; i <= 40; i += 1) ys.push(NOSE_Y - LN * (1 - Math.cos((Math.PI * i) / 80)));   // dicht an der Spitze
    for (let y = NOSE_Y - LN - 0.06; y > TAIL0; y -= 0.06) ys.push(y);
    for (let i = 0; i <= 24; i += 1) ys.push(TAIL0 - (i / 24) * (TAIL0 - TAIL_Y));
    return ys.sort((u, v) => u - v).map(y => ({ y, ...profileAt(y) }));
  })();

  // Cockpitscheiben, Punkt für Punkt im Raum festgelegt: Für jeden Bildpunkt der Rumpfbemalung wird der Punkt
  // auf dem Rumpf berechnet. Glas ist, was zwischen zwei Höhen liegt (Unterkante waagrecht, darum von vorne gerade)
  // und vor der schrägen Hinterkante; ausgespart werden die Pfosten: Mittelpfosten, Pfosten zwischen Front- und
  // Seitenscheibe, schräger Pfosten zwischen den beiden Seitenfenstern. Ränder weich (Kantenglättung).
  function paintCockpit(x, W, H) {
    const Y0 = 0.6;
    const Y1 = NOSE_Y;
    const px0 = Math.floor(((Y0 - TAIL_Y) / (NOSE_Y - TAIL_Y)) * W);
    const px1 = Math.ceil(((Y1 - TAIL_Y) / (NOSE_Y - TAIL_Y)) * W);
    const img = x.getImageData(px0, 0, px1 - px0, H);
    const AA = 0.0007;                                        // Breite der weichen Kante (Szeneneinheiten)
    const soft = dist => K.clamp(dist / AA + 0.5, 0, 1);      // dist > 0: innen
    const ZS = 0.023;                                         // Unterkante
    const ZT = 0.06;                                          // Oberkante
    const yRear = z => 0.668 - 0.35 * (z - ZS);               // Hinterkante, oben weiter hinten
    const yPost = z => 0.714 - 0.35 * (z - ZS);               // Pfosten zwischen den Seitenfenstern
    for (let i = 0; i < img.width; i += 1) {
      const y = TAIL_Y + ((px0 + i + 0.5) / W) * (NOSE_Y - TAIL_Y);
      const { r, c } = profileAt(y);
      if (r <= 0) continue;
      for (let j = 0; j < H; j += 1) {
        const phi = ((j + 0.5) / H) * Math.PI * 2;
        const cp = Math.cos(phi);
        if (cp <= 0) continue;
        const z = c + r * cp;
        const ax = r * Math.abs(Math.sin(phi));
        const deg = (Math.acos(cp) * 180) / Math.PI;           // 0° oben … 90° seitlich
        let a = Math.min(soft(z - ZS), soft(ZT - z), soft(y - yRear(z)));
        if (a <= 0) continue;
        a *= 1 - soft(0.0017 - ax);                                          // Mittelpfosten
        a *= 1 - Math.min(soft(r * ((deg - 37) * Math.PI) / 180), soft(r * ((40 - deg) * Math.PI) / 180));   // Front ↔ Seite
        if (deg > 40) a *= 1 - Math.min(soft(y - yPost(z)), soft(yPost(z) + 0.0045 - y));               // zwischen den Seitenfenstern
        if (a <= 0) continue;
        // Glas: oben etwas heller (Himmel spiegelt sich), unten dunkel
        const k = K.clamp((z - ZS) / (ZT - ZS), 0, 1);
        const g = [24 + 34 * k, 34 + 40 * k, 46 + 46 * k];
        const o = (j * img.width + i) * 4;
        for (let q = 0; q < 3; q += 1) img.data[o + q] = img.data[o + q] * (1 - a) + g[q] * a;
      }
    }
    x.putImageData(img, px0, 0);
  }

  // Bemalung des Rumpfs: Fenster, Cockpitscheiben, Türen, Zierlinie, grauer Bauch.
  // Leinwand: x entlang der Länge (Heck → Nase), y rund herum (0° = oben, 90° = rechts, 270° = links).
  function fuselageTexture() {
    const W = 2048;
    const H = 1024;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const x = c.getContext("2d");
    const X = y => ((y - TAIL_Y) / (NOSE_Y - TAIL_Y)) * W;
    const A = deg => (deg / 360) * H;
    x.fillStyle = "#f6f8f9";
    x.fillRect(0, 0, W, H);
    // Bauch hellgrau mit weichem Übergang
    const belly = x.createLinearGradient(0, A(112), 0, A(248));
    belly.addColorStop(0, "rgba(205,212,218,0)");
    belly.addColorStop(0.16, "rgba(205,212,218,1)");
    belly.addColorStop(0.84, "rgba(205,212,218,1)");
    belly.addColorStop(1, "rgba(205,212,218,0)");
    x.fillStyle = belly;
    x.fillRect(0, A(112), W, A(136));
    // beide Seiten gleich, links gespiegelt (Winkel → 360° − Winkel)
    const sides = [deg => A(deg), deg => A(360 - deg)];
    sides.forEach(Y => {
      // Zierlinie in der Farbe der App, vorne schmal auslaufend
      x.fillStyle = "#008f8c";
      x.beginPath();
      x.moveTo(X(-0.66), Y(99));
      x.lineTo(X(0.58), Y(99));
      x.lineTo(X(0.70), Y(101));
      x.lineTo(X(0.58), Y(104.5));
      x.lineTo(X(-0.66), Y(104.5));
      x.closePath();
      x.fill();
      // Passagierfenster
      x.fillStyle = "#26323d";
      for (let y = -0.47; y <= 0.55; y += 0.0245) {
        if (Math.abs(y - 0.07) < 0.03) continue;   // Platz für die Notausgänge über dem Flügel
        const w = 0.011 * (W / (NOSE_Y - TAIL_Y));
        const top = Math.min(Y(73), Y(83));
        const h = Math.abs(Y(83) - Y(73));
        x.beginPath();
        if (x.roundRect) x.roundRect(X(y) - w / 2, top, w, h, w / 2.2); else x.rect(X(y) - w / 2, top, w, h);
        x.fill();
      }
      // Türen (Umriss) und Notausgänge
      x.strokeStyle = "rgba(60,70,80,0.55)";
      x.lineWidth = 3;
      const door = (y, w, d0, d1) => {
        const top = Math.min(Y(d0), Y(d1));
        x.beginPath();
        if (x.roundRect) x.roundRect(X(y) - w / 2, top, w, Math.abs(Y(d1) - Y(d0)), 6); else x.rect(X(y) - w / 2, top, w, Math.abs(Y(d1) - Y(d0)));
        x.stroke();
      };
      door(0.585, 44, 58, 104);
      door(-0.5, 44, 58, 104);
      door(0.04, 22, 68, 90);
      door(0.10, 22, 68, 90);
    });
    paintCockpit(x, W, H);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = R.capabilities.getMaxAnisotropy();
    return tex;
  }
  projM.add(revolve(fuselageStations, 64, phong({ map: fuselageTexture() })));
  // Hilfsturbine: dunkle Öffnung ganz hinten
  const apu = new THREE.Mesh(new THREE.CircleGeometry(FR * 0.2 * 0.95, 20), phong({ color: PC.dark }));
  apu.rotation.x = Math.PI / 2;
  apu.position.set(0, TAIL_Y - 0.001, 0.058);
  projM.add(apu);
  // Flügel-Rumpf-Verkleidung unter dem Rumpf
  const fairing = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), phong({ color: PC.fairing }));
  fairing.scale.set(0.086, 0.27, 0.052);
  fairing.position.set(0, 0.09, -0.06);
  projM.add(fairing);

  // ---------- Flügel ----------
  const wingMat = phong({ color: PC.wing });
  const wingR = [
    { le: [0.03, 0.245, -0.052], c: 0.33, t: 0.14, ax: UP },
    { le: [0.31, 0.098, -0.027], c: 0.19, t: 0.12, ax: UP },
    { le: [0.85, -0.19, 0.020], c: 0.072, t: 0.10, ax: UP }
  ];
  // Winglet: von der Flügelspitze nach oben, leicht nach aussen geneigt
  const wingletR = [
    { le: [0.85, -0.192, 0.018], c: 0.07, t: 0.09, ax: SIDE },
    { le: [0.875, -0.268, 0.135], c: 0.026, t: 0.08, ax: SIDE }
  ];
  projM.add(surface(wingR, wingMat), surface(mirrorX(wingR), wingMat));
  projM.add(surface(wingletR, wingMat), surface(mirrorX(wingletR), wingMat));

  // Höhenleitwerk
  const stabR = [
    { le: [0.02, -0.655, 0.03], c: 0.175, t: 0.11, ax: UP },
    { le: [0.30, -0.83, 0.058], c: 0.065, t: 0.09, ax: UP }
  ];
  projM.add(surface(stabR, wingMat), surface(mirrorX(stabR), wingMat));

  // ---------- Triebwerke ----------
  const nacelleMat = phong({ color: 0xeceff1 });
  const metalMat = phong({ color: PC.metal, shininess: 80 });
  const darkMat = phong({ color: PC.dark });
  function engine(xs) {
    const at = [xs, 0.235, -0.105];
    const g = new THREE.Group();
    // Gondel: Einlauflippe, dickste Stelle vorne, nach hinten schlanker
    g.add(revolve([
      { y: -0.205, r: 0.044 }, { y: -0.18, r: 0.049 }, { y: -0.12, r: 0.0565 }, { y: -0.05, r: 0.058 },
      { y: -0.015, r: 0.0555 }, { y: -0.004, r: 0.052 }, { y: 0, r: 0.0485 }
    ], 40, nacelleMat, at));
    // Einlauflippe (Metall) und Innenwand
    g.add(revolve([{ y: -0.004, r: 0.0522 }, { y: 0.0005, r: 0.0487 }, { y: -0.004, r: 0.0465 }], 40, metalMat, at));
    g.add(revolve([{ y: -0.04, r: 0.0462 }, { y: -0.002, r: 0.0466 }], 40, darkMat, at));
    // Fan und Spinner
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.0462, 40), phong({ color: 0x3a4149 }));
    fan.rotation.x = -Math.PI / 2;
    fan.position.set(at[0], at[1] - 0.04, at[2]);
    g.add(fan);
    g.add(revolve([{ y: -0.04, r: 0.0135 }, { y: -0.03, r: 0.011 }, { y: -0.02, r: 0.006 }, { y: -0.014, r: 0 }], 24, metalMat, at));
    // Düse mit Kern
    g.add(revolve([{ y: -0.26, r: 0 }, { y: -0.245, r: 0.012 }, { y: -0.225, r: 0.024 }, { y: -0.2, r: 0.03 }], 28, metalMat, at));
    g.add(revolve([{ y: -0.206, r: 0.0435 }, { y: -0.2, r: 0.0425 }], 40, darkMat, at));
    // Pylon zum Flügel
    const sx = Math.sign(xs) || 1;
    g.add(surface([
      { le: [xs, 0.19, -0.056], c: 0.2, t: 0.075, ax: [sx, 0, 0] },
      { le: [xs, 0.11, -0.03], c: 0.15, t: 0.075, ax: [sx, 0, 0] }
    ], wingMat));
    return g;
  }
  projM.add(engine(0.285), engine(-0.285));

  // ---------- Seitenleitwerk mit Heckbild ----------
  const finSecs = [
    { le: [0, -0.5, 0.065], c: 0.36, t: 0.1, ax: SIDE },
    { le: [0, -0.712, 0.36], c: 0.14, t: 0.08, ax: SIDE }
  ];
  // Bildkoordinaten: Seitenansicht (y nach vorne, z nach oben) im Rechteck um das Leitwerk.
  // Die Leinwand hat zwei Hälften: links für die rechte Seite (+x), rechts für die linke Seite (−x).
  // Auf der linken Seite läuft vorne im Bild nach links; darum steht dort das Bild gespiegelt,
  // so ist es von beiden Seiten lesbar und sitzt beidseitig in der Mitte des (gepfeilten) Leitwerks.
  const FY0 = -0.86;
  const FY1 = -0.5;
  const FZ0 = 0.065;
  const FZ1 = 0.36;
  const finUv = (p, side) => {
    const u = (p[1] - FY0) / (FY1 - FY0);
    return [(side > 0 ? 0 : 0.5) + 0.5 * u, (p[2] - FZ0) / (FZ1 - FZ0)];
  };
  const FIN_W = Math.round((512 * (FY1 - FY0)) / (FZ1 - FZ0));   // Breite einer Hälfte
  const finCanvas = document.createElement("canvas");
  finCanvas.height = 512;
  finCanvas.width = 2 * FIN_W;
  const finCtx = finCanvas.getContext("2d");
  finCtx.fillStyle = "#f6f8f9";
  finCtx.fillRect(0, 0, finCanvas.width, finCanvas.height);
  const finTex = new THREE.CanvasTexture(finCanvas);
  finTex.colorSpace = THREE.SRGBColorSpace;
  finTex.anisotropy = R.capabilities.getMaxAnisotropy();
  projM.add(surface(finSecs, phong({ map: finTex }), finUv));
  inert.add(projM);

  // Sichtbarer Teil des Leitwerks (über dem Rumpf) als Vieleck in Leinwand-Pixeln
  function finOutline() {
    const zb = 0.088;   // Oberkante des Rumpfs unter dem Leitwerk
    const [r, t] = finSecs;
    const at = (a, b, z) => a + ((b - a) * (z - r.le[2])) / (t.le[2] - r.le[2]);
    const pts = [
      [at(r.le[1], t.le[1], zb), zb], [t.le[1], t.le[2]],
      [t.le[1] - t.c, t.le[2]], [at(r.le[1] - r.c, t.le[1] - t.c, zb), zb]
    ];
    return pts.map(([y, z]) => [((y - FY0) / (FY1 - FY0)) * FIN_W, (1 - (z - FZ0) / (FZ1 - FZ0)) * finCanvas.height]);
  }
  // Bild so gross, dass es das ganze sichtbare Leitwerk bedeckt, zentriert auf dessen Schwerpunkt, ohne Verzerrung
  function paintFin(img) {
    const tmp = document.createElement("canvas");
    tmp.width = finCanvas.width;
    tmp.height = finCanvas.height;
    const x = tmp.getContext("2d");
    x.fillStyle = "#f6f8f9";
    x.fillRect(0, 0, tmp.width, tmp.height);
    const poly = finOutline();
    let area = 0;
    let cx = 0;
    let cy = 0;
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const cr = p[0] * q[1] - q[0] * p[1];
      area += cr;
      cx += (p[0] + q[0]) * cr;
      cy += (p[1] + q[1]) * cr;
    });
    cx /= 3 * area;
    cy /= 3 * area;
    // etwas grösser, damit am Rand nichts Weisses durchschimmert
    const sc = 1.04 * Math.max(...poly.map(([px, py]) => Math.max((2 * Math.abs(px - cx)) / img.width, (2 * Math.abs(py - cy)) / img.height)));
    const w = img.width * sc;
    const h = img.height * sc;
    [[0, 1], [FIN_W, -1]].forEach(([x0, flip]) => {
      x.save();
      x.beginPath();
      x.rect(x0, 0, FIN_W, tmp.height);
      x.clip();
      x.translate(x0 + cx, cy);
      x.scale(flip, 1);
      x.drawImage(img, -w / 2, -h / 2, w, h);
      x.restore();
    });
    try {
      x.getImageData(0, 0, 1, 1);   // per Doppelklick (file://) ist das Bild gesperrt: dann bleibt das Leitwerk weiss
    } catch (_) {
      return;
    }
    finCtx.drawImage(tmp, 0, 0);
    finTex.needsUpdate = true;
  }
  (function loadTailImage(names) {
    if (!names.length) return;
    const img = new Image();
    img.onload = () => paintFin(img);
    img.onerror = () => loadTailImage(names.slice(1));
    img.src = `./${names[0]}`;
  })(["heck.png", "heck.jpg", "heck.jpeg", "heck.webp"]);

  function rebuildStatic() {
    clean(gS);
    clean(iS);
    const Rc = Math.min(p.Ru * 0.5, 2500);
    scene.fog.near = 500;
    scene.fog.far = Rc;
    const NR = 70;
    const NS = 128;
    const v = [0, 0, 0];
    const ix = [];
    for (let i = 1; i <= NR; i += 1) {
      const r = Rc * Math.pow(i / NR, 1.7) * p.u;
      for (let j = 0; j < NS; j += 1) {
        const q = surf((j / NS) * 2 * Math.PI, r, 0);
        v.push(q.x, q.y, q.z);
      }
    }
    for (let j = 0; j < NS; j += 1) ix.push(0, 1 + j, 1 + ((j + 1) % NS));
    for (let i = 1; i < NR; i += 1) {
      const o = 1 + (i - 1) * NS;
      const n = 1 + i * NS;
      for (let j = 0; j < NS; j += 1) {
        const k = (j + 1) % NS;
        ix.push(o + j, n + j, n + k, o + j, n + k, o + k);
      }
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    gg.setIndex(ix);
    gS.add(new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ color: COL.ground, side: THREE.DoubleSide })));
    gS.add(grid(10, 200, COL.gmin));
    gS.add(grid(50, Rc, COL.gmaj));
    earthCompass = ticks(400, COL.teal, "#5DCAA5", true);
    gS.add(earthCompass);
    iS.add(ticks(400, COL.amber, "#EF9F27", false));
    launchPad = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshBasicMaterial({ color: 0xd3d1c7 }));
    launchPad.rotation.x = -Math.PI / 2;
    launchPad.position.y = 0.06;
    gS.add(launchPad);
  }

  function rebuildDyn() {
    p = params();
    clean(gD);
    clean(iD);
    const pts = [];
    const gt = [];
    for (let i = 0; i <= N; i += 1) {
      const t = (p.T * i) / N;
      pts.push(pos(t));
      gt.push(surf(p.A + theta(t, p.k), p.vh * t, 0.08 * p.u));
    }
    fullPath = new THREE.Line(geo(pts), new THREE.LineDashedMaterial({ color: COL.amber, dashSize: 1.6, gapSize: 1.2 }));
    fullPath.computeLineDistances();
    iD.add(fullPath);
    trail = new THREE.Line(geo(pts), new THREE.LineBasicMaterial({ color: COL.coral }));
    iD.add(trail);
    gtrack = new THREE.Line(geo(gt), new THREE.LineBasicMaterial({ color: COL.coral }));
    gD.add(gtrack);
    landRing = ringAt(p.A, p.D, COL.coral, 0.12, RING_LAND);
    iD.add(landRing);
    tgt = new THREE.Group();
    targetRing = ringAt(p.A, p.D, COL.teal, 0.16, RING);
    tgt.add(targetRing);
    const b = surf(p.A, p.D, 0);
    const n = normalAt(p.A, p.D);
    targetPost = new THREE.Group();
    targetPost.position.copy(b);
    targetPost.add(new THREE.Line(geo([new THREE.Vector3(), n.clone().multiplyScalar(6)]), new THREE.LineBasicMaterial({ color: COL.teal })));
    tgt.add(targetPost);
    const il = [];
    for (let i = 0; i <= 60; i += 1) il.push(surf(p.A, (p.D * i) / 60, 0.06 * p.u));
    targetLine = new THREE.Line(geo(il), new THREE.LineDashedMaterial({ color: COL.teal, dashSize: 1.6, gapSize: 1.2 }));
    targetLine.computeLineDistances();
    tgt.add(targetLine);
    gD.add(tgt);
    dropG = new THREE.BufferGeometry();
    dropG.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    dropLine = new THREE.Line(dropG, new THREE.LineBasicMaterial({ color: COL.coral, transparent: true, opacity: 0.45 }));
    dropLine.frustumCulled = false;
    iD.add(dropLine);
    rebuildSpace();
    applyVis();
    labels();
  }

  // ---------- Bedienelemente ----------
  const els = {
    hud: $("cor-hud"),
    play: $("cor-play"),
    tm: $("cor-tm"),
    tmO: $("cor-tmO"),
    dist: $("cor-dist"),
    sdist: $("cor-sdist"),
    sdistO: $("cor-sdistO"),
    sspeed: $("cor-sspeed"),
    sspeedO: $("cor-sspeedO"),
    distO: $("cor-distO"),
    scale: $("cor-scale"),
    scaleO: $("cor-scaleO"),
    lat: $("cor-lat"),
    latO: $("cor-latO"),
    az: $("cor-az"),
    azO: $("cor-azO"),
    view: [...root.querySelectorAll("[data-cor-view]")],
    vis: [...root.querySelectorAll("[data-cor-t]")],
    reset: $("cor-reset"),
    pages: [...root.querySelectorAll("[data-cor-page]")],
    pageContent: [...root.querySelectorAll("[data-cor-page-content]")],
    gplay: $("cor-gplay"),
    gscale: $("cor-gscale"),
    gscaleO: $("cor-gscaleO"),
    gvis: [...root.querySelectorAll("[data-cor-g]")]
  };
  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1" fill="currentColor"/></svg>';

  function setPlay(v) {
    playing = v;
    els.play.innerHTML = v ? ICON_PAUSE : ICON_PLAY;
    els.play.setAttribute("aria-label", v ? "Pause" : "Abspielen");
    els.play.title = v ? "Pause" : "Abspielen";
  }
  // Was sichtbar ist, hängt von den Schaltern und von der Ansicht ab.
  function applyVis() {
    const cockpit = cockpitShown();
    iS.visible = state.vis.compass;                  // Flugzeugkompass (raumfest)
    if (earthCompass) earthCompass.visible = state.vis.earthCompass;
    if (launchPad) launchPad.visible = !cockpit;      // im Flugzeug sässe man direkt über der Abschussplatte
    stars.visible = state.vis.stars;
    const globe = state.page === "globe";
    const space = state.page === "space";
    els.hud.hidden = !((state.page === "example" && state.vis.hud) || (state.page === "space" && state.vis.shud)
      || (state.page === "hurricane" && hooks.hurricane && hooks.hurricane.hud()));
    omegaGroup.visible = state.vis.omega;
    gStars.visible = state.vis.stars;
    globeAxis.visible = state.globe.axis;
    tiltRef.visible = state.globe.axis;
    globeBasis.visible = state.globe.basis;
    globeGrid.visible = state.globe.grid;
    if (state.page !== "globe") hideTip();
    projM.visible = !cockpit;
    if (fullPath) fullPath.visible = !cockpit;      // im Flugzeug: keine Bahnkurve, nur die Kreise am Boden
    if (targetLine) targetLine.visible = !cockpit;
    if (dropLine) dropLine.visible = !cockpit;
    if (trail) trail.visible = !cockpit;
    if (gtrack) gtrack.visible = !cockpit;
    if (tgt) tgt.visible = state.vis.target;
  }
  function syncPage() {
    els.pages.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.corPage === state.page)));
    els.pageContent.forEach(el => { el.hidden = !el.dataset.corPageContent.split(" ").includes(state.page); });
    els.gscale.value = SCALE_GLOBE.indexOf(state.globe.scale);
    els.gscaleO.textContent = `×${fmtK(state.globe.scale)}`;
    els.gvis.forEach(input => { input.checked = state.globe[input.dataset.corG]; });
    setGPlay(gPlaying);
    applyVis();
  }
  function setGPlay(v) {
    gPlaying = v;
    els.gplay.innerHTML = v ? ICON_PAUSE : ICON_PLAY;
    els.gplay.setAttribute("aria-label", v ? "Pause" : "Drehen");
    els.gplay.title = v ? "Pause" : "Drehen";
  }
  function syncView() {
    const cockpit = state.view === "cockpit";
    els.view.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.corView === state.view)));
    R.domElement.style.cursor = cockpit && state.page === "example" ? "default" : "";
    applyVis();
  }
  function labels() {
    const geo = state.page === "space" ? state.space : state;   // Breite und Flugrichtung der aktiven Seite
    const l = geo.lat;
    els.latO.textContent = `${Math.abs(l)}°${l > 0 ? " N" : l < 0 ? " S" : ""}`;
    els.azO.textContent = AZN[geo.az] || `${geo.az}°`;
    els.scaleO.textContent = `×${fmtK(p.k)}`;
    els.distO.textContent = `${state.dist} km`;
    els.vis.forEach(input => { input.checked = state.vis[input.dataset.corT]; });
    els.dist.value = state.dist;
    els.scale.value = SCALE_EXAMPLE.indexOf(state.scale);
    els.lat.value = geo.lat;
    els.az.value = geo.az;
    els.sdist.value = state.space.dist;
    els.sdistO.textContent = `${state.space.dist.toLocaleString("de-CH")} km`;
    els.sspeed.value = SPEED_SPACE.indexOf(state.space.speed);
    els.sspeedO.textContent = state.space.speed === 1 ? "Echtzeit" : `×${state.space.speed}`;
    syncView();
  }

  // Echte Distanz vom Flugzeug (am Boden) zum erdfesten Ziel, ohne Überhöhung
  function realDistance(t) {
    const s = p.vh * t;
    const th = theta(t, 1);
    return Math.sqrt(Math.max(0, s * s + p.D * p.D - 2 * s * p.D * Math.cos(th)));
  }
  function hud(t, thv) {
    if (!state.vis.hud) return;
    const h = hgt(t);
    const sp = Math.hypot(p.vh, p.vz - G * t);
    const th = theta(t, 1);
    const dv = p.vh * t * th;
    const m = '<span class="cor-dim">';
    els.hud.innerHTML = `Zeit ${nf(t, t < 10 ? 2 : 1)} / ${nf(p.T, 1)} s<br>`
      + `Höhe ${fmtLen(h)}${p.hs > 1 ? ` ${m}(Bild ${Math.round(p.hs)}× höher)</span>` : ""}<br>`
      + `Tempo ${Math.round(sp)} m/s<br>`
      + `Erddrehung ${fmtDeg(th)} ${m}· im Bild ${nf((Math.abs(thv) * 180) / Math.PI, 1)}°</span><br>`
      + `Ablenkung ${fmtLen(dv)}${dv > 1e-9 ? " rechts" : dv < -1e-9 ? " links" : ""}`
      + (state.vis.target && tau >= 1 ? `<br><span style="color:${DIST_CSS}">Distanz zum Ziel ${fmtLen(realDistance(t))}</span>` : "");
  }

  const tmpV = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  const HOVER_MIN = 6;   // so nahe kommt die Kamera den Kreisen höchstens
  // Kamera an Stelle «from» (nicht unter den Boden) mit Blick auf «focus»
  function placeCam(from, focus) {
    cam.position.copy(from);
    const gy = (-(from.x ** 2 + from.z ** 2) * 0.5) / p.Ru + 0.4;
    if (cam.position.y < gy) cam.position.y = gy;
    cam.lookAt(focus);
    cam.updateMatrixWorld();
  }
  // Liegt der Punkt q im Bild, mit Abstand zum Rand?
  function inView(q, mx, my) {
    ndc.copy(q).project(cam);
    return ndc.z < 1 && Math.abs(ndc.x) <= mx && Math.abs(ndc.y) <= my;
  }
  function scaleMarkers() {
    [landRing, targetRing, targetPost].forEach(o => {
      if (!o) return;
      o.getWorldPosition(tmpV);
      // Etwa so gross wie das Flugzeug im Bild, egal wie weit weg
      o.scale.setScalar(K.clamp(tmpV.distanceTo(cam.position) / 45, 0.005, 12));
    });
  }

  const tmpR = new THREE.Vector3();
  const tmpU = new THREE.Vector3();
  const tmpM = new THREE.Matrix4();
  function draw() {
    const t = tau * p.T;
    const th = theta(t, p.k);
    earth.rotation.y = th;
    const P0 = pos(t);
    const e = p.T * 0.002;
    const a = pos(Math.max(0, t - e));
    const v = pos(Math.min(p.T, t + e)).sub(a);
    projM.position.copy(P0);
    // Nase in Flugrichtung, Leitwerk nach oben (keine Rolle)
    if (v.lengthSq() > 0) {
      const f = v.normalize();
      const r = tmpR.crossVectors(f, Y);
      if (r.lengthSq() < 1e-8) r.set(1, 0, 0);
      r.normalize();
      const u = tmpU.crossVectors(r, f);
      projM.quaternion.setFromRotationMatrix(tmpM.makeBasis(r, f, u));
    }
    projM.scale.setScalar(Math.max(1, dist / 16));
    projM.visible = !cockpitShown() && tau < 1;   // nach dem Aufschlag frei für Kreise und Distanz
    const n = Math.max(2, Math.floor(tau * N) + 1);
    trail.geometry.setDrawRange(0, n);
    gtrack.geometry.setDrawRange(0, n);
    const gb = surf(p.A, p.vh * t, 0.08 * p.u);
    dropG.attributes.position.array.set([P0.x, P0.y, P0.z, gb.x, gb.y, gb.z]);
    dropG.attributes.position.needsUpdate = true;
    if (state.view === "cockpit") {
      // Im Flugzeug: Blick auf den raumfesten Aufschlagpunkt. Das erdfeste Ziel driftet seitlich weg,
      // obwohl das Flugzeug geradeaus fliegt. Damit beide Kreise im Bild bleiben, schwenkt der Blick nur so
      // weit zum Ziel hin wie nötig. Reicht das nicht mehr, bleibt die Kamera zurück und schwebt hinter
      // den Kreisen. Alles hängt nur von der Zeit ab, darum funktioniert auch das Zurückspulen.
      if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
      const land = surf(p.A, p.D, 0.12 * p.u);
      const goal = surf(p.A, p.D, 0.16 * p.u).applyAxisAngle(Y, th);
      const mid = land.clone().add(goal).multiplyScalar(0.5);
      const tanH = Math.tan((fov * Math.PI) / 360);
      const ring = (RING_LAND[1] + 0.2) / 45;             // Kreisradius im Bild, siehe scaleMarkers()
      const mx = Math.max(0.2, 0.86 - ring / (tanH * cam.aspect));
      const my = Math.max(0.2, 0.8 - ring / tanH);
      const fits = (from, w) => {
        placeCam(from, land.clone().lerp(goal, w));
        return cam.position.distanceTo(land) >= HOVER_MIN && cam.position.distanceTo(goal) >= HOVER_MIN
          && inView(land, mx, my) && inView(goal, mx, my);
      };
      // Schwebepunkt hinter und über der Mitte, etwa auf der Anflugbahn (40° über dem Boden)
      const angle = Math.min(Math.atan(mx * tanH * cam.aspect), Math.atan(my * tanH));
      const back = new THREE.Vector3(-Math.sin(p.A), 0, Math.cos(p.A)).multiplyScalar(Math.cos(0.7)).add(new THREE.Vector3(0, Math.sin(0.7), 0));
      const hover = mid.clone().addScaledVector(back, Math.max(1.5 * HOVER_MIN, (1.15 * land.distanceTo(goal)) / 2 / Math.tan(angle)));
      // 1. Wo steht die Kamera? Im Flugzeug oder, falls nötig, so wenig wie möglich Richtung Schwebepunkt zurück.
      let from = P0;
      if (!fits(P0, 0.5)) {
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 16; i += 1) {
          const m = (lo + hi) / 2;
          if (fits(P0.clone().lerp(hover, m), 0.5)) hi = m; else lo = m;
        }
        from = P0.clone().lerp(hover, hi);
      }
      // 2. Wohin schaut sie? Auf den Aufschlagpunkt, nur so weit zum Ziel geschwenkt wie nötig.
      let w = 0;
      if (!fits(from, 0)) {
        let lo = 0;
        let hi = 0.5;
        for (let i = 0; i < 14; i += 1) {
          const m = (lo + hi) / 2;
          if (fits(from, m)) hi = m; else lo = m;
        }
        w = hi;
      }
      placeCam(from, land.clone().lerp(goal, w));
      // Umsehen mit der Maus kommt obendrauf
      if (lookYaw || lookPitch) {
        const dir = cam.getWorldDirection(new THREE.Vector3()).applyAxisAngle(Y, lookYaw);
        const right = new THREE.Vector3().crossVectors(dir, Y);
        if (right.lengthSq() > 1e-9) dir.applyAxisAngle(right.normalize(), lookPitch);
        cam.lookAt(cam.position.clone().add(dir));
      }
    } else {
      if (cam.fov !== 55) { cam.fov = 55; cam.updateProjectionMatrix(); }
      const f = new THREE.Vector3(Math.sin(p.A + yaw), 0, -Math.cos(p.A + yaw));
      cam.position.copy(P0).addScaledVector(f, -dist * Math.cos(pitch));
      cam.position.y += dist * Math.sin(pitch);
      const gy = (-(cam.position.x ** 2 + cam.position.z ** 2) * 0.5) / p.Ru + 0.4;
      if (cam.position.y < gy) cam.position.y = gy;
      cam.lookAt(P0);
    }
    if (viewBlend < 1) {
      // Weicher Wechsel: zwischen alter und neuer Kamera gleiten
      const e = smooth(viewBlend);
      cam.position.lerpVectors(viewFrom.pos, cam.position.clone(), e);
      cam.quaternion.slerpQuaternions(viewFrom.quat, cam.quaternion.clone(), e);
      cam.fov = viewFrom.fov + (cam.fov - viewFrom.fov) * e;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    }
    scaleMarkers();
    stars.position.copy(cam.position);
    R.render(scene, cam);
    hud(t, th);
    els.tmO.textContent = `${nf(t, t < 10 ? 2 : 0)} s`;
  }

  function drawGlobe() {
    spin.rotation.y = spinAngle;
    gCam.position.set(gDist * Math.cos(gPitch) * Math.sin(gYaw), gDist * Math.sin(gPitch), gDist * Math.cos(gPitch) * Math.cos(gYaw));
    gCam.lookAt(0, 0, 0);
    gStars.position.copy(gCam.position);
    R.render(gScene, gCam);
  }

  // Live-Anzeige im Weltraum; am Schluss die Distanz zwischen Aufschlagpunkt und Ziel
  const fmtKm = m => {
    const km = Math.abs(m) / 1000;
    return km < 10 ? `${nf(km, km < 1 ? 2 : 1)} km` : `${Math.round(km).toLocaleString("de-CH")} km`;
  };
  function spaceHud(t, at) {
    if (!state.vis.shud) return;
    const lat = (Math.asin(K.clamp(at.y, -1, 1)) * 180) / Math.PI;
    let html = `Zeit ${fmtTime(t)} / ${fmtTime(sim.T)}<br>`
      + `Geflogen ${fmtKm(tau * sim.D)} / ${fmtKm(sim.D)}<br>`
      + `Breite ${nf(Math.abs(lat), 1)}° ${lat > 0.05 ? "N" : lat < -0.05 ? "S" : ""}<br>`
      + `Erddrehung ${fmtDeg(OM * t)}`;
    if (tau >= 1) {
      const goal = sim.planned[SN];
      const miss = RE * Math.acos(K.clamp(goal.dot(sim.pos[SN].clone().normalize()), -1, 1));
      html += `<br><span style="color:#F0997B">Abweichung: ${fmtKm(miss)}</span>`;
    }
    els.hud.innerHTML = html;
  }

  const vTmp = new THREE.Vector3();
  const fmtTime = t => (t < 100 ? `${nf(t, t < 10 ? 2 : 0)} s` : `${Math.floor(t / 60)} min ${String(Math.floor(t % 60)).padStart(2, "0")} s`);
  function drawSpace() {
    const t = tau * sim.T;
    sSpin.rotation.y = sim.k * OM * t;                    // die Erde dreht um ihre Achse
    const x = tau * SN;
    trackDashes.forEach(m => { m.visible = m.userData.end <= x + 0.5; });
    const i = Math.min(SN - 1, Math.floor(x));
    const f = x - i;
    const at = sim.pos[i].clone().lerp(sim.pos[i + 1], f).normalize();
    const v = sim.dir[i].clone().lerp(sim.dir[i + 1], f);
    v.addScaledVector(at, -v.dot(at)).normalize();
    const pAt = at.clone().multiplyScalar(1.012);
    const flying = tau < 1;
    projBall.position.copy(pAt);
    // Beim Aufschlag: Punkt schrumpft weg, der Ring springt auf (kurz grösser, dann auf Zielring-Grösse)
    if (flying) landedAt = null;
    else if (landedAt === null) landedAt = performance.now();
    const pop = flying ? 0 : Math.min(1, (performance.now() - landedAt) / POP_MS);
    projBall.visible = pop < 0.45;
    projBall.scale.setScalar(1 - pop / 0.45);
    sLandRing.visible = !flying;
    if (!flying) {
      const c1 = 2.2;
      const back = 1 + (c1 + 1) * (pop - 1) ** 3 + c1 * (pop - 1) ** 2;   // «easeOutBack»: schiesst kurz über 1 hinaus
      sLandRing.scale.setScalar(Math.max(0.001, back));
      sLandRing.material.opacity = Math.min(1, pop * 3);
    }
    // Geschwindigkeit v (relativ zur Erde) und Corioliskraft F = −2m·Ω×v (Ω entlang +y).
    // Gezeigt wird nur der waagrechte Anteil (∝ 2Ω·sin φ), denn nur er lenkt die Bahn ab; der senkrechte Anteil
    // (Eötvös-Effekt, bei Flug nach Osten/Westen) würde den Pfeil sonst ins All oder in die Erde kippen.
    const F = vTmp.crossVectors(v, Y);
    F.addScaledVector(at, -F.dot(at));
    vArrow.visible = vLabel.visible = state.vis.vel && flying;
    fArrow.visible = fLabel.visible = state.vis.acc && flying && F.length() > 0.02;
    vArrow.userData.set(pAt, v.clone().multiplyScalar(0.28));
    vLabel.position.copy(pAt).addScaledVector(v, 0.34).addScaledVector(at, 0.03);
    if (fArrow.visible) {
      fArrow.userData.set(pAt, F.clone().multiplyScalar(0.28));
      fLabel.position.copy(pAt).addScaledVector(F, 0.28 + 0.06 / F.length()).addScaledVector(at, 0.03);
    }
    // Kamera schaut auf die Mitte der geplanten Bahn (beim Abschuss), mit der Maus drehbar
    const mid = sim.planned[SN >> 1];
    const yawS = Math.atan2(mid.x, mid.z) + sYawOff;
    const pitchS = K.clamp(Math.asin(K.clamp(mid.y, -1, 1)) + sPitchOff, -1.45, 1.45);
    sCam.position.set(sDist * Math.cos(pitchS) * Math.sin(yawS), sDist * Math.sin(pitchS), sDist * Math.cos(pitchS) * Math.cos(yawS));
    sCam.lookAt(0, 0, 0);
    headLight.position.copy(sCam.position);
    sStars.position.copy(sCam.position);
    placeSpeeds();
    placeCarry(pAt, at, flying);
    R.render(sScene, sCam);
    spaceHud(t, at);
    els.tmO.textContent = fmtTime(t);
  }

  function resize() {
    const w = W.clientWidth;
    const h = W.clientHeight;
    if (!w || !h) return false;
    // Pixeldichte neu lesen: Beim Wechsel auf den Beamer kann sie sich ändern.
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (R.getPixelRatio() !== dpr) R.setPixelRatio(dpr);
    R.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    gCam.aspect = w / h;
    gCam.updateProjectionMatrix();
    sCam.aspect = w / h;
    sCam.updateProjectionMatrix();
    if (hooks.hurricane) hooks.hurricane.resize(w, h);
    return true;
  }
  let sized = false;

  function render(now = performance.now()) {
    if (panel.hidden || !root.classList.contains("applications-active")) { last = 0; return; }
    if (!sized || Math.min(window.devicePixelRatio || 1, 2) !== dpr) sized = resize();
    if (!sized) return;
    if (rebuildPending) {
      rebuildPending = false;
      p = params();
      rebuildStatic();
      rebuildDyn();
    }
    // Zeitschritt nie negativ: Die Seite ruft render() aus der Animationsschleife und aus Klicks auf,
    // deren Zeitstempel leicht versetzt sein können.
    const dt = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
    last = Math.max(last, now);
    if (state.page === "globe") {
      if (gPlaying) spinAngle = (spinAngle + dt * state.globe.scale * OM) % (2 * Math.PI);
      drawGlobe();
      return;
    }
    if (state.page === "hurricane") {
      if (hooks.hurricane) hooks.hurricane.frame(dt);
      return;
    }
    if (viewBlend < 1) {
      viewBlend = Math.min(1, viewBlend + dt / VIEW_SECONDS);
      applyVis();
    }
    if (playing) {
      // «Auf der Erde» dauert jeder Flug 12 s; im Weltraum echte Flugzeit, mit dem Zeitraffer schneller
      const span = state.page === "space" && sim ? sim.T / state.space.speed : PLAY_SECONDS;
      tau = Math.min(1, Math.max(0, tau + dt / span));
      els.tm.value = Math.round(tau * 1000);
      if (tau >= 1) setPlay(false);
    }
    if (state.page === "space") { drawSpace(); return; }
    draw();
  }

  // ---------- Maus und Finger ----------
  const ptrs = new Map();
  let pinch0 = 0;
  let dist0 = 0;
  let fov0 = 60;
  let gDist0 = 6.2;
  let sDist0 = 4.4;
  const clampD = d => Math.min(600, Math.max(3, d));
  W.addEventListener("pointerdown", e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    hideTip();
    W.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 2) {
      const q = [...ptrs.values()];
      pinch0 = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]);
      dist0 = dist;
      fov0 = fov;
      gDist0 = gDist;
      sDist0 = sDist;
      if (hurricane()) hurricane().pinchStart();
    }
  });
  W.addEventListener("pointermove", e => {
    if (!ptrs.has(e.pointerId)) return;
    const pr = ptrs.get(e.pointerId);
    if (ptrs.size === 1 && state.page === "globe") {
      gYaw -= (e.clientX - pr[0]) * 0.008;
      gPitch = Math.min(1.45, Math.max(-1.45, gPitch + (e.clientY - pr[1]) * 0.006));
    } else if (ptrs.size === 1 && state.page === "space") {
      sYawOff -= (e.clientX - pr[0]) * 0.008;
      sPitchOff = K.clamp(sPitchOff + (e.clientY - pr[1]) * 0.006, -2.9, 2.9);
    } else if (ptrs.size === 1 && state.page === "hurricane") {
      if (hurricane()) hurricane().rotate(e.clientX - pr[0], e.clientY - pr[1]);
    } else if (ptrs.size === 1) {
      if (state.view === "cockpit") {
        // 1st POV: Blick fest, nicht verschiebbar
      } else {
        // Drehrichtung beim Ziehen gegenüber dem Original umgekehrt
        yaw += (e.clientX - pr[0]) * 0.008;
        pitch = Math.min(PMAX, Math.max(PMIN, pitch + (e.clientY - pr[1]) * 0.006));
      }
    }
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 2 && pinch0 > 0) {
      const q = [...ptrs.values()];
      const ratio = pinch0 / Math.max(1, Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]));
      if (state.page === "globe") gDist = Math.min(12, Math.max(2.2, gDist0 * ratio));
      else if (state.page === "space") sDist = Math.min(12, Math.max(1.8, sDist0 * ratio));
      else if (state.page === "hurricane") { if (hurricane()) hurricane().pinch(ratio); }
      else if (state.view === "cockpit") { /* 1st POV: kein Zoom */ }
      else dist = clampD(dist0 * ratio);
    }
  });
  const up = e => { ptrs.delete(e.pointerId); pinch0 = 0; };
  // Fährt die Maus über die Sonne, erscheint ihr Name
  const tip = document.createElement("div");
  tip.className = "cor-tip";
  tip.textContent = "Sonne";
  tip.hidden = true;
  W.appendChild(tip);
  function hideTip() { tip.hidden = true; }
  const tipV = new THREE.Vector3();
  W.addEventListener("pointermove", e => {
    if (ptrs.size || state.page !== "globe" || e.pointerType === "touch") { hideTip(); return; }
    tipV.copy(sunGroup.position).project(gCam);
    const r = W.getBoundingClientRect();
    const sx = ((tipV.x + 1) / 2) * r.width;
    const sy = ((1 - tipV.y) / 2) * r.height;
    const near = tipV.z < 1 && Math.hypot(e.clientX - r.left - sx, e.clientY - r.top - sy) < 22;
    tip.hidden = !near;
    if (near) {
      tip.style.left = `${sx}px`;
      tip.style.top = `${sy}px`;
    }
  });
  W.addEventListener("pointerleave", hideTip);
  W.addEventListener("pointerup", up);
  W.addEventListener("pointercancel", up);
  W.addEventListener("lostpointercapture", up);
  W.addEventListener("wheel", e => {
    e.preventDefault();
    if (state.page === "globe") gDist = Math.min(12, Math.max(2.2, gDist * Math.exp(e.deltaY * 0.001)));
    else if (state.page === "space") sDist = Math.min(12, Math.max(1.8, sDist * Math.exp(e.deltaY * 0.001)));
    else if (state.page === "hurricane") { if (hurricane()) hurricane().wheel(e.deltaY); }
    else if (state.view === "cockpit") { /* 1st POV: kein Zoom */ }
    else dist = clampD(dist * Math.exp(e.deltaY * 0.001));
  }, { passive: false });

  // ---------- Regler und Schalter ----------
  els.view.forEach(btn => btn.addEventListener("click", () => {
    if (btn.dataset.corView === state.view) return;
    viewFrom.pos.copy(cam.position);
    viewFrom.quat.copy(cam.quaternion);
    viewFrom.fov = cam.fov;
    viewBlend = 0;
    state.view = btn.dataset.corView;
    syncView();
    persist();
  }));
  els.scale.addEventListener("input", () => {
    state.scale = SCALE_EXAMPLE[Number(els.scale.value)];
    rebuildDyn();
    persist();
  });
  [["lat", els.lat], ["az", els.az]].forEach(([key, input]) => {
    input.addEventListener("input", () => {
      if (state.page === "space") {
        state.space[key] = Number(input.value);
        rebuildSpace();
      } else {
        state[key] = Number(input.value);
        rebuildDyn();
      }
      labels();
      persist();
    });
  });
  // Flugweite: Massstab und Boden hängen davon ab, darum höchstens einmal pro Bild neu aufbauen
  els.dist.addEventListener("input", () => {
    state.dist = Number(els.dist.value);
    els.distO.textContent = `${state.dist} km`;
    rebuildPending = true;
    persist();
  });
  els.sdist.addEventListener("input", () => {
    state.space.dist = Number(els.sdist.value);
    rebuildSpace();
    labels();
  });
  // Zeitraffer: ändert nur, wie schnell die Zeit im Bild läuft, nicht die Bahn
  els.sspeed.addEventListener("input", () => {
    state.space.speed = SPEED_SPACE[Number(els.sspeed.value)];
    labels();
  });
  els.tm.addEventListener("input", () => { tau = Number(els.tm.value) / 1000; setPlay(false); });
  els.play.addEventListener("click", () => {
    if (!playing && tau >= 1) tau = 0;
    setPlay(!playing);
  });
  els.vis.forEach(input => input.addEventListener("change", () => {
    state.vis[input.dataset.corT] = input.checked;
    applyVis();
    persist();
  }));
  els.pages.forEach(btn => btn.addEventListener("click", () => {
    if (btn.dataset.corPage !== "globe" && btn.dataset.corPage !== state.page) setPlay(false);   // Flug startet nie von selbst
    state.page = btn.dataset.corPage;
    syncPage();
    labels();
    persist();
  }));
  els.gplay.addEventListener("click", () => setGPlay(!gPlaying));
  els.gscale.addEventListener("input", () => {
    state.globe.scale = SCALE_GLOBE[Number(els.gscale.value)];
    els.gscaleO.textContent = `×${fmtK(state.globe.scale)}`;
    persist();
  });
  els.gvis.forEach(input => input.addEventListener("change", () => {
    state.globe[input.dataset.corG] = input.checked;
    applyVis();
    persist();
  }));

  els.reset.addEventListener("click", () => {
    const page = state.page;
    Object.assign(state, defaults());
    state.page = page;
    sky = skyNow();
    placeSun();
    spinAngle = sky.spin;
    gYaw = startYaw();
    gPitch = 0.28;
    gDist = 6.2;
    sYawOff = 0;
    sPitchOff = 0;
    sDist = 4.4;
    setGPlay(true);
    yaw = CHASE_YAW;
    pitch = 0.2;
    viewBlend = 1;
    dist = 16;
    lookYaw = 0;
    lookPitch = 0;
    fov = 60;
    tau = 0;
    p = params();
    rebuildStatic();
    rebuildDyn();
    setPlay(false);
    if (hooks.hurricane) hooks.hurricane.reset();
    syncPage();
    persist();
  });

  p = params();
  rebuildStatic();
  rebuildDyn();
  setPlay(false);
  syncPage();
  new ResizeObserver(() => { sized = resize(); }).observe(W);
  window.LinlabCoriolis = {
    render,
    // Bausteine für Seiten in eigenen Dateien
    kit: { THREE, K, R, W, COL, FONT, txt, makeArrow, makeStars, onSphere, segments, ICON_PLAY, ICON_PAUSE,
      hud: () => els.hud, active: () => state.page === "hurricane" && !panel.hidden && root.classList.contains("applications-active") },
    register(name, impl) {
      hooks[name] = impl;
      sized = false;
      applyVis();
    },
    refreshVis: () => applyVis()
  };
})();
