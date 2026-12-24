// Rhythm2EP: a Circuit Rhythm project -> an EP-40 project backup (.ppak) with its samples.
// The Rhythm is read into the EP writer's song model (sources/rhythm.js) and written by
// epwriter.js, which other converters to the EP will share. See epwriter.js for the layout.
import { readZip } from '../../../novation/circuit/js/vendor/zip.js';
import { readTar } from './eptar.js';
import { readWav } from './epproject.js';
import { songToEP, fingerprint } from './epwriter.js';
import { rhythmSong } from './sources/rhythm.js';

export const VERSION = '0.23.1';

// The parts of a device-saved EP-40 project backup that we copy rather than invent.
export async function loadTemplate(buffer) {
  const zip = readZip(buffer);
  const metaGet = zip.get('/meta.json') ?? zip.get('meta.json');
  const tarName = [...zip.keys()].find((n) => /projects\/P\d\d\.tar$/.test(n));
  if (!metaGet || !tarName) throw new Error('The template is not an EP project backup (.ppak).');
  const meta = JSON.parse(new TextDecoder().decode(await metaGet()));
  if (meta.device_sku !== 'TE032AS006') throw new Error(`The template is from ${meta.device_name ?? 'another device'}; Rhythm2EP writes EP-40 projects.`);
  const files = new Map(readTar(new Uint8Array(await zip.get(tarName)())).map((e) => [e.name, e.data]));
  for (const need of ['settings', 'scenes']) if (!files.get(need)?.length) throw new Error(`The template has no ${need} file; save it from a project with at least one scene.`);
  return { meta, settings: files.get('settings'), scenes: files.get('scenes'), fx: files.get('fx_settings') ?? null };
}

// The built-in template (teenage-engineering/ep/data/ep40-template.json), so no EP-40 backup is needed.
export function templateFromData(json) {
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return { meta: json.meta, settings: bytes(json.settings), scenes: bytes(json.scenes), fx: bytes(json.fx_settings) };
}

// The sounds on a device, from backups saved from it (a full .pak lists every sound; a project
// .ppak only its own): Map slot -> fingerprint of the sample data. Pass it as opts.deviceSounds:
// samples already on the device (in a slot from firstSlot up) reuse their slot, and new ones go
// only into free slots. Otherwise the sample tool puts a sample whose slot is taken by a
// different sound in some other free slot, which can be a factory slot below 900.
export async function deviceSounds(buffer) {
  const out = new Map();
  const zip = readZip(buffer);
  for (const [name, get] of zip) {
    const m = name.match(/^\/?sounds\/(\d{1,4})[ .]/);
    if (!m) continue;
    try { out.set(Number(m[1]), fingerprint(readWav(new Uint8Array(await get())).pcm)); } catch { out.set(Number(m[1]), null); }
  }
  return out;
}
// pack: from novation/circuit/js/pack.js loadPack; entry: one of pack.projects. opts as songToEP's,
// plus order and sceneMutes. Returns { blob, report }.
export async function rhythmToEP(pack, entry, template, opts = {}) {
  return songToEP(rhythmSong(pack, entry, opts), template, opts);
}
