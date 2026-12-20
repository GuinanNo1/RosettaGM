// S-1 core for MIDI2Aira: Roland S-1 pattern files (.PRM) and MIDI parts -> S-1 steps.
// The S-1 backs up its 64 patterns as plain-text files, BACKUP/S1_PTNb-nn.PRM (hold PLAY at power-on;
// restore = copy into RESTORE and press HOLD). Each pattern holds its own sound (the "tone": about
// 120 KEY<tab>= VALUE lines), then 64 STEP_NOTE lines (up to 4 notes a step) and 512 STEP_MOTION
// lines. Format notes: roland/aira/docs/s1-file-format.md. No DOM here (node tests run it).

export const S1_STEPS = 64;
export const S1_VOICES = 4;
const pad = (n) => String(n).padStart(2, '0');
export const s1Name = (i) => `S1_PTN${Math.floor(i / 16) + 1}-${pad(i % 16 + 1)}.PRM`;   // 0 -> S1_PTN1-01.PRM
export const ASSIGN = ['Mono', 'Unison', 'Poly', 'Chord'];                              // ASSIGN_MODE 0-3

// The sound of a blank S-1 pattern (2-01 to 4-16 from the factory): a square wave, filter open, Poly.
const INIT = `
  LENG=16 SCALE=1 TRANSPOSE=0 LEVEL=70 TEMPO=10000 SHUFFLE=0 ARP_TYPE=0 ARP_RATE=2 MOTION_CC1=-1 MOTION_CC2=-1 
  MOTION_CC3=-1 MOTION_CC4=-1 MOTION_CC5=-1 MOTION_CC6=-1 MOTION_CC7=-1 MOTION_CC8=-1 LFO_RATE=120 
  LFO_WAVE_FORM=2 VCO_MOD_DEPTH=0 VCO_RANGE=2 VCO_PULSE_WIDTH=0 VCO_PWM_SOURCE=2 VCO_PWM_LEVEL=255 
  VCO_SAW_LEVEL=0 VCO_SUB_LEVEL=0 VCO_SUB_TYPE=2 VCO_NOISE_LEVEL=0 VCF_CUTOFF=255 VCF_RESONANCE=0 
  VCF_ENV_DEPTH=0 VCF_MOD_DEPTH=0 VCF_KEY_FOLLOW=0 VCA_ENV_MODE=1 ENV_TRG_MODE=2 ENV_ATTACK=0 ENV_DECAY=84 
  ENV_SUSTAIN=51 ENV_RELEASE=42 ASSIGN_MODE=2 CHORD_VOICE2_SW=1 CHORD_VOICE3_SW=1 CHORD_VOICE4_SW=1 
  CHORD_VOICE2_KEY_SHIFT=12 CHORD_VOICE3_KEY_SHIFT=7 CHORD_VOICE4_KEY_SHIFT=5 VCO_BEND_SENS=20 VCF_BEND_SENS=0 
  LFO_MOD_DEPTH=30 PORTAMENTO_MODE=0 PORTAMENTO_TIME=30 NOISE_MODE=0 LFO_MODE=0 FINE_TUNE=128 TEMPO_SYNC=1 
  CHORUS=0 DELAY_LEVEL=0 DELAY_TIME=174 DELAY_TEMPO=14 DELAY_FEEDBACK=136 DELAY_LOW_CUT=12 DELAY_HIGH_CUT=14 
  DELAY_SW=1 REVERB_TYPE=5 REVERB_TIME=200 REVERB_LEVEL=0 REVERB_PRE_DELAY=20 REVERB_LOW_CUT=12 
  REVERB_HIGH_CUT=13 REVERB_DENSITY=10 OSC_DRAW_SW=0 OSC_DRAW_MULT=7 OSC_DRAW_P1=46492 OSC_DRAW_P2=59342 
  OSC_DRAW_P3=6400 OSC_DRAW_P4=19250 OSC_DRAW_P5=19300 OSC_DRAW_P6=6450 OSC_DRAW_P7=59136 OSC_DRAW_P8=46542 
  OSC_CHOP_TYPE=0 OSC_CHOP_OVERTONE=100 OSC_CHOP_COMB_TYPE=0 OSC_CHOP_COMB=7 OSC_CHOP_PWM=65535 
  OSC_CHOP_SAW=65535 OSC_CHOP_SUB=65535 OSC_CHOP_NOISE=65535 RISER_MODE=0 RISER_SW=0 RISER_CTRL=0 RISER_BEAT=0 
  RISER_RESO=50 RISER_LEVEL=70 DM_ASSIGN_X=5 DM_ASSIGN_Y=6 DM_ASSIGN_TAP=0 DM_ASSIGN_FF=0 DM_SENS_X=5 
  DM_SENS_Y=5 LFO_KEY_TRIG=0 LFO_SYNC=0 RISER_SHAPE=0 PRM1=0 PRM2=0 PRM3=0 PRM4=0 PRM5=0 PRM6=0 PRM7=0 PRM8=0 
  PRM9=0 PRM10=0 PRM11=0 `;
export const INIT_SOUND = INIT.trim().split(/\s+/).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i), kv.slice(i + 1)]; });

// A .PRM file -> { head: [[key, value]] in file order, steps: [64] of [{ note, vel, gate }] }.
export function readS1(text) {
  const head = [], steps = Array.from({ length: S1_STEPS }, () => []);
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^(\w+)(?: (\d+))?\t= (.*)$/); if (!m) continue;
    if (m[1] === 'STEP_NOTE') {
      const o = {}; for (const [, k, v] of m[3].matchAll(/(\w+)=(-?\d+)/g)) o[k] = +v;
      const s = steps[m[2] - 1]; if (!s) continue;
      for (let v = 1; v <= S1_VOICES; v++) if (o['NOTE' + v] >= 0) s.push({ note: o['NOTE' + v], vel: o['VELO' + v], gate: o['LENG' + v] });
    } else if (m[1] !== 'STEP_MOTION') head.push([m[1], m[3]]);
  }
  return { head, steps };
}
export const headValue = (head, k) => head.find(([key]) => key === k)?.[1];

// head: the sound (from readS1 or INIT_SOUND); length 1-64; tempo in BPM; steps: [n] of [{ note, vel, gate }];
// assign: ASSIGN_MODE to set (or undefined to keep the sound's). range: VCO_RANGE to set (and
// pattern TRANSPOSE 0), or undefined to keep the sound's. Motions are cleared: they belong to
// the pattern the sound came from, not to the new notes.
export function writeS1({ head = INIT_SOUND, length = 16, tempo = 120, steps = [], assign, range }) {
  const set = { LENG: Math.max(1, Math.min(S1_STEPS, length)), TEMPO: Math.round(Math.max(40, Math.min(300, tempo)) * 100) };
  for (let i = 1; i <= 8; i++) set['MOTION_CC' + i] = -1;
  if (assign !== undefined) set.ASSIGN_MODE = assign;
  if (range !== undefined) { set.VCO_RANGE = range; set.TRANSPOSE = 0; }
  const out = head.map(([k, v]) => `${k}\t= ${k in set ? set[k] : v}`);
  for (let s = 0; s < S1_STEPS; s++) {
    const ns = steps[s] ?? [];
    const cells = [];
    for (let v = 0; v < S1_VOICES; v++) {
      const n = ns[v];
      cells.push(n ? `NOTE${v + 1}=${n.note} VELO${v + 1}=${n.vel} LENG${v + 1}=${n.gate}` : `NOTE${v + 1}=-1 VELO${v + 1}=0 LENG${v + 1}=0`);
    }
    out.push(`STEP_NOTE ${s + 1}\t= ${cells.join(' ')} SUBSTEP=0 PROB=10`);
  }
  for (let s = 1; s <= S1_STEPS; s++) for (let k = 1; k <= 8; k++) out.push(`STEP_MOTION ${s * 10 + k}\t= M1=-1 M2=-1 M3=-1 M4=-1 M5=-1 M6=-1 M7=-1 M8=-1 PB=-32768`);
  return out.join('\n') + '\n';
}

// An S-1 BACKUP folder from a folder picker: Map file name -> text.
export async function readS1Backup(fileList) {
  const m = new Map();
  for (const f of fileList) {
    const k = (f.webkitRelativePath || f.name).match(/S1_PTN([1-4])-(\d\d)\.PRM$/i);
    if (k && +k[2] >= 1 && +k[2] <= 16) m.set(`S1_PTN${k[1]}-${k[2]}.PRM`, await f.text());
  }
  return m;
}
export const s1HasNotes = (backup, i) => { const t = backup?.get(s1Name(i)); return !!t && /NOTE[1-4]=\d/.test(t); };

// MIDI parts -> S-1 steps on the patterns MIDI2t8's arrange() made (r.pats, r.grid, r.per, r.spb).
// Each note goes to its nearest step; a note longer than a step is written as a tie (gate 100 and
// the same note on the next steps, as the S-1 records ties), the last step's gate is what's left.
// Up to 4 notes a step: the loudest stay (held notes before new ones at the same velocity).
// maxNotes: the most notes on one step before that; busy: steps that had more than 4.
// Adds p.s1 = [per] of [{ note, vel, gate, tie, len }] to each pattern (tie: continues the note
// before; len: the note's length in steps, for the preview). Returns { notes, dropped, chords, warn }.
export function arrangeS1(song, r, ids, fromBar = 1) {
  const tps = song.ppq * 4 / r.grid, from = Math.max(0, (fromBar - 1) * r.spb), total = r.pats.length * r.per;
  const cells = [];                                                     // global step -> Map note -> entry
  const cell = (k) => (cells[k] ??= new Map());
  const notes = song.sources.filter((s) => ids.includes(s.id)).flatMap((s) => s.notes).sort((a, b) => a.tick - b.tick || a.note - b.note);
  let count = 0;
  for (const n of notes) {
    const k = Math.round(n.tick / tps) - from;
    if (k < 0 || k >= total) continue;
    const len = Math.max(0.05, n.dur / tps), vel = Math.max(1, Math.min(127, n.vel));
    const c = cell(k), old = c.get(n.note);
    if (old && !old.tie) { old.vel = Math.max(old.vel, vel); continue; }  // same note twice on a step
    if (old?.tie) { const p = cells[k - 1]?.get(n.note); if (p?.gate === 100) p.gate = 99; }   // a new attack ends the held note
    const whole = Math.max(1, Math.ceil(len - 0.05));
    c.set(n.note, { note: n.note, vel, gate: whole > 1 ? 100 : gateOf(len), tie: false, len });
    count++;
    for (let j = 1; j < whole && k + j < total; j++) {
      const d = cell(k + j), there = d.get(n.note);
      if (there) { cell(k + j - 1).get(n.note).gate = 99; break; }    // the next note of that pitch starts here
      d.set(n.note, { note: n.note, vel, gate: j === whole - 1 ? gateOf(len - j) : 100, tie: true });
    }
  }
  // Gate 100 followed by the same note reads as a tie: keep separate notes apart.
  cells.forEach((c, k) => { if (c) for (const e of c.values()) if (e.gate === 100 && !cells[k + 1]?.get(e.note)?.tie && cells[k + 1]?.has(e.note)) e.gate = 99; });
  // Polyphony: the S-1 plays 4 notes a step. maxNotes/busy: before dropping, for the page's summary.
  let dropped = 0, chords = 0, maxNotes = 0, busy = 0;
  cells.forEach((c) => { if (c) { maxNotes = Math.max(maxNotes, c.size); if (c.size > S1_VOICES) busy++; } });
  cells.forEach((c, k) => {
    if (!c || c.size <= S1_VOICES) { if (c && [...c.values()].filter((e) => !e.tie).length + [...c.values()].filter((e) => e.tie).length > 1) chords++; return; }
    chords++;
    const keep = [...c.values()].sort((a, b) => b.vel - a.vel || a.tie - b.tie).slice(0, S1_VOICES);
    for (const e of c.values()) if (!keep.includes(e)) {
      c.delete(e.note);
      if (!e.tie) dropped++;
      for (let j = k + 1; cells[j]?.get(e.note)?.tie; j++) cells[j].delete(e.note);   // and the rest of that held note
      const p = cells[k - 1]?.get(e.note); if (e.tie && p) p.gate = Math.min(p.gate, 99);
    }
  });
  r.pats.forEach((p, i) => {
    p.s1 = Array.from({ length: r.per }, (_, s) => [...(cells[i * r.per + s]?.values() ?? [])].sort((a, b) => a.note - b.note));
  });
  const warn = [];
  if (dropped) warn.push(`${dropped} S-1 note${dropped > 1 ? 's' : ''} left out: the S-1 plays up to 4 notes at a time, so the quietest notes in bigger chords were dropped.`);
  return { notes: count - dropped, dropped, chords, maxNotes, busy, warn };
}
// The most notes a part plays at once (from the MIDI file, before any step rounding).
export function maxPoly(notes) {
  const ev = notes.flatMap((n) => [[n.tick, 1], [n.tick + Math.max(1, n.dur), -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let now = 0, max = 0;
  for (const [, d] of ev) { now += d; if (now > max) max = now; }
  return max;
}
// VCO RANGE (0-5 = 64', 32', 16', 8', 4', 2'). PREVIEW_RANGE is the range the page's preview
// plays at (MIDI note numbers as written): 8', untested by ear on the S-1 (20 Dec 2026). The page's
// octave switch moves the range from there, so the notes stay as in the MIDI file.
export const RANGE_FEET = ["64'", "32'", "16'", "8'", "4'", "2'"];
export const PREVIEW_RANGE = 3;
export const rangeFor = (oct) => Math.max(0, Math.min(5, PREVIEW_RANGE + oct));
const gateOf = (steps) => Math.max(1, Math.min(99, Math.round(steps * 100)));

// The S-1 files for a result: [{ name, text }]. With a backup (Map name -> text) the download holds
// all 64 patterns, with the new ones in place; without one, only the new patterns.
// head: the sound for the new patterns; assign: ASSIGN_MODE to force (or undefined).
export function s1Files(r, { head = INIT_SOUND, assign, range, backup = null } = {}) {
  const out = new Map(backup ?? []);
  for (const p of r.pats) out.set(s1Name(p.slot), writeS1({ head, length: p.length, tempo: r.tempo, steps: p.s1, assign, range }));
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([name, text]) => ({ name, text }));
}
