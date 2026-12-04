// EP_GM full backup: an EP-40 system backup (.pak) whose sound slots hold the whole EP_GM set.
//
//   node ep_gm/tools/make_epgm_backup.mjs [out.pak] [songs folder]     (from the repo root)
//
// Sound slots 001-128: GM programs 1-128 ("001 Grand Piano" ... "128 Gunshot"), each an EP-40
// multisample with its key ranges and sustain loops. Slots 129-256: the eight EP_GM drum kits,
// all 16 sounds of each (Std, Room, Power, Elec, 808, Jazz, Brush, Orch; "129 Std Kick" ...).
// Projects P01-P09: with a songs folder, its first nine MIDI files (sorted by name) converted
// by MIDI2EP, one per project; GIO-1's nine songs (Ian's M-Vave FM-1 firmware) get the
// instruments in GIO_SOUNDS. Without one (or for projects past the last song), starter layouts
// (PROJECTS below). Every pad points at the slots above.
//
// A .pak is the layout the EP sample tool writes for a device backup (ep-file-formats.md,
// "Backups"): /meta.json (pak_type "user"), /projects/P01.tar ... P09.tar, /sounds/NNN name.wav.
// Restoring it replaces every user sound and project on the device.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseMidi } from '../../circuitgm/js/midifile.js';
import { midiSong, midiGroups } from '../js/sources/midi.js';
import { writeZipDeflate, readZip } from '../../circuitgm/js/vendor/zip.js';
import { templateFromData } from '../js/rhythm2ep.js';
import { songToEP, fingerprint } from '../js/epwriter.js';
import { readWav, epWav } from '../js/epproject.js';
import { getModel, metaFor } from '../js/epmodels.js';
import { starterSong, STARTERS } from '../js/epgm-pack.js';

const out = process.argv[2] ?? 'EP_GM full backup EP-40.pak';
const songsDir = process.argv[3];
const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const gm = json('../data/epgm-manifest.json'), drums = json('../data/epgm-drums.json');
const template = templateFromData(json('../data/ep40-template.json'));
const loadFile = async (f) => new Uint8Array(readFileSync(new URL(`../pack/EP_GM/${f}`, import.meta.url)));
const model = getModel('ep40');

const kit = (k) => ({ kind: 'kit', kit: k });
const inst = (programs) => ({ kind: 'inst', programs });
const empty = () => [inst([]), inst([]), inst([]), inst([])];
// Project starters until the demo songs arrive.
export const PROJECTS = [
  { name: 'Band and synths', groups: STARTERS.band.groups },
  { name: 'Orchestra', groups: STARTERS.orchestra.groups },
  { name: 'Kits Std Room Power Elec', groups: [kit(0), kit(1), kit(2), kit(3)] },
  { name: 'Kits 808 Jazz Brush Orch', groups: [kit(4), kit(5), kit(6), kit(7)] },
  { name: 'Keys and organs', groups: [inst([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), inst([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]), kit(0), kit(5)] },
  { name: 'Guitars and basses', groups: [inst([25, 26, 27, 28, 29, 30, 31, 32, 105, 106, 107, 108]), inst([33, 34, 35, 36, 37, 38, 39, 40, 44]), kit(1), kit(2)] },
  { name: 'Synth leads and pads', groups: [inst([81, 82, 83, 84, 85, 86, 87, 88]), inst([89, 90, 91, 92, 93, 94, 95, 96]), inst([97, 98, 99, 100, 101, 102, 103, 104]), kit(3)] },
  { name: 'World and percussion', groups: [inst([105, 106, 107, 108, 109, 110, 111, 112]), inst([113, 114, 115, 116, 117, 118, 119, 12, 13, 14]), inst([65, 66, 67, 68, 72, 73, 74, 75, 76, 77, 78, 79]), kit(4)] },
  { name: 'Empty', groups: empty() },
];

// GIO-1's songs carry no program changes; its sound names (GIO-1-songs.md) to EP_GM programs.
// Channels: bass 1, pad 2, lead 3, drums 10.
const GIO_PAD = { Saws: 91, Strings: 49, Choir: 53 };
const GIO_LEAD = { Odyssey: 82, Mini: 81, Synthi: 85, Theremin: 86, Robot: 87, 'FM Lead': 84 };
export const GIO_SOUNDS = {
  Feel: ['Saws', 'Odyssey'], Gio: ['Strings', 'Mini'], Mutant: ['Choir', 'Synthi'], Heaven: ['Choir', 'Odyssey'],
  TickTock: ['Saws', 'Synthi'], Energy: ['Saws', 'Mini'], Fly: ['Strings', 'Theremin'], Lover: ['Strings', 'Robot'],
  Express: ['Strings', 'FM Lead'],
};
const GIO_KIT = 4;   // 808

// All 256 sounds, by slot.
const sounds = [];
for (const i of gm.instruments) sounds.push({ slot: i.program, name: i.file.replace(/^inst\/\d+ /, '').replace(/\.wav$/, ''), file: i.file });
drums.kits.forEach((k) => k.sounds.forEach((s) => sounds.push({ slot: 129 + sounds.length - 128, name: s.file.replace(/^drums\/\d+ /, '').replace(/\.wav$/, ''), file: s.file })));
if (sounds.length !== 256 || sounds.some((s, n) => s.slot !== n + 1)) throw new Error(`Expected slots 1-256, got ${sounds.length} sounds.`);

const device = new Map();
const entries = [];
let bytes = 0;
for (const s of sounds) {
  const wav = readWav(await loadFile(s.file));
  if (wav.format !== 1 || wav.bits !== 16) throw new Error(`${s.file}: not 16-bit PCM.`);
  device.set(s.slot, fingerprint(wav.pcm));
  const multi = wav.tnge?.['sample.mode'] === 'multi' && wav.tnge.regions?.length ? wav.tnge.regions : null;
  const data = epWav({
    channels: wav.channels, rate: wav.rate, pcm: wav.pcm,
    ...(multi ? { playmode: 'key', tnge: { 'sample.mode': 'multi', regions: multi, 'envelope.release': wav.tnge['envelope.release'] ?? 255 } } : {}),
  });
  bytes += data.length;
  entries.push({ name: `/sounds/${String(s.slot).padStart(3, '0')} ${s.name}.wav`, data });
}

// Projects: built by the EP writer with every sample matched to its slot above.
const projects = [];
const midiFiles = songsDir ? readdirSync(songsDir).filter((f) => /\.midi?$/i.test(f)).sort().slice(0, 9) : [];
const gmSrc = { instruments: gm.instruments, load: (i) => loadFile(i.file) };
const kitSrc = { kits: drums.kits, load: (x) => loadFile(x.file) };
function midiProject(file) {
  const midi = parseMidi(readFileSync(join(songsDir, file)));
  const name = file.replace(/\.midi?$/i, '').replace(/^\d+[-_ ]*/, '');
  const gio = GIO_SOUNDS[name];
  const programs = {};
  if (gio) for (const src of midi.sources) if (!src.isDrum) programs[src.id] = [39, GIO_PAD[gio[0]], GIO_LEAD[gio[1]]][src.channel] ?? null;
  const { song, warnings } = midiSong(midi, { gm: gmSrc, drums: kitSrc, name, programs, ...(gio ? { kit: GIO_KIT } : {}) });
  return { song, groups: midiGroups(song), name, warnings };
}
for (let n = 0; n < 9; n++) {
  const p = n < midiFiles.length ? midiProject(midiFiles[n]) : { ...PROJECTS[n], ...starterSong(PROJECTS[n].groups, gm, drums, loadFile) };
  const { song, groups } = p;
  song.name = p.name;
  for (const w of p.warnings ?? []) console.log(`  ${p.name}: ${w}`);
  // A program on two pads is one sound (the writer gives each song sound its own slot).
  const first = new Map();
  song.sounds.forEach((x, k) => { const key = x.gm ?? x.name; if (!first.has(key)) first.set(key, k); });
  for (const h of song.hits) h.sound = first.get(song.sounds[h.sound].gm ?? song.sounds[h.sound].name);
  const { blob, report } = await songToEP(song, template, { model: 'ep40', groups, fx: 'none', firstSlot: 1, deviceSounds: device });
  if (report.pads.some((x) => x.slot > 256)) throw new Error(`${p.name}: a sample did not match a backup slot.`);
  const zip = readZip(await blob.arrayBuffer());
  const tar = new Uint8Array(await zip.get('/projects/P01.tar')());
  projects.push({ name: `/projects/P${String(n + 1).padStart(2, '0')}.tar`, data: tar });
  for (const w of report.warnings) console.log(`  ${p.name}: ${w}`);
  console.log(`P${String(n + 1).padStart(2, '0')} ${p.name}: ${report.tempo} BPM, ${report.scenes} scenes, ${report.notes} notes, ${report.pads.length} pads, slots ${[...new Set(report.pads.map((x) => x.slot))].sort((a, b) => a - b).join(' ') || 'none'}`);
}

const meta = { ...metaFor(model), pak_type: 'user' };
const zipBytes = await writeZipDeflate([{ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta)) }, ...projects, ...entries]);
writeFileSync(out, new Uint8Array(zipBytes instanceof Blob ? await zipBytes.arrayBuffer() : zipBytes));
console.log(`${out}: ${sounds.length} sounds (${(bytes / 1e6).toFixed(1)} MB of WAVs), ${projects.length} projects.`);
