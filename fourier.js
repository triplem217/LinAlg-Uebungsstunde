(() => {
  "use strict";

  // Basiswechsel – Fourier: eine Schwingung als Summe von 5 Sinus-Schwingungen.
  // Komponente k: aₖ · sin(2π fₖ t + φₖ), gezeigt für t von 0 bis 2 (zwei Perioden der Frequenz 1).
  // Die Amplituden aₖ sind die Koordinaten der Schwingung in der «Sinus-Basis».
  // Bild von links nach rechts: Signal (Zeit) → Komponenten (tiefste Frequenz unten) → Spektrum (Frequenz nach rechts,
  // eine Spitze pro Komponente, Höhe = Amplitude). Die Farbe verbindet Komponente und Spitze.
  // Bedienung: Spitze hoch/runter ziehen = Amplitude, Klick auf eine Welle = aus der Summe nehmen,
  // Legende in der Kopfzeile: Farbpunkt = ein/aus, ‹ › = Frequenz (1 bis 10, nie doppelt), ▶ = Ton.
  // Die Phasen werden nur gewürfelt («Neue Schwingung»).
  // Ablauf in zwei Klicks (bei einer neuen Schwingung sieht man nur das Signal):
  //   1. «Zerlegen»: die Komponenten lösen sich nacheinander von unten nach oben aus dem Signal und gleiten
  //      in ihre Zeile; im Signal bleibt je eine dünne Kopie zurück.
  //   2. «Amplituden»: nacheinander von unten nach oben wird an jeder Welle die Amplitude eingezeichnet
  //      (Strich von der Mittellinie zur Wellenspitze); der Strich fliegt ins Spektrum und wird dort zur Spitze.
  // Ein Klick während eines Ablaufs springt an sein Ende.

  const K = window.LinlabKit;
  const root = document.getElementById("linlab-app");
  const panel = root.querySelector('[data-application-panel="fourier"]');
  const canvas = root.querySelector("#fourier-canvas");
  const S = K.surface(canvas);
  const saved = K.store("linlab-fourier-v1");

  const N = 5;             // Anzahl Komponenten
  const FMAX = 10;         // höchste Frequenz
  const PERIODS = 2;       // gezeigte Zeit: 0 … 2
  const TOTAL_R = 3.2;     // feste Skala des Signals (−3.2 … 3.2)
  const ROW_R = 1.12;      // feste Skala jeder Zeile (Amplitude höchstens 1)
  const BASE_HZ = 110;     // Ton: Frequenz f klingt mit f · 110 Hz
  const VOL = 0.16;
  // 1. Zerlegen, pro Komponente: erscheinen im Signal, dann in die Zeile gleiten
  const SHOW_MS = 400;
  const GLIDE_MS = 1300;
  const SPLIT_GAP = 1000;  // Abstand zwischen zwei Komponenten
  // 2. Amplituden, pro Komponente: Strich einzeichnen, kurz halten, ins Spektrum fliegen, Strich ausblenden
  const MARK_MS = 550;
  const HOLD_MS = 350;
  const FLY_MS = 1000;
  const FADE_MS = 500;
  const AMP_GAP = 1100;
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

  // Reihenfolge nach Frequenz (Rang 0 = tiefste Frequenz = unterste Zeile)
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
  const freeFreq = (i, dir) => {
    const used = new Set(comps().filter((_, j) => j !== i).map(c => c.f));
    let f = comps()[i].f + dir;
    while (f >= 1 && f <= FMAX && used.has(f)) f += dir;
    return f >= 1 && f <= FMAX ? f : null;
  };

  // ---------- Ablauf ----------
  // stage: 0 = nur Signal, 1 = Komponenten in ihren Zeilen, 2 = auch die Spitzen im Spektrum.
  // seq: laufender Ablauf { kind: "split" | "amp", start, order } (order von unten nach oben).
  let stage = 0;
  let seq = null;
  const part = (t, from, ms) => K.clamp((t - from) / ms, 0, 1);
  const seqLen = kind => (N - 1) * (kind === "split" ? SPLIT_GAP : AMP_GAP)
    + (kind === "split" ? SHOW_MS + GLIDE_MS : MARK_MS + HOLD_MS + FLY_MS + FADE_MS);
  // Zeit seit dem Start der Animation von Komponente i im laufenden Ablauf (negativ = noch nicht dran)
  function localT(i, now) {
    const j = seq.order.indexOf(i);
    return now - seq.start - j * (seq.kind === "split" ? SPLIT_GAP : AMP_GAP);
  }
  function splitPhase(i, now) {
    if (stage >= 1) return { show: 1, glide: 1 };
    if (!seq || seq.kind !== "split") return { show: 0, glide: 0 };
    const t = localT(i, now);
    return { show: part(t, 0, SHOW_MS), glide: part(t, SHOW_MS, GLIDE_MS), started: t >= 0 };
  }
  function ampPhase(i, now) {
    if (stage >= 2) return { mark: 1, fly: 1, fade: 1 };
    if (!seq || seq.kind !== "amp") return { mark: 0, fly: 0, fade: 0 };
    const t = localT(i, now);
    return {
      mark: part(t, 0, MARK_MS),
      fly: part(t, MARK_MS + HOLD_MS, FLY_MS),
      fade: part(t, MARK_MS + HOLD_MS + FLY_MS, FADE_MS)
    };
  }
  const inRow = (i, now) => splitPhase(i, now).glide >= 1;
  const hasSpike = (i, now) => ampPhase(i, now).fly >= 1;
  function finishSeq() {
    if (!seq) return;
    stage = seq.kind === "split" ? 1 : 2;
    seq = null;
  }
  function press(now) {
    if (seq) finishSeq();
    else if (stage === 0) seq = { kind: "split", start: now, order: order() };
    else if (stage === 1) seq = { kind: "amp", start: now, order: order() };
    syncButtons();
    legendKey = "";
    dirty = true;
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
    syncButtons();
    legendKey = "";
    dirty = true;
  }
  function stopSound() {
    if (playing === null) return;
    playing = null;
    syncAudio();
    syncButtons();
    legendKey = "";
    dirty = true;
  }
  // Ton aus, sobald man die Anwendung verlässt
  new MutationObserver(() => { if (panel.hidden) stopSound(); }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  // ---------- Kopfzeile ----------
  const els = {
    split: root.querySelector("#fourier-split"),
    random: root.querySelector("#fourier-random"),
    play: root.querySelector("#fourier-play"),
    legend: root.querySelector("#fourier-legend"),
    reset: root.querySelector("#fourier-reset")
  };
  // Ein Knopf für beide Schritte: «Zerlegen», danach «Amplituden», am Schluss gesperrt
  function syncButtons() {
    const kind = seq ? seq.kind : stage === 0 ? "split" : "amp";
    els.split.textContent = kind === "split" ? "Zerlegen" : "Amplituden";
    els.split.disabled = !seq && stage >= 2;
    els.play.setAttribute("aria-pressed", playing === "sum" ? "true" : "false");
    els.play.textContent = playing === "sum" ? "■ Ton" : "▶ Ton";
  }

  // Legende: eine Marke pro Komponente (nach Frequenz). Erst sichtbar, wenn die Komponente in ihrer Zeile ist.
  let legendKey = "";
  function syncLegend(now) {
    const col = K.series(K.palette());
    const key = order().map(i => {
      const c = comps()[i];
      return [i, c.f, c.on, inRow(i, now), playing === i, i === hover, freeFreq(i, -1) !== null, freeFreq(i, 1) !== null].join(",");
    }).join("|");
    if (key === legendKey) return;
    legendKey = key;
    els.legend.innerHTML = order().map(i => {
      const c = comps()[i];
      const vis = inRow(i, now);
      return `<div class="fourier-chip${c.on ? "" : " is-off"}${i === hover ? " is-hot" : ""}" style="--c:${col[i]};${vis ? "" : "visibility:hidden"}" data-i="${i}">`
        + `<button type="button" class="fc-dot" data-act="toggle" aria-pressed="${c.on}" title="${c.on ? "Aus der Summe nehmen" : "In die Summe nehmen"}" aria-label="Komponente f = ${c.f} ein oder aus"></button>`
        + `<button type="button" class="fc-arrow" data-act="down" ${freeFreq(i, -1) === null ? "disabled" : ""} aria-label="Frequenz kleiner">‹</button>`
        + `<span class="fc-f">f = ${c.f}</span>`
        + `<button type="button" class="fc-arrow" data-act="up" ${freeFreq(i, 1) === null ? "disabled" : ""} aria-label="Frequenz grösser">›</button>`
        + `<button type="button" class="fc-play" data-act="play" aria-pressed="${playing === i}" aria-label="Ton dieser Komponente">${playing === i ? "■" : "▶"}</button>`
        + `</div>`;
    }).join("");
  }
  els.legend.addEventListener("pointerdown", e => {
    // Ton braucht eine Benutzeraktion: Audio schon beim Drücken vorbereiten
    const b = e.target.closest("button[data-act='play']");
    if (b) ensureAudio();
  });
  els.legend.addEventListener("click", e => {
    const b = e.target.closest("button[data-act]");
    if (!b || b.disabled) return;
    const i = Number(b.closest(".fourier-chip").dataset.i);
    const act = b.dataset.act;
    if (act === "play") { togglePlay(i); return; }
    if (act === "toggle") {
      comps()[i].on = !comps()[i].on;
    } else {
      const f = freeFreq(i, act === "up" ? 1 : -1);
      if (f === null) return;
      // eine neue Frequenz ändert die Reihenfolge: einen laufenden Ablauf erst abschliessen
      finishSeq();
      comps()[i].f = f;
    }
    syncButtons();
    changed();
  });
  els.legend.addEventListener("pointerover", e => {
    const chip = e.target.closest(".fourier-chip");
    const i = chip ? Number(chip.dataset.i) : -1;
    if (i !== hover) { hover = i; dirty = true; }
  });
  els.legend.addEventListener("pointerleave", () => { if (hover !== -1) { hover = -1; dirty = true; } });

  let dirty = true;
  let hover = -1;       // Komponente unter der Maus
  function changed() {
    syncAudio();
    persist();
    legendKey = "";
    dirty = true;
  }

  // ---------- Aufteilung ----------
  // Zeilen und Spitzen gleiten weich an ihren neuen Platz, wenn sich eine Frequenz ändert
  const rowPos = comps().map((c, i) => rank(i));
  const fPos = comps().map(c => c.f);
  let lastNow = 0;

  function layout() {
    const k = S.k();
    const pad = 16 * k;
    const cap = 26 * k;
    const top = pad;
    const bottom = S.h - pad - cap;
    const avail = S.w - 2 * pad;
    const gap = Math.max(28 * k, avail * 0.045);
    const timeW = avail * 0.29;
    const midW = avail * 0.31;
    const specW = avail - timeW - midW - 2 * gap;
    const time = { x: pad, y: top, w: timeW, h: bottom - top };
    const mid = { x: pad + timeW + gap, y: top, w: midW, h: bottom - top };
    const spec = { x: mid.x + midW + gap, y: top, w: specW, h: bottom - top };
    const base = bottom - 12 * k;
    return {
      k, pad, top, bottom, time, mid, spec,
      rowH: (bottom - top) / N,
      tx0: time.x + 12 * k, tx1: time.x + timeW - 12 * k,
      mx0: mid.x + 22 * k, mx1: mid.x + midW,
      base,
      sx0: spec.x + 18 * k, sw: specW - 36 * k,
      sppu: base - (top + 62 * k)
    };
  }
  const rowY = (L, i) => L.top + (N - 1 - rowPos[i]) * L.rowH;
  const rowCy = (L, i) => rowY(L, i) + L.rowH / 2;
  const rowPpu = L => (L.rowH / 2 - 5 * L.k) / ROW_R;
  const timeCy = L => L.time.y + L.time.h / 2;
  const timePpu = L => (L.time.h / 2 - 10 * L.k) / TOTAL_R;
  const fx = (L, f) => L.sx0 + (f - 0.5) / FMAX * L.sw;
  const spikeTop = (L, i) => [fx(L, fPos[i]), L.base - comps()[i].a * L.sppu];

  // letzte Wellenspitze im gezeigten Zeitraum (am nächsten beim Spektrum)
  function crestX(L, comp) {
    const per = 1 / comp.f;
    let t = (Math.PI / 2 - comp.p) / (TAU * comp.f);
    t += Math.floor((PERIODS - t) / per) * per;
    return L.mx0 + t / PERIODS * (L.mx1 - L.mx0);
  }

  // ---------- Zeichnen ----------
  function strokeWave(fn, x0, x1, cy, ppu, color, width, alpha = 1) {
    const { ctx } = S;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    const step = 1.5;
    for (let px = x0; px < x1 + step; px += step) {
      const q = Math.min(px, x1);
      const t = (q - x0) / (x1 - x0) * PERIODS;
      const py = cy - fn(t) * ppu;
      if (px === x0) ctx.moveTo(q, py); else ctx.lineTo(q, py);
    }
    ctx.stroke();
    ctx.restore();
  }
  function card(box, c) {
    const { ctx } = S;
    ctx.save();
    ctx.fillStyle = "rgba(21,32,43,0.03)";
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, 10 * S.k()); else ctx.rect(box.x, box.y, box.w, box.h);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // senkrechter Strich von (x, y0) nach oben, Länge len
  function bar(x, y0, len, color, width, alpha = 1) {
    const { ctx } = S;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y0 - len);
    ctx.stroke();
    ctx.restore();
  }
  function spike(L, i, color, on, hot, c) {
    const [x, y] = spikeTop(L, i);
    bar(x, L.base, L.base - y, color, (hot ? 6 : 4.5) * L.k, on ? 1 : 0.35);
    K.handle(S, x, y, color, c, hot, 6.5);
    K.label(S, K.fmt(comps()[i].a, 2), x, y - 16 * L.k, on ? c.ink : c.muted, { size: 12, align: "center", mono: true });
  }

  function draw(now) {
    const c = K.palette();
    const col = K.series(c);
    const L = layout();
    const k = L.k;
    S.begin(c);

    // Signal
    card(L.time, c);
    K.label(S, "Signal", L.time.x + 12 * k, L.time.y + 16 * k, c.ink, { size: 14 });
    K.line(S, [L.tx0, timeCy(L)], [L.tx1, timeCy(L)], c.axis, 1.2);
    K.label(S, "Zeit →", L.time.x + L.time.w, L.bottom + 14 * k, c.muted, { size: 12, align: "right", weight: 600 });

    // Spektrum
    card(L.spec, c);
    K.label(S, "Spektrum", L.spec.x + 12 * k, L.spec.y + 16 * k, c.ink, { size: 14 });
    K.line(S, [L.sx0 - 6 * k, L.base], [L.sx0 + L.sw + 6 * k, L.base], c.axis, 1.6);
    for (let f = 1; f <= FMAX; f += 1) {
      K.line(S, [fx(L, f), L.base], [fx(L, f), L.base + 4 * k], c.axis, 1.2);
      K.label(S, String(f), fx(L, f), L.bottom + 14 * k, c.muted, { size: 12, align: "center", weight: 600 });
    }
    K.label(S, "f", L.spec.x + L.spec.w + 2 * k, L.bottom + 14 * k, c.muted, { size: 12, align: "right", weight: 700 });

    // dünne Kopien der herausgelösten Komponenten im Signal, dann das Signal selbst
    comps().forEach((comp, i) => {
      const ph = splitPhase(i, now);
      if (ph.show <= 0 || !comp.on) return;
      const a = Math.min(1, ph.glide * 2);
      if (a > 0) strokeWave(wave(comp), L.tx0, L.tx1, timeCy(L), timePpu(L), col[i], hover === i ? 2.2 : 1.4, 0.55 * a);
    });
    strokeWave(total, L.tx0, L.tx1, timeCy(L), timePpu(L), c.ink, 2.8);

    // Komponenten: in ihrer Zeile oder unterwegs dorthin
    comps().forEach((comp, i) => {
      const ph = splitPhase(i, now);
      if (ph.show <= 0) return;
      const hot = hover === i;
      if (ph.glide >= 1) {
        const cy = rowCy(L, i);
        K.line(S, [L.mx0, cy], [L.mx1, cy], c.grid, 1);
        K.dot(S, L.mid.x + 8 * k, cy, col[i], comp.on ? 5 : 3);
        strokeWave(wave(comp), L.mx0, L.mx1, cy, rowPpu(L), col[i], hot ? 3.4 : 2.5, comp.on ? 1 : 0.25);
      } else {
        const e = K.ease(ph.glide);
        const lerp = (a, b) => a + (b - a) * e;
        strokeWave(wave(comp), lerp(L.tx0, L.mx0), lerp(L.tx1, L.mx1), lerp(timeCy(L), rowCy(L, i)), lerp(timePpu(L), rowPpu(L)),
          col[i], 2.5 + 0.6 * (1 - e), ph.show);
      }
    });

    // Amplituden: Strich an der Welle, Flug ins Spektrum, Spitze
    comps().forEach((comp, i) => {
      const ph = ampPhase(i, now);
      if (ph.mark <= 0) return;
      const on = comp.on;
      if (ph.fly >= 1) spike(L, i, col[i], on, hover === i, c);
      if (stage >= 2) return;
      // Strich in der Zeile: wächst von der Mittellinie zur Wellenspitze, verschwindet nach dem Flug
      const xc = crestX(L, comp);
      const cy = rowCy(L, i);
      const len = comp.a * rowPpu(L);
      const markAlpha = 1 - ph.fade;
      if (markAlpha > 0) {
        K.line(S, [xc - 9 * k, cy - len], [xc + 9 * k, cy - len], col[i], 1.6, { alpha: markAlpha * ph.mark });
        bar(xc, cy, len * K.ease(ph.mark), col[i], 3.5 * k, markAlpha);
        if (ph.mark >= 1) K.label(S, K.fmt(comp.a, 2), xc + 12 * k, cy - len, c.ink, { size: 13, mono: true, alpha: markAlpha });
      }
      // fliegender Strich: Fuss und Länge wandern von der Zeile zur Spitze im Spektrum
      if (ph.fly > 0 && ph.fly < 1) {
        const e = K.ease(ph.fly);
        const [sx] = spikeTop(L, i);
        const x = xc + (sx - xc) * e;
        const y0 = cy + (L.base - cy) * e;
        const l = len + (comp.a * L.sppu - len) * e;
        bar(x, y0, l, col[i], (3.5 + 1 * e) * k, on ? 1 : 0.35 + 0.65 * (1 - e));
      }
    });
  }

  // ---------- Schleife ----------
  function render(now = performance.now()) {
    if (panel.hidden || !root.classList.contains("applications-active")) return;
    const dt = lastNow ? Math.min(100, now - lastNow) : 16;
    lastNow = now;
    if (seq) {
      dirty = true;
      if (now - seq.start >= seqLen(seq.kind)) { finishSeq(); syncButtons(); }
    }
    const glideTo = (arr, i, target) => {
      const d = target - arr[i];
      if (Math.abs(d) > 1e-3) { arr[i] += d * Math.min(1, dt / 90); dirty = true; } else if (d !== 0) { arr[i] = target; dirty = true; }
    };
    comps().forEach((cmp, i) => { glideTo(rowPos, i, rank(i)); glideTo(fPos, i, cmp.f); });
    syncLegend(now);
    const fit = S.fit();
    if (!fit) return;
    if (fit === "changed") dirty = true;
    if (!dirty) return;
    dirty = false;
    draw(now);
  }

  // ---------- Maus ----------
  // Was liegt unter dem Zeiger? Spitze (ziehen) oder Welle in ihrer Zeile (Klick = ein/aus)
  function hit(p) {
    const L = layout();
    const now = performance.now();
    let best = null;
    let bestD = 16 * L.k;
    comps().forEach((comp, i) => {
      if (!hasSpike(i, now)) return;
      const [x, y] = spikeTop(L, i);
      if (p[1] < y - 14 * L.k || p[1] > L.base + 6 * L.k) return;
      const d = Math.abs(p[0] - x);
      if (d < bestD) { bestD = d; best = { type: "amp", i }; }
    });
    if (best) return best;
    for (let i = 0; i < N; i += 1) {
      if (!inRow(i, now)) continue;
      if (p[0] >= L.mid.x && p[0] <= L.mx1 && p[1] >= rowY(L, i) && p[1] <= rowY(L, i) + L.rowH) return { type: "row", i };
    }
    return null;
  }

  let drag = null;
  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const p = S.pointer(event);
    const h = hit(p);
    if (!h) return;
    drag = { ...h, start: p, moved: false };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  function dragAmp(p) {
    const L = layout();
    comps()[drag.i].a = Math.round(K.clamp((L.base - p[1]) / L.sppu, 0, 1) * 100) / 100;
    changed();
  }
  function endDrag() {
    if (!drag) return;
    drag = null;
    persist();
    dirty = true;
  }
  function setHover(h) {
    const i = h ? h.i : -1;
    if (i !== hover) { hover = i; dirty = true; }
    canvas.style.cursor = !h ? "default" : h.type === "amp" ? "ns-resize" : "pointer";
  }
  canvas.addEventListener("pointermove", event => {
    const p = S.pointer(event);
    if (drag && event.pointerType === "mouse" && event.buttons === 0) endDrag();
    if (!drag) { setHover(hit(p)); return; }
    if (!drag.moved) {
      if (Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < CLICK_PX) return;
      drag.moved = true;
    }
    if (drag.type === "amp") dragAmp(p);
  });
  function release(event) {
    if (!drag) return;
    if (event.type === "pointerup" && !drag.moved && drag.type === "row") {
      comps()[drag.i].on = !comps()[drag.i].on;
      changed();
    }
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    endDrag();
    setHover(hit(S.pointer(event)));
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", endDrag);
  canvas.addEventListener("pointerleave", () => { if (!drag) setHover(null); });

  // ---------- Knöpfe ----------
  els.split.addEventListener("click", () => press(performance.now()));
  els.play.addEventListener("pointerdown", () => ensureAudio());
  els.play.addEventListener("click", () => togglePlay("sum"));
  function restart() {
    seq = null;
    stage = 0;
    syncButtons();
    changed();
  }
  els.random.addEventListener("click", () => {
    randomWave();
    restart();
  });
  els.reset.addEventListener("click", () => {
    stopSound();
    Object.assign(state, defaults());
    restart();
  });

  syncButtons();
  window.LinlabFourier = { render };
})();
