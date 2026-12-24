// EP_GM full backup: an EP-40 system backup (.pak) whose sound slots hold the whole EP_GM set,
// built in the browser (EP_GM pack page) or by tools/make_epgm_backup.mjs.
//
// Sound slots 001-128: GM programs 1-128 ("001 Grand Piano" ... "128 Gunshot"), each an EP-40
// multisample with its key ranges and sustain loops. Slots 129-256: the eight EP_GM drum kits,
// all 16 sounds of each (Std 129-144, Room, Power, Elec, 808, Jazz, Brush, Orch 241-256).
// Projects P01-P09: the EP projects given (.ppak, ppakProject) then empty projects (Ian, 5 Dec 2026);
// or without them, the songs given (MIDI files, converted as MIDI2EP does), then starter layouts
// (PROJECTS) for the rest. Every pad points at the slots above.
//
// A .pak is the layout the EP sample tool writes for a device backup (ep-file-formats.md,
// "Backups"): /meta.json (pak_type "user"), /projects/P01.tar ... P09.tar, /sounds/NNN name.wav.
// Restoring it replaces every user sound and project on the device.
import { writeZipDeflate, readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { parseMidi, inMainMeter } from '../../../novation/circuit/js/midifile.js?v=20261224mt';
import { songToEP, fingerprint } from './epwriter.js';
import { readWav, epWav, readTempo, readPad, PAD_LABEL } from './epproject.js';
import { getModel, metaFor } from './epmodels.js';
import { midiSong, midiGroups } from './sources/midi.js?v=20261224mt';
import { starterSong, STARTERS } from './epgm-starters.js';
import { readTar, writeTar } from './eptar.js';

export const SLOTS = 256;

const kit = (k) => ({ kind: 'kit', kit: k });
const inst = (programs) => ({ kind: 'inst', programs });
// Starter layouts for projects without a song.
export const PROJECTS = [
  { name: 'Band and synths', groups: STARTERS.band.groups },
  { name: 'Orchestra', groups: STARTERS.orchestra.groups },
  { name: 'Kits Std Room Power Elec', groups: [kit(0), kit(1), kit(2), kit(3)] },
  { name: 'Kits 808 Jazz Brush Orch', groups: [kit(4), kit(5), kit(6), kit(7)] },
  { name: 'Keys and organs', groups: [inst([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), inst([13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]), kit(0), kit(5)] },
  { name: 'Guitars and basses', groups: [inst([25, 26, 27, 28, 29, 30, 31, 32, 105, 106, 107, 108]), inst([33, 34, 35, 36, 37, 38, 39, 40, 44]), kit(1), kit(2)] },
  { name: 'Synth leads and pads', groups: [inst([81, 82, 83, 84, 85, 86, 87, 88]), inst([89, 90, 91, 92, 93, 94, 95, 96]), inst([97, 98, 99, 100, 101, 102, 103, 104]), kit(3)] },
  { name: 'World and percussion', groups: [inst([105, 106, 107, 108, 109, 110, 111, 112]), inst([113, 114, 115, 116, 117, 118, 119, 12, 13, 14]), inst([65, 66, 67, 68, 72, 73, 74, 75, 76, 77, 78, 79]), kit(4)] },
  { name: 'Empty', groups: [inst([]), inst([]), inst([]), inst([])] },
];

// GIO-1's nine songs (Ian's M-Vave FM-1 firmware; private, kept off the site and out of the repo)
// carry no program changes; its sound
// names (GIO-1-songs.md) to EP_GM programs. Channels: bass 1, pad 2, lead 3, drums 10.
const GIO_PAD = { Saws: 91, Strings: 49, Choir: 53 };
const GIO_LEAD = { Odyssey: 82, Mini: 81, Synthi: 85, Theremin: 86, Robot: 87, 'FM Lead': 84 };
export const GIO_SOUNDS = {
  Feel: ['Saws', 'Odyssey'], Gio: ['Strings', 'Mini'], Mutant: ['Choir', 'Synthi'], Heaven: ['Choir', 'Odyssey'],
  TickTock: ['Saws', 'Synthi'], Energy: ['Saws', 'Mini'], Fly: ['Strings', 'Theremin'], Lover: ['Strings', 'Robot'],
  Express: ['Strings', 'FM Lead'],
};
const GIO_KIT = 4;   // 808

// The 256 sounds, by slot: { slot, name, file }.
export function backupSounds(gm, drums) {
  const sounds = gm.instruments.map((i) => ({ slot: i.program, name: i.file.replace(/^inst\/\d+ /, '').replace(/\.wav$/, ''), file: i.file }));
  drums.kits.forEach((k) => k.sounds.forEach((s) => sounds.push({ slot: sounds.length + 1, name: s.file.replace(/^drums\/\d+ /, '').replace(/\.wav$/, ''), file: s.file })));
  if (sounds.length !== SLOTS || sounds.some((s, n) => s.slot !== n + 1)) throw new Error(`Expected sound slots 1-${SLOTS}, got ${sounds.length} sounds.`);
  return sounds;
}

function midiProject(file, bytes, gm, drums, loadFile) {
  const midi = inMainMeter(parseMidi(bytes));
  const name = file.replace(/\.midi?$/i, '').replace(/^\d+[-_ ]*/, '');
  const gio = GIO_SOUNDS[name];
  const programs = {};
  if (gio) for (const src of midi.sources) if (!src.isDrum) programs[src.id] = [39, GIO_PAD[gio[0]], GIO_LEAD[gio[1]]][src.channel] ?? null;
  const { song, warnings } = midiSong(midi, {
    gm: { instruments: gm.instruments, load: (i) => loadFile(i.file) }, drums: { kits: drums.kits, load: (x) => loadFile(x.file) },
    name, programs, ...(gio ? { kit: GIO_KIT } : {}),
  });
  return { song, groups: midiGroups(song), name, warnings, gio: !!gio };
}

// An EP project backup (.ppak) whose pads play EP_GM sounds (as MIDI2EP writes them, "EP_GM 006
// E.Piano 2" or "Jazz Shaker" in any slot) moved onto the backup's slots: each pad points at the
// backup's copy of its sound, its trim set to that copy's length; patterns, scenes, settings and
// effect are kept byte for byte. A pad whose sound isn't EP_GM is refused.
// sounds: backupSounds(); frames: Map slot -> frames of the backup's WAV.
export function ppakProject(bytes, sounds, frames) {
  const zip = readZip(bytes instanceof Uint8Array ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
  const tarName = [...zip.keys()].find((n) => /^\/?projects\/P\d+\.tar$/.test(n));
  if (!tarName) throw new Error('Not an EP project backup (.ppak).');
  const names = new Map();   // ppak slot -> sound name
  for (const n of zip.keys()) { const m = n.match(/^\/?sounds\/(\d+) (.*)\.wav$/i); if (m) names.set(Number(m[1]), m[2]); }
  const bySlotName = new Map(sounds.map((x) => [x.name.toLowerCase(), x.slot]));
  const target = (slot) => {
    const n = (names.get(slot) ?? '').toLowerCase().trim();
    const m = n.match(/^ep_gm (\d{3}) /);
    if (m) return Number(m[1]);
    return bySlotName.get(n.replace(/^ep_gm /, '')) ?? null;
  };
  return zip.get(tarName)().then((tar) => {
    const moved = [];
    const entries = readTar(new Uint8Array(tar)).map((e) => {
      if (e.type !== 'file' || !/^pads\/[a-d]\/p\d\d$/.test(e.name)) return e;
      const d = e.data.slice();
      const slot = d[1] | (d[2] << 8);
      if (!slot) return { ...e, data: d };
      const to = target(slot);
      if (!to) throw new Error(`Pad ${e.name} plays sound ${slot} (${names.get(slot) ?? 'not in the backup'}), which isn't an EP_GM sound.`);
      const f = frames.get(to);
      d[1] = to & 0xff; d[2] = to >> 8;
      d.fill(0, 4, 8);
      d[8] = f & 0xff; d[9] = (f >> 8) & 0xff; d[10] = (f >> 16) & 0xff; d[11] = (f >>> 24) & 0xff;
      moved.push({ pad: e.name.slice(5), from: slot, to, name: names.get(slot) });
      return { ...e, data: d };
    });
    // A report in the shape the pad maps read (songToEP's): each pad, its sound and play mode.
    const settings = entries.find((e) => e.name === 'settings')?.data;
    const pads = entries.filter((e) => e.type === 'file' && /^pads\/[a-d]\/p\d\d$/.test(e.name) && (e.data[1] | e.data[2]))
      .map((e) => {
        const p = readPad(e.data);
        return { pad: `${e.name[5].toUpperCase()}${PAD_LABEL[Number(e.name.slice(-2)) - 1]}`, slot: p.sound, sample: sounds[p.sound - 1]?.name ?? `sound ${p.sound}`, mode: p.mode };
      });
    const report = { tempo: settings ? readTempo(settings) : 120, pads, warnings: [] };
    return { tar: writeTar(entries.map((e) => (e.type === 'dir' ? { name: e.name } : { name: e.name, data: e.data }))), moved, report };
  });
}

// opts: { gm, drums, template, loadFile(file) -> Promise<Uint8Array>, songs: [{ file, bytes }],
// projects: [{ name, bytes }] (.ppak projects for P01 onwards, see ppakProject; then empty
// projects instead of the starter layouts), empty (true: empty projects instead of the starter
// layouts, as the pack page builds it since 5 Dec 2026), onProgress(text) }. Returns { blob, projects: [{ name, report, kind }], soundBytes }.
export async function buildBackup({ gm, drums, template, loadFile, songs = [], projects: given = [], empty = false, onProgress = () => {} }) {
  const model = getModel('ep40');
  const sounds = backupSounds(gm, drums);
  const device = new Map();
  const frames = new Map();
  const entries = [];
  let soundBytes = 0;
  for (const [n, s] of sounds.entries()) {
    if (n % 16 === 0) onProgress(`Preparing sounds ${n + 1}-${Math.min(n + 16, sounds.length)} of ${sounds.length}…`);
    const wav = readWav(await loadFile(s.file));
    if (wav.format !== 1 || wav.bits !== 16) throw new Error(`${s.file}: not 16-bit PCM.`);
    device.set(s.slot, fingerprint(wav.pcm));
    frames.set(s.slot, wav.pcm.length / (2 * wav.channels));
    const multi = wav.tnge?.['sample.mode'] === 'multi' && wav.tnge.regions?.length ? wav.tnge.regions : null;
    const data = epWav({
      channels: wav.channels, rate: wav.rate, pcm: wav.pcm,
      ...(multi ? { playmode: 'key', tnge: { 'sample.mode': 'multi', regions: multi, 'envelope.release': wav.tnge['envelope.release'] ?? 255 } } : {}),
    });
    soundBytes += data.length;
    entries.push({ name: `/sounds/${String(s.slot).padStart(3, '0')} ${s.name}.wav`, data });
  }

  const projects = [];
  const tars = [];
  for (let n = 0; n < 9; n++) {
    onProgress(`Building project ${n + 1} of 9…`);
    const blank = empty || given.length > 0;
    if (given.length) {
      const tar = `/projects/P${String(n + 1).padStart(2, '0')}.tar`;
      if (n < given.length) {
        const { tar: data, moved, report } = await ppakProject(given[n].bytes, sounds, frames);
        tars.push({ name: tar, data });
        projects.push({ name: given[n].name, kind: 'project', moved, report });
        continue;
      }
    }
    const p = blank ? { ...PROJECTS[8], ...starterSong(PROJECTS[8].groups, gm, drums, loadFile), kind: 'starter' } : n < songs.length
      ? { ...midiProject(songs[n].file, songs[n].bytes, gm, drums, loadFile), kind: 'song' }
      : { ...PROJECTS[n], ...starterSong(PROJECTS[n].groups, gm, drums, loadFile), kind: 'starter' };
    const { song, groups } = p;
    song.name = p.name;
    if (p.kind === 'starter') {
      // A program on two pads is one sound (the writer gives each song sound its own slot).
      const first = new Map();
      song.sounds.forEach((x, k) => { const key = x.gm ?? x.name; if (!first.has(key)) first.set(key, k); });
      for (const h of song.hits) h.sound = first.get(song.sounds[h.sound].gm ?? song.sounds[h.sound].name);
    }
    const { blob, report } = await songToEP(song, template, { model: 'ep40', groups, fx: p.kind === 'song' ? undefined : 'none', firstSlot: 1, deviceSounds: device });
    if (report.pads.some((x) => x.slot > SLOTS)) throw new Error(`${p.name}: a sample did not match a backup slot.`);
    report.warnings = [...(p.warnings ?? []), ...report.warnings.filter((w) => !/device backup/i.test(w))];
    const zip = readZip(await blob.arrayBuffer());
    tars.push({ name: `/projects/P${String(n + 1).padStart(2, '0')}.tar`, data: new Uint8Array(await zip.get('/projects/P01.tar')()) });
    projects.push({ name: p.name, report, kind: p.kind, gio: p.gio });
  }

  onProgress('Packing the backup…');
  const meta = { ...metaFor(model), pak_type: 'user' };
  const blob = await writeZipDeflate([{ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta)) }, ...tars, ...entries]);
  return { blob, projects, soundBytes };
}
