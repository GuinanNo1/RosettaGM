// EP project to EP project: move a project backup (.ppak) from one EP model to another, e.g. an
// EP-133 K.O. II project onto an EP-40 Riddim. The EP sample tool refuses a .ppak whose
// meta.json names another model ("SKUS does not match"); the project files themselves are
// nearly the same on every model (ep_gm/docs/ep-file-formats.md), so this:
// - rewrites meta.json as the target model's (epmodels.js);
// - resizes each pad file to the target's length (EP-133 OS 2.0.5: 27 bytes, EP-40: 29; the
//   two extra EP-40 bytes are unknown and 0 in pads Rhythm2EP writes, which the EP-40 accepts);
// - moves the samples to free sound slots from `firstSlot` (default 900), so they don't land on
//   the target's factory sounds, and points the pads at the new slots;
// - copies everything else (patterns, scenes, settings, effect) byte for byte.
// Confirmed on Ian's EP-40 (OS 2.5.1, 4 Dec 2026): an EP-133 project converted this way loaded
// and played perfectly. Saving for the EP-133 or EP-1320 is untested.
import { readZip, writeZipDeflate } from '../../circuitgm/js/vendor/zip.js';
import { readTar, writeTar } from './eptar.js';
import { readWav } from './epproject.js';
import { fingerprint } from './epwriter.js';
import { MODELS, modelBySku, getModel, fitPad, metaFor } from './epmodels.js';

// Pad bytes 0-26 mean the same on the EP-133 (OS 2.0.5) and the EP-40; older EP-133 pads (26
// bytes, OS 1.2-2.0) lack a byte we haven't placed, so they are refused rather than guessed.
const KNOWN_PAD_BYTES = [27, 29];

export const VERSION = '0.1';
// The directions tried on hardware: EP-133 (OS 2.0.5) -> EP-40 (OS 2.5.1), 4 Dec 2026.
export const TESTED = new Set(['ep133>ep40']);

const getMeta = async (zip) => {
  const k = [...zip.keys()].find((n) => /^\/?meta\.json$/.test(n));
  if (!k) throw new Error('No meta.json: not an EP backup.');
  return JSON.parse(new TextDecoder().decode(await zip.get(k)()));
};

// Read a .ppak: { meta, tarName, entries (tar), sounds: [{ slot, name, data }] }.
export async function readPpak(buffer) {
  const zip = readZip(buffer);
  const meta = await getMeta(zip);
  const tars = [...zip.keys()].filter((n) => /^\/?projects\/P\d+\.tar$/.test(n));
  if (meta.pak_type !== 'project' || tars.length !== 1) throw new Error('Not a single-project backup (.ppak).');
  const entries = readTar(new Uint8Array(await zip.get(tars[0])()));
  const sounds = [];
  for (const [n, get] of zip) {
    const m = n.match(/^\/?sounds\/(\d{1,4}) (.*)\.wav$/i);
    if (m) sounds.push({ slot: Number(m[1]), name: m[2], data: new Uint8Array(await get()) });
  }
  return { meta, tarName: tars[0].replace(/^\//, ''), entries, sounds };
}

// source: .ppak ArrayBuffer from any EP. target: a model key ('ep40', 'ep133', 'ep1320'), or an
// ArrayBuffer of a backup saved on the target device (only its meta.json is used). opts: firstSlot (900), deviceSounds (Map
// slot -> fingerprint, from rhythm2ep.js deviceSounds), name (a label for the renamed samples).
export async function convertPpak(source, target, opts = {}) {
  const src = await readPpak(source);
  let to, meta;
  if (typeof target === 'string') { to = getModel(target); meta = metaFor(to); }
  else {
    const tmeta = await getMeta(readZip(target));
    to = MODELS[modelBySku(tmeta.device_sku)];
    if (!to) throw new Error(`Unknown target model ${tmeta.device_name} (${tmeta.device_sku}).`);
    meta = { ...tmeta, pak_type: 'project', generated_at: new Date().toISOString(), author: 'computer' };
  }
  const fromKey = modelBySku(src.meta.device_sku);
  if (!fromKey) throw new Error(`Unknown source model ${src.meta.device_name} (${src.meta.device_sku}).`);
  const toKey = Object.keys(MODELS).find((k) => MODELS[k] === to);
  const report = {
    from: `${src.meta.device_name} OS ${src.meta.device_version}`, to: `${meta.device_name} OS ${meta.device_version}`, model: to.short, tested: TESTED.has(`${fromKey}>${toKey}`),
    warnings: [], slots: [], sampleBytes: 0, reused: 0, pads: 0,
  };

  // New sound slots: firstSlot up, skipping slots the target device already uses; a sample the
  // device already holds (same audio) keeps that slot, as the sample tool would.
  const firstSlot = opts.firstSlot ?? 900;
  const device = opts.deviceSounds ?? new Map();
  const label = (opts.name ?? '').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').trim().slice(0, 12);
  const slotMap = new Map();
  const files = [];
  let cursor = firstSlot;
  for (const s of [...src.sounds].sort((a, b) => a.slot - b.slot)) {
    let fp = null;
    try { fp = fingerprint(readWav(s.data).pcm); } catch { report.warnings.push(`Sound ${s.slot} (${s.name}) is not a PCM WAV; copied as it is.`); }
    const taken = new Set(files.map((f) => f.slot));
    let slot = fp && [...device].find(([k, f]) => k >= firstSlot && f === fp && !taken.has(k))?.[0];
    if (slot != null) report.reused++;
    else {
      while (device.has(cursor) || taken.has(cursor)) cursor++;
      if (cursor > 999) throw new Error(`Not enough free sound slots from ${firstSlot} to 999.`);
      slot = cursor++;
    }
    slotMap.set(s.slot, slot);
    const name = label && /^sample( \d+)?$/i.test(s.name) ? `${label} ${String(s.slot).padStart(3, '0')}` : s.name;
    files.push({ slot, name, data: s.data });
    report.sampleBytes += s.data.length;
    report.slots.push({ from: s.slot, to: slot, name });
  }

  // Pads: resize to the target's length and point at the new slots.
  const entries = src.entries.map((e) => {
    if (e.type !== 'file' || !/^pads\/[a-d]\/p\d\d$/.test(e.name)) return e;
    const p = e.data;
    if (!KNOWN_PAD_BYTES.includes(p.length)) throw new Error(`${e.name} is ${p.length} bytes; only ${KNOWN_PAD_BYTES.join(' and ')}-byte pads (EP-133 OS 2.0.5, EP-40) are understood.`);
    const out = fitPad(p, to).slice();
    const slot = p[1] | (p[2] << 8);
    if (slot) {
      report.pads++;
      if (slotMap.has(slot)) { const n = slotMap.get(slot); out[1] = n & 0xff; out[2] = n >> 8; }
      else report.warnings.push(`${e.name.slice(5)} uses sound ${slot}, which is not in the backup: on the ${to.short} it will play whatever is in slot ${slot}.`);
    }
    return { ...e, data: out };
  });
  for (const e of entries) if (e.type === 'file' && /^settings$/.test(e.name) && e.data.length !== 222) report.warnings.push(`settings is ${e.data.length} bytes (222 expected).`);

  const tar = writeTar(entries.map((e) => (e.type === 'dir' ? { name: e.name } : { name: e.name, data: e.data })));
  const zipEntries = [{ name: `/${src.tarName}`, data: tar }];
  for (const f of files.sort((a, b) => a.slot - b.slot)) zipEntries.push({ name: `/sounds/${f.slot} ${f.name}.wav`, data: f.data });
  zipEntries.push({ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta, null, 2)) });
  return { blob: await writeZipDeflate(zipEntries), report };
}
