# EP2EP: status and handoff (4 Dec 2026)

EP2EP saves an EP project backup (`.ppak`) for another EP model: EP-133 K.O. II, EP-1320 Medieval or EP-40 Riddim. It's live at <https://guinanno1.github.io/RosettaGM/teenage-engineering/ep/ep2ep/> (v0.2), with a command line twin. Rhythm2EP's "Save for" choice uses the same model code. Format details are in `ep-file-formats.md` ("Saving for another model" and "Compared with EP PatchStudio").

## Files

| File | What it does |
|---|---|
| `js/epmodels.js` | Per model: SKU, pad / `fx_settings` / `settings` lengths, `meta.json` (none for the EP-1320), model guess from file sizes. Shared by the EP writer and EP2EP. |
| `js/ep2ep.js` | The conversion: fit the files to the target model, move samples to free slots from 900, apply the limits for moving off the EP-40, copy everything else. |
| `ep2ep/`, `js/e2e/app.js` | The page. |
| `tools/ep2ep.mjs` | `node teenage-engineering/ep/tools/ep2ep.mjs <in.ppak> [out.ppak] --model ep40\|ep133\|ep1320 [--slot 900] [--device backup.pak]` |
| `tests/ep2ep_check.mjs` | Converts three reference exports of one project to each other model and compares (all six directions pass). |

## What differs between models

The EP sample tool refuses a `.ppak` whose `meta.json` names another model ("SKUS does not match"), but it also accepts a `.ppak` with no `meta.json` at all. EP PatchStudio's exports have none. Only three file lengths differ between models; patterns, scenes and WAVs are identical.

| | EP-40 | EP-133 | EP-1320 |
|---|---|---|---|
| pad | 29 | 27 | 27 |
| `fx_settings` | 160 | 144 | 144 |
| `settings` | 222 | 222 | 220 |
| `meta.json` written | EP-40 OS 2.5.1 | EP-133 OS 2.0.5 | none |

- **Pads:** bytes 0–26 mean the same on every model. The EP-40's bytes 27–28 are unknown and are written as 0.
- **Moving off the EP-40:** these limits follow EP PatchStudio's guide.
  - Pads with built-in or synth sounds (slots above 999) are cleared.
  - Loop mode becomes one-shot.
  - A master effect above 6 is turned off.
  - Settings bytes past 222 (newer EP-40 firmware) are dropped.

## What's tested

| Direction | Status |
|---|---|
| EP-133 → EP-40 | **Confirmed on hardware:** "HSI - Eye" (EP-133 OS 2.0.5) loaded and played perfectly on Ian's EP-40 (OS 2.5.1), time-stretch and legato pads included. |
| Every other direction | **Experimental, labelled on the page:** byte for byte the same as EP PatchStudio's output apart from sound slots, but never loaded on an EP-133 or EP-1320 (Ian owns only an EP-40). The page asks users to report back. |

## Test files (not in the repo)

- **`/mnt/project-files/ep40-tests/ep2ep/EYE EP-40.ppak`:** the hardware-tested conversion. It's also in `~/Documents/Claude/EP Series/RosettaGM tests/EP2EP/` on Ian's Mac. The source is `~/Documents/Claude/EP Series/EP-133 examples/HSI - Eye.ppak`.
- **`/mnt/project-files/ep40-tests/patchstudio/`:** `ep40.ppak`, `ko.ppak` (EP-133), `med.ppak` (EP-1320). These are "Big Fun" exported by EP PatchStudio, which Ian bought for comparison. They're the inputs for `tests/ep2ep_check.mjs`; keep them out of the repo.
- **More EP-133 material:** full `.pak` backups are in `~/Documents/Claude/EP Series/EP-133 examples/` (not yet supported as input; EP2EP reads single-project `.ppak`s).

## Open / next

- Hear back from an EP-133 or EP-1320 owner, then move those directions from experimental to confirmed.
- EP-133 OS 1.x projects (26-byte pads, 220-byte settings, 612-byte scenes) are refused, because one pad byte hasn't been placed.
- Possible later step: fold EP2EP into one EP_GM converter page alongside Rhythm2EP and later readers (Tracks2EP, MIDI2EP), all through the shared writer.
