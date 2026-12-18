// MIDI out for TracksDECK and RhythmDECK: while a project plays, its notes also go out of a MIDI
// port (Web MIDI: Chrome, Edge, Opera; Firefox after its site permission prompt; not Safari or
// any iPhone / iPad browser). Off by default. No SysEx access is asked for.
//
// Channels follow the hardware's own defaults: Circuit Tracks Synth 1 = 1, Synth 2 = 2, MIDI 1 = 3,
// MIDI 2 = 4, drums 1-4 = 10 (notes 60, 62, 64, 65, as the Tracks sends them); Circuit Rhythm
// tracks 1-8 = channels 1-8, each hit at its played note (60 = the sample's own pitch).
// Each track's channel can be changed (or set to Off) in MIDI settings; they're kept per page.
//
// Timing: the player schedules notes ahead on the audio clock; each MIDI message is sent with a
// Web MIDI timestamp for the same moment of the audio output (AudioContext.getOutputTimestamp),
// so outside gear lines up with what the browser plays. "Delay" nudges MIDI later or earlier.

export const PRESETS = {
  tracks: {
    names: ['Synth 1', 'Synth 2', 'MIDI 1', 'MIDI 2', 'Drum 1', 'Drum 2', 'Drum 3', 'Drum 4'],
    channels: [1, 2, 3, 4, 10, 10, 10, 10],
    drumNotes: [null, null, null, null, 60, 62, 64, 65],
  },
  rhythm: {
    names: ['Track 1', 'Track 2', 'Track 3', 'Track 4', 'Track 5', 'Track 6', 'Track 7', 'Track 8'],
    channels: [1, 2, 3, 4, 5, 6, 7, 8],
    drumNotes: [null, null, null, null, null, null, null, null],
  },
};

export class MidiOut extends EventTarget {
  // kind: 'tracks' | 'rhythm'; key: localStorage key for the settings.
  constructor(kind, key) {
    super();
    this.kind = kind;
    this.preset = PRESETS[kind];
    this.key = key;
    this.access = null;
    this.port = null;
    this.ports = [];           // [{ id, name }] of connected outputs
    this.error = null;
    this.on = false;           // the MIDI out toggle (off on every visit until turned on)
    this.portName = '';        // the chosen output, by name (ids change between visits on some systems)
    this.channels = this.preset.channels.slice();   // 1-16, 0 = off
    this.delay = 0;            // ms, + = MIDI later
    this.held = new Map();     // `${ch}:${note}` -> performance time its note off is due
    try {
      const s = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (s) {
        if (Array.isArray(s.channels) && s.channels.length === 8) this.channels = s.channels.map((c) => Math.max(0, Math.min(16, c | 0)));
        if (typeof s.portName === 'string') this.portName = s.portName;
        if (Number.isFinite(s.delay)) this.delay = Math.max(-200, Math.min(200, s.delay));
        this.wasOn = !!s.on;
      }
    } catch { /* private mode or bad JSON */ }
  }

  get supported() { return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess; }
  get active() { return this.on && !!this.port; }
  get isDefault() { return this.channels.every((c, i) => c === this.preset.channels[i]) && this.delay === 0; }

  save() {
    try { localStorage.setItem(this.key, JSON.stringify({ channels: this.channels, portName: this.portName, delay: this.delay, on: this.on })); } catch { /* private mode */ }
  }
  emit() { this.dispatchEvent(new Event('change')); }

  async enable() {
    if (this.access) return true;
    if (!this.supported) { this.error = 'This browser has no Web MIDI: use Chrome or Edge for MIDI out.'; this.emit(); return false; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch {
      this.error = 'MIDI access was not allowed. Allow MIDI for this page and try again.';
      this.emit();
      return false;
    }
    this.error = null;
    this.access.addEventListener('statechange', () => this.scan());
    this.scan();
    return true;
  }

  scan() {
    if (!this.access) return;
    const outs = [...this.access.outputs.values()].filter((p) => p.state !== 'disconnected');
    this.ports = outs.map((p) => ({ id: p.id, name: p.name ?? 'MIDI output' }));
    const want = outs.find((p) => p.name === this.portName) ?? null;
    if (this.port && this.port !== want) this.panic();
    this.port = want;
    this.emit();
  }

  async setOn(on) {
    if (on && !(await this.enable())) { this.on = false; this.emit(); return false; }
    if (!on) this.panic();
    this.on = on;
    this.save();
    this.emit();
    return true;
  }
  choosePort(name) {
    if (this.port) this.panic();
    this.portName = name;
    this.save();
    this.scan();
  }
  setChannel(track, ch) { this.panicTrack(track); this.channels[track] = ch; this.save(); this.emit(); }
  setDelay(ms) { this.delay = ms; this.save(); this.emit(); }
  reset() { this.panic(); this.channels = this.preset.channels.slice(); this.delay = 0; this.save(); this.emit(); }

  // Audio time `at` (seconds on ctx's clock) as a Web MIDI timestamp (performance.now() ms).
  stamp(ctx, at) {
    let base;
    try { base = ctx.getOutputTimestamp?.(); } catch { base = null; }
    const ms = base?.performanceTime > 0
      ? base.performanceTime + (at - base.contextTime) * 1000
      : performance.now() + (at - ctx.currentTime) * 1000 + (ctx.outputLatency ?? ctx.baseLatency ?? 0) * 1000;
    return Math.max(performance.now(), ms + this.delay);
  }

  send(bytes, when) { try { this.port.send(bytes, when); } catch { /* port went away */ } }

  // A note event of the player: { track, note, vel, d } heard at audio time `at`.
  note(e, at, ctx) {
    if (!this.active) return;
    const ch = this.channels[e.track];
    if (!ch) return;
    const note = this.preset.drumNotes[e.track] ?? e.note;
    if (!(note >= 0 && note <= 127)) return;
    const s = ch - 1;
    const on = this.stamp(ctx, at);
    const off = on + Math.max(5, (e.d || 0.05) * 1000 - 1);
    const key = `${s}:${note}`;
    // The same note still sounding on this channel: end it just before the new one starts.
    if ((this.held.get(key) ?? 0) > on) this.send([0x80 | s, note, 0], Math.max(performance.now(), on - 1));
    this.send([0x90 | s, note, Math.max(1, Math.min(127, e.vel | 0))], on);
    this.send([0x80 | s, note, 0], off);
    this.held.set(key, off);
    this.dirty = true;
    if (this.held.size > 512) { const now = performance.now(); for (const [k, t] of this.held) if (t < now) this.held.delete(k); }
  }

  // Stop: every sounding note off now (and once more after the notes already queued ahead), then
  // All Notes Off on each channel in use.
  panic() {
    if (!this.port || !this.dirty) { this.held.clear(); return; }
    this.dirty = false;
    try { this.port.clear?.(); } catch { /* not in every browser */ }
    const now = performance.now();
    const later = now + 250;
    for (const [key] of this.held) {
      const [s, note] = key.split(':').map(Number);
      this.send([0x80 | s, note, 0], now);
      this.send([0x80 | s, note, 0], later);
    }
    this.held.clear();
    for (const ch of new Set(this.channels.filter(Boolean))) { this.send([0xb0 | (ch - 1), 123, 0], now); this.send([0xb0 | (ch - 1), 123, 0], later); }
  }
  panicTrack(track) {
    const ch = this.channels[track];
    if (!ch || !this.port) return;
    const now = performance.now();
    for (const [key] of this.held) {
      const [s, note] = key.split(':').map(Number);
      if (s === ch - 1) { this.send([0x80 | s, note, 0], now); this.held.delete(key); }
    }
  }
}
