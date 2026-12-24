// Song chain: plays a list of patterns on a connected SH-4d. The SH-4d is the clock: it sends MIDI clock,
// Start and Stop over USB (Sync Out = USB), this counts the clocks of each pattern's rhythm part and sends
// the next pattern's bank select + program change shortly before the pattern ends (the SH-4d changes pattern
// at the end of the rhythm part, Owner's Manual p.52). Idea and the message format from h1romas4/sh4d-chain
// (MIT); this is our own code. No DOM and no Web MIDI here, so node can test it (tests/song_chain_check.mjs).
import { REC, PATTERNS } from './sh4d-core.js?v=20261224a';

export const PPQN = 24;
// Rhythm part's block in a pattern record: +2 last step, +7 Scale. Scale codes follow the manual's order
// (1/8, 1/16, 1/32, 1/4T, 1/8T, 1/16T); only 1 = 1/16 is confirmed on hardware.
const RHYTHM_BLOCK = 0x8b2 + 4 * 24;
export const SCALE_CLOCKS = [12, 6, 3, 16, 8, 4];
export function patternClocks(svd, slot) {
  const at = svd.base + slot * REC + RHYTHM_BLOCK;
  return (svd.u8[at + 2] + 1) * (SCALE_CLOCKS[svd.u8[at + 7]] ?? 6);
}

// Pattern change: MSB 85, LSB 0, program = slot (0-127, bank x 16 + number), on the SH-4d's Ctrl Ch.
export const patternChange = (slot, ch) => [[0xb0 | (ch - 1), 0, 85], [0xb0 | (ch - 1), 32, 0], [0xc0 | (ch - 1), slot]];

export const MAX_TIMES = 99;
// A saved song made safe to use: { name, end: 'loop' | 'stop', seq: [{ slot, times }] }.
export function cleanSong(s) {
  const seq = (Array.isArray(s?.seq) ? s.seq : []).filter((e) => Number.isInteger(e?.slot) && e.slot >= 0 && e.slot < PATTERNS)
    .map((e) => ({ slot: e.slot, times: Math.max(1, Math.min(MAX_TIMES, Math.round(e.times) || 1)) }));
  return { name: String(s?.name ?? '').slice(0, 40) || 'Song', end: s?.end === 'stop' ? 'stop' : 'loop', seq };
}

// The player. song() returns the current song (its entries are objects: edits while playing are followed);
// clocks(slot) the pattern's length in MIDI clocks; send(bytes) sends one MIDI message; onChange() redraws.
export class ChainPlayer {
  constructor({ song, clocks, send, onChange = () => {} }) {
    Object.assign(this, { song, clocks, sendRaw: send, onChange });
    this.channel = 16;
    this.lead = PPQN;        // clocks before the end of a pattern that the next one is asked for; Infinity = at once
    this.reset();
  }
  reset() { this.running = false; this.cur = null; this.lastIndex = 0; this.rep = 0; this.pos = 0; this.target = null; this.jump = null; this.asked = null; this.cued = null; this.stopSent = false; }

  index(e) { return this.song().seq.indexOf(e); }
  get curIndex() { const i = this.index(this.cur); if (i >= 0) this.lastIndex = i; return i; }
  // The entry after the current one (null = the song stops). A removed entry's place is taken by the one after it.
  following() {
    const { seq, end } = this.song();
    if (!seq.length) return null;
    const i = this.curIndex, n = i >= 0 ? i + 1 : this.lastIndex;
    return n < seq.length ? seq[n] : end === 'stop' ? null : seq[0];
  }
  goTo(slot) { for (const m of patternChange(slot, this.channel)) this.sendRaw(m); this.asked = slot; }

  // Put the SH-4d on an entry: at once when stopped (Start then plays from it), else after the current pattern.
  cue(e = this.song().seq[0]) {
    if (!e || this.index(e) < 0) return;
    if (this.running) this.jump = e;
    else { this.cued = e; this.goTo(e.slot); }
    this.onChange();
  }

  start() {
    const { seq } = this.song();
    const from = this.index(this.cued) >= 0 ? this.cued : seq[0] ?? null;
    this.reset();
    this.running = true;
    this.cur = from; this.asked = from?.slot ?? null;
    this.curIndex;
    this.onChange();
  }

  // One MIDI clock. The first after Start is the first step of the first pattern.
  clock() {
    if (!this.running || !this.cur) return;
    let len = this.clocks(this.cur.slot);
    if (this.pos >= len) {
      this.pos = 0;
      if (this.target) { this.cur = this.target; this.target = null; this.rep = 0; this.curIndex; len = this.clocks(this.cur.slot); }
      else this.rep++;
      this.onChange();
    }
    const leaving = this.target || this.jump || this.rep + 1 >= this.cur.times || this.index(this.cur) < 0;
    // Two clocks into the pattern at the earliest, two before its end at the latest (sh4d-chain: the SH-4d
    // needs a couple of clocks to take a program change).
    if (leaving && this.pos >= Math.max(2, len - this.lead) && this.pos <= len - 2) {
      const next = this.jump && this.index(this.jump) >= 0 ? this.jump : this.target && this.index(this.target) >= 0 ? this.target : this.following();
      this.jump = null;
      if (next && next !== this.target) { this.target = next; if (next.slot !== this.asked) this.goTo(next.slot); this.onChange(); }
      else if (!next) this.target = null;
    }
    // Song over: Stop just before the pattern would come round again.
    if (this.pos === len - 1 && !this.target && !this.stopSent && this.rep + 1 >= this.cur.times && this.song().seq.length && !this.following()) {
      this.stopSent = true;
      this.sendRaw([0xfc]);
      this.running = false; this.cued = null;
      this.onChange();
    }
    this.pos++;
  }

  // Stop from the SH-4d. Returns true when the caller should put it back on the first pattern.
  stop() {
    const was = this.running || this.stopSent;
    this.reset();
    this.onChange();
    return was;
  }
}
