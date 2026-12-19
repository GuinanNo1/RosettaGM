// TracksDECK's Offline player: plays a project from the pack open in the browser, through the
// browser synth (Synth 1 / 2 on the pack's patches, so edits are heard in context), the pack's
// drum samples and the project mixer measured on the hardware (js/pw/mixer.js, set 7).
//
// The song model and rendering are Circuit2MIDI's (js/song.js): scenes, pattern chains, step
// timing, micro-steps, gates, ties, swing. On top of that this keeps the live state the
// Circuit Tracks has while playing: the selected scene and scene chain, each track's pattern
// chain (as chosen in Patterns view), mutes, levels, tempo and swing.
import { readProject, isEmpty } from '../pack.js?v=20261122b';
import { songOf, renderSong, STEP_TICKS, PPQ } from '../song.js?v=20261124b';
import { Player } from '../player.js?v=20261219mo';
import { serializeNCS } from '../vendor/ncs.js?v=20261203pos';
import { snapToScale, CHROMATIC } from '../scales.js';
import { macroPosAddr, P } from './params.js?v=20261114s';
import { projectMix, sidechainShape } from './mixlaws.js?v=20261203drum';
import { REVERB_PRESETS, TRACKS_DELAY_PRESETS, SIDECHAIN_PRESETS } from '../fx.js';

// Recorded automation keys that move Mixer and FX views' knobs and faders.
const MIX_KEYS = new Set(['level', 'pan', 'reverb_send', 'delay_send']);
// Each track's reverb / delay send byte in the tail (S1, S2, M1, M2, Drum 1-4).
const SEND_AT = [0, 1, 6, 7, 2, 3, 4, 5];
const MACRO_POS = Array.from({ length: 8 }, (_, k) => macroPosAddr(k));   // knob positions in a patch

const NCS_PATCH_SLOT = [0xcd64, 0xcd6c];   // Synth 1 / Synth 2: the pack slot the project plays
const NCS_DEFAULT_DRUMS = 0x1a278;          // 4 bytes: each drum track's sample (its active sample)
const STORED_NOTE_OFFSET = 12;             // stored synth note = MIDI note + 12 - scale root
const MAX_NOTES = 6;                       // notes per synth / MIDI step
export const FULL_GATE = 6;                // a gate of one step, in sixths of a step
const LOOP_SECONDS = 600;   // the arrangement is repeated to fill this, so loops are seamless
const MAX_REPEATS = 64;
const stepTicks = (rate) => STEP_TICKS[rate] ?? 360;

function stepOrder(pat) {
  const fwd = [];
  for (let i = pat.start; i <= pat.end; i++) fwd.push(i);
  if (pat.dir === 1) return fwd.reverse();
  if (pat.dir === 2 && fwd.length > 2) return [...fwd, ...fwd.slice(1, -1).reverse()];
  return fwd;
}

// pack: TracksDECK's pack (js/pw/packio.js openPack). Returns the 64 project slots:
// { slot, name, empty, project (parsed, or null), error }.
export function packProjects(pack) {
  if (pack.projectList) return pack.projectList;
  const out = [];
  for (const [i, p] of (pack.index.projects ?? []).entries()) {
    const entry = { slot: i, name: p?.name ?? '', url: p?.url, empty: true, project: null, error: null };
    const data = p?.url ? pack.files.get(p.url) : null;
    if (data) {
      try {
        entry.project = readProject('circuit-tracks', data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
        entry.empty = isEmpty('circuit-tracks', entry.project);
        if (!entry.name) entry.name = entry.project.name ?? '';
      } catch (e) { entry.error = e.message; }
    }
    out.push(entry);
  }
  while (out.length < 64) out.push({ slot: out.length, name: '', empty: true, project: null, error: null });
  pack.projectList = out;
  return out;
}

// The pack as js/song.js expects it (names and presence of patches and samples).
function songPack(pack, patchName) {
  const samples = (pack.index.samples ?? []).map((s) => ({ name: s?.name ?? '', url: s?.url, present: !!(s?.url && pack.files.has(s.url)) }));
  const patches = pack.patches.map((b, i) => ({ name: patchName(i) }));
  return { product: 'circuit-tracks', samples, patches };
}

export class ProjectPlayer {
  // opts: { patchBytes(slot) -> the pack's 340-byte patch array (the live one, so edits are heard),
  //   patchName(slot), original(slot) -> the pack's patch as opened, onChange(), onStep(pos) }
  constructor(opts) {
    this.o = opts;
    this.player = new Player();
    this.pack = null;
    this.entry = null;       // the project slot entry
    this.song = null;
    this.mutes = new Array(8).fill(false);
    this.muteRecall = true;  // Mixer view pad 9 (firmware 1.2): scenes recall their saved mutes
    this.recalled = null;    // the scene whose saved mutes were last recalled
    this.rec = { on: false, quantise: true, latches: new Map() };   // Record mode
    this.levels = null;      // per track 0-127, as saved in the project (Mixer view)
    this.pans = null;        // per track 0-127, 64 = centre
    this.render = null;      // { order, rendered, scenes (song with the live scene), loop, events }
    this.masterFilter = 64;  // the panel's Master Filter knob (64 = off), as CC 74 on channel 16
    this.player.onPosition = (pos) => this.tickAt(pos);
    this.player.onSceneMutes = (e, at, resume) => this.sceneMutesAt(e, at, resume);
    this.player.onEnd = () => { if (this.wantPlay) this.start(0); else this.o.onChange?.(); };
  }

  get loaded() { return !!this.song; }
  get playing() { return this.player.playing; }

  // Load project `slot` of `pack`. Synth 1 / 2 play the pack's patches in the project's slots.
  async load(pack, slot) {
    const list = packProjects(pack);
    const entry = list[slot];
    if (!entry?.project || entry.project.empty) return false;
    const was = this.playing;
    this.stop();
    this.pack = pack;
    this.entry = entry;
    const proj = entry.project;
    this.song = songOf(songPack(pack, this.o.patchName), entry);
    this.tempo = proj.tempo ?? 120;
    this.swing = proj.swing ?? 50;
    // Which pack slot each synth plays; a project whose own copy has drifted from the pack keeps
    // its copy until another patch is chosen for that synth.
    this.patchSlots = proj.patchSlots.slice(0, 2);
    // The macro knob positions belong to the project (the Circuit Tracks saves them in its copy of
    // each patch, and loses them when another patch is chosen): a copy that differs from the pack
    // only in its knob positions plays the pack's patch (so edits are heard) at the project's
    // knob positions.
    this.macros = [[], []];
    this.ownCopy = [0, 1].map((i) => this.readCopy(proj, i));
    this.scene = 0;
    const c = this.song.sceneChain;
    this.sceneChain = { start: c.start, end: c.end };
    this.scene = c.start;
    this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.custom = false;     // patterns changed since the scene was chosen
    // The pattern chains the project was saved playing (0x2C4). The hardware saves the scene
    // playing at the time (often one partway through the chain: 6 of 21 projects in Ian's packs),
    // so a match with any scene leaves the scene chain to play from its start; pattern chains
    // that match no scene were chosen by hand (Patterns view), and play as chosen.
    const clip = (c) => ({ start: Math.min(c.start, c.end, 7), end: Math.min(Math.max(c.start, c.end), 7) });   // as js/song.js reads scenes
    const cur = (proj.patternChains ?? []).map(clip);
    const same = (a) => a.every((c, t) => c.start === cur[t].start && c.end === cur[t].end);
    if (cur.length === 8 && !proj.scenes.some((s) => same(s.trackChains.map(clip)))) {
      this.sel = cur.map((c, t) => ({ ...this.sel[t], start: c.start, end: c.end }));
      this.custom = true;
    }
    this.mutes.fill(false);
    this.player.mutes.fill(false);
    this.player.solo = -1;
    this.muteRecall = proj.muteRecall !== 0;
    this.recalled = null;
    this.rec.latches.clear();
    this.player.holdKeys?.clear();
    this.player.setProject(proj, { patches: [0, 1].map((i) => this.ownCopy[i] ?? this.o.patchBytes(this.patchSlots[i])) });
    this.applyMacros();
    this.masterFilter = this.player.mix?.filter?.cutoff ?? 64;
    this.readMix(proj);
    if (this.muteRecall) this.recallMutes(this.scene);
    this.rerender();
    this.linkSynths();
    this.resetHistory();
    await this.loadSamples();
    this.o.onChange?.();
    if (was) this.play();
    return true;
  }

  // Synth i's copy in a parsed project: sets this.macros[i] and returns the copy (its own array, so
  // the editor can edit it) when it really differs from the pack's patch, else null.
  readCopy(proj, i) {
    const copy = i === 0 ? proj.synth1Patch : proj.synth2Patch;
    const orig = this.o.original(this.patchSlots[i]);
    const ok = copy && copy.length >= 340;
    this.macros[i] = MACRO_POS.map((a) => (ok ? copy[a] : this.o.patchBytes(this.patchSlots[i])[a]));
    // The patch's Keyboard Octave only sets where the Tracks previews it (not how the song
    // plays), so a copy that differs in that too still counts as the pack's patch.
    const same = ok && orig && orig.every((v, k) => v === copy[k] || MACRO_POS.includes(k) || k === P.octave.a);
    return same ? null : new Uint8Array(copy);
  }
  // Synth i's copy as the project is saved (null when another patch has been chosen since).
  savedCopy(i) {
    const pr = this.entry?.project;
    if (!pr || pr.patchSlots[i] !== this.patchSlots[i]) return null;
    const c = i ? pr.synth2Patch : pr.synth1Patch;
    return c?.length >= 340 ? new Uint8Array(c) : null;
  }

  // Forget the project (another pack was opened).
  unload() {
    this.stop();
    this.song = null;
    this.entry = null;
    this.render = null;
    this.pack = null;
    this.o.onChange?.();
  }

  // The player's browser synths play the pack's own arrays, so edits made in the editor are heard.
  linkSynths() {
    this.player.ensure();
    if (!this.player.synths) return;
    for (let i = 0; i < 2; i++) {
      const syn = this.player.synths[i];
      if (!syn) continue;
      syn.setPatch(this.ownCopy[i] ?? this.o.patchBytes(this.patchSlots[i]));   // the copy itself, so edits to it are heard
      syn.bpm = this.tempo;
    }
    this.applyMacros();
  }
  // ---- macro knobs (the project's, see load)
  // Synth i's macro knob k as the project has it (null with no project).
  macro(i, k) { return this.loaded ? this.macros[i][k] : null; }
  // Turn synth i's macro knob k: a project edit (Save keeps it), heard straight away.
  setMacro(i, k, v) {
    if (!this.loaded || this.macros[i][k] === v) return;
    this.macros[i][k] = v;
    if (this.ownCopy[i]) this.ownCopy[i][MACRO_POS[k]] = v;
    this.entry.edited = true;
    this.applyMacros();
    this.o.onChange?.();
  }
  // The player's synths play their patches at the project's knob positions.
  applyMacros() {
    for (let i = 0; i < 2; i++) this.player.setMacroBase(i, this.macros[i]);
  }

  // A patch was edited: refresh the synth(s) playing that slot.
  patchChanged(slot) {
    for (let i = 0; i < 2; i++) if (!this.ownCopy?.[i] && this.patchSlots?.[i] === slot) this.player.synths?.[i]?.refresh();
  }

  // The editor changed synth i's own copy (project copy): a project edit, heard straight away.
  copyChanged(i) {
    if (!this.ownCopy?.[i]) return;
    this.macros[i] = MACRO_POS.map((a) => this.ownCopy[i][a]);
    this.entry.edited = true;
    this.player.synths?.[i]?.refresh();
    this.applyMacros();
  }

  // Choose the patch Synth i plays (as in the Circuit Tracks' Preset view). Not saved in the project.
  setPatchSlot(i, slot) {
    if (!this.loaded || this.patchSlots[i] === slot && !this.ownCopy[i]) return;
    if (this.ownCopy[i]) this.entry.edited = true;   // the project no longer plays its own copy: Save keeps that
    this.patchSlots[i] = slot;
    this.ownCopy[i] = null;
    // A new patch brings its own knob positions (the hardware loses the project's).
    this.macros[i] = MACRO_POS.map((a) => this.o.patchBytes(slot)[a]);
    this.player.synths?.[i]?.setPatch(this.o.patchBytes(slot));
    this.o.onChange?.();
  }

  async loadSamples() {
    const used = new Set();
    for (const tr of this.song.tracks) {
      if (tr.kind !== 'drum') continue;
      if (tr.defaultSample != null) used.add(tr.defaultSample);
      for (const pat of tr.patterns) for (const s of pat.steps) for (const h of s.hits) if (h.sample != null) used.add(h.sample);
    }
    const map = new Map();
    for (const slot of used) {
      const url = this.pack.index.samples?.[slot]?.url;
      const data = url ? this.pack.files.get(url) : null;
      if (data) map.set(`s${slot}`, data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    }
    try { await this.player.setDrumSamples(map); } catch { /* no audio yet: decoded on first play */ }
  }

  // ---- what plays
  // The song with the live pattern selection as an extra scene (index 16) when it has changed.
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
    // Every hit is rendered; scene mutes come from the mute gains, switched at each scene start
    // (sceneMutes events) when Mute Recall is on, so a track can still be unmuted by hand.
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
        const tr = this.song.tracks[h.track];
        const t = off + sec(h.tick);
        const d = sec(h.dur);
        if (tr.kind === 'drum') {
          if (h.sample != null) events.push({ t, d, track: h.track, note: 60, vel: h.vel, part: `s${h.sample}`, choke: true, auto: h.auto });
        } else events.push({ t, d, track: h.track, note: h.note, vel: h.vel, program: 80, env: tr.env });
      }
      for (const a of rendered.autos ?? []) events.push({ t: off + sec(a.tick), d: 0, track: a.track, autoKey: a.key, value: a.value });
    }
    events.sort((a, b) => a.t - b.t);
    // The recorded level, pan and send movements by track and key, so the macro knobs and the
    // faders can follow them while the song plays (liveMix).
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
    await this.start(from);
    this.o.onChange?.();
  }
  async start(from) {
    if (!this.render) this.rerender();
    const { events, loop, reps } = this.render;
    if (!loop) return;
    // Levels and filter first: playing applies the recorded automation over them.
    this.player.ensure();
    this.applyLevels();
    this.applyFilter();
    await this.player.play(events, { from, length: loop * reps });
    this.linkSynths();
    this.player.applyGains();
  }
  // Master Filter: below 64 low-pass, above 64 high-pass, 64 off; resonance from the project.
  setMasterFilter(v) { this.masterFilter = v; this.applyFilter(); }
  applyFilter() { this.player.mixer?.setFilter(this.masterFilter, this.player.mix?.filter?.resonance ?? 64); }
  stop() {
    this.wantPlay = false;
    this.recEnd();
    this.player.stop();
    this.o.onStep?.(null);
    this.o.onChange?.();
  }
  toggle() { if (this.playing) this.stop(); else this.play(); }

  // Something that changes the arrangement: restart it (from the top when `fromTop`, otherwise at
  // the same point in the loop).
  changed(fromTop) {
    const pos = this.playing ? this.player.position : null;
    this.rerender();
    if (pos != null) this.start(fromTop ? 0 : pos % (this.render.loop || 1));
    this.o.onChange?.();
  }

  // ---- scenes and patterns (Mixer and Patterns views)
  selectScene(i, { chain = false } = {}) {
    if (!this.loaded) return;
    if (chain) this.sceneChain = { start: Math.min(this.scene, i), end: Math.max(this.scene, i) };
    else { this.scene = i; this.sceneChain = { start: i, end: i }; }
    this.scene = this.sceneChain.start;
    this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.custom = false;
    // A chosen scene recalls its mutes (at once when stopped; from its start when playing).
    this.recalled = null;
    if (this.muteRecall && !this.playing) this.recallMutes(this.scene);
    this.changed(true);
  }
  // Press a pattern pad: that pattern alone; with `extend`, a chain from the track's first
  // selected pattern to this one (chains are contiguous, as on the hardware).
  selectPattern(track, p, { extend = false } = {}) {
    if (!this.loaded) return;
    const c = this.sel[track];
    this.sel[track] = extend ? { start: Math.min(c.start, p), end: Math.max(c.start, p) } : { start: p, end: p };
    this.custom = true;
    this.changed(true);
  }
  sceneStored(i) { return !!this.song?.scenes[i]?.used; }
  // The hardware's pulsing scene pad (User Guide v3 p. 83): true while the patterns selected match
  // those stored in the scene chosen last. Choosing other patterns in Patterns view stops it, and
  // choosing the matching ones again brings it back; only the most recently chosen scene counts.
  // Once patterns have been chosen by hand, a scene chain no longer plays, so it only counts then
  // when the chain is that one scene.
  sceneMatches() {
    if (!this.loaded) return false;
    if (this.custom && this.sceneChain.end > this.sceneChain.start) return false;
    const sc = this.song.scenes[this.scene];
    return this.sel.every((c, t) => c.start === sc.chains[t].start && c.end === sc.chains[t].end);
  }
  // ---- storing scenes (Mixer view; User Guide v3 pp. 81-84, Rhythm 2.0 addendum p. 8). Each is a
  // project edit (Save keeps it, Revert drops it) and, as on the hardware, doesn't select the scene
  // or change the scene chain; what plays changes only if the scene is in the chain being played.
  // Shift + scene pad: the patterns (or pattern chains) each track plays now, and the current mutes.
  storeScene(i) {
    if (!this.loaded) return;
    const sc = this.entry.project.scenes[i];
    sc.trackChains = this.sel.map((c, t) => ({ ...sc.trackChains[t], start: c.start, end: c.end }));
    sc.flags = 1;
    sc.mask = this.mutes.reduce((m, on, t) => m | (on ? 1 << t : 0), 0);
    this.sceneEdited(i);
  }
  // Clear + scene pad: back to its default state, pattern 1 for every track and no mutes.
  clearScene(i) {
    if (!this.loaded) return;
    const sc = this.entry.project.scenes[i];
    sc.trackChains = sc.trackChains.map((c) => ({ ...c, start: 0, end: 0 }));
    sc.flags = 0;
    sc.mask = 0;
    this.sceneEdited(i);
  }
  // Duplicate: scene `from` copied to scene `to` (its patterns, mutes and stored flag).
  copyScene(from, to) {
    if (!this.loaded || from === to) return;
    const scs = this.entry.project.scenes, a = scs[from], b = scs[to];
    b.trackChains = a.trackChains.map((c) => ({ ...c }));
    b.flags = a.flags;
    b.mask = a.mask;
    this.sceneEdited(to);
  }
  sceneEdited(i) {
    // The scene being chosen (and not since changed in Patterns view) takes its new patterns.
    const pick = !this.custom && i === this.scene;
    this.commit();
    this.entry.edited = true;
    this.song = songOf(songPack(this.pack, this.o.patchName), this.entry);
    if (pick) this.sel = this.song.scenes[i].chains.map((x) => ({ ...x }));
    if (this.recalled === i) this.recalled = null;
    this.changed(false);
  }

  // ---- step editing (Note, Velocity, Gate, Probability and Pattern Settings views)
  // Edits change the project loaded here (its parsed model, entry.project) and are heard at once.
  // They stay in this visit until saved into the pack (save()), as on the hardware until Save.
  get edited() { return !!this.entry?.edited; }
  raw(t, p) { return this.entry.project.patterns[t][p]; }
  get root() { return (this.entry.project.scaleRoot ?? 0) % 12; }
  get scaleType() { return this.entry.project.scaleType ?? CHROMATIC; }
  // Scales view: root 0-11 (transposes the synth and MIDI notes) and scale 0-15. Saved with Save.
  setScale(root, type) {
    const p = this.entry.project;
    if (root != null) p.scaleRoot = root;
    if (type != null) p.scaleType = type;
    this.edit();
  }
  isDrum(t) { return t >= 4; }
  // After any edit: rebuild the song model, keep what is selected, re-render (at the same point).
  edit() {
    this.commit();
    this.entry.edited = true;
    this.song = songOf(songPack(this.pack, this.o.patchName), this.entry);
    this.changed(false);
  }
  // The notes on a synth / MIDI step as MIDI notes: [{ j, note, vel, gate, tie, delay }].
  stepNotes(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (this.isDrum(t)) return [];
    const out = [];
    // The note as it sounds: in the scale (snapped if the scale was changed), above the root.
    s.notes.forEach((n, j) => { if ((s.mask >> j) & 1) out.push({ j, note: snapToScale(n.note - STORED_NOTE_OFFSET, this.scaleType) + this.root, vel: n.velocity, gate: n.gate & 0x7f, tie: (n.gate & 0x80) !== 0, delay: n.delay }); });
    return out;
  }
  stepHas(t, p, k) {
    const s = this.raw(t, p).steps[k];
    return this.isDrum(t) ? !!s.active : !!(s.mask & 0x3f);
  }
  // Add a note to a synth / MIDI step, or remove it if the step has it. A new note takes the step's
  // gate and micro step from the notes already there (they belong to the step on the hardware).
  // Returns 'added', 'removed' or 'full'.
  toggleNote(t, p, k, note, vel) {
    const s = this.raw(t, p).steps[k];
    const stored = note + STORED_NOTE_OFFSET - this.root;
    if (stored < 0 || stored > 127) return 'full';
    const have = this.stepNotes(t, p, k);
    const hit = have.find((n) => n.note === note);
    if (hit) { s.mask &= ~(1 << hit.j); this.edit(); return 'removed'; }
    let j = -1;
    for (let i = 0; i < MAX_NOTES; i++) if (!((s.mask >> i) & 1)) { j = i; break; }
    if (j < 0) return 'full';
    const tpl = have[0] ? s.notes[have[0].j] : null;
    s.notes[j] = { note: stored, gate: tpl ? tpl.gate : FULL_GATE, delay: tpl ? tpl.delay : 0, velocity: Math.max(1, Math.min(127, vel)) };
    if (!have.length) s.probability = 7;
    s.mask |= 1 << j;
    this.edit();
    return 'added';
  }
  // Piano roll: notes one at a time. note is the MIDI note as it sounds (in the scale); gate in
  // sixths of a step (1-96). addNote returns false when the step has 6 notes or that note already.
  addNote(t, p, k, note, vel, gate = FULL_GATE, { commit = true } = {}) {
    const s = this.raw(t, p).steps[k];
    const stored = note + STORED_NOTE_OFFSET - this.root;
    if (stored < 0 || stored > 127) return false;
    const have = this.stepNotes(t, p, k);
    if (have.some((n) => n.note === note)) return false;
    let j = -1;
    for (let i = 0; i < MAX_NOTES; i++) if (!((s.mask >> i) & 1)) { j = i; break; }
    if (j < 0) return false;
    const tpl = have[0] ? s.notes[have[0].j] : null;
    s.notes[j] = { note: stored, gate: Math.max(1, Math.min(96, gate)), delay: tpl ? tpl.delay : 0, velocity: Math.max(1, Math.min(127, vel)) };
    if (!have.length) s.probability = 7;
    s.mask |= 1 << j;
    if (commit) this.edit();
    return true;
  }
  removeNote(t, p, k, j, { commit = true } = {}) {
    this.raw(t, p).steps[k].mask &= ~(1 << j);
    if (commit) this.edit();
  }
  // Move a note to another step and / or pitch (and micro step, 0-5: its delay; by default it
  // keeps its own), keeping its gate, tie and velocity. False (and nothing changed) if the target
  // step is full or has that note.
  moveNote(t, p, k, j, toK, toNote, toDelay = null) {
    const s = this.raw(t, p).steps[k];
    const n = s.notes[j];
    const keep = { gate: n.gate & 0x7f, tie: n.gate & 0x80, vel: n.velocity, delay: toDelay ?? n.delay % 6 };
    this.removeNote(t, p, k, j, { commit: false });
    if (this.addNote(t, p, toK, toNote, keep.vel, keep.gate, { commit: false })) {
      const d = this.raw(t, p).steps[toK];
      const nj = this.stepNotes(t, p, toK).find((x) => x.note === toNote).j;
      d.notes[nj].delay = keep.delay;
      d.notes[nj].gate |= keep.tie;
      this.edit();
      return true;
    }
    s.mask |= 1 << j;   // put it back
    return false;
  }
  setNoteGate(t, p, k, j, g) { const n = this.raw(t, p).steps[k].notes[j]; n.gate = (n.gate & 0x80) | Math.max(1, Math.min(96, g)); this.edit(); }
  setNoteVelocity(t, p, k, j, v) { this.raw(t, p).steps[k].notes[j].velocity = Math.max(1, Math.min(127, v)); this.edit(); }
  setHitVelocity(t, p, k, v) { const s = this.raw(t, p).steps[k]; if (s.active) { s.velocity = Math.max(1, Math.min(127, v)); this.edit(); } }

  // ---- micro steps (User Guide pp. 48-50, 66)
  // A drum step's six micro steps as booleans (all off for an empty step; a plain hit is tick 0).
  stepMicro(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (!s.active) return [false, false, false, false, false, false];
    return s.micro ? s.micro.slice(0, 6) : [true, false, false, false, false, false];
  }
  // Turn one of a drum step's micro steps on or off. An empty step gets a hit there with this
  // velocity and sample (the micro hits share the step's velocity, sample and probability); turning
  // the last one off empties the step. Returns the step's micro steps.
  toggleMicro(t, p, k, m, sample, vel) {
    const s = this.raw(t, p).steps[k];
    const mic = this.stepMicro(t, p, k);
    if (!s.active) {
      const dflt = this.entry.project.defaultDrums?.[t - 4];
      Object.assign(s, { velocity: Math.max(1, Math.min(127, vel)), probability: 7, drumChoice: sample == null || sample === dflt ? 0xff : sample });
    }
    mic[m] = !mic[m];
    this.setMicro(s, mic);
    this.edit();
    return this.stepMicro(t, p, k);
  }
  // Store micro steps on a drum step (null for a plain on-the-step hit, as the file does).
  setMicro(s, mic) {
    s.active = mic.some(Boolean);
    s.micro = s.active && !(mic[0] && !mic.slice(1).some(Boolean)) ? mic.slice(0, 6) : null;
  }
  // A synth / MIDI note's micro step (its delay in sixths of a step, 0-5), for notes js of a step.
  setNoteDelay(t, p, k, js, m) {
    const s = this.raw(t, p).steps[k];
    for (const j of js) if ((s.mask >> j) & 1) s.notes[j].delay = Math.max(0, Math.min(5, m));
    this.edit();
  }
  // Tie forward (User Guide p. 51): a step setting, stored on each of its notes (gate bit 7).
  stepTie(t, p, k) { return this.stepNotes(t, p, k).some((n) => n.tie); }
  setStepTie(t, p, k, on) {
    const s = this.raw(t, p).steps[k];
    for (let j = 0; j < MAX_NOTES; j++) if ((s.mask >> j) & 1) s.notes[j].gate = (s.notes[j].gate & 0x7f) | (on ? 0x80 : 0);
    this.edit();
  }

  // Drum Note view: a tap toggles a hit with the track's sample (0xff: the track's own sample).
  toggleHit(t, p, k, sample, vel) {
    const s = this.raw(t, p).steps[k];
    if (s.active) { s.active = false; s.micro = null; }
    else {
      const dflt = this.entry.project.defaultDrums?.[t - 4];
      Object.assign(s, { active: true, micro: null, velocity: Math.max(1, Math.min(127, vel)), probability: 7, drumChoice: sample == null || sample === dflt ? 0xff : sample });
    }
    this.edit();
    return s.active;
  }
  // The sample a drum step plays (its own, after a sample flip, or the track's).
  stepSample(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (!s.active) return null;
    return s.drumChoice === 0xff ? this.entry.project.defaultDrums?.[t - 4] : s.drumChoice;
  }
  // A drum track's active sample: hits without a sample of their own play it (Note view: a tap on
  // a sample pad; Preset view). Kept in both places the project stores it (0x1A278 and the drum
  // config's first byte; which one the unit loads is unconfirmed, see the file-format notes).
  setDrumSample(t, slot) {
    const p = this.entry.project;
    if (p.defaultDrums[t - 4] === slot) return;
    p.defaultDrums[t - 4] = slot;
    if (p.drumConfigs?.[t - 4]) p.drumConfigs[t - 4].patchSelect = slot;
    this.edit();
  }
  // Sample flip (User Guide p. 62): the step plays this sample instead of the track's. A step that
  // already plays it loses its hit.
  // keep: give the step the sample even if it already plays it (a step armed by a long press).
  flipStep(t, p, k, slot, vel, { keep = false } = {}) {
    const s = this.raw(t, p).steps[k];
    const dflt = this.entry.project.defaultDrums?.[t - 4];
    const choice = slot === dflt ? 0xff : slot;
    if (s.active && s.drumChoice === choice) { if (keep) return true; s.active = false; s.micro = null; }
    else if (s.active) s.drumChoice = choice;
    else Object.assign(s, { active: true, micro: null, velocity: Math.max(1, Math.min(127, vel)), probability: 7, drumChoice: choice });
    this.edit();
    return s.active;
  }
  // Clear: every note or hit on the step goes, and its probability returns to 100%.
  clearStep(t, p, k) {
    const s = this.raw(t, p).steps[k];
    if (this.isDrum(t)) Object.assign(s, { active: false, micro: null, probability: 7, drumChoice: 0xff });
    else { s.mask = 0; s.probability = 7; }
    this.edit();
  }
  // Duplicate: the step's notes and their settings onto another step (replacing what was there).
  copyStep(t, p, from, to) {
    if (from === to) return;
    const steps = this.raw(t, p).steps;
    steps[to] = structuredClone(steps[from]);
    this.edit();
  }
  setVelocity(t, p, k, v) {
    const s = this.raw(t, p).steps[k];
    v = Math.max(1, Math.min(127, v));
    if (this.isDrum(t)) { if (!s.active) return; s.velocity = v; } else {
      const have = this.stepNotes(t, p, k);
      if (!have.length) return;
      for (const n of have) s.notes[n.j].velocity = v;
    }
    this.edit();
  }
  // Gate in sixths of a step (1-96). Setting it ends a tie into the next step.
  setGate(t, p, k, g) {
    if (this.isDrum(t)) return;
    const s = this.raw(t, p).steps[k];
    const have = this.stepNotes(t, p, k);
    if (!have.length) return;
    for (const n of have) s.notes[n.j].gate = (s.notes[n.j].gate & 0x80) | Math.max(1, Math.min(96, g));   // keeps tie forward
    this.edit();
  }
  // Probability 0-7 (7 = 100%, each step down 12.5%).
  setProbability(t, p, k, v) {
    if (!this.stepHas(t, p, k)) return;
    this.raw(t, p).steps[k].probability = Math.max(0, Math.min(7, v));
    this.edit();
  }
  // Pattern Settings: start and end steps (0-31), sync rate (0-7 as stored: 1/32T ... 1/4) and
  // play order (0 forward, 1 reverse, 2 ping-pong, 3 random).
  setEnd(t, p, k) {
    const st = this.raw(t, p).settings;
    st.playbackEnd = k;
    if (st.playbackStart > k) st.playbackStart = k;
    this.edit();
  }
  setStart(t, p, k) {
    const st = this.raw(t, p).settings;
    st.playbackStart = k;
    if (st.playbackEnd < k) st.playbackEnd = k;
    this.edit();
  }
  setRate(t, p, r) { this.raw(t, p).settings.syncRate = r; this.edit(); }
  setDirection(t, p, d) { this.raw(t, p).settings.direction = d; this.edit(); }
  // 1-16/17-32: a pattern of 16 steps or fewer becomes 32 steps; with Clear back to 16 (the steps
  // after 16 are kept, unheard); with Duplicate steps 1-16 (and their automation) are copied to
  // 17-32 and the pattern becomes 32 steps.
  extendPattern(t, p) { const st = this.raw(t, p).settings; st.playbackEnd = 31; this.edit(); }
  shortenPattern(t, p) {
    const st = this.raw(t, p).settings;
    st.playbackEnd = Math.min(st.playbackEnd, 15);
    if (st.playbackStart > st.playbackEnd) st.playbackStart = 0;
    this.edit();
  }
  doublePattern(t, p) {
    const pat = this.raw(t, p);
    for (let k = 0; k < 16; k++) pat.steps[k + 16] = structuredClone(pat.steps[k]);
    for (const locks of Object.values(pat.paramLocks ?? {})) {
      for (const pos of Object.keys(locks)) if (+pos >= 16) delete locks[pos];
      for (const [pos, v] of Object.entries(locks)) if (+pos < 16) locks[Math.round((+pos + 16) * 1000) / 1000] = v;
    }
    pat.settings.playbackEnd = 31;
    if (pat.settings.playbackStart > 15) pat.settings.playbackStart = 0;
    this.edit();
  }

  // ---- recorded automation (0.20): a pattern's paramLocks, { key: { position: value } }, where a
  // position is a step with its fraction (3, 3.5, 3.833: the micro positions of a knob recording).
  // Each lane has 192 positions, 6 a step (one per micro-step) in every pattern whatever its length
  // (confirmed on the Tracks, 3 Dec 2026; up to 0.31 this assumed floor(192 / steps)).
  // Keys: macro1-8, level, pan, reverb_send, delay_send (synth and MIDI tracks); pitch, decay,
  // distortion, eq, reverb_send, delay_send, level, pan (drum tracks). A value holds until the next.
  lanePositions() { return 6; }
  // [[position, value], ...] sorted, or [] when the lane has nothing recorded.
  laneLocks(t, p, key) {
    const locks = this.raw(t, p).paramLocks?.[key];
    return locks ? Object.entries(locks).map(([pos, v]) => [Number(pos), v]).sort((a, b) => a[0] - b[0]) : [];
  }
  laneHasData(t, p, key) { const l = this.raw(t, p).paramLocks?.[key]; return !!l && Object.keys(l).length > 0; }
  // Set step k's value (sixth null: the whole step, replacing its micro-position values; sixth 0-5:
  // that sixth of the step only). Call commitLanes() when a drawing gesture ends.
  setLaneValue(t, p, key, k, sixth, v) {
    const pat = this.raw(t, p);
    const locks = ((pat.paramLocks ??= {})[key] ??= {});
    const from = sixth == null ? k : k + sixth / 6, to = sixth == null ? k + 1 : k + (sixth + 1) / 6;
    for (const pos of Object.keys(locks)) if (+pos >= from - 1e-6 && +pos < to - 1e-6) delete locks[pos];
    locks[Math.round(from * 1000) / 1000] = Math.max(0, Math.min(127, Math.round(v)));
    this.entry.edited = true;
  }
  // Clear step k (every value on it): back to no value, the last one holds over it.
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

  // ---- saving into the pack (the pack open in the browser; Download pack writes it out)
  // Save as on the hardware: the steps, tempo and swing, and the patch each synth plays (its slot
  // and the project's own copy of it). slot: the project slot to save into (default: this one; the
  // original stays as it was saved when another slot is chosen). Returns the saved entry.
  save(slot = this.entry.slot) {
    const pack = this.pack, src = this.entry, proj = src.project;
    proj.tempo = this.tempo;
    proj.swing = this.swing;
    proj.muteRecall = this.muteRecall ? 1 : 0;
    const patches = [0, 1].map((i) => new Uint8Array(this.ownCopy[i] ?? this.o.patchBytes(this.patchSlots[i])));
    patches.forEach((b, i) => MACRO_POS.forEach((a, k) => { b[a] = this.macros[i][k]; }));
    proj.synth1Patch = patches[0];
    proj.synth2Patch = patches[1];
    proj.patchSlots = this.patchSlots.slice();
    // The scene chain and the patterns each track plays (0.29): loading the project brings them back.
    proj.sceneChain = { ...proj.sceneChain, start: this.sceneChain.start, end: this.sceneChain.end };
    proj.patternChains = this.sel.map((c, t) => ({ ...proj.patternChains?.[t], start: c.start, end: c.end }));
    // Mixer view's levels and pans.
    proj.mixerLevels = this.levels.slice(0, 4);
    proj.mixerPans = this.pans.slice(0, 4);
    proj.drumConfigs?.forEach((c, i) => { if (c) { c.level = this.levels[4 + i]; c.pan = this.pans[4 + i]; } });
    const base = pack.files.get(src.url);
    const out = serializeNCS(proj, base);
    NCS_PATCH_SLOT.forEach((o, i) => { out[o] = this.patchSlots[i]; });
    proj.defaultDrums.forEach((v, i) => { out[NCS_DEFAULT_DRUMS + i] = v; });
    pack.index.projects ??= [];
    for (let i = pack.index.projects.length; i < 64; i++) pack.index.projects.push({ name: '', url: `projects/project_${i}.ncs` });
    const url = pack.index.projects[slot]?.url || `projects/project_${slot}.ncs`;
    const name = src.name || proj.name || '';
    pack.index.projects[slot] = { ...pack.index.projects[slot], name, url };
    pack.files.set(url, out);
    (pack.savedProjects ??= new Set()).add(slot);
    const list = packProjects(pack);
    const fresh = { slot, name, url, empty: false, project: readProject('circuit-tracks', out.slice().buffer), error: null, edited: false };
    fresh.empty = isEmpty('circuit-tracks', fresh.project);
    if (slot !== src.slot) this.revertEntry(src);   // the original keeps its saved version
    list[slot] = fresh;
    this.entry = fresh;
    this.song = songOf(songPack(pack, this.o.patchName), fresh);
    this.ownCopy = this.ownCopy.map((c, i) => (c ? patches[i] : null));
    this.o.onChange?.();
    return fresh;
  }
  // Put a project slot back as it is saved in the pack (unsaved edits are dropped).
  revertEntry(entry) {
    const data = this.pack.files.get(entry.url);
    entry.project = readProject('circuit-tracks', data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    entry.empty = isEmpty('circuit-tracks', entry.project);
    entry.edited = false;
  }
  // Revert the loaded project to its saved version, keeping the scene and patterns chosen.
  revert() {
    if (!this.edited) return;
    this.revertEntry(this.entry);
    const pr = this.entry.project;
    // Each synth still on the project's saved patch gets its saved copy and knob positions back.
    [0, 1].forEach((i) => { if (this.patchSlots[i] === pr.patchSlots[i]) this.ownCopy[i] = this.readCopy(pr, i); });
    this.linkSynths();
    this.readMix(pr);
    this.applyFx();
    this.muteRecall = pr.muteRecall !== 0;
    this.song = songOf(songPack(this.pack, this.o.patchName), this.entry);
    this.resetHistory();
    this.changed(false);
  }

  // ---- undo and redo (0.36, as RhythmDECK 0.6): a copy of the project (with its levels and pans)
  // after each committed edit. An edit pushes the copy made after the one before it, so edits that
  // change the project before they commit (lane drags, a recording pass) undo in one go. Edits made
  // in one gesture (a press and its drag, a run of wheel turns) are one undo step: the panel calls
  // mark() on each new gesture. Not undone: tempo, swing, mutes, Mute Recall, macro knobs and patches
  // (the patch editor has its own undo).
  snapshot() { return structuredClone({ project: this.entry.project, levels: this.levels, pans: this.pans }); }
  resetHistory() { this.hist = { undo: [], redo: [], last: this.entry?.project ? this.snapshot() : null, gesture: 0, pushed: -1 }; }
  mark() { if (!this.hist) this.resetHistory(); this.hist.gesture++; }
  commit(key) {
    const h = this.hist;
    if (!h || !h.last) { this.resetHistory(); return; }
    const g = key ?? h.gesture;
    if (g !== h.pushed) { h.undo.push(h.last); if (h.undo.length > 100) h.undo.shift(); h.redo.length = 0; h.pushed = g; }
    h.last = this.snapshot();   // commit() runs after the edit has changed the project
  }
  get canUndo() { return !!this.hist?.undo.length; }
  get canRedo() { return !!this.hist?.redo.length; }
  undo() { return this.travel('undo', 'redo'); }
  redo() { return this.travel('redo', 'undo'); }
  travel(from, to) {
    const h = this.hist;
    if (!this.loaded || !h?.[from].length) return false;
    h[to].push(h.last ?? this.snapshot());
    const snap = h[from].pop();
    this.entry.project = snap.project;
    this.levels = snap.levels;
    this.pans = snap.pans;
    h.last = structuredClone(snap);
    h.pushed = -1;
    h.gesture++;
    this.entry.edited = true;
    this.applyLevels();
    this.applyFx();
    this.song = songOf(songPack(this.pack, this.o.patchName), this.entry);
    if (!this.custom) this.sel = this.song.scenes[this.scene].chains.map((x) => ({ ...x }));
    this.changed(false);
    return true;
  }
  patternHasNotes(track, p) { return !!this.song?.tracks[track].patterns[p]?.steps.some((s) => s.hits.length); }

  // ---- mixer
  // Each track's level and pan as the project saves them (Mixer view, User Guide pp. 88-89): synth
  // and MIDI tracks in the project's mixer bytes, drums in their drum settings. A project edit:
  // Save keeps them. MIDI 1/2 levels set external gear (or the rear inputs) on the hardware, so
  // they're kept and saved but don't change the browser's MIDI sketch.
  readMix(proj) {
    this.levels = [0, 1, 2, 3, 4, 5, 6, 7].map((t) => (t < 4 ? proj.mixerLevels?.[t] : proj.drumConfigs?.[t - 4]?.level) ?? 100);
    this.pans = [0, 1, 2, 3, 4, 5, 6, 7].map((t) => (t < 4 ? proj.mixerPans?.[t] : proj.drumConfigs?.[t - 4]?.pan) ?? 64);
  }
  setMute(t, on) { this.mutes[t] = on; this.player.setMute(t, on); this.o.onChange?.(); }

  // ---- scene mutes (firmware 1.2; Rhythm 2.0 addendum p. 8). Each scene saves the mutes it was
  // stored with (bit t of its mask = track t muted). With Mute Recall on (Mixer view pad 9) a
  // scene's mutes become the current mutes when it starts; mutes changed by hand then hold until
  // the next scene starts. With it off, scenes leave the mutes alone. Saved with the project.
  sceneMask(i) { return this.song?.scenes[i]?.mask ?? 0; }
  recallMutes(i) {
    const mask = this.sceneMask(i);
    for (let t = 0; t < 8; t++) this.mutes[t] = ((mask >> t) & 1) === 1;
    this.player.setMutesAt(this.mutes, 0);
    this.recalled = i;
  }
  // A scene starting in playback (from the player, ahead of time `at`). The same scene again (a
  // single scene looping, or a restart inside it) keeps the mutes as they are.
  sceneMutesAt(e, at, resume) {
    if (e.scene === this.recalled) return;
    const mask = e.sceneMutes;
    const next = this.mutes.map((_, t) => ((mask >> t) & 1) === 1);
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
    // Turned on: the scene playing (or chosen) brings its mutes at once.
    if (on && !this.custom) {
      const pos = this.playing ? this.player.position % (this.render?.loop || 1) : null;
      const sc = pos != null ? this.render?.rendered.sceneStarts.find((s) => this.sec(s.tick) <= pos && pos < this.sec(s.tick + s.length)) : null;
      this.recallMutes(sc?.scene ?? this.scene);
    }
    this.changed(false);
  }
  sec(tick) { return (tick / PPQ) * (60 / this.tempo); }
  setLevel(t, v) { this.setMix(t, 'levels', v); }
  setPan(t, v) { this.setMix(t, 'pans', v); }
  setMix(t, what, v) {
    if (!this.loaded) return;
    v = Math.max(0, Math.min(127, Math.round(v)));
    if (this[what][t] === v) return;
    this[what][t] = v;
    this.commit();
    this.entry.edited = true;
    this.applyLevels();
    this.o.onChange?.();
  }
  applyLevels() {
    const mx = this.player.mixer;
    if (!mx || !this.levels) return;
    for (let t = 0; t < 8; t++) {
      if (t === 2 || t === 3) continue;
      const s = mx.strips[t];
      if (s.cfg) mx.setStrip(t, { ...s.cfg, level: this.levels[t], pan: this.pans[t], reverb: this.send(t, 'reverb'), delay: this.send(t, 'delay') });
    }
  }
  // Clear held and a mixer knob turned (User Guide p. 89): the track's recorded level or pan
  // movements go from the pattern it is playing. Returns true if there were any.
  clearMixAutomation(t, key, p) {
    const pat = this.raw(t, p);
    const locks = pat.paramLocks?.[key];
    if (!locks || !Object.keys(locks).length) return false;
    delete pat.paramLocks[key];
    this.edit();
    return true;
  }

  // ---- FX view and Side Chain view (User Guide pp. 90-94). These edit the loaded project's own
  // model (entry.project), so Save writes them and Revert puts them back. Choosing a preset writes
  // its number and its values (the hardware plays the stored values; js/fx.js).
  get fx() { return this.entry?.project?.fx ?? null; }
  get reverbPreset() { return this.entry?.project?.reverbPreset ?? 0; }
  get delayPreset() { return this.entry?.project?.delayPreset ?? 0; }
  get fxOn() { return !this.fx?.fxBypass; }
  // Track t's reverb or delay send (kind 'reverb' | 'delay'), 0-127.
  // Where a recorded movement has track t's level, pan or send (key: level, pan, reverb_send,
  // delay_send) at the play head, as heard; null when stopped or when nothing recorded has moved it
  // yet (the project's own value then). Recorded values hold until the next one, across loops.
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
  send(t, kind) { return this.fx?.[kind === 'reverb' ? 'reverbSends' : 'delaySends']?.[SEND_AT[t]] ?? 0; }
  setSend(t, kind, v) {
    const f = this.fx;
    if (!this.loaded || !f) return;
    v = Math.max(0, Math.min(127, Math.round(v)));
    const arr = f[kind === 'reverb' ? 'reverbSends' : 'delaySends'];
    if (arr[SEND_AT[t]] === v) return;
    arr[SEND_AT[t]] = v;
    this.fxEdited();
  }
  setReverbPreset(n) {
    if (!this.loaded || !this.fx) return;
    this.entry.project.reverbPreset = n;
    [this.fx.reverbType, this.fx.reverbDecay, this.fx.reverbDamping] = REVERB_PRESETS[n];
    this.fxEdited();
  }
  setDelayPreset(n) {
    if (!this.loaded || !this.fx) return;
    this.entry.project.delayPreset = n;
    const f = this.fx;
    [f.delayTime, f.delaySync, f.delayFeedback, f.delayWidth, f.delayLrRatio, f.delaySlew] = TRACKS_DELAY_PRESETS[n];
    this.fxEdited();
  }
  setFxOn(on) {
    if (!this.loaded || !this.fx || this.fxOn === on) return;
    this.fx.fxBypass = !on;
    this.fxEdited();
  }
  // Side chain of track i (0-3: Synth 1, Synth 2, MIDI 1, MIDI 2): { preset 0 (off) - 7, source
  // 0-3 (Drum 1-4), attack, hold, decay, depth }.
  sidechain(i) { return this.entry?.project?.sidechain?.[i] ?? { preset: 0, source: 0 }; }
  setSidechainPreset(i, preset) {
    const pr = this.entry?.project;
    if (!this.loaded || !pr?.sidechain) return;
    const [attack, hold, decay, depth] = SIDECHAIN_PRESETS[preset];
    pr.sidechain[i] = { ...pr.sidechain[i], preset, attack, hold, decay, depth };
    this.fxEdited();
  }
  setSidechainSource(i, source) {
    const pr = this.entry?.project;
    if (!this.loaded || !pr?.sidechain || pr.sidechain[i]?.source === source) return;
    pr.sidechain[i] = { ...pr.sidechain[i], source };
    this.fxEdited();
  }
  fxEdited() { this.commit(); this.entry.edited = true; this.applyFx(); this.o.onChange?.(); }
  // The project's reverb, delay, FX on/off, sends and side chains into the mixer. MIDI 1/2 sends
  // and side chains are kept and saved (on the hardware they act on the rear inputs) but the
  // browser's MIDI sketch doesn't use them.
  applyFx() {
    const proj = this.entry?.project;
    if (!proj) return;
    const m = projectMix(proj);
    const pm = this.player.mix;
    if (pm) {
      pm.reverb = m.reverb; pm.delay = m.delay; pm.bypass = m.bypass;
      pm.synth.forEach((s, i) => { s.reverb = m.synth[i].reverb; s.delay = m.synth[i].delay; s.sidechain = m.synth[i].sidechain; });
      pm.drums.forEach((d, i) => { d.reverb = m.drums[i].reverb; d.delay = m.drums[i].delay; });
    }
    const mx = this.player.mixer;
    if (!mx || !pm) return;
    mx.setReverb(m.reverb);
    mx.setDelay(m.delay, this.tempo);
    mx.setBypass(m.bypass);
    mx.shapes = [0, 1].map((i) => sidechainShape(m.synth[i].sidechain ?? {}));
    this.applyLevels();
  }

  // ---- tempo and swing
  setTempo(bpm) {
    this.tempo = Math.max(40, Math.min(240, Math.round(bpm)));
    for (const syn of this.player.synths ?? []) if (syn) { syn.bpm = this.tempo; syn.refresh(); }
    this.changed(false);
  }
  setSwing(v) { this.swing = Math.max(20, Math.min(80, Math.round(v))); this.changed(false); }

  // ---- where the play head is: the scene playing, and each track's pattern and step
  // At audio position pos (seconds): the scene playing, and for each track the pattern, the step,
  // its index in the play order (ord), how far into the step (frac, 0-1) and the step's length.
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

  // ---- Record mode (User Guide pp. 35-37, 62-64, 71). While recording and playing, notes and drum
  // hits played by hand go into the pattern each track is playing, on the nearest step (Rec
  // Quantise on) or the nearest micro step (off); knob movements are written from the moment a
  // knob is turned until Record mode ends, overwriting what was recorded there (as on the
  // hardware: leave Record before the pattern comes round again to keep a movement). What is
  // recorded is heard from the next time round, without stopping playback. Save keeps it.
  setRecording(on) {
    this.rec.on = !!on;
    if (on) this.rec.pass = (this.rec.pass ?? 0) + 1;
    if (!on) this.recEnd();
  }
  get recording() { return this.rec.on; }
  // Where a note played now lands: { p, k, m } (pattern, step, micro step 0-5), or null.
  recPlace(t) {
    if (!this.playing) return null;
    const x = this.placeAt(this.player.position)?.tracks[t];
    if (!x) return null;
    let oi = x.oi, m = 0;
    if (this.rec.quantise) { if (x.frac >= 0.5) oi++; }
    else { m = Math.round(x.frac * 6); if (m === 6) { m = 0; oi++; } }
    return { p: x.pattern, k: x.ord[oi % x.ord.length], m, stepSec: x.stepSec };
  }
  // A note played by hand on synth / MIDI track t: returns a handle for recNoteOff, or null.
  recNoteOn(t, note, vel) {
    if (!this.rec.on || this.isDrum(t)) return null;
    const at = this.recPlace(t);
    if (!at) return null;
    const had = this.stepNotes(t, at.p, at.k).length;
    if (!this.addNote(t, at.p, at.k, note, vel, 6, { commit: false })) return null;
    if (!had) { const s = this.raw(t, at.p).steps[at.k]; for (let j = 0; j < 6; j++) if ((s.mask >> j) & 1) s.notes[j].delay = at.m; }
    const pos = this.player.position;
    this.recRefresh((e) => e.track === t && e.note === note && e.t > pos - 0.05 && e.t < pos + at.stepSec);
    return { t, ...at, note, pos };
  }
  // The key is let go: the note's gate is how long it was held (in sixths of a step, 1-96).
  recNoteOff(h) {
    if (!h) return;
    const held = this.playing ? Math.max(0, this.player.position - h.pos) : h.stepSec;
    const n = this.stepNotes(h.t, h.p, h.k).find((x) => x.note === h.note);
    if (!n) return;
    const s = this.raw(h.t, h.p).steps[h.k].notes[n.j];
    s.gate = (s.gate & 0x80) | Math.max(1, Math.min(96, Math.round((held / h.stepSec) * 6)));
    this.recRefresh();
  }
  // A drum sample pad hit on drum track t: a hit with that sample (a sample flip if it isn't the
  // track's own) at the step, or its micro step.
  recHit(t, slot, vel) {
    if (!this.rec.on || !this.isDrum(t)) return false;
    const at = this.recPlace(t);
    if (!at) return false;
    const s = this.raw(t, at.p).steps[at.k];
    const dflt = this.entry.project.defaultDrums?.[t - 4];
    const choice = slot === dflt ? 0xff : slot;
    if (!s.active) Object.assign(s, { active: true, micro: null, velocity: Math.max(1, Math.min(127, vel)), probability: 7, drumChoice: choice });
    else s.drumChoice = choice;
    if (at.m || s.micro) {
      const mic = s.micro ? s.micro.slice(0, 6) : [true, false, false, false, false, false];
      mic[at.m] = true;
      this.setMicro(s, mic);
    }
    const pos = this.player.position;
    this.recRefresh((e) => e.track === t && e.part && e.t > pos - 0.05 && e.t < pos + at.stepSec);
    return true;
  }
  // A knob turned while recording: track t's automation key (macro1-8, level, pan, reverb_send,
  // delay_send) holds value v from here until Record mode ends. Heard at once.
  recKnob(t, key, v) {
    if (!this.rec.on || !this.playing) return false;
    const id = `${t}:${key}`;
    const l = this.rec.latches.get(id) ?? { t, key, last: null };
    l.v = Math.max(0, Math.min(127, Math.round(v)));
    this.rec.latches.set(id, l);
    (this.player.holdKeys ??= new Set()).add(id);
    this.player.automate({ track: t, autoKey: key, value: l.v, live: true }, this.player.ctx.currentTime);
    const at = this.placeAt(this.player.position);
    if (at) this.recWriteLatches(at);
    return true;
  }
  recLatched(t, key) { return this.rec.latches.get(`${t}:${key}`)?.v ?? null; }
  // Write each turned knob's value at every sixth of a step the play head has passed since last time.
  recWriteLatches(at) {
    let wrote = false;
    for (const l of this.rec.latches.values()) {
      const x = at.tracks[l.t];
      if (!x) continue;
      const six = Math.min(5, Math.floor(x.frac * 6));
      const n = x.ord.length * 6, cur = x.oi * 6 + six;
      let from = cur;
      if (l.last && l.last.p === x.pattern && l.last.n === n) {
        if (cur === l.last.i) continue;              // still in the same sixth: already written
        from = l.last.i + 1;
        if (cur < l.last.i) from -= n;               // came round the end of the pattern
      }
      for (let i = from; i <= cur; i++) { const j = ((i % n) + n) % n; this.setLaneValue(l.t, x.pattern, l.key, x.ord[Math.floor(j / 6)], j % 6, l.v); wrote = true; }
      l.last = { p: x.pattern, i: cur, n };
    }
    if (wrote) {
      const now = performance.now();
      if (now - (this.rec.refreshed ?? 0) > 300) this.recRefresh();
    }
  }
  // Recording ends: the knobs go back to playing what was recorded.
  recEnd() {
    const had = this.rec.latches.size;
    this.rec.latches.clear();
    this.player.holdKeys?.clear();
    if (had) this.recRefresh();
  }
  // Re-render after a recorded edit and hand the new events to the player without stopping it.
  recRefresh(drop = null) {
    this.rec.refreshed = performance.now();
    this.commit(`rec${this.rec.pass ?? ''}`);
    this.entry.edited = true;
    this.song = songOf(songPack(this.pack, this.o.patchName), this.entry);
    this.rerender();
    this.player.swapEvents(this.render.events, drop);
    this.o.onChange?.();
  }
}
