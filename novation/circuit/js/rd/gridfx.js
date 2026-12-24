// Grid FX pads: which are held or latched, and the sound of the ones the browser can play
// (js/rd/gridfx-worklet.js, put between the mixer and the output the first time it is needed).
//
// As the User Guide: a pad's effect runs while it is held, or stays on with Latch (pad 16);
// different types run together; of two pads of one type the last pressed counts, and letting it go
// brings the other back; one latched pad per type. Nothing here changes the project.
import { gridFxTiming } from './fxlaws.js?v=20261224g';

const WORKLET = new URL('./gridfx-worklet.js?v=20261224g', import.meta.url);

export class GridFx {
  // o: { slots() -> the project's 16 x 7 bytes, tempo() -> BPM, onChange }
  constructor(player, o) { this.player = player; this.o = o; this.latch = false; this.pads = []; this.node = null; }
  type(i) { const fx = this.o.slots()?.[i]; return fx && fx[0] <= 6 ? fx[0] : null; }
  // Pads that count now: the last one pressed of each type.
  active() {
    const last = new Map();
    for (const p of this.pads) last.set(this.type(p.i), p.i);
    return [...last.values()];
  }
  isOn(i) { return this.active().includes(i); }
  latched(i) { return this.pads.some((p) => p.i === i && p.latched); }

  press(i, id) {
    if (this.type(i) == null) return;
    if (this.latched(i)) this.pads = this.pads.filter((p) => p.i !== i);
    else if (this.latch) {
      this.pads = this.pads.filter((p) => !(p.latched && this.type(p.i) === this.type(i)));
      this.pads.push({ i, latched: true });
    } else this.pads.push({ i, id });
    this.update();
  }
  release(id) {
    if (!this.pads.some((p) => !p.latched && p.id === id)) return;
    this.pads = this.pads.filter((p) => p.latched || p.id !== id);
    this.update();
  }
  // Every pad (another project), or only those held (the view changed).
  clear(heldOnly = false) {
    const keep = heldOnly ? this.pads.filter((p) => p.latched) : [];
    if (keep.length === this.pads.length) return;
    this.pads = keep;
    this.update();
  }
  setLatch(on) { this.latch = on; this.o.onChange?.(); }

  update() { this.apply(); this.o.onChange?.(); }
  // Send the pads that count to the sound; also after a tempo change.
  async apply() {
    const set = [null, null, null], beat = 60 / this.o.tempo();
    for (const i of this.active()) {
      const t = gridFxTiming(this.o.slots()?.[i]);
      if (t) set[t.type] = { secs: t.beats * beat, dry: t.dry, key: i };
    }
    this.want = set;
    if (!this.node && !set.some(Boolean)) return;
    if (await this.prepare()) this.node.port.postMessage({ set: this.want });
  }
  // Load the processor and put it in the output. False when the browser can't.
  prepare() {
    this.ready ??= (async () => {
      const ctx = this.player.ensure(), out = this.player.mixer.out;
      try {
        await ctx.audioWorklet.addModule(WORKLET);
        const node = new AudioWorkletNode(ctx, 'rhythm-grid-fx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        node.connect(this.player.master);
        out.disconnect();
        out.connect(node);
        this.node = node;
        return true;
      } catch { return false; }
    })();
    return this.ready;
  }
  playing(on) { this.node?.port.postMessage(on ? { start: true } : { stop: true }); }
}
