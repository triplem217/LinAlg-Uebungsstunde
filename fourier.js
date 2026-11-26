(() => {
  "use strict";

  // Basiswechsel – Fourier: eine Schwingung als Summe von 5 Sinus-Schwingungen.
  // Komponente k: aₖ · sin(2π fₖ t + φₖ), t von 0 bis 1. Die Amplituden aₖ sind die Koordinaten der Schwingung
  // in der «Sinus-Basis»; das Spektrum rechts zeigt sie als Balken an der Stelle ihrer Frequenz.
  // Bedienung: Balken im Spektrum ziehen = Amplitude, Kurve in ihrer Zeile seitlich ziehen = Phase,
  // ‹ › = Frequenz (1 bis 10, nie doppelt), Farbpunkt = aus der Summe nehmen, ▶ = Ton.
  // «Zerlegen»: Bei einer neuen Schwingung sieht man nur die Gesamtkurve. Jeder Klick löst die nächste Komponente
  // (tiefste Frequenz zuerst) aus der Kurve, lässt sie in ihre Zeile gleiten und ihre Amplitude ins Spektrum fliegen.

  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="fourier"]');
  const canvas = root.querySelector("#fourier-canvas");
  const S = K.surface(canvas);
  const saved = K.store("linlab-fourier-v1");

  const N = 5;             // Anzahl Komponenten
  const FMAX = 10;         // höchste Frequenz
  const TOTAL_R = 3.2;     // feste Skala der Gesamtkurve (−3.2 … 3.2)
  const ROW_R = 1.18;      // feste Skala jeder Zeile (Amplitude höchstens 1)
  const BASE_HZ = 110;     // Ton: Frequenz f klingt mit f · 110 Hz
  const VOL = 0.16;
  const SHOW_MS = 450;     // Komponente erscheint in der Gesamtkurve
  const GLIDE_MS = 1600;   // … gleitet in ihre Zeile
  const PAUSE_MS = 350;    // … ihre Amplitude wird markiert
  const FLY_MS = 1100;     // … und fliegt als Balken ins Spektrum
  const ANIM_MS = SHOW_MS + GLIDE_MS + PAUSE_MS + FLY_MS;
  const CLICK_PX = 5;
  const TAU = 2 * Math.PI;

  // ---------- Zustand ----------
  const defaults = () => ({
    comps: [
      { f: 1, a: 1, p: 0, on: true },
      { f: 2, a: 0.55, p: 1.2, on: true },
      { f: 3, a: 0.75, p: 2.6, on: true },
      { f: 5, a: 0.4, p: 0.6, on: true },
      { f: 8, a: 0.3, p: 4, on: true }
    ]
  });
  function loadState() {
    const s = saved.load();
    const d = defaults();
    if (!s || !Array.isArray(s.comps) || s.comps.length !== N) return d;
    const comps = s.comps.map((c, i) => ({
      f: Math.round(K.num(c && c.f, 1, FMAX, d.comps[i].f)),
      a: K.num(c && c.a, 0, 1, d.comps[i].a),
      p: K.num(c && c.p, -1e6, 1e6, d.comps[i].p),
      on: K.bool(c && c.on, true)
    }));
    if (new Set(comps.map(c => c.f)).size !== N) return d;
    return { comps };
  }
  const state = loadState();
  const persist = () => saved.save(state);
  const comps = () => state.comps;

  const wave = c => t => c.a * Math.sin(TAU * c.f * t + c.p);
  const total = t => comps().reduce((s, c) => (c.on ? s + c.a * Math.sin(TAU * c.f * t + c.p) : s), 0);

  // Reihenfolge der Zeilen: nach Frequenz
  const order = () => comps().map((c, i) => i).sort((i, j) => comps()[i].f - comps()[j].f);
  const rank = i => order().indexOf(i);

  function randomWave() {
    const pool = Array.from({ length: FMAX }, (_, k) => k + 1);
    for (let k = pool.length - 1; k > 0; k -= 1) {
      const j = Math.floor(Math.random() * (k + 1));
      [pool[k], pool[j]] = [pool[j], pool[k]];
    }
    const fs = pool.slice(0, N).sort((a, b) => a - b);
    state.comps = fs.map(f => ({ f, a: Math.round((0.25 + Math.random() * 0.75) * 20) / 20, p: Math.random() * TAU, on: true }));
  }

  // ---------- Zerlegen ----------
  // shown = Anzahl fertig gezeigter Komponenten (in Zeilenreihenfolge), anim = laufende Komponente
  let shown = 0;
  let anim = null;
  const revealed = i => rank(i) < shown;
  function finishAnim() {
    if (!anim) return;
    anim = null;
    shown = Math.min(N, shown + 1);
  }
  function revealAll() {
    anim = null;
    shown = N;
  }
  function split(now) {
    if (anim) finishAnim();
    if (shown >= N) { syncButtons(); dirty = true; return; }
    anim = { i: order()[shown], start: now };
    syncButtons();
    dirty = true;
  }
  function phaseOf(now) {
    if (!anim) return null;
    const t = now - anim.start;
    const part = (from, ms) => K.clamp((t - from) / ms, 0, 1);
    return {
      show: part(0, SHOW_MS),
      glide: part(SHOW_MS, GLIDE_MS),
      pause: part(SHOW_MS + GLIDE_MS, PAUSE_MS),
      fly: part(SHOW_MS + GLIDE_MS + PAUSE_MS, FLY_MS),
      done: t >= ANIM_MS
    };
  }

  // ---------- Ton ----------
  // Fünf Sinus-Oszillatoren laufen dauernd; die Lautstärke jedes einzelnen entscheidet, was man hört.
  let audio = null;
  let playing = null;   // null | "sum" | Index einer Komponente
  let suspendTimer = 0;
  function ensureAudio() {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      const osc = [];
      const gain = [];
      for (let i = 0; i < N; i += 1) {
        const o = ctx.createOscillator();
        o.type = "sine";
        const g = ctx.createGain();
        g.gain.value = 0;
        o.connect(g);
        g.connect(master);
        o.start();
        osc.push(o);
        gain.push(g);
      }
      audio = { ctx, master, osc, gain };
    }
    if (audio.ctx.state === "suspended") audio.ctx.resume();
    return audio;
  }
  function syncAudio() {
    if (!audio) return;
    const t = audio.ctx.currentTime;
    comps().forEach((c, i) => {
      audio.osc[i].frequency.setTargetAtTime(BASE_HZ * c.f, t, 0.015);
      const audible = playing === "sum" ? c.on : playing === i;
      audio.gain[i].gain.setTargetAtTime(audible ? c.a * VOL : 0, t, 0.03);
    });
    audio.master.gain.setTargetAtTime(playing === null ? 0 : 1, t, 0.04);
    clearTimeout(suspendTimer);
    if (playing === null) suspendTimer = setTimeout(() => { if (playing === null && audio) audio.ctx.suspend(); }, 400);
  }
  function togglePlay(what) {
    if (playing === what) playing = null;
    else {
      if (!ensureAudio()) return;
      playing = what;
    }
    syncAudio();
    dirty = true;
  }
  function stopSound() {
    if (playing === null) return;
    playing = null;
    syncAudio();
    dirty = true;
  }
  // Ton aus, sobald man die Anwendung verlässt
  new MutationObserver(() => { if (panel.hidden) stopSound(); }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  // ---------- Elemente ----------
  const els = {
    split: root.querySelector("#fourier-split"),
    random: root.querySelector("#fourier-random"),
    reset: root.querySelector("#fourier-reset")
  };
  function syncButtons() {
    els.split.disabled = shown >= N && !anim;
  }

  let dirty = true;
  let hover = -1;       // Komponente unter der Maus
  let hoverBtn = null;  // Knopf unter der Maus
  function changed() {
    syncAudio();
    persist();
    dirty = true;
  }

  // ---------- Aufteilung ----------
  // Zeilenpositionen gleiten weich, wenn sich die Reihenfolge ändert (Frequenz verstellt)
  const rowPos = comps().map((c, i) => rank(i));
  let lastNow = 0;

  function layout() {
    const k = S.k();
    const pad = 14 * k;
    const axis = 24 * k;
    const top = pad;
    const bottom = S.h - pad - axis;
    const totalH = (bottom - top) * 0.28;
    const rowsTop = top + totalH + 12 * k;
    const rowH = (bottom - rowsTop) / N;
    const leftW = (S.w - 2 * pad) * 0.7;
    const lw = 112 * k;
    const x0 = pad + lw;
    const x1 = pad + leftW;
    const specX = x1 + 22 * k;
    const specR = S.w - pad;
    const sx0 = specX + 26 * k;
    const sw = Math.max(40, specR - sx0 - 36 * k);
    return {
      k, pad, top, bottom, x0, x1, lab: pad,
      total: { x: x0, y: top, w: x1 - x0, h: totalH },
      rowsTop, rowH,
      spec: { x: specX, r: specR, top: rowsTop, bottom, x0: sx0, w: sw, slot: (bottom - rowsTop) / FMAX }
    };
  }
  const rowY = (L, i) => L.rowsTop + rowPos[i] * L.rowH;
  const rowCy = (L, i) => rowY(L, i) + L.rowH / 2;
  const rowPpu = L => (L.rowH / 2 - 3 * L.k) / ROW_R;
  const totalCy = L => L.total.y + L.total.h / 2;
  const totalPpu = L => L.total.h / 2 / TOTAL_R;
  const slotY = (L, f) => L.spec.top + (f - 0.5) * L.spec.slot;
  const barTh = L => Math.min(L.spec.slot * 0.62, 26 * L.k);
  const tToX = (L, t) => L.x0 + t * (L.x1 - L.x0);

  // Knöpfe in der Beschriftungsspalte einer Zeile (row = Index der Komponente, oder "sum")
  function buttonsOf(L, row) {
    const k = L.k;
    const cy = row === "sum" ? totalCy(L) : rowCy(L, row);
    const x = L.lab;
    const list = [{ id: "play", x: x + 95 * k, y: cy, r: 11 * k }];
    if (row !== "sum") {
      list.push({ id: "toggle", x: x + 9 * k, y: cy, r: 9 * k });
      list.push({ id: "down", x: x + 27 * k, y: cy, r: 9 * k });
      list.push({ id: "up", x: x + 73 * k, y: cy, r: 9 * k });
    }
    return list;
  }

  // ---------- Zeichnen ----------
  function wavePath(L, fn, cy, ppu) {
    const { ctx } = S;
    ctx.beginPath();
    const step = 1.5;
    for (let px = L.x0; px <= L.x1 + 0.01; px += step) {
      const t = (Math.min(px, L.x1) - L.x0) / (L.x1 - L.x0);
      const py = cy - fn(t) * ppu;
      if (px === L.x0) ctx.moveTo(px, py); else ctx.lineTo(Math.min(px, L.x1), py);
    }
  }
  function strokeWave(L, fn, cy, ppu, color, width, alpha = 1, clipBox = null) {
    const { ctx } = S;
    ctx.save();
    if (clipBox) K.clip(ctx, clipBox);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    wavePath(L, fn, cy, ppu);
    ctx.stroke();
    ctx.restore();
  }
  const freeFreq = (i, dir) => {
    const used = new Set(comps().filter((_, j) => j !== i).map(c => c.f));
    let f = comps()[i].f + dir;
    while (f >= 1 && f <= FMAX && used.has(f)) f += dir;
    return f >= 1 && f <= FMAX ? f : null;
  };

  function drawPlay(b, color, active, hot, c) {
    const { ctx } = S;
    const k = S.k();
    ctx.save();
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, TAU);
    ctx.fillStyle = active ? color : hot ? "rgba(21,32,43,0.09)" : "rgba(21,32,43,0.05)";
    ctx.fill();
    ctx.fillStyle = active ? c.onColor : color;
    if (active) {
      const s = 4.2 * k;
      ctx.fillRect(b.x - s, b.y - s, 2 * s, 2 * s);
    } else {
      const s = 5.2 * k;
      ctx.beginPath();
      ctx.moveTo(b.x - s * 0.7, b.y - s);
      ctx.lineTo(b.x + s, b.y);
      ctx.lineTo(b.x - s * 0.7, b.y + s);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  function drawChevron(b, dir, color, enabled, hot) {
    const { ctx } = S;
    const k = S.k();
    ctx.save();
    if (hot && enabled) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fillStyle = "rgba(21,32,43,0.07)";
      ctx.fill();
    }
    ctx.globalAlpha = enabled ? 1 : 0.25;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2 * k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const s = 4 * k;
    ctx.beginPath();
    ctx.moveTo(b.x - dir * s * 0.5, b.y - s);
    ctx.lineTo(b.x + dir * s * 0.5, b.y);
    ctx.lineTo(b.x - dir * s * 0.5, b.y + s);
    ctx.stroke();
    ctx.restore();
  }

  function drawRowLabel(L, i, col, c) {
    const { ctx } = S;
    const comp = comps()[i];
    const bs = buttonsOf(L, i);
    const hot = id => hoverBtn && hoverBtn.row === i && hoverBtn.id === id;
    const [play, toggle, down, up] = bs;
    // Farbpunkt: voll = in der Summe, Ring = herausgenommen
    ctx.save();
    ctx.beginPath();
    ctx.arc(toggle.x, toggle.y, 6.5 * L.k, 0, TAU);
    if (comp.on) { ctx.fillStyle = col; ctx.fill(); }
    ctx.lineWidth = 2.2 * L.k;
    ctx.strokeStyle = col;
    ctx.stroke();
    if (hot("toggle")) {
      ctx.beginPath();
      ctx.arc(toggle.x, toggle.y, 10 * L.k, 0, TAU);
      ctx.lineWidth = 1.2 * L.k;
      ctx.globalAlpha = 0.45;
      ctx.stroke();
    }
    ctx.restore();
    drawChevron(down, -1, c.ink, freeFreq(i, -1) !== null, hot("down"));
    drawChevron(up, 1, c.ink, freeFreq(i, 1) !== null, hot("up"));
    K.label(S, `f = ${comp.f}`, (down.x + up.x) / 2, rowCy(L, i), comp.on ? c.ink : c.muted, { size: 14, align: "center" });
    drawPlay(play, col, playing === i, hot("play"), c);
  }

  function drawBar(L, f, a, col, on, hot, c, alpha = 1) {
    const { ctx } = S;
    const th = barTh(L);
    const y = slotY(L, f);
    const len = a * L.spec.w;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (on) {
      ctx.fillStyle = col;
      ctx.fillRect(L.spec.x0, y - th / 2, len, th);
    } else {
      ctx.fillStyle = col;
      ctx.globalAlpha = alpha * 0.1;
      ctx.fillRect(L.spec.x0, y - th / 2, len, th);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8 * L.k;
      ctx.strokeRect(L.spec.x0 + 0.9 * L.k, y - th / 2 + 0.9 * L.k, Math.max(0, len - 1.8 * L.k), th - 1.8 * L.k);
    }
    if (hot) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.fillRect(L.spec.x0 + len - 2 * L.k, y - th / 2 - 3 * L.k, 4 * L.k, th + 6 * L.k);
    }
    ctx.restore();
    K.label(S, K.fmt(a, 2), L.spec.x0 + len + 7 * L.k, y, on ? c.ink : c.muted, { size: 12, mono: true, alpha });
  }

  // erste Wellenspitze von Komponente c in 0 ≤ t < 1
  function crestT(comp) {
    let t = (Math.PI / 2 - comp.p) / (TAU * comp.f);
    const per = 1 / comp.f;
    t -= Math.floor(t / per) * per;
    return t;
  }

  function draw(now) {
    const c = K.palette();
    const col = K.series(c);
    const L = layout();
    const { ctx } = S;
    const k = L.k;
    S.begin(c);

    // Gesamtkurve
    ctx.save();
    ctx.fillStyle = "rgba(21,32,43,0.025)";
    ctx.fillRect(L.total.x, L.total.y, L.total.w, L.total.h);
    ctx.restore();
    K.line(S, [L.x0, totalCy(L)], [L.x1, totalCy(L)], c.axis, 1.2);
    K.label(S, "Schwingung", L.lab, L.top + 12 * k, c.ink, { size: 14 });
    strokeWave(L, total, totalCy(L), totalPpu(L), c.ink, 2.8, 1, L.total);
    drawPlay(buttonsOf(L, "sum")[0], c.ink, playing === "sum", hoverBtn && hoverBtn.row === "sum", c);

    // Zeilen
    for (let r = 0; r <= N; r += 1) {
      const y = L.rowsTop + r * L.rowH;
      K.line(S, [L.lab, y], [L.x1, y], c.line, 1);
    }
    K.label(S, "Zeit →", L.x1, L.bottom + 12 * k, c.muted, { size: 12, align: "right", weight: 600 });

    // Spektrum
    const sp = L.spec;
    K.label(S, "Spektrum", sp.x, L.top + 12 * k, c.ink, { size: 14 });
    K.label(S, "f", sp.x + 12 * k, sp.top - 10 * k, c.muted, { size: 12, align: "center", mono: true });
    ctx.save();
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    [0.5, 1].forEach(v => { const x = Math.round(sp.x0 + v * sp.w) + 0.5; ctx.moveTo(x, sp.top); ctx.lineTo(x, sp.bottom); });
    ctx.stroke();
    ctx.restore();
    K.line(S, [sp.x0, sp.top], [sp.x0, sp.bottom], c.axis, 1.4);
    K.line(S, [sp.x0, sp.bottom], [sp.x0 + sp.w + 8 * k, sp.bottom], c.axis, 1.4);
    for (let f = 1; f <= FMAX; f += 1) K.label(S, String(f), sp.x + 12 * k, slotY(L, f), c.muted, { size: 12, align: "center", mono: true, weight: 600 });
    [0, 0.5, 1].forEach(v => K.label(S, K.fmt(v, 1), sp.x0 + v * sp.w, sp.bottom + 12 * k, c.muted, { size: 12, align: "center", weight: 600 }));

    const ph = phaseOf(now);
    comps().forEach((comp, i) => {
      if (!revealed(i)) return;
      const hot = hover === i;
      const cy = rowCy(L, i);
      K.line(S, [L.x0, cy], [L.x1, cy], c.grid, 1);
      strokeWave(L, wave(comp), cy, rowPpu(L), col[i], hot ? 3.4 : 2.5, comp.on ? 1 : 0.28);
      drawRowLabel(L, i, col[i], c);
      drawBar(L, comp.f, comp.a, col[i], comp.on, hot, c);
    });

    // laufende Komponente beim Zerlegen
    if (anim && ph) {
      const i = anim.i;
      const comp = comps()[i];
      const color = col[i];
      const e = K.ease(ph.glide);
      const cy = totalCy(L) + (rowCy(L, i) - totalCy(L)) * e;
      const ppu = totalPpu(L) + (rowPpu(L) - totalPpu(L)) * e;
      if (ph.glide >= 1) {
        K.line(S, [L.x0, rowCy(L, i)], [L.x1, rowCy(L, i)], c.grid, 1);
        drawRowLabel(L, i, color, c);
      }
      strokeWave(L, wave(comp), cy, ppu, color, 2.5 + 0.6 * (1 - e), ph.show);
      // Amplitude: von der ersten Wellenspitze als Strich ins Spektrum, dort als Balken
      if (ph.glide >= 1) {
        const xc = tToX(L, crestT(comp));
        const rc = rowCy(L, i);
        const L0 = comp.a * rowPpu(L);
        const L1 = comp.a * sp.w;
        const f = K.ease(ph.fly);
        const bx = xc + (sp.x0 - xc) * f;
        const by = rc + (slotY(L, comp.f) - rc) * f;
        const ang = -Math.PI / 2 * (1 - f);
        const len = L0 + (L1 - L0) * f;
        const th = 3.5 * k + (barTh(L) - 3.5 * k) * f;
        ctx.save();
        ctx.globalAlpha = Math.min(1, ph.pause * 3);
        ctx.translate(bx, by);
        ctx.rotate(ang);
        ctx.fillStyle = color;
        ctx.fillRect(0, -th / 2, len, th);
        ctx.restore();
        if (ph.fly >= 1) drawBar(L, comp.f, comp.a, color, comp.on, false, c);
      }
    }
  }

  // ---------- Schleife ----------
  function render(now = performance.now()) {
    if (panel.hidden || !root.classList.contains("applications-active")) return;
    const dt = lastNow ? Math.min(100, now - lastNow) : 16;
    lastNow = now;
    if (anim) {
      dirty = true;
      if (phaseOf(now).done) { finishAnim(); syncButtons(); }
    }
    comps().forEach((cmp, i) => {
      const target = rank(i);
      const d = target - rowPos[i];
      if (Math.abs(d) > 1e-3) {
        rowPos[i] += d * Math.min(1, dt / 90);
        dirty = true;
      } else if (d !== 0) {
        rowPos[i] = target;
        dirty = true;
      }
    });
    const fit = S.fit();
    if (!fit) return;
    if (fit === "changed") dirty = true;
    if (!dirty) return;
    dirty = false;
    draw(now);
  }

  // ---------- Maus ----------
  const inRect = (p, x, y, w, h) => p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h;
  // Was liegt unter dem Zeiger? {type, i, id}
  function hit(p) {
    const L = layout();
    for (const b of buttonsOf(L, "sum")) if (Math.hypot(p[0] - b.x, p[1] - b.y) <= b.r + 3) return { type: "btn", row: "sum", id: b.id };
    for (let i = 0; i < N; i += 1) {
      if (!revealed(i)) continue;
      for (const b of buttonsOf(L, i)) if (Math.hypot(p[0] - b.x, p[1] - b.y) <= b.r + 3) return { type: "btn", row: i, id: b.id };
    }
    // Balken im Spektrum: ganze Zeile der Frequenz
    const sp = L.spec;
    if (p[0] >= sp.x && p[0] <= sp.r && p[1] >= sp.top && p[1] <= sp.bottom) {
      const f = Math.floor((p[1] - sp.top) / sp.slot) + 1;
      const i = comps().findIndex(cmp => cmp.f === f);
      if (i >= 0 && revealed(i)) return { type: "amp", i };
    }
    // Kurve in ihrer Zeile
    for (let i = 0; i < N; i += 1) {
      if (!revealed(i)) continue;
      if (inRect(p, L.x0, rowY(L, i), L.x1 - L.x0, L.rowH)) return { type: "phase", i };
    }
    return null;
  }

  let drag = null;
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const p = S.pointer(event);
    const h = hit(p);
    if (!h) return;
    if (h.type === "btn" && h.id === "play") ensureAudio();   // Ton braucht eine Benutzeraktion
    const i = h.type === "btn" ? h.row : h.i;
    drag = { ...h, start: p, moved: false, p0: i === "sum" ? 0 : comps()[i].p };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (h.type === "amp") { dragAmp(p); }
  });
  function dragAmp(p) {
    if (shown < N || anim) revealAll();
    const L = layout();
    const comp = comps()[drag.i];
    comp.a = Math.round(K.clamp((p[0] - L.spec.x0) / L.spec.w, 0, 1) * 100) / 100;
    syncButtons();
    changed();
  }
  function endDrag() {
    if (!drag) return;
    drag = null;
    persist();
    dirty = true;
  }
  function setHover(h) {
    const comp = h ? (h.type === "btn" ? (h.row === "sum" ? -1 : h.row) : h.i) : -1;
    const btn = h && h.type === "btn" ? { row: h.row, id: h.id } : null;
    const same = (a, b) => (a === b) || (a && b && a.row === b.row && a.id === b.id);
    if (comp !== hover || !same(btn, hoverBtn)) { hover = comp; hoverBtn = btn; dirty = true; }
    canvas.style.cursor = !h ? "default" : h.type === "btn" ? "pointer" : h.type === "amp" ? "ew-resize" : "grab";
  }
  canvas.addEventListener("pointermove", event => {
    const p = S.pointer(event);
    if (drag && event.pointerType === "mouse" && event.buttons === 0) endDrag();
    if (!drag) { setHover(hit(p)); return; }
    if (!drag.moved) {
      if (Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < CLICK_PX && drag.type !== "amp") return;
      drag.moved = true;
    }
    if (drag.type === "amp") dragAmp(p);
    else if (drag.type === "phase") {
      if (shown < N || anim) { revealAll(); syncButtons(); }
      canvas.style.cursor = "grabbing";
      const L = layout();
      const comp = comps()[drag.i];
      const dtime = (p[0] - drag.start[0]) / (L.x1 - L.x0);
      comp.p = drag.p0 - TAU * comp.f * dtime;
      dirty = true;
    }
  });
  function release(event) {
    if (!drag) return;
    if (event.type === "pointerup" && drag.type === "btn" && !drag.moved) {
      const h = hit(S.pointer(event));
      if (h && h.type === "btn" && h.row === drag.row && h.id === drag.id) pressButton(drag.row, drag.id);
    }
    if (drag && drag.type === "phase") {
      // Phase auf 0 … 2π zurückführen, damit sie beim Speichern klein bleibt
      const comp = comps()[drag.i];
      comp.p = ((comp.p % TAU) + TAU) % TAU;
    }
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    endDrag();
    setHover(hit(S.pointer(event)));
  }
  function pressButton(row, id) {
    if (id === "play") { togglePlay(row); return; }
    if (shown < N || anim) revealAll();
    const comp = comps()[row];
    if (id === "toggle") comp.on = !comp.on;
    else {
      const f = freeFreq(row, id === "up" ? 1 : -1);
      if (f === null) return;
      comp.f = f;
    }
    syncButtons();
    changed();
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", endDrag);
  canvas.addEventListener("pointerleave", () => { if (!drag) setHover(null); });

  // ---------- Knöpfe ----------
  els.split.addEventListener("click", () => split(performance.now()));
  els.random.addEventListener("click", () => {
    randomWave();
    anim = null;
    shown = 0;
    syncButtons();
    changed();
  });
  els.reset.addEventListener("click", () => {
    stopSound();
    Object.assign(state, defaults());
    anim = null;
    shown = 0;
    syncButtons();
    changed();
  });

  syncButtons();
  window.LinlabFourier = { render };
})();
