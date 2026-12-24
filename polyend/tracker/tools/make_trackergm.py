#!/usr/bin/env python3
"""Make TrackerGM's data from GeneralUser GS: drum kits, and each instrument's level and release.

    python3 polyend/tracker/tools/make_trackergm.py /path/to/GeneralUser-GS.sf2

TrackerGM plays the EP_GM recordings (teenage-engineering/ep/pack/EP_GM/inst/, GeneralUser GS through
FluidSynth, one WAV per GM program with its key ranges and loops); js/tgm.js cuts them into .pti
files. Those WAVs are all normalised, so this measures what a GM player would add:

- data/trackergm.json "programs": per program, the release (ms) and each key range's gain in dB that
  brings its EP_GM recording back to FluidSynth's level at velocity 100.
- pack/kits/NNN <kit>.wav: the GM drums (notes 35 to 81) of the eight GeneralUser kits, mono, one after
  another, with each drum's first frame in data/trackergm.json "kits" (Beat Slice slices).

Needs the fluidsynth command, numpy, scipy and mido. Part of RosettaGM (MPL-2.0). Samples: GeneralUser GS by
S. Christian Collins.
"""
import json
import os
import struct
import sys
import wave
from concurrent.futures import ThreadPoolExecutor

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FAMILY = os.path.dirname(HERE)
ROOT = os.path.dirname(os.path.dirname(FAMILY))
sys.path.insert(0, os.path.join(ROOT, 'teenage-engineering', 'ep', 'tools'))
sys.path.insert(0, os.path.join(ROOT, 'ableton', 'move', 'tools'))
from fsrender import render  # noqa: E402
from sf2 import SF2, gname  # noqa: E402

SR = 44100
EPGM = os.path.join(ROOT, 'teenage-engineering', 'ep')
KITS = [(0, 'Standard'), (8, 'Room'), (16, 'Power'), (24, 'Electronic'), (25, '808'), (32, 'Jazz'), (40, 'Brush'), (48, 'Orchestra')]
NOTES = list(range(35, 82))
CYMBALS = {46, 49, 51, 52, 53, 55, 57, 59}
DRUM_MAX, CYMBAL_MAX, GUARD = 1.0, 2.2, 0.004
VEL_DB = 40 * np.log10(100 / 127)      # FluidSynth's level at velocity 100 against 127
PEAK = 10 ** (-1 / 20)
db = lambda x: 20 * np.log10(max(x, 1e-9))


def tnge(path):
    b = open(path, 'rb').read()
    a = b.index(b'{"sound')
    n = struct.unpack('<I', b[a - 4:a])[0]
    meta = json.loads(b[a:a + n].rstrip(b'\0'))
    d = b.index(b'data', a + n - 1)
    return meta, np.frombuffer(b[d + 8:d + 8 + struct.unpack('<I', b[d + 4:d + 8])[0]], '<i2') / 32768.0


def loud(x):
    """RMS of the loudest 0.2 s in the first 0.9 s of a sound."""
    w = int(0.2 * SR)
    e = np.convolve(np.pad(x[:int(0.9 * SR)], (0, w)) ** 2, np.ones(w) / w, 'valid')
    return float(np.sqrt(e.max()))


def as_played(x, r):
    """The first second of a key range, looped as the devices do."""
    s = x[r['sample.start']:r['sample.end']]
    if r['sound.loopstart'] >= 0:
        a, b = r['sound.loopstart'] - r['sample.start'], r['sound.loopend'] - r['sample.start']
        s = np.concatenate([s[:b], np.tile(s[a:b], SR // (b - a) + 1)])
    return s[:SR]


def program(sf, sf2, m):
    meta, x = tnge(os.path.join(EPGM, 'pack', 'EP_GM', m['file']))
    roots = [r['sound.rootnote'] for r in meta['regions']]
    real = render(sf2, m['program'] - 1, roots, 1.0, vel=100)
    gains = [round(float(db(loud(real[n])) - db(loud(as_played(x, r)))), 1) for n, r in zip(roots, meta['regions'])]
    # low note, high note, root, frames, looped, gain (dB)
    zone_rows = [[r['sample.lokey'], r['sample.hikey'], r['sound.rootnote'], (r['sound.loopend'] if r['sound.loopstart'] >= 0 else r['sample.end']) - r['sample.start'], int(r['sound.loopstart'] >= 0), g] for r, g in zip(meta['regions'], gains)]
    zones = [z for z in sf.regions(0, m['program'] - 1) if z['key'][0] <= 60 <= z['key'][1] and z['vel'][0] <= 100 <= z['vel'][1]] or sf.regions(0, m['program'] - 1)
    main = min(zones, key=lambda z: gname(z['gens'], 'initialAttenuation'))
    # SoundFont: seconds to fall 100 dB. The Tracker's release is a straight line: about -20 dB at the same moment
    # when it is a quarter as long.
    release = 2 ** (gname(main['gens'], 'releaseVolEnv') / 1200) * 1000 / 4
    return {'program': m['program'], 'name': m['name'], 'file': m['file'], 'release': int(round(min(1500, max(40, release)) / 10) * 10), 'zones': zone_rows}


def trimmed(x, note):
    m = np.abs(x)
    pk = m.max() or 1.0
    x = x[max(0, int(np.argmax(m > pk * 10 ** (-50 / 20))) - int(0.001 * SR)):]
    fr = int(0.01 * SR)
    e = np.array([np.sqrt(np.mean(x[i:i + fr] ** 2)) for i in range(0, len(x) - fr, fr)])
    live = np.nonzero(e > e.max() * 10 ** (-54 / 20))[0]
    cap = int((CYMBAL_MAX if note in CYMBALS else DRUM_MAX) * SR)
    n = min(cap, (int(live[-1]) + 2) * fr if len(live) else fr)
    x = x[:n].copy()
    f = min(n, int(0.35 * SR) if n == cap else int(0.01 * SR))
    x[-f:] *= np.linspace(1, 0, f)
    return np.concatenate([x, np.zeros(int(GUARD * SR))])


def kit(sf2, gs, name):
    audio = render(sf2, gs, NOTES, CYMBAL_MAX + 0.2, vel=127, drum=True)
    parts = [trimmed(audio[n], n) for n in NOTES]
    top = max(np.abs(p).max() for p in parts)
    x = np.concatenate(parts) * PEAK / top
    starts = np.concatenate([[0], np.cumsum([len(p) for p in parts])])
    f = f'{gs + 1:03d} {name} Kit.wav'
    with wave.open(os.path.join(FAMILY, 'pack', 'kits', f), 'wb') as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(SR)
        w.writeframes(np.round(x * 32767).astype('<i2').tobytes())
    return {'gs': gs, 'name': f'{name} Kit', 'file': f'kits/{f}', 'gain': round(float(db(top / PEAK) + VEL_DB), 1), 'first': NOTES[0], 'starts': [int(s) for s in starts]}


def main(sf2):
    sf = SF2(sf2)
    man = json.load(open(os.path.join(EPGM, 'data', 'epgm-manifest.json')))
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        kits = list(ex.map(lambda k: kit(sf2, *k), KITS))
        programs = list(ex.map(lambda m: program(sf, sf2, m), man['instruments']))
    out = {'pack': 'TrackerGM', 'version': '0.1', 'source': man['source'], 'programs': programs, 'kits': kits}
    with open(os.path.join(FAMILY, 'data', 'trackergm.json'), 'w') as f:
        f.write('{\n' + ',\n'.join(f'"{k}": ' + (json.dumps(v) if not isinstance(v, list) else '[\n' + ',\n'.join(json.dumps(x) for x in v) + '\n]') for k, v in out.items()) + '\n}\n')
    for k in kits:
        print(k['name'], round(k['starts'][-1] * 2 / 1e6, 2), 'MB, gain', k['gain'])
    for p in programs:
        print(p['program'], p['name'], p['release'], [z[5] for z in p['zones']])


if __name__ == '__main__':
    main(sys.argv[1])
