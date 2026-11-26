(() => {
  "use strict";

  // PCA: Hauptrichtungen einer Punktwolke.
  // Die Richtungen b₁, b₂ (, b₃) bilden immer eine Orthonormalbasis und werden nur über Winkel eingestellt.
  // Koordinaten eines Punkts: cₖ = bₖ · (x − m), m = Schwerpunkt.
  // Fehler = Summe der Quadrate in den weggelassenen Richtungen
  //   2D: b₂ · 3D Gerade: b₂ und b₃ · 3D Ebene: b₃.
  // «Schritt» macht einen Gradientenschritt auf den Winkeln (wie beim Training eines Modells).
  // «Ausreisser» setzt einen zusätzlichen Punkt dorthin, wo er die Hauptrichtung am stärksten verdreht.
  // Bei einer neuen Wolke sind die Streifen unten leer. Vor dem ersten Schritt zeigt eine Einführung
  // Komponente um Komponente, woher sie kommen: Lote auf die Gerade bₖ, dann Flug in den Streifen.

  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="pca"]');
  const canvas = root.querySelector("#pca-canvas");
  const S = K.surface(canvas);
  const saved = K.store("linlab-pca-v1");

  const DEG = Math.PI / 180;
  const VIEW2 = 5;
  const MAX_POINTS = 300;
  const STEP_MS = 380;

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
  // unabhängig davon, ob auf eine Gerade oder eine Ebene reduziert wird. Die Wolke kann also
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
  const defaults = () => ({
    dim: 2, target: "line", count: 40, shape: "random", theta: 20, alpha: 30, beta: 25, errors: true,
    yaw: 0.7, pitch: 0.35, points2: cloud2(40), points3: cloud3(40), out2: null, out3: null
  });
  Object.assign(state, defaults());
  const validPt = (p, d) => Array.isArray(p) && p.length === d && p.every(Number.isFinite) && p.every(v => Math.abs(v) < 50);
  const validPts = (list, d) => Array.isArray(list) && list.length <= MAX_POINTS && list.every(p => validPt(p, d));
  (() => {
    const s = saved.load();
    if (!s) return;
    state.dim = s.dim === 3 ? 3 : 2;
    state.target = K.oneOf(s.target, ["line", "plane"], state.target);
    state.count = Math.round(K.num(s.count, 5, 200, state.count));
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
    if (validPt(s.out2, 2)) state.out2 = s.out2;
    if (validPt(s.out3, 3)) state.out3 = s.out3;
  })();
  const persist = () => saved.save(state);

  // ---------- Rechnen ----------
  // Alle Punkte der Wolke; ein allfälliger Ausreisser steht am Schluss
  const own = () => (state.dim === 2 ? state.points2 : state.points3);
  const outlier = () => (state.dim === 2 ? state.out2 : state.out3);
  const pts = () => (outlier() ? [...own(), outlier()] : own());
  const outIndex = () => (outlier() ? own().length : -1);
  const keep = () => (state.dim === 2 || state.target === "line" ? 1 : 2);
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
  function errorAt(v) {
    const { M, T } = data();
    if (T < 1e-12) return 0;
    const B = frameFrom(v);
    return B.slice(keep()).reduce((s, b) => s + quad(M, b), 0) / T;
  }
  function current() {
    const { P, m, M, T } = data();
    const B = frameFrom(params());
    const C = P.map(p => B.map(b => dot(b, sub(p, m))));
    const shares = B.map(b => (T > 1e-12 ? quad(M, b) / T : 0));
    const frac = shares.slice(keep()).reduce((a, b) => a + b, 0);
    return { P, m, B, C, shares, frac, T };
  }

  // ---------- Ausreisser ----------
  // Unter vielen möglichen Orten weit weg vom Schwerpunkt wird der gewählt, der die beste Gerade
  // (bzw. die Normale der besten Ebene) am stärksten verdreht.
  function placeOutlier() {
    const P = own();
    const d = state.dim;
    if (P.length < 2) return d === 2 ? [3.6, -3.2] : [3.5, -3.5, 2.5];
    const m = meanOf(P, d);
    const M = scatter(P, m);
    const w = P.length / (P.length + 1);            // neuer Punkt x: Streumatrix + n/(n+1) (x − m)(x − m)ᵀ
    const pick = d === 3 && state.target === "plane" ? 2 : 0;
    const ref = eigen(M)[pick].vector;
    const candidates = [];
    if (d === 2) {
      for (let x = -4.5; x <= 4.5; x += 0.5) for (let y = -4.5; y <= 4.5; y += 0.5) candidates.push([x, y]);
    } else {
      const N = 400;
      for (let i = 0; i < N; i += 1) {
        const z = 1 - (2 * (i + 0.5)) / N;
        const r = Math.sqrt(1 - z * z);
        const phi = i * Math.PI * (3 - Math.sqrt(5));
        candidates.push(add(m, [5 * r * Math.cos(phi), 5 * r * Math.sin(phi), 5 * z]).map(v => K.clamp(v, -6, 6)));
      }
    }
    let best = candidates[0];
    let bestTurn = -1;
    candidates.forEach(x => {
      const q = sub(x, m);
      if (len(q) < 2.5) return;
      const M2 = M.map((row, i) => row.map((v, j) => v + w * q[i] * q[j]));
      const turn = 1 - Math.abs(dot(eigen(M2)[pick].vector, ref));
      if (turn > bestTurn + 1e-9) { bestTurn = turn; best = x; }
    });
    return best.map(round2);
  }

  // ---------- Einführung: woher die Streifen kommen ----------
  const GLIDE_MS = 1200;   // Kopien gleiten senkrecht auf die Gerade bₖ
  const PAUSE_MS = 300;
  const FLY_MS = 1200;     // und fliegen dann in den Streifen bₖ
  const SKIP_MS = 700;     // «Überspringen»: restliche Streifen auf einmal
  const shown = { 2: 0, 3: 0 };   // wie viele Streifen (b₁, b₂, …) pro Raum schon gezeigt sind
  let intro = null;               // { after: "train" | "step", anim: null | { js, start, skip } }
  const shownNow = () => shown[state.dim];
  function introPhase(now) {
    const a = intro && intro.anim;
    if (!a) return null;
    const e = now - a.start;
    if (a.skip) return { glide: 0, fly: K.ease(K.clamp(e / SKIP_MS, 0, 1)), done: e >= SKIP_MS };
    return {
      glide: K.ease(K.clamp(e / GLIDE_MS, 0, 1)),
      fly: K.ease(K.clamp((e - GLIDE_MS - PAUSE_MS) / FLY_MS, 0, 1)),
      done: e >= GLIDE_MS + PAUSE_MS + FLY_MS
    };
  }

  // ---------- Schritt der Suche ----------
  let stepAnim = null;
  let stepCount = 0;
  // Fehlerverlauf: Fehleranteil vor dem ersten und nach jedem weiteren Schritt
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
  const clampParams = v => (state.dim === 3 ? [v[0], K.clamp(v[1], -Math.PI / 2, Math.PI / 2)] : v);
  function doStep() {
    if (stepAnim) return;
    const v = params();
    const h = 1e-4;
    const g = v.map((_, i) => {
      const a = v.slice();
      const b = v.slice();
      a[i] += h;
      b[i] -= h;
      return (errorAt(clampParams(a)) - errorAt(clampParams(b))) / (2 * h);
    });
    const gl = len(g);
    const before = errorAt(v);
    let to = v;
    if (gl > 1e-9) {
      const dir = scale(g, -1 / gl);
      let bestT = 0;
      let bestF = before;
      for (let t = 0.5 * DEG; t <= 90 * DEG; t += 0.5 * DEG) {
        const f = errorAt(clampParams(add(v, scale(dir, t))));
        if (f < bestF) { bestF = f; bestT = t; }
      }
      to = clampParams(add(v, scale(dir, 0.7 * bestT)));
    }
    if (!history.length) history.push(before);
    stepCount += 1;
    stepAnim = { from: v, to, start: performance.now() };
  }

  // ---------- Bedienelemente ----------
  const els = {
    status: root.querySelector("#pca-status"),
    dim: [...root.querySelectorAll("[data-pca-dim]")],
    target: [...root.querySelectorAll("[data-pca-target]")],
    targetGroup: root.querySelector("#pca-target-group"),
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

  const countSlider = K.slider({
    label: "Anzahl", min: 5, max: 200, step: 1, value: state.count,
    format: v => String(v),
    onInput: v => { state.count = v; persist(); }
  });
  els.countHost.appendChild(countSlider.el);

  function syncControls() {
    els.dim.forEach(btn => btn.setAttribute("aria-pressed", String(Number(btn.dataset.pcaDim) === state.dim)));
    els.target.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.pcaTarget === state.target)));
    els.targetGroup.hidden = state.dim !== 3;
    els.clear.hidden = state.dim !== 2;
    els.shape.forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.pcaShape === state.shape));
      if (btn.dataset.pcaShape === "planar") btn.hidden = state.dim !== 3;
    });
    els.errors.checked = state.errors;
    els.outlier.setAttribute("aria-pressed", String(Boolean(outlier())));
    countSlider.set(state.count);
    syncAngleSliders();
  }

  const pct = v => `${K.fmt(v * 100, 1)} %`;
  // MSE: mittlerer quadratischer Abstand der Punkte zur Geraden bzw. Ebene = Fehleranteil · Σ|x − m|² / n
  const mse = (fraction, cur) => (cur.P.length ? (fraction * cur.T) / cur.P.length : 0);
  const mseText = (fraction, cur) => K.fmt(mse(fraction, cur), 3);
  function syncText() {
    const cur = current();
    const n = cur.P.length;
    els.status.textContent = n >= 2 ? `Fehler ${mseText(cur.frac, cur)}` : "zu wenig Punkte";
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
        el.textContent = n >= 2 ? mseText(cur.frac, cur) : "–";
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
    const vals = history.length ? history.slice() : [cur.frac];
    const xs = vals.map((_, i) => i);
    if (stepAnim && Math.abs(cur.frac - vals[vals.length - 1]) > 1e-7) {
      vals.push(cur.frac);
      xs.push(xs.length - 1 + K.clamp((performance.now() - stepAnim.start) / STEP_MS, 0, 1));
    }
    // Höhe vom kleinsten bis zum grössten Wert, wie bei einer Lernkurve
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const slots = Math.max(vals.length, 10);
    const pad = 4;
    const X = i => pad + (i / (slots - 1)) * (r.width - 2 * pad);
    const Y = f => (hi - lo < 1e-9 ? r.height / 2 : r.height - pad - ((f - lo) / (hi - lo)) * (r.height - 2 * pad));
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
  const errorColor = c => (state.dim === 2 ? c.orange : state.target === "line" ? c.red : c.gold);
  const DASH = { alpha: 0.6, dash: [10, 7] };
  // Gewählter Punkt: der unter der Maus oder der, der gerade gezogen wird
  const selected = () => (drag && (drag.type === "point" || drag.type === "out3") ? drag.idx : hover);
  // Reihenfolge beim Zeichnen: gewöhnliche Punkte, dann der Ausreisser, zuletzt der gewählte Punkt (liegt obenauf)
  function onTop(order, sel, out) {
    const rest = order.filter(i => i !== sel && i !== out);
    if (out >= 0 && out !== sel) rest.push(out);
    if (sel >= 0 && order.includes(sel)) rest.push(sel);
    return rest;
  }
  const indices = n => Array.from({ length: n }, (_, i) => i);
  // Punkt mit weissem Rand, damit er sich von Nachbarn abhebt
  function ringDot(x, y, color, radius) {
    K.dot(S, x, y, "#ffffff", radius + 1.6);
    K.dot(S, x, y, color, radius);
  }

  function drawMain2D(box, c, cur) {
    const k = S.k();
    const ctx = S.ctx;
    const v = K.view(box, [-VIEW2, VIEW2], [-VIEW2, VIEW2], { equal: true });
    K.grid(S, v, c, { xStep: 1, yStep: 1 });
    const { m, B, C, P } = cur;
    const far = 20;
    ctx.save();
    K.clip(ctx, box);
    // Beide Hauptrichtungen als gestrichelte Geraden durch den Schwerpunkt
    [0, 1].forEach(j => {
      K.line(S, [v.X(m[0] - B[j][0] * far), v.Y(m[1] - B[j][1] * far)], [v.X(m[0] + B[j][0] * far), v.Y(m[1] + B[j][1] * far)], colors(c)[j], 2, DASH);
    });
    const sel = selected();
    const out = outIndex();
    const order = onTop(indices(P.length), sel, out);
    if (state.errors) {
      order.forEach(i => {
        const p = P[i];
        const foot = add(m, scale(B[0], C[i][0]));
        K.line(S, [v.X(p[0]), v.Y(p[1])], [v.X(foot[0]), v.Y(foot[1])], errorColor(c), i === sel ? 3 : 1.8, { alpha: 0.75 });
      });
    }
    order.forEach(i => {
      const p = P[i];
      if (i === out) ringDot(v.X(p[0]), v.Y(p[1]), c.violet, i === sel ? 7.5 : 6.5);
      else if (i === sel) ringDot(v.X(p[0]), v.Y(p[1]), c.ink, 6.5);
      else K.dot(S, v.X(p[0]), v.Y(p[1]), c.ink, 4.5);
    });
    ctx.restore();
    if (P.length) {
      const o = [v.X(m[0]), v.Y(m[1])];
      [0, 1].forEach(j => {
        const tip = add(m, scale(B[j], 1.7));
        K.arrow(S, o, [v.X(tip[0]), v.Y(tip[1])], colors(c)[j], 4);
        const lab = add(m, scale(B[j], 2.3));
        K.pill(S, ["b₁", "b₂"][j], v.X(lab[0]), v.Y(lab[1]), colors(c)[j], c, { size: 15 });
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
    return v;
  }

  const projScale = box => Math.min(box.w, box.h) / 12.5;
  function projector(box) {
    const { m } = data();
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
    if (state.target === "plane") {
      const R = 4.5;
      const corner = (s, t) => P3(add(m, add(scale(B[0], s * R), scale(B[1], t * R))));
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
    // Alle drei Hauptrichtungen als gestrichelte Geraden durch den Schwerpunkt
    [0, 1, 2].forEach(j => K.line(S, P3(add(m, scale(B[j], -9))), P3(add(m, scale(B[j], 9))), colors(c)[j], 2, DASH));
    // Punkte von hinten nach vorne; Ausreisser und gewählter Punkt zuletzt
    const screen = P.map(p => P3(p));
    const sel = selected();
    const out = outIndex();
    const order = onTop(indices(P.length).sort((a, b) => screen[b][2] - screen[a][2]), sel, out);
    const depths = screen.map(s => s[2]);
    const dMin = Math.min(...depths, 0);
    const dMax = Math.max(...depths, 1);
    order.forEach(i => {
      const p = P[i];
      const s = screen[i];
      if (state.errors) {
        const keepDirs = keep();
        let foot = m.slice();
        for (let j = 0; j < keepDirs; j += 1) foot = add(foot, scale(B[j], C[i][j]));
        const f = P3(foot);
        K.line(S, [s[0], s[1]], [f[0], f[1]], errorColor(c), i === sel ? 3 : 1.6, { alpha: 0.7 });
      }
      if (i === out) {
        ringDot(s[0], s[1], c.violet, i === sel ? 7.5 : 6.5);
      } else if (i === sel) {
        ringDot(s[0], s[1], c.ink, 6.5);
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
    let R = 2;
    cur.C.forEach(row => row.forEach(x => { R = Math.max(R, Math.abs(x) * 1.05); }));
    return strips.map(box => ({ R, mid: box.y + box.h / 2, v: K.view({ x: box.x + labelW, y: box.y, w: box.w - labelW - 14, h: box.h }, [-R, R], [-1, 1]) }));
  }
  // Punkt im Raum → Bildschirm im Hauptbild
  function mainScreen(box) {
    if (state.dim === 3) return projector(box);
    const v = K.view(box, [-VIEW2, VIEW2], [-VIEW2, VIEW2], { equal: true });
    return p => [v.X(p[0]), v.Y(p[1])];
  }

  function drawStrips(strips, c, cur) {
    const k = S.k();
    const ctx = S.ctx;
    const names = ["b₁", "b₂", "b₃"];
    const sel = selected();
    const out = outIndex();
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
      if (j >= shownNow()) return;   // noch nicht eingeführt: leere Achse
      // gewählter Punkt und Ausreisser liegen obenauf, damit andere sie nicht verdecken
      onTop(indices(cur.C.length), sel, out).forEach(i => {
        const x = v.X(cur.C[i][j]);
        if (i === out) {
          ringDot(x, mid, c.violet, i === sel ? 6.5 : 5.5);
        } else if (i === sel) {
          ringDot(x, mid, c.ink, 6);
        } else {
          ctx.save();
          ctx.globalAlpha = 0.55;
          K.dot(S, x, mid, colors(c)[j], 4.2);
          ctx.restore();
        }
      });
    });
  }

  // Einführung: Von jedem Punkt löst sich eine Kopie und gleitet senkrecht auf die Gerade bₖ
  // (Fusspunkt m + cₖ·bₖ). Das Lot bleibt stehen. Danach fliegen die Kopien an ihre Stelle im Streifen bₖ.
  function drawIntro(L, c, cur, ph) {
    const ctx = S.ctx;
    const { P, m, B, C } = cur;
    const toMain = mainScreen(L.main);
    const views = stripViews(L.strips, cur);
    const out = outIndex();
    const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    intro.anim.js.forEach(j => {
      const col = colors(c)[j];
      const paths = P.map((p, i) => {
        const a = toMain(p);
        const g = lerp2(a, toMain(add(m, scale(B[j], C[i][j]))), ph.glide);
        return { i, a, g, q: lerp2(g, [views[j].v.X(C[i][j]), views[j].mid], ph.fly) };
      });
      if (ph.glide > 0) paths.forEach(({ a, g }) => K.line(S, a, g, col, 1.3, { alpha: 0.6 * (1 - ph.fly) }));
      const order = onTop(indices(P.length), -1, out);
      order.forEach(i => {
        const { q } = paths[i];
        ctx.save();
        ctx.globalAlpha = 0.95 - 0.4 * ph.fly;
        if (i === out) ringDot(q[0], q[1], c.violet, 5.5);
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
    if (ph) drawIntro(L, c, cur, ph);
  }

  function render(now = performance.now()) {
    if (panel.hidden || !root.classList.contains("applications-active")) return;
    if (stepAnim) {
      const t = Math.min(1, (now - stepAnim.start) / STEP_MS);
      const e = K.ease(t);
      setParams(stepAnim.from.map((a, i) => a + (stepAnim.to[i] - a) * e));
      if (t >= 1) { stepAnim = null; recordHistory(errorAt(params())); persist(); }
      syncAngleSliders();
      syncText();
      dirty = true;
    }
    if (intro && intro.anim) {
      dirty = true;
      if (introPhase(now).done) finishAnim();
    }
    const fit = S.fit();
    if (!fit) return;
    if (fit === "changed") { dirty = true; drawSpark(current()); }
    if (!dirty) return;
    dirty = false;
    draw(now);
  }

  // ---------- Maus ----------
  const view2 = () => K.view(layout().main, [-VIEW2, VIEW2], [-VIEW2, VIEW2], { equal: true });
  function hitPoint(p) {
    const radius = 12 * S.k();
    let best = -1;
    let bestD = radius;
    if (state.dim === 2) {
      const v = view2();
      pts().forEach((q, i) => {
        const d = Math.hypot(p[0] - v.X(q[0]), p[1] - v.Y(q[1]));
        if (d < bestD) { best = i; bestD = d; }
      });
    } else {
      pts().forEach((q, i) => {
        if (!q.screen) return;
        const d = Math.hypot(p[0] - q.screen[0], p[1] - q.screen[1]);
        if (d < bestD) { best = i; bestD = d; }
      });
    }
    return best;
  }
  const inBox = (b, p) => p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;
  const snap = v => Math.round(v * 20) / 20;

  canvas.addEventListener("pointerdown", event => {
    const p = S.pointer(event);
    const L = layout();
    if (!inBox(L.main, p)) return;
    if (state.dim === 3) {
      // Den Ausreisser kann man auch in 3D ziehen (parallel zum Bildschirm), sonst dreht Ziehen die Ansicht
      const idx = hitPoint(p);
      drag = idx >= 0 && idx === outIndex()
        ? { type: "out3", idx, start: p, from: state.out3.slice() }
        : { type: "rotate", start: p, yaw: state.yaw, pitch: state.pitch };
    } else {
      const idx = hitPoint(p);
      drag = idx >= 0 ? { type: "point", idx, start: p } : { type: "add", start: p };
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  canvas.addEventListener("pointermove", event => {
    const p = S.pointer(event);
    if (!drag) {
      const idx = inBox(layout().main, p) ? hitPoint(p) : -1;
      if (idx !== hover) { hover = idx; dirty = true; }
      const inMain = inBox(layout().main, p);
      canvas.style.cursor = idx >= 0 && (state.dim === 2 || idx === outIndex()) ? "grab"
        : !inMain ? "default" : state.dim === 3 ? "move" : "crosshair";
      return;
    }
    if (drag.type === "rotate") {
      state.yaw = drag.yaw + (p[0] - drag.start[0]) * 0.01;
      state.pitch = K.clamp(drag.pitch + (p[1] - drag.start[1]) * 0.008, -0.2, 1.4);
      dirty = true;
    } else if (drag.type === "out3") {
      // Bildschirm nach rechts / oben als Richtungen im Raum (Umkehrung von projector)
      const sc = projScale(layout().main);
      const right = [Math.cos(state.yaw), -Math.sin(state.yaw), 0];
      const up = [Math.sin(state.pitch) * Math.sin(state.yaw), Math.sin(state.pitch) * Math.cos(state.yaw), Math.cos(state.pitch)];
      const moved = add(drag.from, add(scale(right, (p[0] - drag.start[0]) / sc), scale(up, -(p[1] - drag.start[1]) / sc)));
      state.out3 = moved.map(x => round2(K.clamp(x, -6, 6)));
      resetSearch();
      changed();
    } else if (drag.type === "point") {
      const v = view2();
      const q = [snap(K.clamp(v.fromX(p[0]), -VIEW2, VIEW2)), snap(K.clamp(v.fromY(p[1]), -VIEW2, VIEW2))];
      if (drag.idx === outIndex()) state.out2 = q; else state.points2[drag.idx] = q;
      resetSearch();
      changed();
    }
  });
  function release(event) {
    if (!drag) return;
    const p = S.pointer(event);
    if (drag.type === "add" && event.type === "pointerup" && Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < 6 && state.points2.length < MAX_POINTS) {
      const v = view2();
      state.points2.push([snap(v.fromX(p[0])), snap(v.fromY(p[1]))]);
      resetSearch();
      changed();
    }
    drag = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    persist();
    dirty = true;
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", () => { if (!drag && hover !== -1) { hover = -1; dirty = true; } });
  canvas.addEventListener("dblclick", event => {
    if (state.dim !== 2) return;
    const idx = hitPoint(S.pointer(event));
    if (idx < 0) return;
    if (idx === outIndex()) state.out2 = null; else state.points2.splice(idx, 1);
    hover = -1;
    resetSearch();
    changed();
  });

  // ---------- Knöpfe ----------
  function newCloud() {
    // neue Wolke ohne Ausreisser, Streifen wieder leer
    if (state.dim === 2) { state.points2 = cloud2(state.count); state.out2 = null; }
    else { state.points3 = cloud3(state.count); state.out3 = null; }
    shown[state.dim] = 0;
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
    buildAngleSliders();
    changed();
  }));
  els.target.forEach(btn => btn.addEventListener("click", () => {
    if (state.target === btn.dataset.pcaTarget) return;
    state.target = btn.dataset.pcaTarget;
    resetSearch();
    changed();
  }));
  // «Schritt»: vor dem ersten Schritt zuerst die Einführung; während der Einführung heisst er «Überspringen»
  els.step.addEventListener("click", () => {
    if (intro) { skipIntro(); return; }
    if (pts().length < 2) return;
    if (shownNow() < state.dim) { startIntro("step"); return; }
    doStep();
  });

  // «Train»: drückt alle 1.5 s auf «Schritt», bis man wieder auf den Knopf drückt
  const TRAIN_MS = 1500;
  let trainTimer = null;
  function setTrain(on) {
    if (trainTimer) { clearInterval(trainTimer); trainTimer = null; }
    if (on) {
      if (pts().length >= 2) doStep();
      trainTimer = setInterval(() => {
        if (panel.hidden) { setTrain(false); return; }   // andere Anwendung geöffnet: anhalten
        if (pts().length >= 2) doStep();
      }, TRAIN_MS);
    }
    syncSearchButtons();
  }
  // Während der Einführung: «Überspringen» (links) und «Weiter ›» (rechts, hervorgehoben).
  // Solange eine Komponente animiert wird, wartet «Weiter ›».
  function syncSearchButtons() {
    const on = Boolean(intro);
    const anim = intro && intro.anim;
    els.train.textContent = on ? "Weiter ›" : trainTimer ? "Stopp" : "Train";
    els.train.setAttribute("aria-pressed", String(!on && Boolean(trainTimer)));
    els.train.disabled = Boolean(anim);
    els.train.classList.toggle("primary-btn", on);
    els.train.classList.toggle("quiet-btn", !on);
    els.step.textContent = on ? "Überspringen" : "Schritt";
    els.step.disabled = Boolean(anim && anim.skip);
    els.step.classList.toggle("primary-btn", !on);
    els.step.classList.toggle("quiet-btn", on);
  }
  function startIntro(after) {
    intro = { after, anim: null };
    nextComponent();
  }
  // nächste Komponente animieren: b₁, dann b₂, (b₃)
  function nextComponent() {
    intro.anim = { js: [shownNow()], start: performance.now(), skip: false };
    syncSearchButtons();
    dirty = true;
  }
  function finishAnim() {
    const a = intro.anim;
    shown[state.dim] = Math.max(shownNow(), Math.max(...a.js) + 1);
    intro.anim = null;
    if (a.skip) { intro = null; setTrain(true); } else syncSearchButtons();
    syncText();
    dirty = true;
  }
  // «Weiter ›»: nächste Komponente; nach der letzten das, was man zu Beginn gedrückt hat
  function advanceIntro() {
    if (!intro || intro.anim) return;
    if (shownNow() < state.dim) { nextComponent(); return; }
    const after = intro.after;
    intro = null;
    if (after === "train") { setTrain(true); return; }
    syncSearchButtons();
    doStep();
  }
  // «Überspringen»: restliche Streifen fliegen auf einmal hinein, dann startet das Training
  function skipIntro() {
    const js = indices(state.dim).slice(shownNow());
    if (!js.length) { intro = null; setTrain(true); return; }
    intro.anim = { js, start: performance.now(), skip: true };
    syncSearchButtons();
    dirty = true;
  }
  // Abbrechen: schon gezeigte Streifen bleiben, der nächste Train-Klick macht mit der nächsten Komponente weiter
  function stopIntro() {
    if (!intro) return;
    intro = null;
    syncSearchButtons();
    syncText();
    dirty = true;
  }
  els.train.addEventListener("click", () => {
    if (intro) { advanceIntro(); return; }
    if (!trainTimer && pts().length >= 2 && shownNow() < state.dim) { startIntro("train"); return; }
    setTrain(!trainTimer);
  });
  // Jeder andere Knopf (Form, Raum, Gerade/Ebene, Schritt, Punkte, Ausreisser, Zurücksetzen) beendet das Training
  // und bricht die Einführung ab
  panel.addEventListener("click", event => {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn !== els.train && trainTimer) setTrain(false);
    if (btn !== els.train && btn !== els.step) stopIntro();
  }, true);
  els.random.addEventListener("click", newCloud);
  els.clear.addEventListener("click", () => {
    state.points2 = [];
    state.out2 = null;
    shown[2] = 0;
    resetSearch();
    changed();
  });
  // «Ausreisser»: einmal drücken setzt ihn, nochmals drücken nimmt ihn weg
  els.outlier.addEventListener("click", () => {
    const key = state.dim === 2 ? "out2" : "out3";
    state[key] = state[key] ? null : placeOutlier();
    hover = -1;
    resetSearch();
    changed();
  });
  els.errors.addEventListener("change", () => { state.errors = els.errors.checked; dirty = true; persist(); });
  els.reset.addEventListener("click", () => {
    setTrain(false);
    stopIntro();
    Object.assign(state, defaults());
    shown[2] = 0;
    shown[3] = 0;
    resetSearch();
    buildAngleSliders();
    changed();
  });

  buildAngleSliders();
  syncControls();
  syncText();
  window.LinlabPCA = { render };
})();
