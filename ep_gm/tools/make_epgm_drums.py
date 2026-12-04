"""EP_GM drum kits: RhythmDrumGM's eight GM kits (GeneralUser GS, 16 sounds each) for the EP.

    python3 ep_gm/tools/make_epgm_drums.py        (from the repo root)

Copies the 128 drum samples from circuitgm/rhythmgm/RhythmDrumGM_SD.zip (16-bit WAVs, made from
GeneralUser GS by circuitgm's tools) to ep_gm/pack/EP_GM/drums/ and writes
ep_gm/data/epgm-drums.json: { kits: [{ name, gs_program, sounds: [{ role, hit, note, file,
seconds }] }] }. MIDI2EP plays a MIDI file's drum channel with one kit, one pad per kit sound;
a drum note the kit lacks plays the nearest sound of its kind (circuitgm/js/m2r/engine.js drumMap).
"""
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'circuitgm', 'rhythmgm')
OUT = os.path.join(ROOT, 'ep_gm', 'pack', 'EP_GM', 'drums')


def main():
    meta = json.load(open(os.path.join(SRC, 'rhythmdrumgm_samples.json')))
    z = zipfile.ZipFile(os.path.join(SRC, 'RhythmDrumGM_SD.zip'))
    pcm = {os.path.basename(n).split('__', 1)[-1]: n for n in z.namelist() if n.lower().endswith('.wav')}
    os.makedirs(OUT, exist_ok=True)
    kits = {}
    for s in meta['samples']:
        src = pcm[s['name'] + '.wav']
        fname = s['file']
        with open(os.path.join(OUT, fname), 'wb') as f:
            f.write(z.read(src))
        k = kits.setdefault(s['kit'], {'name': s['kit'], 'gs_program': s['gs_program'], 'sounds': []})
        k['sounds'].append({'role': s['role'], 'hit': s['hit'], 'note': s['note'], 'file': f'drums/{fname}', 'seconds': s['seconds']})
    out = {'pack': 'EP_GM drums', 'source': 'GeneralUser GS by S. Christian Collins (via RhythmDrumGM)', 'kits': list(kits.values())}
    with open(os.path.join(ROOT, 'ep_gm', 'data', 'epgm-drums.json'), 'w') as f:
        f.write(json.dumps(out, indent=1) + '\n')
    print(f'{len(kits)} kits, {sum(len(k["sounds"]) for k in kits.values())} sounds')


if __name__ == '__main__':
    main()
