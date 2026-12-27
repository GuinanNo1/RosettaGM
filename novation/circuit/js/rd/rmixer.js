// RhythmDECK's mixer: js/pw/mixer.js (strips, sends, side chains, Master Filter) with the Circuit Rhythm's
// own reverb and delay (laws in js/rd/fxlaws.js), and a place for the Grid FX before the Master Filter.
import { Mixer } from '../pw/mixer.js?v=20261227a';
import { rhythmDelay, reverbImpulse, DELAY_SHELF } from './fxlaws.js?v=20261227a';

export class RhythmMixer extends Mixer {
  constructor(ctx, destination) {
    super(ctx, destination);
    this.convolver.normalize = false;       // the impulses carry their own level
    // The delay's sides: treble lost on each trip round, and each side also heard on the other (Width).
    this.delayMerge = ctx.createChannelMerger(2);
    const split = ctx.createChannelSplitter(2);
    this.delayIn.channelCount = 2; this.delayIn.channelCountMode = 'explicit';
    this.delayIn.disconnect();
    this.delayIn.connect(split);
    this.delaySides.forEach((d, side) => {
      split.connect(d.line, side);
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf'; shelf.frequency.value = DELAY_SHELF.hz; shelf.gain.value = DELAY_SHELF.db;
      d.fb.disconnect(); d.sum.disconnect();
      d.sum.connect(d.loop); d.fb.connect(shelf).connect(d.sum);
      d.lvl.disconnect(); d.lvl.gain.value = 1;
      d.cross = ctx.createGain(); d.cross.gain.value = 0;
      d.sum.connect(d.lvl).connect(this.delayMerge, 0, side);
      d.sum.connect(d.cross).connect(this.delayMerge, 0, 1 - side);
    });
    this.delayMerge.connect(this.delayOut);
    this.delayAt = null;
  }

  setReverb(r) {
    const key = [r.type, r.decay, r.damping].join();
    if (key === this.reverbKey) return;
    this.reverbKey = key;
    // The impulse takes a moment to make: while a knob turns, only every tenth of a second.
    if (this.reverbTimer) { this.reverbNext = r; return; }
    this.makeReverb(r);
    this.reverbTimer = setTimeout(() => { this.reverbTimer = 0; const next = this.reverbNext; this.reverbNext = null; if (next) this.makeReverb(next); }, 100);
  }
  makeReverb(r) {
    const [l, rt] = reverbImpulse(r, this.ctx.sampleRate), buf = this.ctx.createBuffer(2, l.length, this.ctx.sampleRate);
    buf.copyToChannel(l, 0); buf.copyToChannel(rt, 1);
    this.convolver.buffer = buf;
  }

  setDelay(delay, bpm = 120) {
    const d = rhythmDelay(delay, bpm), now = this.ctx.currentTime, block = 128 / this.ctx.sampleRate;
    // The time slides at a steady speed; asked again on the way, it goes on from where it is.
    const from = this.delayAt ? this.delayAt.from + (this.delayAt.to - this.delayAt.from) * Math.min(1, (now - this.delayAt.t0) / this.delayAt.len) : d.time;
    const len = !this.delayAt ? 0.005 : Math.max(0.005, Math.abs(d.time - from) / d.slew);
    this.delayAt = { from, to: d.time, t0: now, len };
    const slide = (param, a, b) => { param.cancelScheduledValues(now); param.setValueAtTime(Math.max(0, a), now); param.linearRampToValueAtTime(Math.max(0, b), now + len); };
    this.delaySides.forEach((s, side) => {
      slide(s.line.delayTime, from * d.taps[side], d.time * d.taps[side]);
      slide(s.loop.delayTime, from - block, d.time - block);       // Web Audio adds a block to any loop
      this.set(s.fb.gain, d.time > block ? -d.feedback : 0);
      this.set(s.cross.gain, d.cross);
    });
  }

  setBypass(on) {
    this.set(this.reverbOut.gain, on ? 0 : 1);
    this.set(this.delayOut.gain, on ? 0 : 1);
  }

  // Put a node in the whole mix, before the Master Filter.
  insert(node) {
    this.bus.disconnect();
    this.bus.connect(node);
    node.connect(this.filters[0]);
    node.connect(this.filterDry);
  }
}
