// The EP models a project backup can be saved for. Every EP_GM converter writes through the
// shared EP writer (epwriter.js) or ep2ep.js, and both finish here: the model decides the
// backup's meta.json (the EP sample tool refuses a .ppak whose meta.json names another model:
// "SKUS does not match") and the length of each pad file. Everything else in a project
// (patterns, scenes, settings, effect, WAVs) has the same layout on the EP-133 OS 2.0.5 and the
// EP-40 OS 2.5.1 (teenage-engineering/ep/docs/ep-file-formats.md).
//
// Layout per model, matched against the same project exported by EP PatchStudio (a commercial
// tool) for all three models (4 Dec 2026): pads 29 bytes on the EP-40 and 27 on the others
// (bytes 0-26 identical); fx_settings 160 bytes on the EP-40 and the first 144 of them on the
// others; settings 222 bytes, and the first 220 on the EP-1320; scenes, patterns and WAVs
// unchanged. (A real EP-133 OS 2.0.5 backup has a 160-byte fx_settings; the first 144 bytes
// hold the effect and all knobs, so the shorter file is the safe one for any EP-133 OS.)
//
// Only the EP-40 has been tested on hardware (Ian's, OS 2.5.1): an EP-133 project rewritten
// this way loaded and played perfectly (4 Dec 2026). Saving for the EP-133 and EP-1320 is
// experimental: nobody here owns one.

export const MODELS = {
  ep40: {
    label: 'EP-40 Riddim', short: 'EP-40', tested: true, sku: 'TE032AS006', padBytes: 29, fxBytes: 160, settingsBytes: 222,
    // Multisampled sounds (key-range regions with sustain loops): the EP-40's own factory sounds
    // use them; EP-133 OS 2.0.5 sound files have no sample.mode at all.
    multi: true,
    note: '',
    // From a backup Ian saved on his EP-40 (OS 2.5.1, 3 Dec 2026).
    meta: { pak_release: '1.2.3', device_name: 'EP-40', device_sku: 'TE032AS006', device_version: '2.5.1' },
  },
  ep133: {
    label: 'EP-133 K.O. II', short: 'EP-133', tested: false, sku: 'TE032AS001', padBytes: 27, fxBytes: 144, settingsBytes: 222,
    note: 'It needs OS 2.0.5 or later, and the EP-133 has 64 MB of sample memory (128 MB on the 128 MB edition).',
    // From an EP-133 project backup (OS 2.0.5, Feb 2026). EP-133s on OS 1.x use shorter pad,
    // settings and scenes files and are not supported.
    meta: { pak_release: '1.2.0', device_name: 'EP-133', device_sku: 'TE032AS001', device_version: '2.0.5', base_sku: 'TE032AS001' },
  },
  ep1320: {
    label: 'EP-1320 Medieval', short: 'EP-1320', tested: false, sku: 'TE032AS005', padBytes: 27, fxBytes: 144, settingsBytes: 220,
    note: 'The EP-1320 has 32 MB of memory for your own samples.',
    // TE's product page says many EP-1320 sounds are multisamples. A user-made Medieval set (Ian's "Medieval-DBT", 4 Dec 2026), multisamples with sustain loops
    // in the EP-40's layout, is said by its maker to play on the EP-1320 (demoed on an EP-40), so
    // EP_GM's multisamples are written as they are. Unconfirmed on a real EP-1320.
    multi: true,
    // No EP-1320 backup seen yet, so no meta.json is written (its OS version is unknown). EP
    // PatchStudio's .ppak exports carry no meta.json for any model (4 Dec 2026).
    meta: null,
  },
};
export const DEFAULT_MODEL = 'ep40';

export const modelBySku = (sku) => Object.keys(MODELS).find((k) => MODELS[k].sku === sku);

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

// The tail an EP-40 adds to a shorter fx_settings (floats 34-37 as every EP-40 backup we have
// holds them) and to a 220-byte settings file (bytes 220-221 as in EP PatchStudio's EP-40 file).
const FX_TAIL_EP40 = new Uint8Array(new Float32Array([0, 0.5, -0, -0]).buffer);
const SETTINGS_TAIL = [0, 1];

export function fitFx(fx, model) {
  if (fx.length === model.fxBytes) return fx;
  const out = new Uint8Array(model.fxBytes);
  out.set(fx.subarray(0, Math.min(fx.length, model.fxBytes)));
  if (fx.length === 144 && model.fxBytes === 160) out.set(FX_TAIL_EP40, 144);
  return out;
}

export function fitSettings(st, model) {
  if (st.length === model.settingsBytes) return st;
  const out = new Uint8Array(model.settingsBytes);
  out.set(st.subarray(0, Math.min(st.length, model.settingsBytes)));
  for (let i = st.length; i < model.settingsBytes && i - 220 < SETTINGS_TAIL.length; i++) if (i >= 220) out[i] = SETTINGS_TAIL[i - 220];
  return out;
}

// The model a project came from, by its meta.json, or else by its file lengths (EP PatchStudio
// exports have no meta.json): 29-byte pads = EP-40; 27-byte pads with 220-byte settings = EP-1320.
export function guessModel(meta, files) {
  if (meta?.device_sku) return modelBySku(meta.device_sku);
  const pad = files.get('pads/a/p01')?.length;
  if (pad === 29) return 'ep40';
  if (pad === 27) return files.get('settings')?.length === 220 ? 'ep1320' : 'ep133';
  return undefined;
}

// meta.json for the model, or null when none should be written.
export const metaFor = (model) => (model.meta ? {
  info: 'teenage engineering - pak file', pak_version: 1, pak_type: 'project',
  ...model.meta, generated_at: new Date().toISOString(), author: 'computer',
} : null);
