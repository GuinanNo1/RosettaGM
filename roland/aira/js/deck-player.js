// AiraDECK's player: one clock for every connected AIRA. It sends MIDI clock, Start and Stop, and a program change shortly
// before each pattern ends, so all machines take the next pattern together (their manuals: a pattern picked while
// playing starts when the current one finishes). Messages are sent a little ahead with Web MIDI timestamps, so a busy
// browser doesn't shake the tempo. Pattern switching from the computer: idea from h1romas4/sh4d-chain (MIT); own code.
// No DOM and no Web MIDI here: tests/airadeck_check.mjs runs it.

export const PPQN = 24;
const AHEAD = 120;          // ms of messages sent in advance
const SETTLE = 300;         // ms between the first pattern change and Start
const AFTER_STOP = 150;     // ms between Stop and the pattern change that goes back
export const LEADS = { start: Infinity, beat: PPQN, last: 2 };   // clocks before a pattern's end that the next is asked for

// The machines, and how their USB ports are named. Pattern changes: program 0-63 on channel 16 unless changed (MIDI charts).
export const MACHINES = [
  { id: 't-8', name: 'T-8', re: /(^|[^a-z0-9])t-?8(?![0-9])/i },
  { id: 's-1', name: 'S-1', re: /(^|[^a-z0-9])s-?1(?![0-9])/i },
  { id: 'j-6', name: 'J-6', re: /(^|[^a-z0-9])j-?6(?![0-9])/i },
  { id: 'p-6', name: 'P-6', re: /(^|[^a-z0-9])p-?6(?![0-9])/i },
];
export const machineOf = (portName) => MACHINES.find((m) => m.re.test(portName ?? ''))?.id ?? null;

// routes: [{ port, ch }], port = anything that identifies an output. send(port, bytes, at) sends one message at time `at` (ms).
// onEvent({ type: 'section' | 'ask' | 'start' | 'stop' | 'end', at, index, slot }) is told ahead of time: `at` is when it happens.
export class DeckPlayer {
  constructor({ send, now, onEvent = () => {} }) {
    Object.assign(this, { sendRaw: send, now, onEvent });
    this.sections = []; this.end = 'stop'; this.hold = false; this.bpm = 120; this.lead = PPQN;
    this.routes = []; this.started = new Set();
    this.running = false; this.first = 0;
    this.clear();
  }
  clear() { this.cur = null; this.pos = 0; this.target = null; this.asked = null; this.jump = null; }

  // Several machines can share one output (a MIDI cable chain): clock, Start and Stop go once per output,
  // a pattern change once per output and channel.
  realtime(byte, at, ports = this.started) { for (const p of ports) this.sendRaw(p, [byte], at); }
  ask(section, at) {
    const done = new Map();
    for (const { port, ch } of this.routes) {
      if (done.get(port)?.has(ch)) continue;
      done.set(port, (done.get(port) ?? new Set()).add(ch));
      this.sendRaw(port, [0xc0 | (ch - 1), section.slot], at);
    }
    this.asked = section.slot;
    this.onEvent({ type: 'ask', at, index: this.sections.indexOf(section), slot: section.slot });
  }

  // While playing, an output that goes away gets Stop; one that is new waits for the next Play (it has missed Start).
  setRoutes(routes) {
    if (this.running) {
      const live = new Set(routes.map((r) => r.port)), gone = [...this.started].filter((p) => !live.has(p));
      this.realtime(0xfc, this.next, gone);
      for (const p of gone) this.started.delete(p);
      this.routes = routes.filter((r) => this.started.has(r.port));
      if (!this.routes.length) this.stop();
    } else this.routes = routes;
  }
  // New sections (another range or song) stop playback.
  setSections(list) { if (this.running) this.stop(); this.sections = list; this.first = 0; }

  // Stopped: put every machine on this pattern, and Play starts there. Playing: go there after the current pattern.
  cue(i) {
    const s = this.sections[i];
    if (!s) return;
    if (this.running) { this.jump = s; return; }
    this.first = i;
    this.ask(s, Math.max(this.now(), this.quiet ?? 0));
  }
  play() {
    if (this.running || !this.routes.length || !this.sections.length) return false;
    this.clear();
    this.started = new Set(this.routes.map((r) => r.port));
    this.cur = this.sections[this.first] ?? this.sections[0];
    const t = Math.max(this.now(), this.quiet ?? 0);
    this.ask(this.cur, t);
    this.next = t + SETTLE;
    this.fresh = true; this.running = true;
    this.pump();
    return true;
  }
  stop() {
    if (!this.running) return;
    this.finish('stop', Math.max(this.next, this.now()));
  }
  finish(type, at) {
    this.realtime(0xfc, at);
    this.running = false;
    this.onEvent({ type, at, index: this.sections.indexOf(this.cur) });
    this.clear();
    this.quiet = at + AFTER_STOP;
    // Back to where Play started (the song's first pattern, unless another was picked).
    if (type === 'end') this.first = 0;
    if (this.sections[this.first] && this.routes.length) this.ask(this.sections[this.first], this.quiet);
  }
  following() {
    if (this.hold) return this.cur;
    return this.sections[this.sections.indexOf(this.cur) + 1] ?? (this.end === 'loop' ? this.sections[0] : null);
  }

  // Call often (every 25 ms or so): sends everything due in the next AHEAD ms.
  pump() {
    while (this.running && this.next < this.now() + AHEAD) {
      // The computer slept or stalled: carry on from now instead of rushing the missed clocks.
      if (this.next < this.now()) { this.late = (this.late ?? 0) + 1; this.next = this.now() + 5; }
      this.clock(this.next);
      this.next += 60000 / this.bpm / PPQN;
    }
  }
  clock(at) {
    if (this.pos >= this.cur.clocks) {
      const to = this.target ?? this.jump ?? this.following();
      if (!to) return this.finish('end', at);
      if (to.slot !== this.asked) this.ask(to, at);      // a pattern too short to ask in time
      if (to === this.jump) this.jump = null;
      this.cur = to; this.pos = 0; this.target = null;
    }
    if (this.fresh) { this.realtime(0xfa, at - 2); this.onEvent({ type: 'start', at }); this.fresh = false; }
    if (this.pos === 0) this.onEvent({ type: 'section', at, index: this.sections.indexOf(this.cur), slot: this.cur.slot });
    this.realtime(0xf8, at);
    // Asked again on every clock of the window, so a late click, Loop or a new ending still counts.
    const len = this.cur.clocks;
    if (this.pos >= Math.max(2, len - this.lead) && this.pos <= len - 2) {
      this.target = this.jump ?? this.following();
      if (this.target && this.target.slot !== this.asked) this.ask(this.target, at);
    }
    this.pos++;
  }
}
