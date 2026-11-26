(() => {
  "use strict";

  // PCA: Hauptrichtungen einer Punktwolke.
  // Die Richtungen b₁, b₂ (, b₃) bilden immer eine Orthonormalbasis und werden nur über Winkel eingestellt.
  // Koordinaten eines Punkts: cₖ = bₖ · (x − o), o = Ursprung der Basis.
  // Fehler (MSE) = mittlerer quadratischer Abstand
  //   2D: zur Geraden entlang b₁ (Richtung b₂) · 3D: zur Ebene aus b₁ und b₂ (Richtung b₃).
  // «Schritt» macht einen Gradientenschritt auf den Winkeln (wie beim Training eines Modells).
  // «Ausreisser» setzt eine enge Wolke (Anzahl per Regler) dorthin, wo sie die Hauptrichtung am stärksten verdreht.
  // Die Basis hat einen eigenen Ursprung o: bei einer neuen Wolke im Schwerpunkt, danach verschiebt ihn das Training
  // (senkrecht zur Geraden bzw. Ebene), unabhängig vom festen Koordinatensystem x, y (, z).
  // Bei einer neuen Wolke sind die Streifen unten leer. «Schritt» zeigt vor dem ersten Schritt eine Einführung
  // zum Durchklicken, Komponente um Komponente: Lote auf die Gerade bₖ, dann Flug in den Streifen.
  // «Train» überspringt sie: die Streifen werden von links nach rechts eingeblendet, dann wird trainiert.

  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="pca"]');
  const canvas = root.querySelector("#pca-canvas");
  const S = K.surface(canvas);
  const saved = K.store("linlab-pca-v1");

  const DEG = Math.PI / 180;
  const VIEW2 = 5;
  const MAX_POINTS = 300;
  const STEP_MS = 1000;   // Dauer eines Schritts: das Koordinatensystem dreht sich ruhig in die neue Lage

  // ---------- Vektoren ----------
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const scale = (a, s) => a.map(x => x * s);
  const len = a => Math.sqrt(dot(a, a));
  const unit = a => { const l = len(a); return l > 1e-12 ? scale(a, 1 / l) : a; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const round2 = v => Math.round(v * 100) / 100;
  const randn = () => {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // ---------- Zufallswolken ----------
  // Wirklich zufällig: Richtung und Streuung jeder Achse werden ausgewürfelt (0.3 bis 2.0),
  // unabhängig von der gewählten Form. Die Wolke kann also
  // länglich, flach oder fast rund sein, und der kleinste Fehler kann auch gross sein.
  const randomSpread = () => 0.3 + Math.random() * 1.7;
  const between = (lo, hi) => lo + Math.random() * (hi - lo);
  // Optional eine Vorzugsform: «eher linear» = eine lange Achse, «eher planar» = zwei lange, eine kurze.
  function spreads(d) {
    if (state.shape === "linear") return [between(1.7, 2.2), ...Array.from({ length: d - 1 }, () => between(0.2, 0.5))];
    if (state.shape === "planar" && d === 3) return [between(1.6, 2.2), between(1.2, 1.8), between(0.15, 0.4)];
    return Array.from({ length: d }, randomSpread);
  }
  function cloud2(n) {
    const phi = Math.random() * Math.PI;
    const d = [Math.cos(phi), Math.sin(phi)];
    const e = [-d[1], d[0]];
    const sd = spreads(2);
    const c = [(Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2];
    return Array.from({ length: n }, () => {
      const a = randn() * sd[0];
      const b = randn() * sd[1];
      return [0, 1].map(j => round2(K.clamp(c[j] + a * d[j] + b * e[j], -VIEW2 + 0.2, VIEW2 - 0.2)));
    });
  }
  function randomUnit3() {
    let v;
    do { v = [randn(), randn(), randn()]; } while (len(v) < 1e-6);
    return unit(v);
  }
  function cloud3(n) {
    const u = randomUnit3();
    let w = randomUnit3();
    w = unit(sub(w, scale(u, dot(w, u))));
    const nrm = cross(u, w);
    const sd = spreads(3);
    return Array.from({ length: n }, () => {
      const a = randn() * sd[0];
      const b = randn() * sd[1];
      const c = randn() * sd[2];
      return [0, 1, 2].map(j => round2(K.clamp(a * u[j] + b * w[j] + c * nrm[j], -6, 6)));
    });
  }

  const state = { shape: "random" };
  const defaults = () => {
    const points2 = cloud2(40);
    const points3 = cloud3(40);
    return {
      dim: 2, count: 40, shape: "random", theta: 20, alpha: 30, beta: 25, errors: true,
      yaw: 0.7, pitch: 0.35, points2, points3, oc2: null, oc3: null, outCount: 10,
      o2: meanOf(points2, 2), o3: meanOf(points3, 3)   // Ursprung der Basis, anfangs im Schwerpunkt
    };
  };
  Object.assign(state, defaults());
  const validPt = (p, d) => Array.isArray(p) && p.length === d && p.every(Number.isFinite) && p.every(v => Math.abs(v) < 50);
  const validPts = (list, d) => Array.isArray(list) && list.length <= MAX_POINTS && list.every(p => validPt(p, d));
  // Ausreisserwolke: Mittelpunkt c und Abweichungen o der einzelnen Punkte
  const validCloud = (oc, d) => Boolean(oc) && validPt(oc.c, d) && Array.isArray(oc.o) && oc.o.length >= 1 && oc.o.length <= 50
    && oc.o.every(q => validPt(q, d));
  (() => {
    const s = saved.load();
    if (!s) return;
    state.dim = s.dim === 3 ? 3 : 2;
    state.count = Math.round(K.num(s.count, 2, 200, state.count));
    state.theta = K.num(s.theta, 0, 180, state.theta);
    state.alpha = K.num(s.alpha, 0, 360, state.alpha);
    state.beta = K.num(s.beta, -90, 90, state.beta);
    state.errors = K.bool(s.errors, state.errors);
    state.shape = K.oneOf(s.shape, ["random", "linear", "planar"], state.shape);
    if (state.dim === 2 && state.shape === "planar") state.shape = "random";
    state.yaw = K.num(s.yaw, -20, 20, state.yaw);
    state.pitch = K.num(s.pitch, -0.2, 1.4, state.pitch);
    if (validPts(s.points2, 2)) state.points2 = s.points2;
    if (validPts(s.points3, 3)) state.points3 = s.points3;
    state.outCount = Math.round(K.num(s.outCount, 1, 50, state.outCount));
    if (validCloud(s.oc2, 2)) state.oc2 = s.oc2;
    if (validCloud(s.oc3, 3)) state.oc3 = s.oc3;
    state.o2 = validPt(s.o2, 2) ? s.o2 : meanOf(state.points2, 2);
    state.o3 = validPt(s.o3, 3) ? s.o3 : meanOf(state.points3, 3);
  })();
  const persist = () => saved.save(state);

  // ---------- Rechnen ----------
  // Alle Punkte: die eigene Wolke, danach eine allfällige Ausreisserwolke
  const own = () => (state.dim === 2 ? state.points2 : state.points3);
  const cloudKey = () => (state.dim === 2 ? "oc2" : "oc3");
  const cloud = () => state[cloudKey()];
  const pts = () => (cloud() ? own().concat(cloud().o.map(d => add(cloud().c, d))) : own());
  const isOut = i => Boolean(cloud()) && i >= own().length;
  const origin = () => (state.dim === 2 ? state.o2 : state.o3);
  const setOrigin = o => { if (state.dim === 2) state.o2 = o; else state.o3 = o; };
  const keep = () => (state.dim === 2 ? 1 : 2);   // 2D: Gerade entlang b₁ · 3D: Ebene aus b₁ und b₂
  const params = () => (state.dim === 2 ? [state.theta * DEG] : [state.alpha * DEG, state.beta * DEG]);
  function frameFrom(v) {
    if (state.dim === 2) {
      const t = v[0];
      return [[Math.cos(t), Math.sin(t)], [-Math.sin(t), Math.cos(t)]];
    }
    const [a, b] = v;
    return [
      [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)],
      [-Math.sin(a), Math.cos(a), 0],
      [-Math.sin(b) * Math.cos(a), -Math.sin(b) * Math.sin(a), Math.cos(b)]
    ];
  }
  function setParams(v) {
    if (state.dim === 2) {
      state.theta = ((v[0] / DEG) % 180 + 180) % 180;
    } else {
      state.alpha = ((v[0] / DEG) % 360 + 360) % 360;
      state.beta = K.clamp(v[1] / DEG, -90, 90);
    }
  }
  function meanOf(P, d) {
    if (!P.length) return new Array(d).fill(0);
    return Array.from({ length: d }, (_, j) => P.reduce((s, p) => s + p[j], 0) / P.length);
  }
  // Streumatrix Σ (x − m)(x − m)ᵀ
  function scatter(P, m) {
    const d = m.length;
    const M = Array.from({ length: d }, () => new Array(d).fill(0));
    P.forEach(p => {
      const q = sub(p, m);
      for (let i = 0; i < d; i += 1) for (let j = 0; j < d; j += 1) M[i][j] += q[i] * q[j];
    });
    return M;
  }
  const quad = (M, b) => dot(b, M.map(row => dot(row, b)));
  // Eigenwerte und Eigenvektoren einer symmetrischen 2×2- oder 3×3-Matrix (Jacobi), absteigend
  function eigen(M) {
    const n = M.length;
    const A = M.map(r => r.slice());
    const V = M.map((r, i) => r.map((_, j) => (i === j ? 1 : 0)));
    for (let sweep = 0; sweep < 60; sweep += 1) {
      let off = 0;
      for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) off += A[i][j] ** 2;
      if (off < 1e-20) break;
      for (let p = 0; p < n; p += 1) {
        for (let q = p + 1; q < n; q += 1) {
          if (Math.abs(A[p][q]) < 1e-15) continue;
          const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
          const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
          const c = 1 / Math.sqrt(t * t + 1);
          const s = t * c;
          for (let k = 0; k < n; k += 1) {
            const akp = A[k][p];
            const akq = A[k][q];
            A[k][p] = c * akp - s * akq;
            A[k][q] = s * akp + c * akq;
            const vkp = V[k][p];
            const vkq = V[k][q];
            V[k][p] = c * vkp - s * vkq;
            V[k][q] = s * vkp + c * vkq;
          }
          for (let k = 0; k < n; k += 1) {
            const apk = A[p][k];
            const aqk = A[q][k];
            A[p][k] = c * apk - s * aqk;
            A[q][k] = s * apk + c * aqk;
          }
        }
      }
    }
    return A.map((r, i) => ({ value: r[i], vector: V.map(row => row[i]) })).sort((a, b) => b.value - a.value);
  }

  let cache = null;
  function data() {
    if (cache) return cache;
    const P = pts();
    const d = state.dim;
    const m = meanOf(P, d);
    const M = scatter(P, m);
    const T = M.reduce((s, r, i) => s + r[i], 0);
    cache = { P, m, M, T };
    return cache;
  }
  const invalidate = () => { cache = null; };
  // Streumatrix um den Ursprung o der Basis: Σ (x − o)(x − o)ᵀ = M + n (m − o)(m − o)ᵀ
  function scatterAt(o) {
    const { P, m, M } = data();
    const q = sub(m, o);
    return M.map((row, i) => row.map((v, j) => v + P.length * q[i] * q[j]));
  }
  // Fehler (MSE): mittlerer quadratischer Abstand der Punkte zur Geraden (2D) bzw. Ebene (3D) durch o
  function errorWith(Mo, B) {
    const n = data().P.length;
    return n ? B.slice(keep()).reduce((s, b) => s + quad(Mo, b), 0) / n : 0;
  }
  const errorAt = (v, o = origin()) => errorWith(scatterAt(o), frameFrom(v));
  // Koordinaten cₖ = bₖ · (x − o). Für das Zeichnen ist m hier der Ursprung der Basis, mean der Schwerpunkt.
  function current() {
    const { P, m: mean } = data();
    const o = origin();
    const B = frameFrom(params());
    const C = P.map(p => B.map(b => dot(b, sub(p, o))));
    const Mo = scatterAt(o);
    const To = Mo.reduce((s, r, i) => s + r[i], 0);
    const shares = B.map(b => (To > 1e-12 ? quad(Mo, b) / To : 0));
    return { P, m: o, mean, B, C, shares, err: errorWith(Mo, B) };
  }

  // ---------- Ausreisserwolke ----------
  // Ihr Mittelpunkt kommt dorthin, wo sie die beste Gerade (2D) bzw. die Normale der besten Ebene (3D) am stärksten
  // verdreht; unter gleich starken Orten der nächste beim Schwerpunkt.
  const CLOUD_SD = 0.35;
  const cloudOffsets = (k, d) => Array.from({ length: k }, () => Array.from({ length: d }, () => round2(randn() * CLOUD_SD)));
  function placeCloud(k) {
    const P = own();
    const d = state.dim;
    if (P.length < 2) return d === 2 ? [3.2, -3] : [3, -3, 2];
    const m = meanOf(P, d);
    const M = scatter(P, m);
    const w = (P.length * k) / (P.length + k);   // k Punkte bei x: Streumatrix + nk/(n+k) (x − m)(x − m)ᵀ
    const ref = eigen(M)[d === 3 ? 2 : 0].vector;
    const candidates = [];
    if (d === 2) {
      for (let x = -4; x <= 4; x += 0.5) for (let y = -4; y <= 4; y += 0.5) candidates.push([x, y]);
    } else {
      const N = 400;
      for (let i = 0; i < N; i += 1) {
        const z = 1 - (2 * (i + 0.5)) / N;
        const r = Math.sqrt(1 - z * z);
        const phi = i * Math.PI * (3 - Math.sqrt(5));
        candidates.push(add(m, [4.5 * r * Math.cos(phi), 4.5 * r * Math.sin(phi), 4.5 * z]).map(v => K.clamp(v, -5, 5)));
      }
    }
    const scored = candidates.map(x => {
      const q = sub(x, m);
      if (len(q) < 2.5) return null;
      const M2 = M.map((row, i) => row.map((v, j) => v + w * q[i] * q[j]));
      return { x, turn: 1 - Math.abs(dot(eigen(M2)[d === 3 ? 2 : 0].vector, ref)), dist: len(q) };
    }).filter(Boolean);
    if (!scored.length) return candidates[0].map(round2);
    const top = Math.max(...scored.map(o => o.turn));
    const best = scored.filter(o => o.turn >= top - 0.02).reduce((a, b) => (b.dist < a.dist ? b : a));
    return best.x.map(round2);
  }

  // ---------- Einführung: woher die Streifen kommen ----------
  const GLIDE_MS = 1800;   // Kopien gleiten senkrecht auf die Gerade bₖ (langsam, damit man folgen kann)
  const PAUSE_MS = 300;
  const FLY_MS = 1200;     // und fliegen dann in den Streifen bₖ
  const shown = { 2: 0, 3: 0 };   // wie viele Streifen (b₁, b₂, …) pro Raum schon gezeigt sind
  // intro: { anim: null | { js, start, part }, held }
  //   part "glide": Kopien gleiten aufs Lot und bleiben dort (held), erst der nächste Klick überträgt sie ("fly").
  //        So läuft b₁ in zwei Klicks, b₂ und b₃ je in einem ("both").
  let intro = null;
  const shownNow = () => shown[state.dim];
  // «Train» mit noch leeren Streifen: sie werden von links nach rechts eingeblendet (b₁, b₂, b₃ leicht versetzt)
  const REVEAL_MS = 900;
  const REVEAL_STAGGER = 200;
  let reveal = null;   // { start, from }
  const revealProgress = (j, now) => K.ease(K.clamp((now - reveal.start - (j - reveal.from) * REVEAL_STAGGER) / REVEAL_MS, 0, 1));
  const revealDone = now => now - reveal.start >= REVEAL_MS + (state.dim - 1 - reveal.from) * REVEAL_STAGGER;
  function introPhase(now) {
    const a = intro && intro.anim;
    if (!a) return null;
    const e = now - a.start;
    const ease = ms => K.ease(K.clamp(e / ms, 0, 1));
    if (a.part === "glide") return { glide: ease(GLIDE_MS), fly: 0, done: e >= GLIDE_MS };
    if (a.part === "fly") return { glide: 1, fly: ease(FLY_MS), done: e >= FLY_MS };
    return {
      glide: ease(GLIDE_MS),
      fly: K.ease(K.clamp((e - GLIDE_MS - PAUSE_MS) / FLY_MS, 0, 1)),
      done: e >= GLIDE_MS + PAUSE_MS + FLY_MS
    };
  }

  // ---------- Schritt der Suche ----------
  let stepAnim = null;
  let stepCount = 0;
  // Fehlerverlauf (MSE) vor dem ersten und nach jedem weiteren Schritt. Ändern sich die Punkte während
  // des Trainings, beginnt der nächste Schritt beim neuen Fehler: man sieht den Sprung und wie er wieder sinkt.
  let history = [];
  function resetSearch() {
    stepAnim = null;
    stepCount = 0;
    history = [];
  }
  function recordHistory(f) {
    history.push(f);
    if (history.length > 2000) history.shift();
  }
  // Ein Schritt: Richtung des steilsten Abstiegs bestimmen, entlang dieser Richtung das Minimum suchen
  // und davon 70 % gehen. So bleiben mehrere sichtbare Schritte, und die Suche kommt sicher ans Ziel.
  // 2D: auf dem Winkel θ.
  // 3D: direkt auf der Kugel für die Normale u = b₃ der Ebene aus b₁ und b₂.
  //     Über die Winkel α, β hätte die Suche bei β = ±90° einen toten Punkt: dort bewirkt α nichts,
  //     und über den Pol hinaus geht es nicht. Danach werden α und β aus u zurückgerechnet.
  const keyDir = B => B[2];
  function keyError(u, Mo) {
    const n = data().P.length;
    if (!n) return 0;
    const tr = Mo.reduce((s, r, i) => s + r[i], 0);
    return quad(Mo, u) / n;
  }
  const wrapPi = a => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  // Winkel (α, β) mit b₃ = ±u; von den Möglichkeiten die, die am nächsten bei `near` liegt.
  // b₃ = (−sin β cos α, −sin β sin α, cos β), also cos β = u_z ≥ 0 (sonst −u nehmen).
  function paramsFromKey(u, near) {
    const w = u[2] >= 0 ? u : scale(u, -1);
    const r = Math.hypot(w[0], w[1]);
    const b = Math.acos(K.clamp(w[2], -1, 1));
    const cands = r < 1e-9 ? [[near[0], 0]] : [[Math.atan2(-w[1], -w[0]), b], [Math.atan2(w[1], w[0]), -b]];
    const dist = v => Math.abs(wrapPi(v[0] - near[0])) + Math.abs(v[1] - near[1]);
    return cands.reduce((best, v) => (dist(v) < dist(best) ? v : best));
  }
  // Punkt auf dem Grosskreis durch u in Richtung d, Winkel t
  const geo = (u, d, t) => add(scale(u, Math.cos(t)), scale(d, Math.sin(t)));
  // Ein Schritt dreht die Basis (wie bisher) und verschiebt danach ihren Ursprung o senkrecht zur Geraden
  // in Richtung Schwerpunkt, ebenfalls 70 % des Wegs. Längs der Geraden ändert eine
  // Verschiebung den Fehler nicht, dort bleibt o.
  function doStep() {
    if (stepAnim) return;
    const v = params();
    const o = origin();
    const Mo = scatterAt(o);
    const before = errorWith(Mo, frameFrom(v));
    const start = performance.now();
    let rot;
    let v1 = v;
    if (state.dim === 2) {
      const f = t => errorWith(Mo, frameFrom([t]));
      const h = 1e-4;
      const g = (f(v[0] + h) - f(v[0] - h)) / (2 * h);
      let to = v;
      if (Math.abs(g) > 1e-12) {
        const dir = -Math.sign(g);
        let bestT = 0;
        let bestF = before;
        for (let t = 0.5 * DEG; t <= 90 * DEG; t += 0.5 * DEG) {
          const ft = f(v[0] + dir * t);
          if (ft < bestF) { bestF = ft; bestT = t; }
        }
        to = [v[0] + dir * 0.7 * bestT];
      }
      rot = { from: v, to };
      v1 = to;
    } else {
      const u = keyDir(frameFrom(v));
      // Gefälle des Fehlers: ∇ = ∓2·Mo·u/n, davon nur der Teil senkrecht zu u (entlang der Kugel)
      let g = scale(Mo.map(row => dot(row, u)), 2);
      g = sub(g, scale(u, dot(g, u)));
      const gl = len(g);
      let d = u;
      let turn = 0;
      if (gl > 1e-9) {
        d = scale(g, -1 / gl);
        let bestT = 0;
        let bestF = before;
        for (let t = 0.5 * DEG; t <= 90 * DEG; t += 0.5 * DEG) {
          const ft = keyError(geo(u, d, t), Mo);
          if (ft < bestF) { bestF = ft; bestT = t; }
        }
        turn = 0.7 * bestT;
      }
      rot = { u, d, turn };
      v1 = paramsFromKey(geo(u, d, turn), v);
    }
    // Verschiebung des Ursprungs: nur in den weggelassenen Richtungen der neuen Basis
    const { m } = data();
    const shift = frameFrom(v1).slice(keep()).reduce((acc, b) => add(acc, scale(b, 0.7 * dot(b, sub(m, o)))), new Array(state.dim).fill(0));
    stepAnim = { ...rot, oFrom: o.slice(), oTo: add(o, shift), start };
    if (!history.length || Math.abs(history[history.length - 1] - before) > 1e-9) history.push(before);
    stepCount += 1;
  }

  // ---------- Bedienelemente ----------
  const els = {
    dim: [...root.querySelectorAll("[data-pca-dim]")],
    angleHost: root.querySelector("#pca-angle-host"),
    countHost: root.querySelector("#pca-count-host"),
    step: root.querySelector("#pca-step"),
    train: root.querySelector("#pca-train"),
    score: root.querySelector("#pca-score"),
    random: root.querySelector("#pca-random"),
    shape: [...root.querySelectorAll("[data-pca-shape]")],
    clear: root.querySelector("#pca-clear"),
    outlier: root.querySelector("#pca-outlier"),
    spark: root.querySelector("#pca-spark"),
    errors: root.querySelector("#pca-errors"),
    frame: root.querySelector("#pca-frame"),
    metrics: [1, 2, 3, 4].map(i => root.querySelector(`#pca-m${i}`)),
    reset: root.querySelector("#pca-reset")
  };

  let angleSliders = [];
  function buildAngleSliders() {
    els.angleHost.innerHTML = "";
    const specs = state.dim === 2
      ? [{ key: "theta", label: "Winkel θ von b₁", min: 0, max: 180 }]
      : [{ key: "alpha", label: "Drehung α", min: 0, max: 360 }, { key: "beta", label: "Neigung β", min: -90, max: 90 }];
    angleSliders = specs.map(spec => {
      const sl = K.slider({
        label: spec.label, min: spec.min, max: spec.max, step: 0.5, value: state[spec.key],
        format: v => `${K.fmt(v, 1)}°`,
        onInput: v => { setTrain(false); stopIntro(); state[spec.key] = v; resetSearch(); changed(); }
      });
      sl.key = spec.key;
      els.angleHost.appendChild(sl.el);
      return sl;
    });
  }
  const syncAngleSliders = () => angleSliders.forEach(sl => sl.set(state[sl.key]));

  // Mindestens so viele Punkte wie Dimensionen: 2 in 2D, 3 in 3D
  const minCount = () => state.dim;
  const countSlider = K.slider({
    label: "Anzahl", min: minCount(), max: 200, step: 1, value: state.count,
    format: v => String(v),
    onInput: v => { state.count = v; persist(); }
  });
  els.countHost.appendChild(countSlider.el);
  // Grösse der Ausreisserwolke; eine vorhandene Wolke ändert sich sofort (gleicher Ort), das Training läuft weiter
  const outSlider = K.slider({
    label: "Ausreisser", min: 1, max: 50, step: 1, value: state.outCount,
    format: v => String(v),
    onInput: v => {
      state.outCount = v;
      const oc = cloud();
      if (!oc) { persist(); return; }
      oc.o = v < oc.o.length ? oc.o.slice(0, v) : oc.o.concat(cloudOffsets(v - oc.o.length, state.dim));
      if (picked >= own().length + v) picked = -1;
      changed();
    }
  });
  els.countHost.appendChild(outSlider.el);

  function syncControls() {
    els.dim.forEach(btn => btn.setAttribute("aria-pressed", String(Number(btn.dataset.pcaDim) === state.dim)));
    els.clear.hidden = state.dim !== 2;
    els.shape.forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.pcaShape === state.shape));
      if (btn.dataset.pcaShape === "planar") btn.hidden = state.dim !== 3;
    });
    els.errors.checked = state.errors;
    els.outlier.setAttribute("aria-pressed", String(Boolean(cloud())));
    countSlider.setRange(minCount(), 200);
    if (state.count < minCount()) state.count = minCount();
    countSlider.set(state.count);
    outSlider.set(state.outCount);
    syncAngleSliders();
  }

  const pct = v => `${K.fmt(v * 100, 1)} %`;

  function syncText() {
    const cur = current();
    const n = cur.P.length;
    const names = ["b₁", "b₂", "b₃"];
    els.metrics.forEach((el, i) => {
      const box = el.parentElement;
      if (i < state.dim) {
        box.hidden = false;
        box.querySelector("span").textContent = `Anteil entlang ${names[i]}`;
        el.textContent = n >= 2 && i < shownNow() ? pct(cur.shares[i]) : "–";
        box.classList.toggle("is-dimmed", false);
      } else if (i === 3) {
        box.hidden = false;
        box.querySelector("span").textContent = "Fehler";
        el.textContent = n >= 2 ? K.fmt(cur.err, 3) : "–";
      } else {
        box.hidden = true;
      }
    });
    // unter dem Verlauf nur die Anzahl Schritte
    els.score.textContent = n >= 2 ? `Schritt ${stepCount}` : "";
    drawSpark(cur);
  }

  // Fehlerverlauf im Bereich «Training»: ein Punkt pro Schritt.
  // Während ein Schritt läuft, wandert der letzte Punkt mit.
  function drawSpark(cur) {
    const el = els.spark;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(r.width * dpr);
    const ph = Math.round(r.height * dpr);
    if (el.width !== pw || el.height !== ph) { el.width = pw; el.height = ph; }
    const ctx = el.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    if (cur.P.length < 2) return;
    const c = K.palette();
    const now = cur.err;
    const vals = history.length ? history.slice() : [now];
    const xs = vals.map((_, i) => i);
    if (stepAnim && Math.abs(now - vals[vals.length - 1]) > 1e-7) {
      vals.push(now);
      xs.push(xs.length - 1 + K.clamp((performance.now() - stepAnim.start) / STEP_MS, 0, 1));
    }
    // Höhe vom kleinsten bis zum grössten Wert, wie bei einer Lernkurve; links stehen die beiden Werte
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const flat = hi - lo < 1e-9;
    ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const texts = (flat ? [hi] : [hi, lo]).map(f => K.fmt(f, 3));
    const left = Math.round(Math.max(...texts.map(t => ctx.measureText(t).width)) + 8);
    const slots = Math.max(vals.length, 10);
    const pad = 6;
    const X = i => left + 7 + (i / (slots - 1)) * (r.width - left - 7 - pad);
    const Y = f => (flat ? r.height / 2 : r.height - pad - ((f - lo) / (hi - lo)) * (r.height - 2 * pad));
    ctx.fillStyle = c.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(texts[0], left - 4, Y(hi));
    if (!flat) ctx.fillText(texts[1], left - 4, Y(lo));
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = c.axis;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left + 0.5, 1);
    ctx.lineTo(left + 0.5, r.height - 1);
    ctx.stroke();
    ctx.globalAlpha = 1;
    const col = errorColor(c);
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    vals.forEach((f, i) => (i ? ctx.lineTo(X(xs[i]), Y(f)) : ctx.moveTo(X(xs[i]), Y(f))));
    ctx.stroke();
    vals.forEach((f, i) => {
      ctx.beginPath();
      ctx.arc(X(xs[i]), Y(f), i === vals.length - 1 ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function changed() {
    invalidate();
    syncControls();
    syncText();
    dirty = true;
    persist();
  }

  // ---------- Zeichnen ----------
  let dirty = true;
  let hover = -1;
  let showFrame = false;   // Koordinatensystem der Regression sichtbar
  let picked = -1;   // per Klick ausgewählter Punkt; bleibt bis zum Klick ins Leere
  let drag = null;

  function layout() {
    const k = S.k();
    const pad = 12;
    const rows = state.dim;
    const stripH = 46 * k;
    const stripsH = rows * stripH + 8;
    const main = { x: pad, y: pad, w: S.w - 2 * pad, h: S.h - 2 * pad - stripsH - 8 };
    const strips = Array.from({ length: rows }, (_, i) => ({ x: pad, y: main.y + main.h + 8 + i * stripH, w: S.w - 2 * pad, h: stripH - 6 }));
    return { main, strips };
  }
  const colors = c => [c.teal, c.orange, c.gold];
  const errorColor = c => (state.dim === 2 ? c.orange : c.gold);
  const DASH = { alpha: 0.6, dash: [10, 7] };
  // Markierte Punkte: der per Klick ausgewählte (bleibt) und der unter der Maus bzw. der, der gerade gezogen wird
  const active = () => (drag && drag.moved && (drag.type === "point" || drag.type === "cloud") ? drag.idx : hover);
  const marks = () => [picked, active()].filter((i, k, a) => i >= 0 && i < pts().length && a.indexOf(i) === k);
  // Reihenfolge beim Zeichnen: gewöhnliche Punkte, dann die Ausreisser, zuletzt die markierten (liegen obenauf)
  function onTop(order, mk) {
    const rest = order.filter(i => !mk.includes(i) && !isOut(i));
    order.forEach(i => { if (isOut(i) && !mk.includes(i)) rest.push(i); });
    mk.forEach(i => { if (order.includes(i)) rest.push(i); });
    return rest;
  }
  const indices = n => Array.from({ length: n }, (_, i) => i);
  // Punkt mit weissem Rand, damit er sich von Nachbarn abhebt
  function ringDot(x, y, color, radius) {
    K.dot(S, x, y, "#ffffff", radius + 1.6);
    K.dot(S, x, y, color, radius);
  }
  // Ausreisser (violett) und markierte Punkte (dunkel) gross mit weissem Rand; der ausgewählte zusätzlich mit Ring
  function specialDot(x, y, i, mk, c, radius) {
    const col = isOut(i) ? c.violet : c.ink;
    ringDot(x, y, col, radius);
    if (i !== picked) return;
    const ctx = S.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, (radius + 5) * S.k(), 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.restore();
  }

  // 2D: fester Bildausschnitt (−5…5) mit festen Achsen; die Basis bewegt sich unabhängig davon
  function view2D(box) {
    const v = K.view(box, [-VIEW2, VIEW2], [-VIEW2, VIEW2], { equal: true });
    return { v, at: q => [v.X(q[0]), v.Y(q[1])], from: (x, y) => [v.fromX(x), v.fromY(y)] };
  }

  function drawMain2D(box, c, cur) {
    const k = S.k();
    const ctx = S.ctx;
    const { v, at } = view2D(box);
    K.grid(S, v, c, { xStep: 1, yStep: 1 });
    const { m, B, C, P } = cur;
    const far = 20;
    ctx.save();
    K.clip(ctx, box);
    // Beide Hauptrichtungen als gestrichelte Geraden durch den Ursprung der Basis
    if (showFrame) [0, 1].forEach(j => K.line(S, at(sub(m, scale(B[j], far))), at(add(m, scale(B[j], far))), colors(c)[j], 2, DASH));
    const mk = marks();
    const order = onTop(indices(P.length), mk);
    if (state.errors && showFrame) {
      order.forEach(i => {
        K.line(S, at(P[i]), at(add(m, scale(B[0], C[i][0]))), errorColor(c), mk.includes(i) ? 3 : 1.8, { alpha: 0.75 });
      });
    }
    order.forEach(i => {
      const q = at(P[i]);
      if (mk.includes(i) || isOut(i)) specialDot(q[0], q[1], i, mk, c, mk.includes(i) ? 6.5 : 5);
      else K.dot(S, q[0], q[1], c.ink, 4.5);
    });
    ctx.restore();
    if (P.length && showFrame) {
      const o = at(m);
      [0, 1].forEach(j => {
        K.arrow(S, o, at(add(m, scale(B[j], 1.7))), colors(c)[j], 4);
        const lab = at(add(m, scale(B[j], 2.3)));
        K.pill(S, ["b₁", "b₂"][j], lab[0], lab[1], colors(c)[j], c, { size: 15 });
      });
      ctx.save();
      ctx.beginPath();
      ctx.arc(o[0], o[1], 5 * k, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = c.ink;
      ctx.stroke();
      ctx.restore();
    }
  }

  const projScale = box => Math.min(box.w, box.h) / 12.5;
  // 3D: die Ansicht dreht um den Schwerpunkt der eigenen Wolke. Die Ausreisserwolke verschiebt sie nicht.
  function projector(box) {
    const m = meanOf(own(), 3);
    const sc = projScale(box);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const cyw = Math.cos(state.yaw);
    const syw = Math.sin(state.yaw);
    const cp = Math.cos(state.pitch);
    const sp = Math.sin(state.pitch);
    return p => {
      const x = p[0] - m[0];
      const y = p[1] - m[1];
      const z = p[2] - m[2];
      const rx = x * cyw - y * syw;
      const ry = x * syw + y * cyw;
      return [cx + rx * sc, cy - (z * cp + ry * sp) * sc, ry * cp - z * sp];
    };
  }

  function drawMain3D(box, c, cur) {
    const k = S.k();
    const ctx = S.ctx;
    const P3 = projector(box);
    const { m, B, C, P } = cur;
    ctx.save();
    K.clip(ctx, box);
    // Koordinatenachsen durch den Ursprung
    [[[5, 0, 0], "x"], [[0, 5, 0], "y"], [[0, 0, 5], "z"]].forEach(([e, name]) => {
      K.line(S, P3(scale(e, -1)), P3(e), c.axis, 1.2, { alpha: 0.45 });
      const s = P3(scale(e, 1.08));
      K.label(S, name, s[0], s[1], c.muted, { size: 13, align: "center" });
    });
    // Ebene aus b₁ und b₂ durch den Ursprung der Basis
    if (showFrame) {
      const R = 4.5;
      const corner = (a, t) => P3(add(m, add(scale(B[0], a * R), scale(B[1], t * R))));
      const quadPts = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      ctx.beginPath();
      quadPts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.closePath();
      ctx.fillStyle = c.teal;
      ctx.globalAlpha = 0.1;
      ctx.fill();
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = c.teal;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
      for (let t = -2; t <= 2; t += 1) {
        K.line(S, corner(-1, t / 3), corner(1, t / 3), c.teal, 1, { alpha: 0.2 });
        K.line(S, corner(t / 3, -1), corner(t / 3, 1), c.teal, 1, { alpha: 0.2 });
      }
    }
    // Alle drei Hauptrichtungen als gestrichelte Geraden durch den Ursprung der Basis
    if (showFrame) [0, 1, 2].forEach(j => K.line(S, P3(add(m, scale(B[j], -9))), P3(add(m, scale(B[j], 9))), colors(c)[j], 2, DASH));
    // Punkte von hinten nach vorne; Ausreisser und gewählter Punkt zuletzt
    const screen = P.map(p => P3(p));
    const mk = marks();
    const order = onTop(indices(P.length).sort((a, b) => screen[b][2] - screen[a][2]), mk);
    const depths = screen.map(s => s[2]);
    const dMin = Math.min(...depths, 0);
    const dMax = Math.max(...depths, 1);
    order.forEach(i => {
      const p = P[i];
      const s = screen[i];
      if (state.errors && showFrame) {
        const keepDirs = keep();
        let foot = m.slice();
        for (let j = 0; j < keepDirs; j += 1) foot = add(foot, scale(B[j], C[i][j]));
        const f = P3(foot);
        K.line(S, [s[0], s[1]], [f[0], f[1]], errorColor(c), mk.includes(i) ? 3 : 1.6, { alpha: 0.7 });
      }
      if (mk.includes(i) || isOut(i)) {
        specialDot(s[0], s[1], i, mk, c, mk.includes(i) ? 6.5 : 5);
      } else {
        const near = 1 - (s[2] - dMin) / (dMax - dMin || 1);
        ctx.save();
        ctx.globalAlpha = 0.45 + 0.55 * near;
        K.dot(S, s[0], s[1], c.ink, 3.5 + 1.5 * near);
        ctx.restore();
      }
      p.screen = s;
    });
    ctx.restore();
    if (!showFrame) return;
    const o = P3(m);
    [0, 1, 2].forEach(j => {
      const tip = P3(add(m, scale(B[j], 1.9)));
      K.arrow(S, [o[0], o[1]], [tip[0], tip[1]], colors(c)[j], 4);
      const lab = P3(add(m, scale(B[j], 2.5)));
      K.pill(S, ["b₁", "b₂", "b₃"][j], lab[0], lab[1], colors(c)[j], c, { size: 15 });
    });
  }

  // Massstab der Streifen: alle gleich, so dass alle Koordinaten Platz haben
  function stripViews(strips, cur) {
    const labelW = 54 * S.k();
    // fester Massstab pro Wolke: grösster Abstand zum Schwerpunkt. Er ändert sich nicht, wenn sich die Basis dreht,
    // die Streifen zoomen beim Training also nicht mit.
    let R = 2;
    cur.P.forEach(q => { R = Math.max(R, len(sub(q, cur.mean)) * 1.05); });
    cur.C.forEach(row => row.forEach(x => { R = Math.max(R, Math.abs(x) * 1.05); }));
    return strips.map(box => ({ R, mid: box.y + box.h / 2, v: K.view({ x: box.x + labelW, y: box.y, w: box.w - labelW - 14, h: box.h }, [-R, R], [-1, 1]) }));
  }
  // Punkt im Raum → Bildschirm im Hauptbild
  function mainScreen(box) {
    return state.dim === 3 ? projector(box) : view2D(box).at;
  }

  function drawStrips(strips, c, cur) {
    const k = S.k();
    const ctx = S.ctx;
    const names = ["b₁", "b₂", "b₃"];
    const mk = marks();
    const views = stripViews(strips, cur);
    strips.forEach((box, j) => {
      const discarded = j >= keep();
      ctx.save();
      ctx.fillStyle = discarded ? "rgba(214, 92, 61, 0.05)" : c.panel;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, 10); else ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill();
      ctx.restore();
      const { v, mid, R } = views[j];
      K.line(S, [v.box.x, mid], [v.box.x + v.box.w, mid], c.axis, 1.2, { alpha: 0.6 });
      for (let t = Math.ceil(-R); t <= Math.floor(R); t += 1) {
        K.line(S, [v.X(t), mid - (t === 0 ? 8 : 4) * k], [v.X(t), mid + (t === 0 ? 8 : 4) * k], c.axis, t === 0 ? 1.6 : 1, { alpha: 0.6 });
      }
      K.label(S, names[j], box.x + 12, mid, colors(c)[j], { size: 18, weight: 800 });
      // Noch nicht eingeführt: leere Achse. Beim Einblenden vor dem Training wandert eine Front von links nach rechts.
      let fade = () => 1;
      if (j >= shownNow()) {
        if (!reveal) return;
        const front = v.box.x - 30 + revealProgress(j, performance.now()) * (v.box.w + 60);
        fade = x => K.clamp((front - x) / 30, 0, 1);
      }
      // gewählter Punkt und Ausreisser liegen obenauf, damit andere sie nicht verdecken
      onTop(indices(cur.C.length), mk).forEach(i => {
        const x = v.X(cur.C[i][j]);
        const f = fade(x);
        if (f <= 0) return;
        ctx.save();
        ctx.globalAlpha = f;
        if (mk.includes(i) || isOut(i)) {
          specialDot(x, mid, i, mk, c, mk.includes(i) ? 6 : 4.6);
        } else {
          ctx.globalAlpha = 0.55 * f;
          K.dot(S, x, mid, colors(c)[j], 4.2);
        }
        ctx.restore();
      });
    });
  }

  // Einführung: Von jedem Punkt löst sich eine Kopie und gleitet senkrecht auf die Gerade bₖ
  // (Fusspunkt m + cₖ·bₖ). Das Lot bleibt stehen. Danach fliegen die Kopien an ihre Stelle im Streifen bₖ.
  function drawIntro(L, c, cur, js, ph) {
    const ctx = S.ctx;
    const { P, m, B, C } = cur;
    const toMain = mainScreen(L.main);
    const views = stripViews(L.strips, cur);
    const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    js.forEach(j => {
      const col = colors(c)[j];
      const glide = intro.held === j ? 1 : ph.glide;   // schon aufs Lot gebrachte Kopien starten dort
      const paths = P.map((p, i) => {
        const a = toMain(p);
        const g = lerp2(a, toMain(add(m, scale(B[j], C[i][j]))), glide);
        return { i, a, g, q: lerp2(g, [views[j].v.X(C[i][j]), views[j].mid], ph.fly) };
      });
      if (glide > 0) paths.forEach(({ a, g }) => K.line(S, a, g, col, 1.3, { alpha: 0.6 * (1 - ph.fly) }));
      const order = onTop(indices(P.length), []);
      order.forEach(i => {
        const { q } = paths[i];
        ctx.save();
        ctx.globalAlpha = 0.95 - 0.4 * ph.fly;
        if (isOut(i)) ringDot(q[0], q[1], c.violet, 4.6);
        else K.dot(S, q[0], q[1], col, 4.2);
        ctx.restore();
      });
    });
  }

  function draw(now) {
    const c = K.palette();
    const ctx = S.ctx;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, S.w, S.h);
    const L = layout();
    const cur = current();
    if (state.dim === 2) drawMain2D(L.main, c, cur); else drawMain3D(L.main, c, cur);
    drawStrips(L.strips, c, cur);
    const ph = introPhase(now);
    if (ph) drawIntro(L, c, cur, intro.anim.js, ph);
    else if (intro && intro.held >= 0) drawIntro(L, c, cur, [intro.held], { glide: 1, fly: 0 });
  }

  function render(now = performance.now()) {
    if (panel.hidden || !root.classList.contains("applications-active")) return;
    if (stepAnim) {
      const t = Math.min(1, (now - stepAnim.start) / STEP_MS);
      const e = K.ease(t);
      if (stepAnim.u) setParams(paramsFromKey(geo(stepAnim.u, stepAnim.d, stepAnim.turn * e), params()));
      else setParams(stepAnim.from.map((a, i) => a + (stepAnim.to[i] - a) * e));
      setOrigin(stepAnim.oFrom.map((a, i) => a + (stepAnim.oTo[i] - a) * e));
      if (t >= 1) { stepAnim = null; recordHistory(errorAt(params())); persist(); }
      syncAngleSliders();
      syncText();
      dirty = true;
    }
    if (intro && intro.anim) {
      dirty = true;
      if (introPhase(now).done) finishAnim();
    }
    if (reveal) {
      dirty = true;
      if (revealDone(now)) {
        reveal = null;
        shown[state.dim] = state.dim;
        syncText();
        startTimer();
      }
    }
    const fit = S.fit();
    if (!fit) return;
    if (fit === "changed") { dirty = true; drawSpark(current()); }
    if (!dirty) return;
    dirty = false;
    draw(now);
  }

  // ---------- Maus ----------
  function hitPoint(p) {
    const radius = 12 * S.k();
    let best = -1;
    let bestD = radius;
    if (state.dim === 2) {
      const { at } = view2D(layout().main);
      data().P.forEach((q, i) => {
        const s = at(q);
        const d = Math.hypot(p[0] - s[0], p[1] - s[1]);
        if (d < bestD) { best = i; bestD = d; }
      });
    } else {
      data().P.forEach((q, i) => {
        if (!q.screen) return;
        const d = Math.hypot(p[0] - q.screen[0], p[1] - q.screen[1]);
        if (d < bestD) { best = i; bestD = d; }
      });
    }
    return best;
  }
  const inBox = (b, p) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;
  const snap = v => Math.round(v * 20) / 20;

  // Klick (kaum Bewegung) auf einen Punkt wählt ihn aus, Klick ins Leere hebt die Wahl auf.
  // 2D: Ziehen verschiebt einen Punkt; Klick ins Leere setzt einen neuen Punkt, wenn keiner ausgewählt ist.
  // 3D: Ziehen dreht die Ansicht; den Ausreisser kann man ziehen.
  const CLICK_PX = 5;
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const p = S.pointer(event);
    if (!inBox(layout().main, p)) return;
    const idx = hitPoint(p);
    if (idx >= 0 && isOut(idx)) {
      // die Ausreisserwolke zieht man als Ganzes, in 3D parallel zum Bildschirm
      drag = { type: "cloud", idx, start: p, from: cloud().c.slice(), moved: false };
    } else if (state.dim === 3) {
      drag = { type: "rotate", idx, start: p, yaw: state.yaw, pitch: state.pitch, moved: false };
    } else {
      drag = idx >= 0 ? { type: "point", idx, start: p, moved: false } : { type: "void", start: p, moved: false };
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  // Ziehen beenden, auch wenn das Loslassen verloren ging (Taste ausserhalb losgelassen, Fenster gewechselt).
  // Sonst würde sich die Ansicht beim blossen Bewegen der Maus weiterdrehen.
  function endDrag() {
    if (!drag) return;
    drag = null;
    persist();
    dirty = true;
  }
  canvas.addEventListener("pointermove", event => {
    const p = S.pointer(event);
    if (drag && event.pointerType === "mouse" && event.buttons === 0) endDrag();
    if (!drag) {
      const idx = inBox(layout().main, p) ? hitPoint(p) : -1;
      if (idx !== hover) { hover = idx; dirty = true; }
      const inMain = inBox(layout().main, p);
      canvas.style.cursor = idx >= 0 ? (state.dim === 2 || isOut(idx) ? "grab" : "pointer")
        : !inMain ? "default" : state.dim === 3 ? "move" : "crosshair";
      return;
    }
    if (!drag.moved) {
      if (Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < CLICK_PX) return;
      drag.moved = true;
    }
    if (drag.type === "rotate") {
      state.yaw = drag.yaw + (p[0] - drag.start[0]) * 0.01;
      state.pitch = K.clamp(drag.pitch + (p[1] - drag.start[1]) * 0.008, -0.2, 1.4);
      dirty = true;
    } else if (drag.type === "cloud") {
      // ganze Ausreisserwolke verschieben; ein laufendes Training richtet sich dabei neu aus
      let delta;
      if (state.dim === 2) {
        const T2 = view2D(layout().main);
        delta = sub(T2.from(p[0], p[1]), T2.from(drag.start[0], drag.start[1]));
      } else {
        // Bildschirm nach rechts / oben als Richtungen im Raum (Umkehrung von projector)
        const sc = projScale(layout().main);
        const right = [Math.cos(state.yaw), -Math.sin(state.yaw), 0];
        const up = [Math.sin(state.pitch) * Math.sin(state.yaw), Math.sin(state.pitch) * Math.cos(state.yaw), Math.cos(state.pitch)];
        delta = add(scale(right, (p[0] - drag.start[0]) / sc), scale(up, -(p[1] - drag.start[1]) / sc));
      }
      const lim = state.dim === 2 ? 4.5 : 5.5;
      cloud().c = add(drag.from, delta).map(x => round2(K.clamp(x, -lim, lim)));
      changed();
    } else if (drag.type === "point") {
      const w = view2D(layout().main).from(p[0], p[1]);
      state.points2[drag.idx] = [snap(K.clamp(w[0], -VIEW2, VIEW2)), snap(K.clamp(w[1], -VIEW2, VIEW2))];
      resetSearch();
      changed();
    }
  });
  function release(event) {
    if (!drag) return;
    if (event.type === "pointerup" && !drag.moved) {
      if (drag.type === "void" && picked < 0) {
        // nichts ausgewählt: Klick ins Leere setzt einen neuen Punkt
        if (state.points2.length < MAX_POINTS) {
          const p = S.pointer(event);
          const w = view2D(layout().main).from(p[0], p[1]);
          state.points2.push([snap(w[0]), snap(w[1])]);
          resetSearch();
          changed();
        }
      } else {
        picked = drag.type === "void" ? -1 : drag.idx;   // in 3D hat ein Klick ins Leere idx = −1
      }
    }
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    endDrag();
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", endDrag);
  canvas.addEventListener("pointerleave", () => { if (!drag && hover !== -1) { hover = -1; dirty = true; } });
  canvas.addEventListener("dblclick", event => {
    if (state.dim !== 2) return;
    const idx = hitPoint(S.pointer(event));
    if (idx < 0 || isOut(idx)) return;   // Ausreisser entfernt man mit dem Knopf
    state.points2.splice(idx, 1);
    picked = picked === idx ? -1 : picked > idx ? picked - 1 : picked;
    hover = -1;
    resetSearch();
    changed();
  });

  // ---------- Knöpfe ----------
  function newCloud() {
    // neue Wolke ohne Ausreisser, Streifen wieder leer
    if (state.dim === 2) { state.points2 = cloud2(state.count); state.oc2 = null; state.o2 = meanOf(state.points2, 2); }
    else { state.points3 = cloud3(state.count); state.oc3 = null; state.o3 = meanOf(state.points3, 3); }
    shown[state.dim] = 0;
    picked = -1;
    resetSearch();
    changed();
  }
  els.shape.forEach(btn => btn.addEventListener("click", () => {
    state.shape = btn.dataset.pcaShape;
    newCloud();
  }));
  els.dim.forEach(btn => btn.addEventListener("click", () => {
    state.dim = Number(btn.dataset.pcaDim);
    if (state.dim === 2 && state.shape === "planar") state.shape = "random";
    resetSearch();
    hover = -1;
    picked = -1;
    buildAngleSliders();
    changed();
  }));
  // «Schritt»: vor dem ersten Schritt zuerst die Einführung zum Durchklicken; währenddessen heisst er «Weiter ›»
  // Schritt und Train schalten das Koordinatensystem ein (sonst projiziert man auf eine unsichtbare Gerade)
  function showFrameOn() {
    if (showFrame) return;
    showFrame = true;
    els.frame.checked = true;
    dirty = true;
  }
  els.step.addEventListener("click", () => {
    showFrameOn();
    if (intro) { advanceIntro(); return; }
    if (pts().length < 2) return;
    if (shownNow() < state.dim) { startIntro(); return; }
    doStep();
  });

  // «Train»: sind die Streifen noch leer, werden sie zuerst eingeblendet (ohne Einführung).
  // Danach drückt es alle 1.5 s auf «Schritt», bis man wieder auf den Knopf drückt.
  const TRAIN_MS = 1500;
  let trainTimer = null;
  function startTimer() {
    if (pts().length >= 2) doStep();
    trainTimer = setInterval(() => {
      if (panel.hidden) { setTrain(false); return; }   // andere Anwendung geöffnet: anhalten
      if (pts().length >= 2) doStep();
    }, TRAIN_MS);
    syncSearchButtons();
  }
  function setTrain(on) {
    if (trainTimer) { clearInterval(trainTimer); trainTimer = null; }
    if (reveal) {   // Einblenden unterbrochen: Streifen gleich ganz zeigen
      reveal = null;
      shown[state.dim] = state.dim;
      syncText();
      dirty = true;
    }
    if (on) {
      if (pts().length < 2 || shownNow() >= state.dim) { startTimer(); return; }
      reveal = { start: performance.now(), from: shownNow() };
      dirty = true;
    }
    syncSearchButtons();
  }
  // Während der Einführung heisst «Schritt» «Weiter ›» und wartet, solange eine Komponente animiert wird.
  // «Train» führt immer direkt zum Training.
  function syncSearchButtons() {
    const running = Boolean(trainTimer || reveal);
    els.step.textContent = intro ? "Weiter ›" : "Schritt";
    els.step.disabled = Boolean(intro && intro.anim);
    els.train.textContent = running ? "Stopp" : "Train";
    els.train.setAttribute("aria-pressed", String(running));
  }
  function startIntro() {
    intro = { anim: null, held: -1 };
    nextComponent();
  }
  // nächste Komponente: b₁ zuerst nur aufs Lot, b₂ und b₃ gleich ganz
  function nextComponent() {
    const j = shownNow();
    intro.anim = { js: [j], start: performance.now(), part: j === 0 ? "glide" : "both" };
    syncSearchButtons();
    dirty = true;
  }
  function finishAnim() {
    const a = intro.anim;
    intro.anim = null;
    if (a.part === "glide") {
      intro.held = a.js[0];   // Kopien bleiben auf der Geraden, bis man auf «Weiter ›» drückt
      syncSearchButtons();
      dirty = true;
      return;
    }
    intro.held = -1;
    shown[state.dim] = Math.max(shownNow(), Math.max(...a.js) + 1);
    if (shownNow() >= state.dim) intro = null;   // letzter Streifen da: wieder «Schritt» und «Train»
    syncSearchButtons();
    syncText();
    dirty = true;
  }
  // «Weiter ›»: Kopien von der Geraden in den Streifen übertragen, sonst nächste Komponente
  function advanceIntro() {
    if (!intro || intro.anim) return;
    if (intro.held >= 0) {
      intro.anim = { js: [intro.held], start: performance.now(), part: "fly" };
      syncSearchButtons();
      dirty = true;
      return;
    }
    if (shownNow() < state.dim) { nextComponent(); return; }
    intro = null;
    syncSearchButtons();
    doStep();
  }
  // Abbrechen: schon gezeigte Streifen bleiben, der nächste Klick auf «Schritt» macht mit der nächsten Komponente weiter
  function stopIntro() {
    if (!intro) return;
    intro = null;
    syncSearchButtons();
    syncText();
    dirty = true;
  }
  els.train.addEventListener("click", () => {
    const running = Boolean(trainTimer || reveal);
    if (!running) showFrameOn();
    stopIntro();
    setTrain(!running);
  });
  // Jeder andere Knopf (Form, Raum, Schritt, Punkte, Zurücksetzen) beendet das Training
  // und bricht die Einführung ab
  panel.addEventListener("click", event => {
    const btn = event.target.closest("button");
    // «Ausreisser» hält nichts an: so sieht man, wie sich das Modell neu ausrichten muss
    if (!btn || btn === els.train || btn === els.outlier) return;
    if (trainTimer || reveal) setTrain(false);
    if (btn !== els.step) stopIntro();
  }, true);
  els.random.addEventListener("click", newCloud);
  els.clear.addEventListener("click", () => {
    state.points2 = [];
    state.oc2 = null;
    state.o2 = [0, 0];
    shown[2] = 0;
    picked = -1;
    resetSearch();
    changed();
  });
  // «Ausreisser»: einmal drücken setzt die Wolke, nochmals drücken nimmt sie weg. Ein laufendes Training läuft weiter.
  els.outlier.addEventListener("click", () => {
    const key = cloudKey();
    if (state[key]) {
      if (picked >= own().length) picked = -1;
      state[key] = null;
    } else {
      state[key] = { c: placeCloud(state.outCount), o: cloudOffsets(state.outCount, state.dim) };
    }
    hover = -1;
    changed();
  });
  els.errors.addEventListener("change", () => { state.errors = els.errors.checked; dirty = true; persist(); });
  // Koordinatensystem der Regression (Basis, Geraden, Ebene, Fehlerlinien) ein- und ausblenden; gilt für 2D und 3D.
  // Beim Öffnen immer aus, damit man zuerst nur die Punktwolke erklären kann.
  els.frame.addEventListener("change", () => { showFrame = els.frame.checked; dirty = true; });
  els.reset.addEventListener("click", () => {
    setTrain(false);
    stopIntro();
    Object.assign(state, defaults());
    shown[2] = 0;
    shown[3] = 0;
    picked = -1;
    resetSearch();
    buildAngleSliders();
    changed();
  });

  buildAngleSliders();
  syncControls();
  syncText();
  window.LinlabPCA = { render };
})();
