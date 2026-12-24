// s1DECK's MIDI out: the pattern's notes (and the sound settings being moved) to a real S-1 over USB.
// Off until turned on. Built on the DECKs' MidiOut (ports, timing, panic).
import { MidiOut, PRESETS } from '../../../novation/circuit/js/pw/midiout.js?v=20261224s1';

PRESETS.s1 ??= { names: ['S-1', '', '', '', '', '', '', ''], channels: [1, 0, 0, 0, 0, 0, 0, 0], drumNotes: Array(8).fill(null) };
// Setting -> its controller number on the S-1 (owner's manual, control change list). Only settings
// that run 0-255 in the file: how the switches' values are spread over a controller isn't documented.
export const CC = {
  LFO_RATE: 3, PORTAMENTO_TIME: 5, VCO_MOD_DEPTH: 13, VCO_PULSE_WIDTH: 15, VCO_PWM_LEVEL: 19, VCO_SAW_LEVEL: 20, VCO_SUB_LEVEL: 21, VCO_NOISE_LEVEL: 23,
  VCF_ENV_DEPTH: 24, VCF_MOD_DEPTH: 25, VCF_KEY_FOLLOW: 26, ENV_SUSTAIN: 30, VCF_RESONANCE: 71, ENV_RELEASE: 72, ENV_ATTACK: 73, VCF_CUTOFF: 74, ENV_DECAY: 75, FINE_TUNE: 76,
  REVERB_TIME: 89, REVERB_LEVEL: 91, DELAY_LEVEL: 92,
};

export class S1Midi extends MidiOut {
  constructor() { super('s1', 'circuitgm-s1deck-midiout'); }
  get channel() { return this.channels[0]; }
  on1(note, vel, at, ctx) {
    if (!this.active || !this.channel) return;
    this.dirty = true; this.held.set(`${this.channel - 1}:${note}`, Infinity);
    this.send([0x90 | (this.channel - 1), note, vel], this.stamp(ctx, at));
  }
  off1(note, at, ctx) {
    if (!this.active || !this.channel) return;
    // A hair early, so the same note played again on the next step isn't cut by this one's end.
    this.send([0x80 | (this.channel - 1), note, 0], Math.max(performance.now(), this.stamp(ctx, at) - 2));
  }
  setting(key, value) {
    if (!this.active || !this.channel || CC[key] === undefined) return;
    this.send([0xb0 | (this.channel - 1), CC[key], Math.max(0, Math.min(127, value >> 1))]);
  }
}
