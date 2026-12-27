// The Rhythm's Grid FX, on the whole mix just before the Master Filter: an AudioWorklet processor for
// js/rd/gridfx.js. GridFxCore has no Web Audio in it (tests/rd_fx.mjs). The settings come from
// gridFxSettings() in js/rd/fxlaws.js, measured on the hardware on 27 Dec 2026.
//
// The effects come in the order of their types (measured for the last four). Beat Repeat and Reverser start
// when the pad is pressed. The Gater and the sweeps of Auto Filter and Phaser don't: they follow the
// tempo's clock. Assumed: that clock starts anew with the sequencer.
const HISTORY = 8;      // seconds of mix kept (a bar at 40 BPM is 6 s)
const EDGE = 0.002;     // seconds of fade at each join, against clicks
const FADE = 0.005;     // seconds for Auto Filter, Digitise, Phaser and Vinyl Sim to come and go
const FULL = 0.9;       // what the player gives a full-scale sample (js/rd/rplayer.js)
const STAGES = 8;       // the Phaser's all-passes
const LP = 1, HP = -1;
// One crackle, at its peak 1.
const CLICK = [0.09, 0.63, 1, 0.71, 0.68, 0.48, 0.37, 0.28, 0.2, 0.17, 0.09, 0.1, 0.03];

export class GridFxCore {
  constructor(rate, random = Math.random) {
    this.rate = rate;
    this.random = random;
    this.size = Math.ceil(HISTORY * rate);
    this.hist = [new Float32Array(this.size), new Float32Array(this.size)];
    this.pos = 0;           // samples seen
    this.edge = Math.max(1, Math.round(EDGE * rate));
    this.fx = Array(7).fill(null);
    this.idle = false;
    this.gate = 1;
    this.beat = 0;
    this.bpm = 120;
  }
  // slots: seven entries by type, each settings with a key (its pad), or null.
  set(slots, bpm) {
    this.bpm = bpm;
    slots.forEach((p, i) => this.setOne(i, p));
  }
  setOne(i, p) {
    const old = this.fx[i];
    if (!p) {
      if (i < 3 || !old) this.fx[i] = null; else old.off = true;    // the others fade out
      return;
    }
    if (i < 2) {
      const len = Math.max(2 * this.edge + 2, Math.min(this.size - 1, Math.round((p.beats * 60 / this.bpm) * this.rate)));
      if (old && old.key === p.key && old.len === len) { old.dry = p.dry ?? 0; return; }
      this.fx[i] = { key: p.key, len, dry: p.dry ?? 0, n: 0, buf: [new Float32Array(len), new Float32Array(len)] };
      this.idle = false;
    } else if (i === 2) this.fx[i] = { ...p };
    else this.fx[i] = { ...(old ?? this.fresh(i)), ...p, off: false };
  }
  fresh(i) {
    if (i === 3) return { mix: 0, z: [new Float64Array(4), new Float64Array(4)] };
    if (i === 4) return { mix: 0, held: [0, 0], phase: 1 };
    if (i === 5) return { mix: 0, z: [new Float64Array(STAGES), new Float64Array(STAGES)], last: [0, 0], a: null };
    const n = Math.ceil(0.05 * this.rate);
    return { mix: 0, line: [new Float32Array(n), new Float32Array(n)], w: 0, delay: 0, target: 0, next: 0, click: CLICK.length, amp: 0,
      noise: new Float64Array(4), z: [new Float64Array(4), new Float64Array(4)] };
  }
  // The project stopped: a repeating piece ends; the next one is captured when it plays again.
  stop() { this.idle = true; }
  start() { if (this.idle) { this.idle = false; for (const f of this.fx.slice(0, 2)) if (f) f.n = 0; } }
  // Beat 0 of the clock is `samples` from now.
  sync(samples) { this.beat = -samples * this.bpm / 60 / this.rate; }

  fade(i, len) { return Math.min(1, (i + 1) / this.edge, (len - i) / this.edge); }

  // One block, in place: L and R Float32Arrays.
  process(L, R) {
    const n = L.length, from = this.beat;
    this.pieces(L, R);
    if (this.fx[2] || this.gate < 1) this.gater(L, R, from);
    for (const i of [3, 4, 5, 6]) {
      const f = this.fx[i];
      if (!f) continue;
      const x = [L.slice(), R.slice()], y = [L, R];
      if (i === 3) this.autoFilter(f, y, from); else if (i === 4) this.digitise(f, y); else if (i === 5) this.phaser(f, y, from); else this.vinyl(f, y);
      const step = (f.off ? -1 : 1) / (FADE * this.rate);
      for (let k = 0; k < n; k++) {
        f.mix = Math.max(0, Math.min(1, f.mix + step));
        for (const c of [0, 1]) y[c][k] = x[c][k] + f.mix * (y[c][k] - x[c][k]);
      }
      if (f.off && f.mix <= 0) this.fx[i] = null;
    }
    this.beat += n * this.bpm / 60 / this.rate;
  }

  pieces(L, R) {
    const [hl, hr] = this.hist, [rep, rev] = this.idle ? [null, null] : this.fx;
    for (let i = 0; i < L.length; i++) {
      let l = L[i], r = R[i];
      if (rep) {
        const k = rep.n % rep.len;
        if (rep.n < rep.len) { rep.buf[0][k] = l; rep.buf[1][k] = r; }
        else { const g = this.fade(k, rep.len) * (1 - rep.dry); l = rep.buf[0][k] * g + l * rep.dry; r = rep.buf[1][k] * g + r * rep.dry; }
        rep.n++;
      }
      // The Reverser's past is what went into it, so Beat Repeat's output is turned round too.
      hl[this.pos % this.size] = l; hr[this.pos % this.size] = r;
      if (rev) {
        const k = rev.n % rev.len;
        if (k === 0) this.keep(rev);
        const g = this.fade(k, rev.len);
        l = rev.buf[0][k] * g; r = rev.buf[1][k] * g;
        rev.n++;
      }
      L[i] = l; R[i] = r;
      this.pos++;
    }
  }
  // The piece just before now, backwards.
  keep(rev) {
    for (let c = 0; c < 2; c++) {
      for (let k = 0; k < rev.len; k++) {
        const p = this.pos - 1 - k;
        rev.buf[c][k] = p < 0 ? 0 : this.hist[c][p % this.size];
      }
    }
  }
  // Where an LFO of `beats` stands, 0 to 1.
  phase(beat, beats) { const p = (beat / beats) % 1; return p < 0 ? p + 1 : p; }

  // Open for the first half of each cycle, shut for the second.
  gater(L, R, from) {
    const f = this.fx[2], step = this.bpm / 60 / this.rate;
    for (let i = 0; i < L.length; i++) {
      const open = !f || this.phase(from + i * step, f.beats) < 0.5 ? 1 : 0;
      this.gate += Math.max(-1 / this.edge, Math.min(1 / this.edge, open - this.gate));
      L[i] *= this.gate; R[i] *= this.gate;
    }
  }

  // Where Auto Filter's sweep stands, -1 to 1: triangle, falling saw, square.
  sweep(shape, p) { return shape === 0 ? 1 - Math.abs(2 - 4 * p) : shape === 1 ? 1 - 2 * p : p < 0.5 ? 1 : -1; }
  autoFilter(f, y, from) {
    const n = y[0].length, step = this.bpm / 60 / this.rate, k = f.damp, [lo, hi] = f.hz, out = { lp: 0, bp: 1, hp: 2 }[f.kind];
    for (let s = 0; s < n; s += 16) {
      const at = f.steps + f.sweep * this.sweep(f.shape, this.phase(from + s * step, f.beats));
      const hz = Math.min(0.49 * this.rate, lo * (hi / lo) ** (Math.max(0, Math.min(127, at)) / 127));
      const g = Math.tan(Math.PI * hz / this.rate), a = 1 / (1 + g * (g + k));
      for (const c of [0, 1]) {
        const z = f.z[c];
        for (let i = s; i < Math.min(n, s + 16); i++) {
          let x = y[c][i];
          for (let q = 0; q < 2 * f.stages; q += 2) {
            const band = a * (z[q] + g * (x - z[q + 1])), low = z[q + 1] + g * band;
            z[q] = 2 * band - z[q]; z[q + 1] = 2 * low - z[q + 1];
            x = out === 0 ? low : out === 1 ? band : x - k * band - low;
          }
          y[c][i] = x;
        }
      }
    }
  }

  // Fewer samples (each held, nothing smoothed) and coarser steps, with none at zero.
  digitise(f, y) {
    const hold = f.hold * this.rate, q = f.step * FULL;
    for (let i = 0; i < y[0].length; i++) {
      f.phase += 1 / hold;
      const take = hold <= 1 || f.phase >= 1;
      if (take) f.phase %= 1;
      for (const c of [0, 1]) {
        if (take) f.held[c] = y[c][i];
        const v = f.held[c];
        y[c][i] = q && v ? (Math.floor(v / q) + 0.5) * q : v;
      }
    }
  }

  // The all-pass coefficient at a point of the sweep (0 = still, about 1.56 = the top); at rates other than
  // 48 kHz moved so that it turns at the same frequency.
  phaserCoef(f, beat) {
    const p = this.phase(beat, f.beats), tri = 1 - Math.abs(1 - 2 * p);
    const a = Math.max(-0.6, 1 - f.centre - f.depth * tri * tri);
    if (this.rate === 48000 || a > 0.9999) return Math.min(a, 0.9999);
    const t = Math.tan(Math.min(Math.atan((1 - a) / (1 + a)) * 48000 / this.rate, 0.49 * Math.PI));
    return (1 - t) / (1 + t);
  }
  // u = x + feedback * wet (a sample late); out = dry * u + 0.245 * wet; the same on both sides.
  phaser(f, y, from) {
    const n = y[0].length, step = this.bpm / 60 / this.rate, dry = 0.497 - 0.212 * f.feedback;
    for (let s = 0; s < n; s += 32) {
      const m = Math.min(32, n - s), a0 = f.a ?? this.phaserCoef(f, from + s * step), a1 = this.phaserCoef(f, from + (s + m) * step);
      for (const c of [0, 1]) {
        const z = f.z[c];
        let last = f.last[c];
        for (let i = 0; i < m; i++) {
          const a = a0 + (a1 - a0) * i / m, u = y[c][s + i] + f.feedback * last;
          let w = u;
          for (let k = 0; k < STAGES; k++) { const o = z[k] - a * w; z[k] = w + a * o; w = o; }
          last = w;
          y[c][s + i] = dry * u + 0.245 * w;
        }
        f.last[c] = last;
      }
      f.a = a1;
    }
  }

  // Wobble (a delay that wanders to a new place about twice a second), then the filter, which also narrows
  // the sides; crackle and hiss come after it.
  vinyl(f, y) {
    const { rate, random } = this, n = f.line[0].length, ease = 1 / rate;
    const lp = f.filter ? biquad(LP, f.lp, f.q, rate) : null, hp = f.filter ? biquad(HP, f.hp, f.q, rate) : null;
    for (let i = 0; i < y[0].length; i++) {
      if (f.next-- <= 0) { f.next = (0.35 + 0.36 * random()) * rate; f.target = random() * f.wobble; }
      f.delay += (Math.min(f.target, f.wobble) - f.delay) * ease;
      if (f.click >= CLICK.length && random() < 1.54 / rate) { f.click = 0; f.amp = random() < 0.5 ? -1 : 1; }
      const click = f.click < CLICK.length ? CLICK[f.click++] * f.amp * f.crackle * FULL : 0;
      const both = 0.763 * (2 * random() - 1), s = [0, 0], noise = [0, 0];
      for (const c of [0, 1]) {
        const line = f.line[c];
        line[f.w] = y[c][i];
        const d = f.delay * rate, k = Math.floor(d), t = d - k, p = (j) => line[(f.w - k - j + 2 * n) % n];
        let v = p(0);
        if (d > 0) {      // Hermite between the samples (the newest one twice when the delay is under one)
          const xm = k ? p(-1) : p(0), x0 = p(0), x1 = p(1), x2 = p(2), c1 = (x1 - xm) / 2, c2 = xm - 2.5 * x0 + 2 * x1 - x2 / 2, c3 = (x2 - xm) / 2 + 1.5 * (x0 - x1);
          v = ((c3 * t + c2) * t + c1) * t + x0;
        }
        // Hiss: white, falling gently above about 6 kHz.
        const h = both + 0.647 * (2 * random() - 1), g = 0.8 * h + 0.2 * f.noise[c], soft = (g + f.noise[c]) / 2;
        f.noise[c] = g;
        s[c] = v;
        noise[c] = click + soft * f.hiss * FULL * HISS;
      }
      f.w = (f.w + 1) % n;
      if (f.filter) {
        const mid = (s[0] + s[1]) / 2, side = (s[0] - s[1]) / 2 * f.side;
        s[0] = mid + side; s[1] = mid - side;
        for (const c of [0, 1]) s[c] = run(hp, f.z[c], 2, run(lp, f.z[c], 0, s[c]));
      }
      y[0][i] = s[0] + noise[0]; y[1][i] = s[1] + noise[1];
    }
  }
}
const HISS = 2.72;      // makes the hiss's RMS level what the settings say
function biquad(kind, hz, q, rate) {
  const w = 2 * Math.PI * Math.min(hz, 0.49 * rate) / rate, al = Math.sin(w) / 2 / q, c = Math.cos(w), a0 = 1 + al, b = (1 - kind * c) / 2 / a0;
  return { b, b1: kind * 2 * b, a1: -2 * c / a0, a2: (1 - al) / a0 };
}
function run(f, z, k, x) {
  const y = f.b * x + z[k];
  z[k] = f.b1 * x - f.a1 * y + z[k + 1];
  z[k + 1] = f.b * x - f.a2 * y;
  return y;
}

if (typeof registerProcessor === 'function') {
  registerProcessor('rhythm-grid-fx', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.core = new GridFxCore(sampleRate);
      this.port.onmessage = ({ data }) => {
        if (data.set) this.core.set(data.set, data.bpm);
        if (data.stop) this.core.stop();
        if (data.start) this.core.start();
        if (data.beat0 != null) this.core.sync((data.beat0 - currentTime) * sampleRate);
      };
    }
    process([input], [output]) {
      const [L, R] = output;
      if (input.length) { L.set(input[0]); R.set(input[1] ?? input[0]); } else { L.fill(0); R.fill(0); }
      this.core.process(L, R);
      return true;
    }
  });
}
