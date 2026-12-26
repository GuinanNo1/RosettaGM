// The Circuit Tracks' phaser for js/pw/engine.js, as an AudioWorklet processor: its feedback goes
// round in one sample, which Web Audio's own nodes can't do. PhaserCore has no Web Audio in it
// (tests/phaser_check.mjs).
//
// Fitted to recordings of a Circuit Tracks (Ian's calibration sets 2 and 4: a saw through 13
// settings, noise through 7) to a few hundredths of a dB, first in the FM-1 firmware
// (fm1-minitrax app/dsp/circuit.c):
// - out = x + wet * A / (1 - feedback * A); A is six equal one-pole all-passes
//   (z^-1 - a) / (1 - a z^-1) and one sample of delay, at 48 kHz;
// - a triangle LFO sweeps the left and right sides against each other.
const STAGES = 6;
const FIT_RATE = 48000;     // the sample rate the fit holds at

// The all-pass coefficient at sweep position p (about -0.53 to 0.53: 30 Hz up to 14 kHz). At
// another sample rate it is moved so that each all-pass turns at the same frequency.
export function phaserCoef(p, rate = FIT_RATE) {
  const a = 0.6178 - (0.957 + 0.451 * p) * p;
  if (rate === FIT_RATE) return a;
  const w = Math.min(2 * Math.atan((1 - a) / (1 + a)) * FIT_RATE / rate, 0.98 * Math.PI);
  const t = Math.tan(w / 2);
  return (1 - t) / (1 + t);
}

const triangle = (ph) => 1 - 4 * Math.abs(((ph + 0.25) % 1) - 0.5);

export class PhaserCore {
  constructor(rate) {
    this.rate = rate;
    this.phase = 0;
    // The delay is one sample of 48 kHz: longer at higher rates, and never under one sample here
    // (at 44.1 kHz that is 2 microseconds too long).
    this.delay = Math.max(1, rate / FIT_RATE);
    this.size = Math.ceil(this.delay) + 1;
    this.sides = [0, 1].map(() => ({ z: new Float64Array(STAGES), line: new Float64Array(this.size) }));
    this.pos = 0;
  }
  // x: mono input; outs: [left, right]. rate in Hz (0 stands still); offset and swing in sweep positions.
  process(x, outs, { rate, wet, feedback, offset, swing }) {
    const n = outs[0].length, { size } = this;
    const whole = Math.floor(this.delay), part = this.delay - whole;
    const s0 = swing * triangle(this.phase);
    const next = (this.phase + rate * n / this.rate) % 1;
    const s1 = swing * triangle(next);
    this.phase = next;
    for (let c = 0; c < 2; c++) {
      const { z, line } = this.sides[c], out = outs[c], sign = c ? -1 : 1;
      let a = phaserCoef(offset + sign * s0, this.rate);
      const step = (phaserCoef(offset + sign * s1, this.rate) - a) / n;
      let w = this.pos;
      for (let i = 0; i < n; i++, a += step) {
        let y = line[(w - whole + size) % size];
        if (part) y += (line[(w - whole - 1 + size) % size] - y) * part;
        const dry = x ? x[i] : 0;
        out[i] = dry + wet * y;
        let u = dry + feedback * y;
        for (let k = 0; k < STAGES; k++) {
          const v = z[k] - a * u;
          z[k] = u + a * v;
          u = v;
        }
        line[w] = Math.abs(u) < 1e-20 ? 0 : u;
        w = (w + 1) % size;
      }
    }
    this.pos = (this.pos + n) % size;
  }
}

if (typeof registerProcessor === 'function') {
  const param = (name) => ({ name, defaultValue: 0, automationRate: 'k-rate' });
  registerProcessor('circuit-phaser', class extends AudioWorkletProcessor {
    static get parameterDescriptors() { return ['rate', 'wet', 'feedback', 'offset', 'swing'].map(param); }
    constructor() {
      super();
      this.core = new PhaserCore(sampleRate);
      this.now = {};
    }
    process([input], [output], params) {
      for (const k in params) this.now[k] = params[k][0];
      this.core.process(input[0], output, this.now);
      return true;
    }
  });
}
