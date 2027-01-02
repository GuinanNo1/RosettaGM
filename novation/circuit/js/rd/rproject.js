// RhythmDECK's project: a Circuit Rhythm project from the pack open in the browser, played and
// edited as on the hardware. The model is js/rhythm.js's parse (entry.project), edited in place
// and written back with writeRhythm on Save; the song model and rendering are Circuit2MIDI's
// (js/song.js). Built from TracksDECK's js/pw/project.js (same live state: scene, scene chain,
// pattern chains, mutes, levels, tempo, swing, Record mode), with every track a sample track.
//
// A step is one hit (the Rhythm's tracks are monophonic): { note (MIDI + 12; 72 = the sample's
// own pitch), gate (sixths of a step), mask (bit m = a hit on micro step m), velocity,
// probability (0-7), sample (0xFF = the track's sample) }. Track settings live in the tail's
// 41-byte rows (docs/circuit-rhythm-format.md): sample, playback mode, reverse, choke, the eight
// macros, level, pan, sends, side chain.
import { readProject, isEmpty } from '../pack.js?v=20261218rd';
import { songOf, renderSong, STEP_TICKS, PPQ } from '../song.js?v=20261218rd';
import { writeRhythm, NO_SAMPLE } from '../rhythm.js?v=20261224w';
import { RhythmPlayer, MACRO_KEYS, MACRO_DEFAULTS } from './rplayer.js?v=20261227b';
import { GridFx } from './gridfx.js?v=20261227b';
import { DELAY_PRESETS, REVERB_PRESETS, SIDECHAIN_PRESETS } from '../fx.js';

export const ROW = { sample: 0, mode: 1, reverse: 2, choke: 3, slice: 4, slices: 5, macros: 10, level: 26, pan: 27, reverb: 28, delay: 29, sc: 32 };
const MIX_KEYS = new Set(['level', 'pan', 'reverb_send', 'delay_send']);
export const FULL_GATE = 6;
const PITCH = 72;                         // stored note of a sample at its own pitch (MIDI 60)
const LOOP_SECONDS = 600;
const MAX_REPEATS = 64;
const stepTicks = (rate) => STEP_TICKS[rate] ?? 360;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const PRODUCT = 'circuit-rhythm';

function stepOrder(pat) {
  const fwd = [];
  for (let i = pat.start; i <= pat.end; i++) fwd.push(i);
  if (pat.dir === 1) return fwd.reverse();
  if (pat.dir === 2 && fwd.length > 2) return [...fwd, ...fwd.slice(1, -1).reverse()];
  return fwd;
}
const readBuf = (data) => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);

// The 64 project slots of a Rhythm pack: { slot, name, url, empty, project, error }.
export function packProjects(pack) {
  if (pack.projectList) return pack.projectList;
  const out = [];
  for (const [i, p] of (pack.index.projects ?? []).entries()) {
    const entry = { slot: i, name: p?.name ?? '', url: p?.url, empty: true, project: null, error: null };
    const data = p?.url ? pack.files.get(p.url) : null;
    if (data) {
      try {
        entry.project = readProject(PRODUCT, readBuf(data));
        entry.empty = entry.project.empty || isEmpty(PRODUCT, entry.project);
        if (!entry.name) entry.name = entry.project.empty ? '' : entry.project.name ?? '';
      } catch (e) { entry.error = e.message; }
    }
    out.push(entry);
  }
  while (out.length < 64) out.push({ slot: out.length, name: '', url: `projects/project_${out.length}.ncs`, empty: true, project: null, error: null });
  pack.projectList = out;
  return out;
}

// The pack as js/song.js expects it.
function songPack(pack) {
  const samples = (pack.index.samples ?? []).map((s) => ({ name: s?.name ?? '', url: s?.url, present: !!(s?.url && pack.files.has(s.url)) }));
  return { product: PRODUCT, samples, patches: [] };
}

// A project's mix for the player (js/rd/rplayer.js, js/pw/mixer.js).
export function rhythmMix(proj, tempo) {
  const m = proj.mix;
  const tracks = m.rows.map((r, t) => ({
    level: r[ROW.level], pan: r[ROW.pan], reverb: r[ROW.reverb], delay: r[ROW.delay],
    sidechain: m.scPresets[t] ? { source: r[ROW.sc], attack: r[ROW.sc + 1], hold: r[ROW.sc + 2], decay: r[ROW.sc + 3], depth: r[ROW.sc + 4] } : null,
    macros: Array.from(r.slice(ROW.macros, ROW.macros + 8)),
    mode: r[ROW.mode] > 2 ? 0 : r[ROW.mode], reverse: !!r[ROW.reverse], choke: !!r[ROW.choke],
  }));
  const [type, decay, damping] = m.reverbValues;
  const [time, sync, feedback, width, ratio, slew] = m.delayValues;
  return {
    tempo: tempo ?? proj.tempo ?? 120, tracks,
    reverb: { type, decay, damping }, delay: { time, sync, feedback, width, ratio, slew },
    bypass: !!m.fxOff, filter: { cutoff: 64, resonance: 30 },
  };
}

export class RhythmProject {
  // opts: { onChange(), onStep(pos), template() -> ArrayBuffer of an empty project (for empty slots) }
  constructor(opts) {
    this.o = opts;
    this.player = new RhythmPlayer();
    this.gridFx = new GridFx(this.player, { slots: () => this.proj?.gridFx, tempo: () => this.tempo || 120, onChange: () => this.o.onChange?.() });
    this.pack = null;
    this.entry = null;
    this.song = null;
    this.mutes = new Array(8).fill(false);
    this.muteRecall = true;
    this.recalled = null;
    this.rec = { on: false, quantise: true, latches: new Map() };
    this.render = null;
    this.masterFilter = 64;
    this.player.onPosition = (pos) => this.tickAt(pos);
    this.player.onSceneMutes = (e, at, resume) => this.sceneMutesAt(e, at, resume);
    this.player.onEnd = () => { if (this.wantPlay) this.start(0); else this.o.onChange?.(); };
  }

  get loaded() { return !!this.song; }
  get playing() { return this.player.playing; }
  get proj() { return this.entry?.project ?? null; }
  rows() { return this.proj.mix.rows; }

  // Load project `slot` of `pack`. An empty slot starts from the empty-project template, as a
  // fresh project on the hardware.
  async load(pack, slot) {
    const list = packProjects(pack);
    const entry = list[slot];
    if (!entry) return false;
    if (!entry.project || entry.project.empty) {
      const tpl = this.o.template?.();
      if (!tpl) return false;
      entry.project = readProject(PRODUCT, tpl.slice(0));
      entry.project.name = '';
      entry.fresh = true;       // nothing saved in this slot yet
    }
    const was = this.playing;
    this.stop();
    // Decoded samples are kept by slot number, so another pack must start afresh: its slot 121 is
    // not the last pack's slot 121 (0.7.4, Ian: Red Hot Car then Wii Shop kept the old samples).
    if (pack !== this.lastPack) { this.player.drumBuffers.clear(); this.lastPack = pack; }
    this.pack = pack;
    this.entry = entry;
    this.gridFx.clear();
    const proj = entry.project;
    this.song = this.songOf();
    this.tempo = proj.tempo || 120;
    this.swing = proj.swing || 50;
    const c = this.song.sceneChain;
    this.sceneChain = { start: c.start, end: c.end };
    this.scene = c.start;
    this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.custom = false;
    const clip = (x) => ({ start: Math.min(x.start, x.end, 7), end: Math.min(Math.max(x.start, x.end), 7) });
    const cur = (proj.patternChains ?? []).map(clip);
    const same = (a) => a.every((x, t) => x.start === cur[t].start && x.end === cur[t].end);
    if (cur.length === 8 && !proj.scenes.some((s) => same(s.trackChains.map(clip)))) {
      this.sel = cur.map((x, t) => ({ ...this.sel[t], start: x.start, end: x.end }));
      this.custom = true;
    }
    this.mutes.fill(false);
    this.player.mutes.fill(false);
    this.player.solo = -1;
    this.muteRecall = proj.muteRecall !== 0;
    this.recalled = null;
    this.rec.latches.clear();
    this.player.holdKeys?.clear();
    this.applyMix();
    if (this.muteRecall) this.recallMutes(this.scene);
    this.rerender();
    this.resetHistory();
    await this.loadSamples();
    this.o.onChange?.();
    if (was) this.play();
    return true;
  }
  songOf() { return songOf(songPack(this.pack), this.entry, { sampleLocks: true }); }
  unload() { this.stop(); this.gridFx.clear(); this.song = null; this.entry = null; this.render = null; this.pack = null; this.o.onChange?.(); }

  // Every sample the project plays (default samples, flipped steps), decoded for the player.
  async loadSamples(extra = []) {
    const used = new Set(extra);
    for (const tr of this.song.tracks) {
      if (tr.defaultSample != null) used.add(tr.defaultSample);
      for (const pat of tr.patterns) for (const s of pat.steps) for (const h of s.hits) if (h.sample != null) used.add(h.sample);
    }
    const have = this.player.drumBuffers;
    const map = new Map();
    for (const slot of used) {
      if (have.has(`s${slot}`)) continue;
      const data = this.sampleBytes(slot);
      if (data) map.set(`s${slot}`, data);
    }
    if (!map.size) return;
    this.player.ensure();
    const pack = this.pack;
    const file = (slot) => pack.files.get(pack.index.samples?.[slot]?.url);
    for (const [part, bytes] of map) {
      const slot = +part.slice(1), was = file(slot);
      try {
        const buf = await this.player.ctx.decodeAudioData(bytes.slice(0));
        if (pack === this.pack && file(slot) === was) have.set(part, buf);   // not if another sample took the slot meanwhile
      } catch { /* skipped */ }
    }
  }
  // Samples were moved, loaded or deleted (js/rd/samples.js): the projects are renumbered already.
  async samplesChanged(slots) {
    for (const i of slots) this.player.drumBuffers.delete(`s${i}`);
    if (!this.loaded) { this.o.onChange?.(); return; }
    this.song = this.songOf();
    this.applyMix();   // a trim can change the tracks' Start and Length
    await this.loadSamples();
    if (this.loaded) this.changed(false);
  }
  // The project's undo steps, for the same renumbering.
  get snapshots() { const h = this.hist; return h ? [...h.undo, ...h.redo, h.last].filter(Boolean) : []; }
  sampleBytes(slot) {
    const url = this.pack?.index.samples?.[slot]?.url;
    const data = url ? this.pack.files.get(url) : null;
    return data ? readBuf(data) : null;
  }
  // A sample was chosen that may not be decoded yet.
  needSample(slot) { if (slot != null && !this.player.drumBuffers.has(`s${slot}`)) this.loadSamples([slot]); }

  // ---- what plays
  arrangement() {
    const song = { ...this.song, swing: this.swing, scenes: this.song.scenes.slice() };
    let order;
    if (this.custom) {
      song.scenes.push({ index: 16, used: true, mask: 0, chains: this.sel.map((c) => ({ ...c })) });
      order = [16];
    } else {
      order = [];
      for (let s = this.sceneChain.start; s <= this.sceneChain.end; s++) order.push(s);
    }
    return { song, order };
  }
  rerender() {
    const { song, order } = this.arrangement();
    const recall = !this.custom && this.muteRecall;
    const rendered = renderSong(song, { order, swing: true, chance: 'keep' });
    const sec = (tick) => (tick / PPQ) * (60 / this.tempo);
    const loop = sec(rendered.length);
    const reps = loop > 0 ? Math.max(1, Math.min(MAX_REPEATS, Math.ceil(LOOP_SECONDS / loop))) : 1;
    const events = [];
    for (let r = 0; r < reps; r++) {
      const off = r * loop;
      if (recall) for (const sc of rendered.sceneStarts) events.push({ t: off + sec(sc.tick), d: 0, track: -1, scene: sc.scene, sceneMutes: song.scenes[sc.scene]?.mask ?? 0 });
      for (const h of rendered.hits) {
        if (h.sample == null) continue;
        events.push({ t: off + sec(h.tick), d: sec(h.dur), track: h.track, note: h.note, vel: h.vel, part: `s${h.sample}`, auto: h.auto });
      }
      for (const a of rendered.autos ?? []) events.push({ t: off + sec(a.tick), d: 0, track: a.track, autoKey: a.key, value: a.value });
    }
    events.sort((a, b) => a.t - b.t);
    const lanes = new Map();
    for (const e of events) {
      if (!e.autoKey || !MIX_KEYS.has(e.autoKey)) continue;
      const k = `${e.track}:${e.autoKey}`;
      let l = lanes.get(k);
      if (!l) lanes.set(k, (l = { t: [], v: [] }));
      l.t.push(e.t);
      l.v.push(e.value);
    }
    this.render = { song, order, rendered, loop, reps, events, lanes };
  }

  // ---- transport
  async play(from = 0) {
    if (!this.loaded) return;
    this.wantPlay = true;
    this.gridFx.playing(true);
    await this.start(from);
    this.o.onChange?.();
  }
  async start(from) {
    if (!this.render) this.rerender();
    const { events, loop, reps } = this.render;
    if (!loop) return;
    this.player.ensure();
    this.applyMix();
    await this.player.play(events, { from, length: loop * reps });
    this.gridFx.started(this.player.startTime);
    this.player.applyGains();
  }
  setMasterFilter(v) { this.masterFilter = v; this.applyFilter(); }
  applyFilter() { this.player.mixer?.setFilter(this.masterFilter, 30); }
  stop() {
    this.wantPlay = false;
    this.recEnd();
    this.player.stop();
    this.gridFx.playing(false);
    this.o.onStep?.(null);
    this.o.onChange?.();
  }
  toggle() { if (this.playing) this.stop(); else this.play(); }
  changed(fromTop) {
    const pos = this.playing ? this.player.position : null;
    this.rerender();
    if (pos != null) this.start(fromTop ? 0 : pos % (this.render.loop || 1));
    this.o.onChange?.();
  }

  // ---- scenes and patterns (as TracksDECK)
  selectScene(i, { chain = false } = {}) {
    if (!this.loaded) return;
    if (chain) this.sceneChain = { start: Math.min(this.scene, i), end: Math.max(this.scene, i) };
    else { this.scene = i; this.sceneChain = { start: i, end: i }; }
    this.scene = this.sceneChain.start;
    this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.custom = false;
    this.recalled = null;
    if (this.muteRecall && !this.playing) this.recallMutes(this.scene);
    this.changed(true);
  }
  selectPattern(track, p, { extend = false } = {}) {
    if (!this.loaded) return;
    const c = this.sel[track];
    this.sel[track] = extend ? { start: Math.min(c.start, p), end: Math.max(c.start, p) } : { start: p, end: p };
    this.custom = true;
    this.changed(true);
  }
  sceneStored(i) { return !!this.song?.scenes[i]?.used; }
  sceneMatches() {
    if (!this.loaded) return false;
    if (this.custom && this.sceneChain.end > this.sceneChain.start) return false;
    const sc = this.song.scenes[this.scene];
    return this.sel.every((c, t) => c.start === sc.chains[t].start && c.end === sc.chains[t].end);
  }
  storeScene(i) {
    if (!this.loaded) return;
    const sc = this.proj.scenes[i];
    sc.trackChains = this.sel.map((c, t) => ({ ...sc.trackChains[t], start: c.start, end: c.end }));
    sc.flags = 1;
    sc.mask = this.mutes.reduce((m, on, t) => m | (on ? 1 << t : 0), 0);
    this.sceneEdited(i);
  }
  clearScene(i) {
    if (!this.loaded) return;
    const sc = this.proj.scenes[i];
    sc.trackChains = sc.trackChains.map((c) => ({ ...c, start: 0, end: 0 }));
    sc.flags = 0;
    sc.mask = 0;
    this.sceneEdited(i);
  }
  copyScene(from, to) {
    if (!this.loaded || from === to) return;
    const scs = this.proj.scenes, a = scs[from], b = scs[to];
    b.trackChains = a.trackChains.map((c) => ({ ...c }));
    b.flags = a.flags;
    b.mask = a.mask;
    this.sceneEdited(to);
  }
  sceneEdited(i) {
    const pick = !this.custom && i === this.scene;
    this.commit();
    this.entry.edited = true;
    this.song = this.songOf();
    if (pick) this.sel = this.song.scenes[i].chains.map((x) => ({ ...x }));
    if (this.recalled === i) this.recalled = null;
    this.changed(false);
  }

  // ---- step editing
  get edited() { return !!this.entry?.edited; }
  raw(t, p) { return this.proj.patterns[t][p]; }
  edit() {
    this.commit();
    this.entry.edited = true;
    this.song = this.songOf();
    this.changed(false);
  }
  stepHas(t, p, k) { return !!this.raw(t, p).steps[k].mask; }
  // The step's note as MIDI (60 = the sample's own pitch), or null for an empty step.
  stepNote(t, p, k) { const s = this.raw(t, p).steps[k]; return s.mask ? s.note - 12 : null; }
  // TracksDECK's shape for the step views: [{ j: 0, note, vel, gate, delay }] or [].
  stepNotes(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (!s.mask) return [];
    return [{ j: 0, note: s.note - 12, vel: s.velocity, gate: s.gate, tie: false, delay: 0 }];
  }
  // The sample a step plays (its own after a sample flip, or the track's), or null.
  stepSample(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (!s.mask) return null;
    return s.sample === NO_SAMPLE ? this.proj.defaultSamples[t] : s.sample;
  }
  defaultSample(t) { return this.proj.defaultSamples[t]; }
  fill(s, { note = PITCH - 12, vel = 96, sample = null } = {}) {
    Object.assign(s, { note: clamp(note + 12, 0, 127), gate: FULL_GATE, mask: 1, velocity: clamp(vel, 1, 127), probability: 7, sample: sample == null ? NO_SAMPLE : sample });
  }
  // Sample view: a tap adds a hit at the sample's own pitch (or `note`), or removes the hit.
  toggleHit(t, p, k, sample, vel, note = 60) {
    const s = this.raw(t, p).steps[k];
    if (s.mask) s.mask = 0;
    else this.fill(s, { note, vel, sample: sample == null || sample === this.defaultSample(t) ? null : sample });
    this.edit();
    return !!s.mask;
  }
  // Note view: a tap adds a hit with this note, or removes the step's hit.
  toggleNote(t, p, k, note, vel) {
    const s = this.raw(t, p).steps[k];
    if (s.mask) { s.mask = 0; this.edit(); return false; }
    this.fill(s, { note, vel });
    this.edit();
    return true;
  }
  // Give a step this note (holding a step and pressing a key): an empty step gets a hit.
  setStepNote(t, p, k, note, vel) {
    const s = this.raw(t, p).steps[k];
    if (!s.mask) this.fill(s, { note, vel });
    else s.note = clamp(note + 12, 0, 127);
    this.edit();
  }
  // Sample flip: the step plays this sample; a step that already plays it loses its hit.
  flipStep(t, p, k, slot, vel, { keep = false } = {}) {
    const s = this.raw(t, p).steps[k];
    const choice = slot === this.defaultSample(t) ? NO_SAMPLE : slot;
    if (s.mask && s.sample === choice) { if (keep) return true; s.mask = 0; }
    else if (s.mask) s.sample = choice;
    else this.fill(s, { vel, sample: choice === NO_SAMPLE ? null : choice });
    this.needSample(slot);
    this.edit();
    return !!s.mask;
  }
  // A recording put on a track (0.15): pattern p becomes one hit on its first step, at velocity 127 on plain
  // knobs, so it sounds as recorded. `like`: the track it was recorded from, whose level, pan, sends and side
  // chain a track with nothing else on it takes over. One undo step.
  takePlan(t) {
    const r = this.rows()[t], others = [];
    for (let p = 0; p < 8; p++) if (this.patternHasNotes(t, p)) others.push(p);
    return { used: others, plain: !r[ROW.mode] && !r[ROW.reverse] && !r[ROW.choke] && !r[ROW.slice] && MACRO_DEFAULTS.every((v, k) => r[ROW.macros + k] === v) };
  }
  putTake(t, p, { slot, steps, rate, like = null }) {
    const proj = this.proj, r = this.rows()[t], pat = this.raw(t, p), alone = this.takePlan(t).used.every((x) => x === p);
    this.mark();
    for (const k of ['mode', 'reverse', 'choke', 'slice']) r[ROW[k]] = 0;
    MACRO_DEFAULTS.forEach((v, k) => { r[ROW.macros + k] = v; });
    if (alone) {
      proj.defaultSamples[t] = slot;
      r[ROW.sample] = slot;
      if (like != null && like !== t) {
        const from = this.rows()[like];
        for (const k of ['level', 'pan', 'reverb', 'delay']) r[ROW[k]] = from[ROW[k]];
        if (from[ROW.sc] !== t) {         // not ducked by itself
          for (let i = 0; i < 5; i++) r[ROW.sc + i] = from[ROW.sc + i];
          proj.mix.scPresets[t] = proj.mix.scPresets[like];
        }
      }
    }
    for (const s of pat.steps) Object.assign(s, { mask: 0, probability: 7, sample: NO_SAMPLE, gate: FULL_GATE });
    this.fill(pat.steps[0], { vel: 127, sample: slot === proj.defaultSamples[t] ? null : slot });
    Object.assign(pat.settings, { playbackStart: 0, playbackEnd: steps - 1, syncRate: rate, direction: 0 });
    // A knob recorded in another pattern holds its last value into this one: start from the plain one.
    const base = (key) => { const k = MACRO_KEYS.indexOf(key); return k >= 0 ? MACRO_DEFAULTS[k] : { level: r[ROW.level], pan: r[ROW.pan], reverb_send: r[ROW.reverb], delay_send: r[ROW.delay] }[key]; };
    pat.paramLocks = {};
    if (!alone) proj.patterns[t].forEach((x, i) => { if (i !== p) for (const [key, l] of Object.entries(x.paramLocks ?? {})) if (l && Object.keys(l).length && base(key) != null) pat.paramLocks[key] = { 0: base(key) }; });
    this.applyMix();
    this.needSample(slot);
    this.edit();
  }
  // The scenes that play pattern p of track t.
  scenesWith(t, p) { return this.song.scenes.filter((s, i) => i < 16 && s.used && s.chains[t].start <= p && p <= s.chains[t].end).map((s) => s.index); }
  // The track's sample (Sample view: a tap on a sample pad). Kept in both places it is stored.
  setDrumSample(t, slot) {
    const p = this.proj;
    if (p.defaultSamples[t] === slot) return;
    p.defaultSamples[t] = slot;
    p.mix.rows[t][ROW.sample] = slot;
    this.needSample(slot);
    this.edit();
  }
  stepMicro(t, p, k) {
    const m = this.raw(t, p).steps[k].mask;
    return Array.from({ length: 6 }, (_, i) => ((m >> i) & 1) === 1);
  }
  toggleMicro(t, p, k, m, sample, vel) {
    const s = this.raw(t, p).steps[k];
    if (!s.mask) { this.fill(s, { vel, sample: sample == null || sample === this.defaultSample(t) ? null : sample }); s.mask = 0; }
    s.mask ^= 1 << m;
    this.edit();
    return this.stepMicro(t, p, k);
  }
  clearStep(t, p, k) {
    Object.assign(this.raw(t, p).steps[k], { mask: 0, probability: 7, sample: NO_SAMPLE, gate: FULL_GATE });
    this.edit();
  }
  copyStep(t, p, from, to) {
    if (from === to) return;
    const steps = this.raw(t, p).steps;
    steps[to] = { ...steps[from] };
    // The step's recorded automation goes with it.
    const locks = this.raw(t, p).paramLocks;
    for (const l of Object.values(locks ?? {})) {
      for (const pos of Object.keys(l)) if (+pos >= to - 1e-6 && +pos < to + 1 - 1e-6) delete l[pos];
      for (const [pos, v] of Object.entries(l)) if (+pos >= from - 1e-6 && +pos < from + 1 - 1e-6) l[Math.round((+pos - from + to) * 1000) / 1000] = v;
    }
    this.edit();
  }
  setVelocity(t, p, k, v) { const s = this.raw(t, p).steps[k]; if (!s.mask) return; s.velocity = clamp(v, 1, 127); this.edit(); }
  setGate(t, p, k, g) { const s = this.raw(t, p).steps[k]; if (!s.mask) return; s.gate = clamp(g, 1, 96); this.edit(); }
  setProbability(t, p, k, v) { const s = this.raw(t, p).steps[k]; if (!s.mask) return; s.probability = clamp(v, 0, 7); this.edit(); }
  setEnd(t, p, k) { const st = this.raw(t, p).settings; st.playbackEnd = k; if (st.playbackStart > k) st.playbackStart = k; this.edit(); }
  setStart(t, p, k) { const st = this.raw(t, p).settings; st.playbackStart = k; if (st.playbackEnd < k) st.playbackEnd = k; this.edit(); }
  setRate(t, p, r) { this.raw(t, p).settings.syncRate = r; this.edit(); }
  setDirection(t, p, d) { this.raw(t, p).settings.direction = d; this.edit(); }
  extendPattern(t, p) { this.raw(t, p).settings.playbackEnd = 31; this.edit(); }
  shortenPattern(t, p) {
    const st = this.raw(t, p).settings;
    st.playbackEnd = Math.min(st.playbackEnd, 15);
    st.playbackStart = Math.min(st.playbackStart, 15);
    this.edit();
  }
  doublePattern(t, p) {
    const pat = this.raw(t, p);
    for (let k = 0; k < 16; k++) pat.steps[16 + k] = { ...pat.steps[k] };
    for (const l of Object.values(pat.paramLocks ?? {})) {
      for (const pos of Object.keys(l)) if (+pos >= 16 - 1e-6) delete l[pos];
      for (const [pos, v] of Object.entries(l)) if (+pos < 16) l[Math.round((+pos + 16) * 1000) / 1000] = v;
    }
    pat.settings.playbackEnd = 31;
    pat.settings.playbackStart = Math.min(pat.settings.playbackStart, 15);
    this.edit();
  }
  patternHasNotes(track, p) { return !!this.song?.tracks[track].patterns[p]?.steps.some((s) => s.hits.length); }

  // ---- automation lanes: tune ... resonance, reverb_send, delay_send, level, pan
  lanePositions() { return 6; }
  laneLocks(t, p, key) {
    const locks = this.raw(t, p).paramLocks?.[key];
    return locks ? Object.entries(locks).map(([pos, v]) => [Number(pos), v]).sort((a, b) => a[0] - b[0]) : [];
  }
  laneHasData(t, p, key) { const l = this.raw(t, p).paramLocks?.[key]; return !!l && Object.keys(l).length > 0; }
  setLaneValue(t, p, key, k, sixth, v) {
    const pat = this.raw(t, p);
    const locks = ((pat.paramLocks ??= {})[key] ??= {});
    const from = sixth == null ? k : k + sixth / 6, to = sixth == null ? k + 1 : k + (sixth + 1) / 6;
    for (const pos of Object.keys(locks)) if (+pos >= from - 1e-6 && +pos < to - 1e-6) delete locks[pos];
    locks[Math.round(from * 1000) / 1000] = clamp(v, 0, 127);
    this.entry.edited = true;
  }
  clearLaneStep(t, p, key, k) {
    const locks = this.raw(t, p).paramLocks?.[key];
    if (!locks) return false;
    let any = false;
    for (const pos of Object.keys(locks)) if (+pos >= k - 1e-6 && +pos < k + 1 - 1e-6) { delete locks[pos]; any = true; }
    if (!Object.keys(locks).length) delete this.raw(t, p).paramLocks[key];
    if (any) this.edit();
    return any;
  }
  commitLanes() { this.edit(); }
  // Clear held and a knob turned: that knob's recorded movements go from the pattern (p. 43).
  clearMixAutomation(t, key, p) {
    const pat = this.raw(t, p);
    const locks = pat.paramLocks?.[key];
    if (!locks || !Object.keys(locks).length) return false;
    delete pat.paramLocks[key];
    this.edit();
    return true;
  }

  // ---- the track's sound: macros (Sample and Note views), Sample Mode view
  macro(t, k) { return this.loaded ? this.rows()[t][ROW.macros + k] : null; }
  setMacro(t, k, v) {
    if (!this.loaded) return;
    v = clamp(v, 0, 127);
    const r = this.rows()[t];
    if (r[ROW.macros + k] === v) return;
    r[ROW.macros + k] = v;
    this.mixEdited();
  }
  trackSetting(t, key) { return this.loaded ? this.rows()[t][ROW[key]] : null; }
  setTrackSetting(t, key, v) {
    if (!this.loaded || this.rows()[t][ROW[key]] === v) return;
    this.rows()[t][ROW[key]] = v;
    this.mixEdited();
  }

  // ---- mixer, FX and side chains (rows and the tail)
  get levels() { return this.loaded ? this.rows().map((r) => r[ROW.level]) : null; }
  get pans() { return this.loaded ? this.rows().map((r) => r[ROW.pan]) : null; }
  setLevel(t, v) { this.setRow(t, ROW.level, v); }
  setPan(t, v) { this.setRow(t, ROW.pan, v); }
  send(t, kind) { return this.loaded ? this.rows()[t][kind === 'reverb' ? ROW.reverb : ROW.delay] : 0; }
  setSend(t, kind, v) { this.setRow(t, kind === 'reverb' ? ROW.reverb : ROW.delay, v); }
  setRow(t, at, v) {
    if (!this.loaded) return;
    v = clamp(v, 0, 127);
    if (this.rows()[t][at] === v) return;
    this.rows()[t][at] = v;
    this.mixEdited();
  }
  get reverbPreset() { return this.proj?.mix.reverbPreset ?? 0; }
  get delayPreset() { return this.proj?.mix.delayPreset ?? 0; }
  get fxOn() { return !this.proj?.mix.fxOff; }
  setReverbPreset(n) { if (!this.loaded) return; const m = this.proj.mix; m.reverbPreset = n; m.reverbValues = REVERB_PRESETS[n].slice(); this.mixEdited(); }
  setDelayPreset(n) { if (!this.loaded) return; const m = this.proj.mix; m.delayPreset = n; m.delayValues = DELAY_PRESETS[n].slice(); this.mixEdited(); }
  setFxOn(on) { if (!this.loaded || this.fxOn === on) return; this.proj.mix.fxOff = !on; this.mixEdited(); }
  // Track t's side chain: { preset 0 (off) - 7, source 0-7 (the track whose hits duck it), ... }.
  sidechain(t) {
    if (!this.loaded) return { preset: 0, source: 0 };
    const r = this.rows()[t];
    return { preset: this.proj.mix.scPresets[t], source: r[ROW.sc], attack: r[ROW.sc + 1], hold: r[ROW.sc + 2], decay: r[ROW.sc + 3], depth: r[ROW.sc + 4] };
  }
  setSidechainPreset(t, preset) {
    if (!this.loaded) return;
    this.proj.mix.scPresets[t] = preset;
    const r = this.rows()[t];
    // An off track stores 0,0,0,0 (Ian_SC_test save); the source is kept.
    const vals = preset ? SIDECHAIN_PRESETS[preset] : [0, 0, 0, 0];
    vals.forEach((v, i) => { r[ROW.sc + 1 + i] = v; });
    this.mixEdited();
  }
  setSidechainSource(t, source) { this.setRow(t, ROW.sc, source); }
  mixEdited() { this.commit(); this.entry.edited = true; this.applyMix(); this.o.onChange?.(); }

  // ---- undo and redo (0.6): a copy of the project after each committed edit. An edit pushes the
  // copy made after the one before it, so edits that change the project before they commit (lane
  // drags, a recording pass) undo in one go. Edits made in one gesture (a press and its drag, a run
  // of wheel turns, a knob turn) are one undo step: the page calls mark() on each new gesture.
  // Tempo, swing, mutes and Mute Recall are not undone.
  resetHistory() { this.hist = { undo: [], redo: [], last: this.proj ? structuredClone(this.proj) : null, gesture: 0, pushed: -1 }; }
  mark() { if (!this.hist) this.resetHistory(); this.hist.gesture++; }
  commit(key) {
    const h = this.hist;
    if (!h || !h.last) { this.resetHistory(); return; }
    const g = key ?? h.gesture;
    if (g !== h.pushed) { h.undo.push(h.last); if (h.undo.length > 100) h.undo.shift(); h.redo.length = 0; h.pushed = g; }
    h.last = structuredClone(this.proj);
  }
  get canUndo() { return !!this.hist?.undo.length; }
  get canRedo() { return !!this.hist?.redo.length; }
  undo() { return this.travel('undo', 'redo'); }
  redo() { return this.travel('redo', 'undo'); }
  travel(from, to) {
    const h = this.hist;
    if (!this.loaded || !h?.[from].length) return false;
    h[to].push(h.last ?? structuredClone(this.proj));
    const snap = h[from].pop();
    this.entry.project = snap;
    h.last = structuredClone(snap);
    h.pushed = -1;
    h.gesture++;
    this.entry.edited = true;
    this.song = this.songOf();
    if (!this.custom) this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.applyMix();
    this.changed(false);
    return true;
  }
  applyMix() {
    if (!this.proj) return;
    this.player.setProject(rhythmMix(this.proj, this.tempo));
    if (this.player.mixer) {
      this.player.mixer.setDelay(this.player.mix.delay, this.tempo);
      this.applyFilter();
    }
  }
  setMute(t, on) { this.mutes[t] = on; this.player.setMute(t, on); this.o.onChange?.(); }
  liveMix(t, key) {
    if (!this.playing) return null;
    const held = this.recLatched(t, key);
    if (held != null) return held;
    const l = this.render?.lanes?.get(`${t}:${key}`);
    if (!l) return null;
    const pos = this.player.position;
    let lo = 0, hi = l.t.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (l.t[m] <= pos) lo = m + 1; else hi = m; }
    return lo ? l.v[lo - 1] : null;
  }

  // ---- scene mutes (as TracksDECK; Rhythm 2.0 addendum p. 8)
  sceneMask(i) { return this.song?.scenes[i]?.mask ?? 0; }
  recallMutes(i) {
    const mask = this.sceneMask(i);
    for (let t = 0; t < 8; t++) this.mutes[t] = ((mask >> t) & 1) === 1;
    this.player.setMutesAt(this.mutes, 0);
    this.recalled = i;
  }
  sceneMutesAt(e, at, resume) {
    if (e.scene === this.recalled) return;
    const next = this.mutes.map((_, t) => ((e.sceneMutes >> t) & 1) === 1);
    const same = next.every((m, t) => m === this.mutes[t]);
    this.recalled = e.scene;
    next.forEach((m, t) => { this.mutes[t] = m; });
    this.player.setMutesAt(this.mutes, at);
    if (same) return;
    const wait = Math.max(0, (at - (this.player.ctx?.currentTime ?? 0)) * 1000);
    setTimeout(() => this.o.onChange?.(), resume ? 0 : wait);
  }
  setMuteRecall(on) {
    if (!this.loaded || this.muteRecall === on) return;
    this.muteRecall = on;
    this.entry.edited = true;
    if (on && !this.custom) {
      const pos = this.playing ? this.player.position % (this.render?.loop || 1) : null;
      const sc = pos != null ? this.render?.rendered.sceneStarts.find((s) => this.sec(s.tick) <= pos && pos < this.sec(s.tick + s.length)) : null;
      this.recallMutes(sc?.scene ?? this.scene);
    }
    this.changed(false);
  }
  sec(tick) { return (tick / PPQ) * (60 / this.tempo); }

  // ---- tempo and swing
  setTempo(bpm) { this.tempo = clamp(bpm, 40, 240); this.entry.edited = true; this.applyMix(); this.gridFx.apply(); this.changed(false); }
  setSwing(v) { this.swing = clamp(v, 20, 80); this.entry.edited = true; this.changed(false); }

  // ---- saving into the pack (the browser's copy; Download pack writes it out)
  save(slot = this.entry.slot) {
    const pack = this.pack, src = this.entry, proj = src.project;
    proj.tempo = this.tempo;
    proj.swing = this.swing;
    proj.muteRecall = this.muteRecall ? 1 : 0;
    proj.sceneChain = { ...proj.sceneChain, start: this.sceneChain.start, end: this.sceneChain.end };
    proj.patternChains = this.sel.map((c, t) => ({ ...proj.patternChains?.[t], start: c.start, end: c.end }));
    const name = src.name || proj.name || `Project ${slot + 1}`;
    proj.name = name;
    const base = (src.url && !src.fresh && pack.files.get(src.url)) || new Uint8Array(this.o.template());
    const out = writeRhythm(proj, base);
    pack.index.projects ??= [];
    for (let i = pack.index.projects.length; i < 64; i++) pack.index.projects.push({ name: '', url: `projects/project_${i}.ncs` });
    const url = pack.index.projects[slot]?.url || `projects/project_${slot}.ncs`;
    pack.index.projects[slot] = { ...pack.index.projects[slot], name, url };
    pack.files.set(url, out);
    (pack.savedProjects ??= new Set()).add(slot);
    const list = packProjects(pack);
    const fresh = { slot, name, url, empty: false, project: readProject(PRODUCT, out.slice().buffer), error: null, edited: false };
    if (slot !== src.slot) this.revertEntry(src);
    list[slot] = fresh;
    this.entry = fresh;
    this.song = this.songOf();
    this.o.onChange?.();
    return fresh;
  }
  revertEntry(entry) {
    const data = entry.url ? this.pack.files.get(entry.url) : null;
    if (!data) { entry.project = null; entry.empty = true; entry.edited = false; entry.fresh = false; return; }
    entry.project = readProject(PRODUCT, readBuf(data));
    entry.empty = entry.project.empty || isEmpty(PRODUCT, entry.project);
    entry.edited = false;
  }
  revert() {
    if (!this.edited) return;
    if (this.entry.fresh) { this.entry.project = readProject(PRODUCT, this.o.template().slice(0)); this.entry.project.name = ''; this.entry.edited = false; }
    else this.revertEntry(this.entry);
    this.muteRecall = this.proj.muteRecall !== 0;
    this.tempo = this.proj.tempo || 120;
    this.swing = this.proj.swing || 50;
    this.song = this.songOf();
    this.resetHistory();
    this.applyMix();
    this.changed(false);
  }

  // ---- the play head
  placeAt(pos) {
    if (!this.render?.loop) return null;
    const { rendered, song, loop } = this.render;
    const tick = ((pos % loop) / (60 / this.tempo)) * PPQ;
    const sc = rendered.sceneStarts.find((s) => tick >= s.tick && tick < s.tick + s.length) ?? rendered.sceneStarts[0];
    if (!sc) return null;
    const t0 = tick - sc.tick;
    const tracks = this.song.tracks.map((tr) => {
      const c = song.scenes[sc.scene].chains[tr.index];
      let total = 0;
      for (let p = c.start; p <= c.end; p++) total += stepOrder(tr.patterns[p]).length * stepTicks(tr.patterns[p].rate);
      if (!total) return null;
      let t = t0 % total;
      for (let p = c.start; p <= c.end; p++) {
        const pat = tr.patterns[p];
        const ord = stepOrder(pat);
        const st = stepTicks(pat.rate);
        const len = ord.length * st;
        if (t < len) { const oi = Math.floor(t / st); return { pattern: p, step: ord[oi], oi, ord, frac: (t - oi * st) / st, stepSec: (st / PPQ) * (60 / this.tempo) }; }
        t -= len;
      }
      return null;
    });
    return { scene: sc.scene, tracks, tick };
  }
  tickAt(pos) {
    const at = this.placeAt(pos);
    if (!at) return;
    if (this.rec.latches.size) this.recWriteLatches(at);
    const tracks = at.tracks.map((x) => (x ? { pattern: x.pattern, step: x.step } : null));
    this.o.onStep?.({ scene: at.scene < 16 ? at.scene : null, tracks, beat: Math.floor(at.tick / PPQ) });
  }

  // ---- Record mode (User Guide pp. 30, 37, 43): hits and notes played by hand go into the
  // pattern each track plays, on the nearest step (Rec Quantise) or micro step; turned knobs
  // write their value until Record ends.
  setRecording(on) { this.rec.on = !!on; if (on) this.rec.pass = (this.rec.pass ?? 0) + 1; else this.recEnd(); }
  get recording() { return this.rec.on; }
  recPlace(t) {
    if (!this.playing) return null;
    const x = this.placeAt(this.player.position)?.tracks[t];
    if (!x) return null;
    let oi = x.oi, m = 0;
    if (this.rec.quantise) { if (x.frac >= 0.5) oi++; } else { m = Math.round(x.frac * 6); if (m === 6) { m = 0; oi++; } }
    return { p: x.pattern, k: x.ord[oi % x.ord.length], m, stepSec: x.stepSec };
  }
  // A hit played by hand on track t: `slot` (a sample pad: a sample flip when it isn't the
  // track's own) or `note` (Note view's keyboard). Returns a handle for recNoteOff, or null.
  recHit(t, { slot = null, note = 60, vel = 96 } = {}) {
    if (!this.rec.on) return null;
    const at = this.recPlace(t);
    if (!at) return null;
    const s = this.raw(t, at.p).steps[at.k];
    const choice = slot == null || slot === this.defaultSample(t) ? null : slot;
    this.fill(s, { note, vel, sample: choice });
    s.mask = 1 << at.m;
    if (slot != null) this.needSample(slot);
    const pos = this.player.position;
    this.recRefresh((e) => e.track === t && e.part && e.t > pos - 0.05 && e.t < pos + at.stepSec);
    return { t, ...at, pos };
  }
  // Key let go (Note view): the gate is how long it was held.
  recNoteOff(h) {
    if (!h) return;
    const held = this.playing ? Math.max(0, this.player.position - h.pos) : h.stepSec;
    const s = this.raw(h.t, h.p).steps[h.k];
    if (!s.mask) return;
    s.gate = clamp((held / h.stepSec) * 6, 1, 96);
    this.recRefresh();
  }
  recKnob(t, key, v) {
    if (!this.rec.on || !this.playing) return false;
    const id = `${t}:${key}`;
    const l = this.rec.latches.get(id) ?? { t, key, last: null };
    l.v = clamp(v, 0, 127);
    this.rec.latches.set(id, l);
    (this.player.holdKeys ??= new Set()).add(id);
    this.player.automate({ track: t, autoKey: key, value: l.v, live: true }, this.player.ctx.currentTime);
    const at = this.placeAt(this.player.position);
    if (at) this.recWriteLatches(at);
    return true;
  }
  recLatched(t, key) { return this.rec.latches.get(`${t}:${key}`)?.v ?? null; }
  recWriteLatches(at) {
    let wrote = false;
    for (const l of this.rec.latches.values()) {
      const x = at.tracks[l.t];
      if (!x) continue;
      const six = Math.min(5, Math.floor(x.frac * 6));
      const n = x.ord.length * 6, cur = x.oi * 6 + six;
      let from = cur;
      if (l.last && l.last.p === x.pattern && l.last.n === n) {
        if (cur === l.last.i) continue;
        from = l.last.i + 1;
        if (cur < l.last.i) from -= n;
      }
      for (let i = from; i <= cur; i++) { const j = ((i % n) + n) % n; this.setLaneValue(l.t, x.pattern, l.key, x.ord[Math.floor(j / 6)], j % 6, l.v); wrote = true; }
      l.last = { p: x.pattern, i: cur, n };
    }
    if (wrote && performance.now() - (this.rec.refreshed ?? 0) > 300) this.recRefresh();
  }
  recEnd() {
    const had = this.rec.latches.size;
    this.rec.latches.clear();
    this.player.holdKeys?.clear();
    this.player.live = Array.from({ length: 8 }, () => ({}));
    if (had) this.recRefresh();
  }
  recRefresh(drop = null) {
    this.rec.refreshed = performance.now();
    this.commit(`rec${this.rec.pass ?? ''}`);
    this.entry.edited = true;
    this.song = this.songOf();
    this.rerender();
    this.player.swapEvents(this.render.events, drop);
    this.o.onChange?.();
  }
}
export { MACRO_KEYS };
