// EP project to EP project: move a project backup (.ppak) from one EP model to another, e.g. an
// EP-133 K.O. II project onto an EP-40 Riddim. The EP sample tool refuses a .ppak whose
// meta.json names another model ("SKUS does not match"); the project files themselves are
// nearly the same on every model (teenage-engineering/ep/docs/ep-file-formats.md), so this:
// - rewrites meta.json as the target model's, or leaves it out for the EP-1320 (epmodels.js);
// - fits fx_settings and settings to the target's lengths (epmodels.js);
// - resizes each pad file to the target's length (EP-133 OS 2.0.5: 27 bytes, EP-40: 29; the
//   two extra EP-40 bytes are unknown and 0 in pads Rhythm2EP writes, which the EP-40 accepts);
// - moves the samples to free sound slots from `firstSlot` (default 900), so they don't land on
//   the target's factory sounds, and points the pads at the new slots;
// - copies everything else (patterns, scenes, the rest of settings and effect) byte for byte.
// Confirmed on Ian's EP-40 (OS 2.5.1, 4 Dec 2026): an EP-133 project converted this way loaded
// and played perfectly. Saving for the EP-133 or EP-1320 is untested.
import { readZip, writeZipDeflate } from '../../../novation/circuit/js/vendor/zip.js';
import { readTar, writeTar } from './eptar.js';
import { readWav, PAD_LABEL } from './epproject.js';
import { fingerprint } from './epwriter.js';
import { MODELS, modelBySku, getModel, fitPad, fitFx, fitSettings, guessModel, metaFor } from './epmodels.js';

// Pad bytes 0-26 mean the same on the EP-133 (OS 2.0.5) and the EP-40; older EP-133 pads (26
// bytes, OS 1.2-2.0) lack a byte we haven't placed, so they are refused rather than guessed.
const KNOWN_PAD_BYTES = [27, 29];

export const VERSION = '0.2.1';
// The directions tried on hardware: EP-133 (OS 2.0.5) -> EP-40 (OS 2.5.1), 4 Dec 2026.
export const TESTED = new Set(['ep133>ep40']);

const getMeta = async (zip) => {
  const k = [...zip.keys()].find((n) => /^\/?meta\.json$/.test(n));
  if (!k) return null;   // EP PatchStudio exports have none
  return JSON.parse(new TextDecoder().decode(await zip.get(k)()));
};

// Read a .ppak: { meta (or null), model (key, from meta.json or file sizes), tarName, entries
// (tar), sounds: [{ slot, name, data }] }.
export async function readPpak(buffer) {
  const zip = readZip(buffer);
  const meta = await getMeta(zip);
  const tars = [...zip.keys()].filter((n) => /^\/?projects\/P\d+\.tar$/.test(n));
  if ((meta && meta.pak_type !== 'project') || tars.length !== 1) throw new Error('Not a single-project backup (.ppak).');
  const entries = readTar(new Uint8Array(await zip.get(tars[0])()));
  const model = guessModel(meta, new Map(entries.map((e) => [e.name, e.data])));
  const sounds = [];
  for (const [n, get] of zip) {
    const m = n.match(/^\/?sounds\/(\d{1,4}) (.*)\.wav$/i);
    if (m) sounds.push({ slot: Number(m[1]), name: m[2], data: new Uint8Array(await get()) });
  }
  return { meta, model, tarName: tars[0].replace(/^\//, ''), entries, sounds };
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
    to = MODELS[modelBySku(tmeta?.device_sku)];
    if (!to) throw new Error(`Unknown target model ${tmeta?.device_name ?? '(no meta.json)'}.`);
    meta = { ...tmeta, pak_type: 'project', generated_at: new Date().toISOString(), author: 'computer' };
  }
  const fromKey = src.model;
  if (!fromKey) throw new Error(src.meta ? `Unknown source model ${src.meta.device_name} (${src.meta.device_sku}).` : 'This backup has no meta.json and its pad files are not a known length, so its EP model is unknown.');
  const toKey = Object.keys(MODELS).find((k) => MODELS[k] === to);
  const report = {
    from: src.meta ? `${src.meta.device_name} OS ${src.meta.device_version}` : `${MODELS[fromKey].short} (by file sizes; no meta.json)`,
    to: meta ? `${meta.device_name} OS ${meta.device_version}` : to.short, model: to.short, tested: TESTED.has(`${fromKey}>${toKey}`),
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
  // Moving off the EP-40 (to the EP-133 or EP-1320), following the limits EP PatchStudio's guide
  // lists for the same move: built-in and synth sounds (slots above 999) don't exist on the
  // target, loop play mode becomes one-shot, an effect the target lacks (above 6) is turned
  // off, and settings bytes newer firmware added are dropped.
  const offEP40 = toKey !== 'ep40' && fromKey === 'ep40';
  const where = (n) => `${n.slice(5, 6).toUpperCase()}${PAD_LABEL[Number(n.slice(-2)) - 1]}`;
  const missing = [], synth = [], looped = [];
  const entries = src.entries.map((e) => {
    if (e.type !== 'file') return e;
    if (e.name === 'fx_settings') {
      const d = fitFx(e.data, to).slice();
      if (offEP40 && d[4] > 6) {
        report.warnings.push(`The master effect (type ${d[4]}) doesn't exist on the ${to.short}, so it was turned off.`);
        d[4] = 0;
      }
      return { ...e, data: d };
    }
    if (e.name === 'settings') {
      if (e.data.length > 222 && to.settingsBytes < e.data.length) report.warnings.push(`The project's settings carry ${e.data.length - 222} bytes from newer firmware, dropped for the ${to.short}.`);
      return { ...e, data: fitSettings(e.data, to) };
    }
    if (!/^pads\/[a-d]\/p\d\d$/.test(e.name)) return e;
    const p = e.data;
    if (!KNOWN_PAD_BYTES.includes(p.length)) throw new Error(`${e.name} is ${p.length} bytes; only ${KNOWN_PAD_BYTES.join(' and ')}-byte pads (EP-133 OS 2.0.5, EP-40) are understood.`);
    const out = fitPad(p, to).slice();
    const slot = p[1] | (p[2] << 8);
    if (slot > 999 && offEP40) {
      synth.push(where(e.name));
      out.fill(0, 1, 3); return { ...e, data: out };
    }
    if (slot) {
      report.pads++;
      if (slotMap.has(slot)) { const n = slotMap.get(slot); out[1] = n & 0xff; out[2] = n >> 8; }
      else if (slot <= 999) missing.push(`${where(e.name)} (${slot})`);
    }
    if (offEP40 && out[23] === 3) {
      looped.push(where(e.name));
      out[23] = 0;
    }
    return { ...e, data: out };
  });
  if (synth.length) report.warnings.push(`Pads ${synth.join(', ')} play built-in or synth sounds the ${to.short} doesn't have, so they were cleared.`);
  if (looped.length) report.warnings.push(`Pads ${looped.join(', ')} play in loop mode, which the ${to.short} may not have, so they now play one-shot (their time-stretch setting is kept).`);
  if (missing.length) report.warnings.push(`Pads ${missing.join(', ')} use sounds that aren't in the backup: on the ${to.short} they play whatever is in those slots, or nothing.`);

  const tar = writeTar(entries.map((e) => (e.type === 'dir' ? { name: e.name } : { name: e.name, data: e.data })));
  const zipEntries = [{ name: `/${src.tarName}`, data: tar }];
  for (const f of files.sort((a, b) => a.slot - b.slot)) zipEntries.push({ name: `/sounds/${f.slot} ${f.name}.wav`, data: f.data });
  if (meta) zipEntries.push({ name: '/meta.json', data: new TextEncoder().encode(JSON.stringify(meta, null, 2)) });
  return { blob: await writeZipDeflate(zipEntries), report };
}
