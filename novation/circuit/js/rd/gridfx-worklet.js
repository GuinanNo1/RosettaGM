// Grid FX that work on time, on the whole mix: Beat Repeat, Reverser, Gater, in that order. An
// AudioWorklet processor for js/rd/gridfx.js; GridFxCore has no Web Audio in it (tests/rd_fx.mjs).
//
// From the User Guide (Grid FX): Beat Repeat captures a short piece of the mix and repeats it,
// Reverser plays the mix backwards piece by piece, Gater is a square LFO on the volume that
// starts at full. None waits for the sequencer: they start when the pad is pressed. Not recorded
// yet, so assumed: Beat Repeat captures the piece that starts at the press, Reverser turns round
// the piece just before it, the Gater is open for half of each cycle.
const HISTORY = 8;      // seconds of mix kept (a bar at 40 BPM is 6 s)
const EDGE = 0.002;     // seconds of fade at each join, against clicks

export class GridFxCore {
  constructor(rate) {
    this.rate = rate;
    this.size = Math.ceil(HISTORY * rate);
    this.hist = [new Float32Array(this.size), new Float32Array(this.size)];
    this.pos = 0;           // samples seen
    this.edge = Math.max(1, Math.round(EDGE * rate));
    this.fx = [null, null, null];
    this.idle = false;
    this.gate = 1;
  }
  // slot 0 Beat Repeat, 1 Reverser, 2 Gater; p = { secs, dry?, key } or null. The same key again
  // (a tempo change) keeps the phase.
  set(slot, p) {
    const old = this.fx[slot];
    if (!p) { this.fx[slot] = null; return; }
    const len = Math.max(2 * this.edge + 2, Math.min(this.size - 1, Math.round(p.secs * this.rate)));
    if (old && old.key === p.key && old.len === len) { old.dry = p.dry ?? 0; return; }
    this.fx[slot] = { key: p.key, len, dry: p.dry ?? 0, n: 0, buf: slot < 2 ? [new Float32Array(len), new Float32Array(len)] : null };
    this.idle = false;
  }
  // The project stopped: a repeating piece ends; the next one is captured when it plays again.
  stop() { this.idle = true; }
  start() { if (this.idle) { this.idle = false; for (const f of this.fx) if (f) f.n = 0; } }

  fade(i, len) { return Math.min(1, (i + 1) / this.edge, (len - i) / this.edge); }

  // One block, in place: L and R Float32Arrays.
  process(L, R) {
    const [hl, hr] = this.hist, [rep, rev, gate] = this.idle ? [null, null, null] : this.fx;
    for (let i = 0; i < L.length; i++) {
      let l = L[i], r = R[i];
      if (rep) {
        const k = rep.n % rep.len;
        if (rep.n < rep.len) { rep.buf[0][k] = l; rep.buf[1][k] = r; }
        else { const g = this.fade(k, rep.len); l = rep.buf[0][k] * g + l * rep.dry; r = rep.buf[1][k] * g + r * rep.dry; }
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
      const open = !gate || (gate.n++ % gate.len) < gate.len / 2 ? 1 : 0;
      this.gate += Math.max(-1 / this.edge, Math.min(1 / this.edge, open - this.gate));
      L[i] = l * this.gate; R[i] = r * this.gate;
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
}

if (typeof registerProcessor === 'function') {
  registerProcessor('rhythm-grid-fx', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.core = new GridFxCore(sampleRate);
      this.port.onmessage = ({ data }) => {
        if (data.set) data.set.forEach((p, i) => this.core.set(i, p));
        if (data.stop) this.core.stop();
        if (data.start) this.core.start();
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
