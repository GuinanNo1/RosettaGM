// The EP models a project backup can be saved for. Every EP_GM converter writes through the
// shared EP writer (epwriter.js) or ep2ep.js, and both finish here: the model decides the
// backup's meta.json (the EP sample tool refuses a .ppak whose meta.json names another model:
// "SKUS does not match") and the length of each pad file. Everything else in a project
// (patterns, scenes, settings, effect, WAVs) has the same layout on the EP-133 OS 2.0.5 and the
// EP-40 OS 2.5.1 (ep_gm/docs/ep-file-formats.md).
//
// Only the EP-40 has been tested on hardware (Ian's, OS 2.5.1): an EP-133 project rewritten
// this way loaded and played perfectly (4 Dec 2026). Saving for the EP-133 and EP-1320 is
// experimental: nobody here owns one.

export const MODELS = {
  ep40: {
    label: 'EP-40 Riddim', short: 'EP-40', tested: true, padBytes: 29,
    note: '',
    // From a backup Ian saved on his EP-40 (OS 2.5.1, 3 Dec 2026).
    meta: { pak_release: '1.2.3', device_name: 'EP-40', device_sku: 'TE032AS006', device_version: '2.5.1' },
  },
  ep133: {
    label: 'EP-133 K.O. II', short: 'EP-133', tested: false, padBytes: 27,
    note: 'It needs OS 2.0.5 or later, and the EP-133 has 64 MB of sample memory (128 MB on the 128 MB edition).',
    // From an EP-133 project backup (OS 2.0.5, Feb 2026). EP-133s on OS 1.x use shorter pad,
    // settings and scenes files and are not supported.
    meta: { pak_release: '1.2.0', device_name: 'EP-133', device_sku: 'TE032AS001', device_version: '2.0.5', base_sku: 'TE032AS001' },
  },
  ep1320: {
    label: 'EP-1320 Medieval', short: 'EP-1320', tested: false, padBytes: 27,
    note: 'The EP-1320 has 32 MB of memory for your own samples.',
    // No EP-1320 backup seen yet: the SKU is known, the rest follows the EP-133 (same
    // architecture). The OS version is a placeholder.
    meta: { pak_release: '1.2.0', device_name: 'EP-1320', device_sku: 'TE032AS005', device_version: '1.0.0', base_sku: 'TE032AS005' },
  },
};
export const DEFAULT_MODEL = 'ep40';

export const modelBySku = (sku) => Object.keys(MODELS).find((k) => MODELS[k].meta.device_sku === sku);

export function getModel(key = DEFAULT_MODEL) {
  const m = MODELS[String(key).toLowerCase().replace(/[^a-z0-9]/g, '')];
  if (!m) throw new Error(`Unknown EP model "${key}" (use ${Object.keys(MODELS).join(', ')}).`);
  return m;
}

// A pad file resized for the model. Bytes 0-26 mean the same on every model; the EP-40 adds two
// bytes of unknown meaning (0 in pads we write, which the EP-40 accepts), dropped for 27-byte models.
export function fitPad(p, model) {
  if (p.length === model.padBytes) return p;
  const out = new Uint8Array(model.padBytes);
  out.set(p.subarray(0, Math.min(p.length, model.padBytes)));
  return out;
}

export const metaFor = (model) => ({
  info: 'teenage engineering - pak file', pak_version: 1, pak_type: 'project',
  ...model.meta, generated_at: new Date().toISOString(), author: 'computer',
});
