(() => {
  "use strict";

  // Transformer: Q, K, V
  // 24 Punkte xᵢ um den Einheitskreis (mit einstellbarem Rauschen) werden mit drei 2×2-Matrizen abgebildet:
  // qᵢ = W_Q·xᵢ, kᵢ = W_K·xᵢ, vᵢ = W_V·xᵢ. Jede Kachel zeigt, wo die Punkte landen.
  // Ist eine Matrix singulär, liegt ihr Bild auf einer Geraden (Rang 1) oder im Ursprung (Rang 0).
  // Matrizen als [a, b, c, d] für ((a, b), (c, d)).

  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="qkv"]');
  const canvas = root.querySelector("#qkv-canvas");
  const S = K.surface(canvas);
  const saved = K.store("linlab-qkv-v1");

  const N = 24;
  const NOISE_MAX = 0.5;
  const randn = () => {
    let u = 0;
    let w = 0;
    while (u === 0) u = Math.random();
    while (w === 0) w = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
  };
  // Feste Zufallsrichtungen pro Punkt: der Regler skaliert nur ihre Grösse, die Punkte springen nicht.
  const freshNoise = () => Array.from({ length: N }, () => [randn(), randn()]);
  const RANGE = 2.6;
  const LIMIT = 9;
  const MATS = ["q", "k", "v"];
  const TILES = ["x", "q", "k", "v"];
  const LETTER = { q: "Q", k: "K", v: "V" };

  const defaults = () => ({
    W: { q: [1.2, 0.4, -0.3, 0.8], k: [0.7, -0.7, 0.7, 0.7], v: [0.8, 0.4, 0.4, 0.2] },
    sel: 3,
    noise: 0.15,
    z: freshNoise()
  });
  const state = defaults();
  (() => {
    const s = saved.load();
    if (!s) return;
    if (s.W) MATS.forEach(m => {
      if (Array.isArray(s.W[m]) && s.W[m].length === 4 && s.W[m].every(Number.isFinite)) state.W[m] = s.W[m].map(v => K.clamp(v, -LIMIT, LIMIT));
    });
    state.sel = Math.round(K.num(s.sel, 0, N - 1, state.sel));
    state.noise = K.num(s.noise, 0, NOISE_MAX, state.noise);
    if (Array.isArray(s.z) && s.z.length === N && s.z.every(q => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))) {
      state.z = s.z.map(q => q.map(v => K.clamp(v, -4, 4)));
    }
  })();
  const persist = () => saved.save(state);

  // ---------- Rechnen ----------
  const circle = Array.from({ length: N }, (_, i) => [Math.cos((2 * Math.PI * i) / N), Math.sin((2 * Math.PI * i) / N)]);
  const inputPoints = () => circle.map((b, i) => [b[0] + state.noise * state.z[i][0], b[1] + state.noise * state.z[i][1]]);
  const apply = (m, p) => [m[0] * p[0] + m[1] * p[1], m[2] * p[0] + m[3] * p[1]];
  const mapped = tile => (tile === "x" ? inputPoints() : inputPoints().map(p => apply(state.W[tile], p)));
  function rank(m) {
    const scale = Math.max(1, ...m.map(Math.abs));
    if (m.every(v => Math.abs(v) < 1e-9)) return 0;
    return Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9 * scale * scale ? 1 : 2;
  }
  // Richtung der Bildgeraden bei Rang 1: eine Spalte, die nicht null ist
  function imageDirection(m) {
    const c1 = [m[0], m[2]];
    const c2 = [m[1], m[3]];
    const d = Math.hypot(...c1) >= Math.hypot(...c2) ? c1 : c2;
    const l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l];
  }
  const POINT = "#7d8a90";
  const POINT_HOVER = "#4f5b61";

  // ---------- Bedienelemente ----------
  const els = {
    status: root.querySelector("#qkv-status"),
    inputs: [...root.querySelectorAll("[data-qkv-input]")],
    math: root.querySelector("#qkv-math"),
    reset: root.querySelector("#qkv-reset"),
    noiseHost: root.querySelector("#qkv-noise-host"),
    reroll: root.querySelector("#qkv-reroll")
  };

  const plain = v => String(Math.round(v * 1000) / 1000).replace("-", "−");
  const parseNumber = text => {
    const cleaned = text.trim().replace("−", "-").replace(",", ".");
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
    return Number(cleaned);
  };
  function syncInputs() {
    els.inputs.forEach(input => {
      if (input === document.activeElement) return;
      const [m, i] = input.dataset.qkvInput.split(".");
      input.value = plain(state.W[m][Number(i)]);
      input.removeAttribute("aria-invalid");
    });
  }

  const sub = (base, index) => `<msub><mi>${base}</mi><mn>${index}</mn></msub>`;
  function syncText() {
    const i = state.sel;
    const x = inputPoints()[i];
    els.status.textContent = `Punkt ${i + 1}`;
    const xvec = K.mvec(x.map(v => K.mnum(v)));
    let html = `<math display="block"><mrow>${sub("x", i + 1)}<mo>=</mo>${xvec}</mrow></math>`;
    MATS.forEach(m => {
      const W = state.W[m];
      const r = apply(W, x);
      html += `<math display="block"><mrow><msub class="qkv-${m}"><mi>${m}</mi><mn>${i + 1}</mn></msub><mo>=</mo>${K.mmat([[K.mnum(W[0]), K.mnum(W[1])], [K.mnum(W[2]), K.mnum(W[3])]])}<mo>·</mo>${xvec}<mo>=</mo>${K.mvec(r.map(v => K.mnum(v)), `qkv-${m}`)}</mrow></math>`;
    });
    els.math.innerHTML = html;
  }

  // ---------- Zeichnen ----------
  let dirty = true;
  let hover = -1;
  let hits = [];

  function tiles() {
    const k = S.k();
    const pad = 12;
    const gap = 12;
    const w = (S.w - 2 * pad - gap) / 2;
    const h = (S.h - 2 * pad - gap) / 2;
    return TILES.map((name, index) => ({
      name,
      x: pad + (index % 2) * (w + gap),
      y: pad + Math.floor(index / 2) * (h + gap),
      w,
      h,
      head: 30 * k
    }));
  }
  function tileView(t) {
    const box = { x: t.x + 10, y: t.y + t.head, w: t.w - 20, h: t.h - t.head - 10 };
    return K.view(box, [-RANGE, RANGE], [-RANGE, RANGE], { equal: true });
  }

  function color(c, name) {
    return name === "q" ? c.teal : name === "k" ? c.orange : name === "v" ? c.violet : c.ink;
  }

  function drawTitle(t, c) {
    const k = S.k();
    const ctx = S.ctx;
    const tint = color(c, t.name);
    const y = t.y + t.head / 2 + 2;
    let x = t.x + 14;
    const part = (text, size, weight, col, dy = 0) => {
      ctx.save();
      ctx.font = S.font(size, weight);
      ctx.fillStyle = col;
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + dy * k);
      x += ctx.measureText(text).width;
      ctx.restore();
    };
    if (t.name === "x") {
      part("Eingabe x", 15, 700, tint);
    } else {
      part(`${t.name} = W`, 15, 700, tint);
      part(LETTER[t.name], 11, 700, tint, 4);
      part(" · x", 15, 700, tint);
      const r = rank(state.W[t.name]);
      const badge = r === 2 ? "Rang 2 · Ebene" : r === 1 ? "Rang 1 · Gerade" : "Rang 0 · Punkt";
      K.pill(S, badge, t.x + t.w - 12, y, r === 2 ? "#e2e7e8" : tint, { ...c, onColor: r === 2 ? c.muted : c.onColor }, { align: "right", size: 12 });
    }
  }

  function drawTile(t, c) {
    const ctx = S.ctx;
    const k = S.k();
    ctx.save();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(t.x + 0.5, t.y + 0.5, t.w - 1, t.h - 1, 12); else ctx.rect(t.x, t.y, t.w, t.h);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const v = tileView(t);
    K.grid(S, v, c, { xStep: 1, yStep: 1, labelSize: 11 });
    drawTitle(t, c);
    const tint = color(c, t.name);

    if (t.name !== "x") {
      const W = state.W[t.name];
      const r = rank(W);
      if (r === 1) {
        const d = imageDirection(W);
        const far = 20;
        ctx.save();
        K.clip(ctx, v.box);
        K.line(S, [v.X(-d[0] * far), v.Y(-d[1] * far)], [v.X(d[0] * far), v.Y(d[1] * far)], tint, 9, { alpha: 0.16 });
        K.line(S, [v.X(-d[0] * far), v.Y(-d[1] * far)], [v.X(d[0] * far), v.Y(d[1] * far)], tint, 1.6, { alpha: 0.7 });
        ctx.restore();
      } else if (r === 0) {
        K.dot(S, v.X(0), v.Y(0), tint, 9);
      }
    }

    // Punkte; der ausgewählte zuletzt, damit er oben liegt
    const pts = mapped(t.name);
    const order = [...pts.keys()].filter(i => i !== state.sel).concat(state.sel);
    order.forEach(i => {
      const p = pts[i];
      const px = K.clamp(v.X(p[0]), v.box.x + 4, v.box.x + v.box.w - 4);
      const py = K.clamp(v.Y(p[1]), v.box.y + 4, v.box.y + v.box.h - 4);
      const selected = i === state.sel;
      const hovered = i === hover;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, (selected ? 8 : hovered ? 6.5 : 5) * k, 0, Math.PI * 2);
      ctx.fillStyle = selected ? tint : hovered ? POINT_HOVER : POINT;
      ctx.globalAlpha = selected ? 1 : 0.85;
      ctx.fill();
      if (selected) {
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, py, 12 * k, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = tint;
        ctx.stroke();
      }
      ctx.restore();
      hits.push({ i, x: px, y: py });
    });

    const p = pts[state.sel];
    const name = `${t.name}${K.sub(state.sel + 1)}`;
    K.pill(S, `${name} = (${K.fmt(p[0])}, ${K.fmt(p[1])})`, t.x + 14, t.y + t.h - 20 * k, tint, c, { align: "left", size: 13 });
  }

  function draw() {
    const c = K.palette();
    const ctx = S.ctx;
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.fillStyle = "#f7f8f7";
    ctx.fillRect(0, 0, S.w, S.h);
    hits = [];
    tiles().forEach(t => drawTile(t, c));
  }

  function render() {
    if (panel.hidden || !root.classList.contains("applications-active")) return;
    const fit = S.fit();
    if (!fit) return;
    if (fit === "changed") dirty = true;
    if (!dirty) return;
    dirty = false;
    draw();
  }

  // ---------- Maus ----------
  function hitTest(p) {
    const radius = 14 * S.k();
    let best = -1;
    let bestD = radius;
    hits.forEach(h => {
      const d = Math.hypot(p[0] - h.x, p[1] - h.y);
      if (d < bestD) { best = h.i; bestD = d; }
    });
    return best;
  }
  canvas.addEventListener("pointermove", event => {
    const i = hitTest(S.pointer(event));
    if (i !== hover) { hover = i; dirty = true; }
    canvas.style.cursor = i >= 0 ? "pointer" : "default";
  });
  canvas.addEventListener("pointerleave", () => { if (hover !== -1) { hover = -1; dirty = true; } });
  canvas.addEventListener("pointerdown", event => {
    const i = hitTest(S.pointer(event));
    if (i < 0) return;
    state.sel = i;
    syncText();
    persist();
    dirty = true;
  });

  // ---------- Eingabe der Matrizen ----------
  els.inputs.forEach(input => {
    const [m, index] = input.dataset.qkvInput.split(".");
    input.addEventListener("input", () => {
      const value = parseNumber(input.value);
      if (value === null) { input.setAttribute("aria-invalid", "true"); return; }
      input.removeAttribute("aria-invalid");
      state.W[m][Number(index)] = K.clamp(value, -LIMIT, LIMIT);
      syncText();
      persist();
      dirty = true;
    });
    input.addEventListener("blur", syncInputs);
    input.addEventListener("keydown", event => { if (event.key === "Enter") input.blur(); });
  });
  const noiseSlider = K.slider({
    label: "Rauschen σ",
    min: 0, max: NOISE_MAX, step: 0.01, value: state.noise,
    format: v => K.fmt(v, 2),
    onInput: v => { state.noise = v; syncText(); persist(); dirty = true; }
  });
  els.noiseHost.appendChild(noiseSlider.el);
  els.reroll.addEventListener("click", () => {
    state.z = freshNoise();
    syncText();
    persist();
    dirty = true;
  });
  els.reset.addEventListener("click", () => {
    Object.assign(state, defaults());
    noiseSlider.set(state.noise);
    syncInputs();
    syncText();
    persist();
    dirty = true;
  });

  const style = document.createElement("style");
  style.textContent = `
    #linlab-app .qkv-matrices { display: grid; gap: 12px; }
    #linlab-app .qkv-matrix { display: flex; align-items: center; gap: 10px; font: 700 17px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    #linlab-app .qkv-matrix > .qkv-name { min-width: 46px; }
    #linlab-app .qkv-matrix sub { font-size: 12px; }
    #linlab-app .qkv-fields {
      display: grid;
      grid-template-columns: repeat(2, 64px);
      gap: 6px;
      padding: 5px 8px;
      border: 2px solid var(--muted);
      border-top-color: transparent;
      border-bottom-color: transparent;
      border-radius: 16px;
    }
    #linlab-app .qkv-fields input {
      width: 64px;
      padding: 6px 4px;
      font: 600 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      text-align: center;
    }
    #linlab-app .qkv-fields input[aria-invalid="true"] { border-color: var(--danger); box-shadow: 0 0 0 3px rgba(185, 50, 50, 0.14); }
    #linlab-app .qkv-q { color: var(--accent); }
    #linlab-app .qkv-k { color: var(--accent-2); }
    #linlab-app .qkv-v { color: var(--violet); }
  `;
  root.prepend(style);

  syncInputs();
  syncText();
  window.LinlabQKV = { render };
})();
