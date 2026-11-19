(() => {
  "use strict";

  // Gemeinsame Bausteine für die Anwendungen «Transformer: Q, K, V» und «PCA»:
  // Zahlenformat, kleine lineare Algebra, Zeichnen auf dem Canvas, Regler und Stile.

  const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

  // ---------- Zahlen und Text ----------
  function fmt(value, digits = 2) {
    if (!Number.isFinite(value)) return "–";
    const f = 10 ** digits;
    let v = Math.round(value * f) / f;
    if (Object.is(v, -0)) v = 0;
    const text = Math.abs(v).toLocaleString("de-CH", { maximumFractionDigits: digits });
    return v < 0 ? `−${text}` : text;
  }

  const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  const SUB = "₀₁₂₃₄₅₆₇₈₉";
  const sup = n => String(n).replace(/\d/g, d => SUP[d]);
  const sub = n => String(n).replace(/\d/g, d => SUB[d]);

  // Polynom mit Koeffizienten c (c[i] vor xⁱ) als lesbarer Text, z. B. «1 + 0.5x − 0.5x²»
  function polyText(c, { digits = 2, variable = "x" } = {}) {
    const eps = 0.5 * 10 ** -digits;
    const terms = [];
    c.forEach((value, i) => {
      if (Math.abs(value) < eps) return;
      const num = fmt(Math.abs(value), digits);
      const power = i === 0 ? "" : i === 1 ? variable : variable + sup(i);
      const body = i === 0 ? num : (num === "1" ? power : num + power);
      terms.push({ neg: value < 0, body });
    });
    if (!terms.length) return "0";
    return terms.map((t, j) => (j === 0 ? (t.neg ? "−" : "") : (t.neg ? " − " : " + ")) + t.body).join("");
  }

  const polyEval = (c, x) => {
    let v = 0;
    for (let i = c.length - 1; i >= 0; i -= 1) v = v * x + c[i];
    return v;
  };

  // ---------- Lineare Algebra ----------
  // Gauss mit Spaltenpivotsuche; null, falls die Matrix (fast) singulär ist.
  function solve(M, rhs) {
    const n = rhs.length;
    const a = M.map((row, i) => [...row, rhs[i]]);
    for (let col = 0; col < n; col += 1) {
      let piv = col;
      for (let r = col + 1; r < n; r += 1) if (Math.abs(a[r][col]) > Math.abs(a[piv][col])) piv = r;
      if (Math.abs(a[piv][col]) < 1e-12) return null;
      [a[col], a[piv]] = [a[piv], a[col]];
      for (let r = col + 1; r < n; r += 1) {
        const f = a[r][col] / a[col][col];
        for (let k = col; k <= n; k += 1) a[r][k] -= f * a[col][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r -= 1) {
      let s = a[r][n];
      for (let k = r + 1; k < n; k += 1) s -= a[r][k] * x[k];
      x[r] = s / a[r][r];
    }
    return x;
  }

  // Kleinste Quadrate min ‖A·c − y‖ über eine Householder-QR-Zerlegung (stabiler als die Normalgleichung).
  function leastSquares(A, y) {
    const m = A.length;
    const n = A[0].length;
    if (m < n) return null;
    const R = A.map(row => row.slice());
    const b = y.slice();
    for (let k = 0; k < n; k += 1) {
      let norm = 0;
      for (let i = k; i < m; i += 1) norm += R[i][k] ** 2;
      norm = Math.sqrt(norm);
      if (norm < 1e-12) return null;
      const alpha = R[k][k] > 0 ? -norm : norm;
      const v = new Array(m).fill(0);
      for (let i = k; i < m; i += 1) v[i] = R[i][k];
      v[k] -= alpha;
      let vv = 0;
      for (let i = k; i < m; i += 1) vv += v[i] ** 2;
      if (vv < 1e-30) continue;
      for (let j = k; j < n; j += 1) {
        let dot = 0;
        for (let i = k; i < m; i += 1) dot += v[i] * R[i][j];
        const f = 2 * dot / vv;
        for (let i = k; i < m; i += 1) R[i][j] -= f * v[i];
      }
      let dot = 0;
      for (let i = k; i < m; i += 1) dot += v[i] * b[i];
      const f = 2 * dot / vv;
      for (let i = k; i < m; i += 1) b[i] -= f * v[i];
    }
    const c = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r -= 1) {
      if (Math.abs(R[r][r]) < 1e-10 * (1 + Math.abs(R[0][0]))) return null;
      let s = b[r];
      for (let k = r + 1; k < n; k += 1) s -= R[r][k] * c[k];
      c[r] = s / R[r][r];
    }
    return c;
  }

  // ---------- Farben ----------
  // Nur noch helle Darstellung
  function palette() {
    return {
      bg0: "#ffffff", bg1: "#f7f8f7", ink: "#15202b", muted: "#69767c",
      grid: "rgba(21,32,43,0.07)", axis: "rgba(21,32,43,0.42)",
      teal: "#008f8c", orange: "#d65c3d", gold: "#c48a0c", green: "#228c5c", blue: "#2f6fb0", red: "#b93232", violet: "#7258c8",
      handle: "#ffffff", onColor: "#ffffff", panel: "rgba(21,32,43,0.025)", line: "#e1e6e7"
    };
  }
  // Reihenfolge der Farben für Basisfunktionen (passt zu den CSS-Klassen .lk-s0 … .lk-s4)
  const series = c => [c.teal, c.orange, c.gold, c.green, c.blue, c.red];

  // ---------- Canvas ----------
  function surface(canvas) {
    const ctx = canvas.getContext("2d");
    const s = { canvas, ctx, w: 0, h: 0, dpr: 1 };
    // Passt die Pixelgrösse an; liefert false (unsichtbar), "changed" oder "same".
    s.fit = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      let changed = false;
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; changed = true; }
      if (s.w !== rect.width || s.h !== rect.height || s.dpr !== dpr) { s.w = rect.width; s.h = rect.height; s.dpr = dpr; changed = true; }
      return changed ? "changed" : "same";
    };
    s.begin = c => {
      ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      const g = ctx.createLinearGradient(0, 0, 0, s.h);
      g.addColorStop(0, c.bg0);
      g.addColorStop(1, c.bg1);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, s.w, s.h);
    };
    // Schriftgrösse wächst mit der Zeichenfläche, damit es am Beamer lesbar bleibt.
    s.k = () => Math.max(0.9, Math.min(1.6, Math.min(s.w, s.h) / 620));
    s.font = (px, weight = 600, mono = false) => `${weight} ${Math.round(px * s.k())}px ${mono ? MONO : FONT}`;
    s.pointer = event => {
      const r = canvas.getBoundingClientRect();
      return [event.clientX - r.left, event.clientY - r.top];
    };
    return s;
  }

  // Abbildung Datenkoordinaten → Bildkoordinaten in einem Rechteck box = {x, y, w, h}
  function view(box, xr, yr, opts = {}) {
    let [x0, x1] = xr;
    let [y0, y1] = yr;
    if (opts.equal) {
      const scale = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
      const ex = (box.w / scale - (x1 - x0)) / 2;
      const ey = (box.h / scale - (y1 - y0)) / 2;
      x0 -= ex; x1 += ex; y0 -= ey; y1 += ey;
    }
    const sx = box.w / (x1 - x0);
    const sy = box.h / (y1 - y0);
    return {
      box, x0, x1, y0, y1, sx, sy,
      X: x => box.x + (x - x0) * sx,
      Y: y => box.y + box.h - (y - y0) * sy,
      fromX: px => x0 + (px - box.x) / sx,
      fromY: py => y0 + (box.y + box.h - py) / sy,
      inside: (px, py) => px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h
    };
  }

  const clip = (ctx, box) => { ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip(); };

  function niceStep(pxPerUnit, minPx) {
    const raw = minPx / pxPerUnit;
    const p = 10 ** Math.floor(Math.log10(raw));
    for (const m of [1, 2, 5]) if (m * p >= raw - 1e-12) return m * p;
    return 10 * p;
  }
  const decimalsFor = step => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  function ticks(a, b, step) {
    const out = [];
    const d = decimalsFor(step);
    for (let i = Math.ceil(a / step - 1e-9); i * step <= b + 1e-9; i += 1) {
      const value = Math.round(i * step * 1e9) / 1e9;
      out.push({ v: value, label: fmt(value, d) });
    }
    return out;
  }

  function grid(s, v, c, opts = {}) {
    const { ctx } = s;
    const k = s.k();
    const xs = opts.xTicks || ticks(v.x0, v.x1, opts.xStep || niceStep(v.sx, 60 * k));
    const ys = opts.yTicks || ticks(v.y0, v.y1, opts.yStep || niceStep(v.sy, 46 * k));
    ctx.save();
    clip(ctx, v.box);
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.grid;
    ctx.beginPath();
    xs.forEach(t => { const px = Math.round(v.X(t.v)) + 0.5; ctx.moveTo(px, v.box.y); ctx.lineTo(px, v.box.y + v.box.h); });
    ys.forEach(t => { const py = Math.round(v.Y(t.v)) + 0.5; ctx.moveTo(v.box.x, py); ctx.lineTo(v.box.x + v.box.w, py); });
    ctx.stroke();
    ctx.strokeStyle = c.axis;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const axisY = v.Y(0);
    const axisX = v.X(0);
    if (v.y0 <= 0 && v.y1 >= 0) { ctx.moveTo(v.box.x, axisY); ctx.lineTo(v.box.x + v.box.w, axisY); }
    if (v.x0 <= 0 && v.x1 >= 0 && !opts.noYAxis) { ctx.moveTo(axisX, v.box.y); ctx.lineTo(axisX, v.box.y + v.box.h); }
    ctx.stroke();
    ctx.restore();
    if (opts.labels === false) return;
    ctx.save();
    ctx.fillStyle = c.muted;
    ctx.font = s.font(opts.labelSize || 12, 600);
    const yLab = Math.max(v.box.y + 4, Math.min(v.box.y + v.box.h - 18 * k, axisY + 5));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    xs.forEach(t => {
      if (t.v === 0 && !opts.zeroLabel) return;
      const px = v.X(t.v);
      if (px < v.box.x + 10 || px > v.box.x + v.box.w - 10) return;
      ctx.fillText(t.label, px, yLab);
    });
    if (opts.yLabels !== false) {
      const xLab = Math.max(v.box.x + 30 * k, Math.min(v.box.x + v.box.w - 4, axisX - 6));
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ys.forEach(t => {
        if (t.v === 0) return;
        const py = v.Y(t.v);
        if (py < v.box.y + 8 || py > v.box.y + v.box.h - 8) return;
        ctx.fillText(t.label, xLab, py);
      });
    }
    ctx.restore();
  }

  function line(s, a, b, color, width, opts = {}) {
    const { ctx } = s;
    ctx.save();
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.restore();
  }

  // Funktionsgraph f im Rechteck von v, abgetastet alle paar Pixel
  function curve(s, v, f, color, width, opts = {}) {
    const { ctx } = s;
    ctx.save();
    clip(ctx, v.box);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.globalAlpha = opts.alpha ?? 1;
    if (opts.dash) ctx.setLineDash(opts.dash);
    ctx.beginPath();
    const step = opts.step || 2;
    const lo = v.box.y - v.box.h;
    const hi = v.box.y + 2 * v.box.h;
    const px0 = v.X(opts.from ?? v.x0);
    const px1 = v.X(opts.to ?? v.x1);
    let pen = false;
    for (let px = px0; px <= px1 + step - 0.01; px += step) {
      const qx = Math.min(px, px1);
      const y = f(v.fromX(qx));
      if (!Number.isFinite(y)) { pen = false; continue; }
      const py = Math.max(lo, Math.min(hi, v.Y(y)));
      if (pen) ctx.lineTo(qx, py); else { ctx.moveTo(qx, py); pen = true; }
    }
    ctx.stroke();
    ctx.restore();
  }

  // Fläche zwischen f und der Achse: oberhalb in colorPos, unterhalb in colorNeg
  function fillSigned(s, v, f, colorPos, colorNeg, alpha = 0.3) {
    const { ctx } = s;
    ctx.save();
    clip(ctx, v.box);
    ctx.globalAlpha = alpha;
    const base = v.Y(0);
    [[colorPos, y => Math.max(0, y)], [colorNeg, y => Math.min(0, y)]].forEach(([color, cut]) => {
      ctx.beginPath();
      ctx.moveTo(v.box.x, base);
      for (let px = v.box.x; px <= v.box.x + v.box.w + 1; px += 2) ctx.lineTo(px, v.Y(cut(f(v.fromX(px)))));
      ctx.lineTo(v.box.x + v.box.w, base);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    });
    ctx.restore();
  }

  function arrow(s, a, b, color, width, alpha = 1) {
    const { ctx } = s;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 1.5) return;
    const ux = dx / length;
    const uy = dy / length;
    const head = Math.min(length, Math.max(11, width * 3.2));
    const half = head * 0.42;
    const base = [b[0] - ux * head, b[1] - uy * head];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    if (length > head) {
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(base[0] + ux, base[1] + uy);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(base[0] - uy * half, base[1] + ux * half);
    ctx.lineTo(base[0] + uy * half, base[1] - ux * half);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function handle(s, x, y, color, c, active = false, radius = 8.5) {
    const { ctx } = s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, (active ? radius + 2.5 : radius) * s.k(), 0, Math.PI * 2);
    ctx.fillStyle = c.handle;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }

  function dot(s, x, y, color, radius = 5) {
    const { ctx } = s;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius * s.k(), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  // Beschriftung auf farbigem Grund; bleibt immer ganz im Bild.
  function pill(s, text, x, y, color, c, opts = {}) {
    const { ctx } = s;
    const k = s.k();
    const size = opts.size || 14;
    ctx.save();
    ctx.font = s.font(size, 700);
    const padX = 8 * k;
    const h = (size + 10) * k;
    const w = ctx.measureText(text).width + 2 * padX;
    let bx = opts.align === "left" ? x : opts.align === "right" ? x - w : x - w / 2;
    let by = y - h / 2;
    bx = Math.max(4, Math.min(s.w - w - 4, bx));
    by = Math.max(4, Math.min(s.h - h - 4, by));
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, w, h, h / 2); else ctx.rect(bx, by, w, h);
    ctx.fill();
    ctx.fillStyle = c.onColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, bx + w / 2, by + h / 2 + 0.5);
    ctx.restore();
    return { x: bx, y: by, w, h };
  }

  function label(s, text, x, y, color, opts = {}) {
    const { ctx } = s;
    ctx.save();
    ctx.font = s.font(opts.size || 13, opts.weight || 700, opts.mono);
    ctx.fillStyle = color;
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.textAlign = opts.align || "left";
    ctx.textBaseline = opts.baseline || "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // ---------- MathML ----------
  const mnum = (value, digits = 2) => {
    const t = fmt(value, digits);
    return t.startsWith("−") ? `<mrow><mo>−</mo><mn>${t.slice(1)}</mn></mrow>` : `<mn>${t}</mn>`;
  };
  const mvec = (items, cls = "") => `<mrow${cls ? ` class="${cls}"` : ""}><mo>(</mo><mtable>${items.map(x => `<mtr><mtd>${x}</mtd></mtr>`).join("")}</mtable><mo>)</mo></mrow>`;
  const mmat = rows => `<mrow><mo>(</mo><mtable columnspacing="0.8em">${rows.map(r => `<mtr>${r.map(x => `<mtd>${x}</mtd>`).join("")}</mtr>`).join("")}</mtable><mo>)</mo></mrow>`;
  const mcoords = (name, basis) => `<msub><mrow><mo>[</mo><mi>${name}</mi><mo>]</mo></mrow><mi>${basis}</mi></msub>`;

  // ---------- Regler und Speicher ----------
  function slider({ label: html, min, max, step, value, format = v => fmt(v), onInput }) {
    const el = document.createElement("label");
    el.className = "application-range";
    el.innerHTML = "<div><span></span><output></output></div><input type=\"range\">";
    const span = el.querySelector("span");
    const out = el.querySelector("output");
    const input = el.querySelector("input");
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    span.innerHTML = html;
    const set = v => { input.value = String(v); out.textContent = format(v); };
    set(value);
    input.addEventListener("input", () => {
      const v = Number(input.value);
      out.textContent = format(v);
      onInput(v);
    });
    return {
      el, input, set,
      setLabel: text => { span.innerHTML = text; },
      setRange: (lo, hi) => { input.min = String(lo); input.max = String(hi); }
    };
  }

  function store(key) {
    return {
      load() { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; } },
      save(value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* Speichern ist optional. */ } }
    };
  }
  const num = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
  const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------- Stile ----------
  const style = document.createElement("style");
  style.textContent = `
    #linlab-app .lk-panel [hidden] { display: none !important; }
    #linlab-app .lk-visual {
      min-width: 0;
      min-height: 0;
      overflow: hidden;
      display: grid;
      grid-template-rows: auto minmax(0, 1fr) auto;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
    }
    #linlab-app .lk-canvas-wrap { position: relative; min-height: 300px; overflow: hidden; }
    #linlab-app .lk-canvas-wrap canvas {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      touch-action: none;
    }
    #linlab-app .lk-metrics {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      border-top: 1px solid var(--line);
      background: var(--panel-2);
    }
    #linlab-app .lk-metrics > div {
      min-width: 0;
      padding: 12px 16px 14px;
      display: grid;
      gap: 4px;
      border-left: 1px solid var(--line);
      transition: opacity 0.2s;
    }
    #linlab-app .lk-metrics > div:first-child { border-left: 0; }
    #linlab-app .lk-metrics.lk-lead { grid-auto-flow: row; grid-template-columns: minmax(0, 1.9fr) minmax(0, 1fr) minmax(0, 1fr); }
    #linlab-app .lk-metrics > div.is-dimmed { opacity: 0.3; }
    #linlab-app .lk-metrics > div > span {
      color: var(--muted);
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      hyphens: auto;
      overflow-wrap: break-word;
    }
    #linlab-app .lk-metrics strong {
      overflow: hidden;
      color: var(--ink);
      font: 700 clamp(15px, 1.5vw, 23px) ${MONO};
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    #linlab-app .lk-segment { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
    #linlab-app .lk-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    #linlab-app .lk-buttons .lk-wide { grid-column: 1 / -1; }
    #linlab-app .lk-panel button[aria-pressed="true"] {
      color: #fff;
      border-color: var(--accent);
      background: var(--accent);
    }
    #linlab-app .lk-math { overflow-x: auto; padding: 2px 0; color: var(--ink); text-align: center; }
    #linlab-app .lk-math math { font-size: 18px; }
    #linlab-app .lk-math math + math { margin-top: 12px; }
    #linlab-app .lk-note { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.45; }
    #linlab-app .lk-score { margin: 0; color: var(--ink); font: 700 14px ${MONO}; line-height: 1.5; }
    #linlab-app .lk-sliders { display: grid; gap: 10px; }
    #linlab-app .lk-s0 { color: var(--accent); }
    #linlab-app .lk-s1 { color: var(--accent-2); }
    #linlab-app .lk-s2 { color: #b07a06; }
    #linlab-app .lk-s3 { color: var(--green); }
    #linlab-app .lk-s4, #linlab-app .lk-blue { color: #2f6fb0; }
    #linlab-app .lk-violet { color: var(--violet); }
    #linlab-app .lk-muted { color: var(--muted); }
  `;
  document.getElementById("linlab-app").prepend(style);

  window.LinlabKit = {
    fmt, sup, sub, polyText, polyEval, solve, leastSquares,
    palette, series, surface, view, clip, niceStep, ticks, grid, line, curve, fillSigned, arrow, handle, dot, pill, label,
    mnum, mvec, mmat, mcoords, slider, store, num, oneOf, bool, ease, clamp
  };
})();
