"""A/B check of EP_GM against GeneralUser GS played by FluidSynth: for every key range of every
instrument, the EP's playback of the range's root note (from the WAV's TNGE regions: the region
from its start, looping while held) against FluidSynth's render of the same note, both held HOLD s.

    python3 teenage-engineering/ep/tools/epgm_ab.py GeneralUser-GS.sf2 [programs...]

Per range: level-envelope difference (mean dB over 50 ms frames, both normalised to their peak,
where either is above -45 dB), spectrum match (correlation of the average log spectrum over the
first 0.5 s), attack (time to -6 dB of peak) and the level of the last 10 ms when the EP's
region ends while the note is held (a click). Prints the ranges past the limits.
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))  # repo root
sys.path.insert(0, HERE)
from fsrender import render, SR  # noqa: E402

HOLD = 2.5
FRAME = int(0.05 * SR)


def read_ep(path):
    data = open(path, 'rb').read()
    i, pcm, tnge = 12, None, None
    while i < len(data) - 8:
        cid, n = data[i:i + 4], int.from_bytes(data[i + 4:i + 8], 'little')
        if cid == b'data':
            pcm = np.frombuffer(data[i + 8:i + 8 + n], '<i2').astype(np.float64) / 32768
        if cid == b'LIST':
            j = data.find(b'TNGE', i, i + 8 + n)
            ln = int.from_bytes(data[j + 4:j + 8], 'little')
            tnge = json.loads(data[j + 8:j + 8 + ln].rstrip(b'\0'))
        i += 8 + n + (n & 1)
    return pcm, tnge


def ep_play(pcm, r, secs):
    a, b = r['sample.start'], r['sample.end']
    ls, le = r.get('sound.loopstart', -1), r.get('sound.loopend', -1)
    n = int(secs * SR)
    if ls >= 0 and le > ls:
        out = list(pcm[a:le])
        cyc = pcm[ls:le]
        while len(out) < n:
            out.extend(cyc)
        return np.array(out[:n]), False
    y = pcm[a:b]
    return np.concatenate([y, np.zeros(max(0, n - len(y)))])[:n], len(y) < n


def env_db(y):
    k = len(y) // FRAME
    r = np.sqrt(np.mean(y[:k * FRAME].reshape(k, FRAME) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(r / (r.max() or 1))


def spec(y):
    seg = y[:int(0.5 * SR)]
    seg = seg - seg.mean()
    m = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
    bands = np.logspace(np.log10(60), np.log10(16000), 48)
    f = np.fft.rfftfreq(len(seg), 1 / SR)
    v = np.array([m[(f >= lo) & (f < hi)].mean() if np.any((f >= lo) & (f < hi)) else 0 for lo, hi in zip(bands[:-1], bands[1:])])
    return 20 * np.log10(v / (v.max() or 1) + 1e-6)


def attack(y):
    e = np.abs(y)
    pk = e.max() or 1
    return np.argmax(e > pk * 0.5) / SR


def compare(ep, ref, cut_short):
    de, dr = env_db(ep), env_db(ref)
    mask = (de > -45) | (dr > -45)
    env = float(np.mean(np.abs(np.maximum(de, -60) - np.maximum(dr, -60))[mask])) if mask.any() else 0
    sp = float(np.corrcoef(spec(ep), spec(ref))[0, 1])
    click = -99.0
    nz = np.nonzero(np.abs(ep) > 1e-5)[0]
    if cut_short and len(nz):
        last = ep[max(0, nz[-1] - int(0.01 * SR)):nz[-1] + 1]
        click = 20 * np.log10(np.sqrt(np.mean(last ** 2)) / (np.abs(ep).max() or 1) + 1e-9)
    return {'env': env, 'spec': sp, 'att_ep': attack(ep), 'att_ref': attack(ref), 'click': click}


def main(sf2, progs):
    man = json.load(open(os.path.join(ROOT, 'teenage-engineering', 'ep', 'data', 'epgm-manifest.json')))
    bad = 0
    for inst in man['instruments']:
        if progs and inst['program'] not in progs:
            continue
        pcm, t = read_ep(os.path.join(ROOT, 'teenage-engineering', 'ep', 'pack', 'EP_GM', inst['file']))
        regions = t['regions']
        refs = render(sf2, inst['program'] - 1, [r['sound.rootnote'] for r in regions], HOLD)
        for r in regions:
            ep, short = ep_play(pcm, r, HOLD)
            m = compare(ep, refs[r['sound.rootnote']], short)
            flags = []
            if m['env'] > 6: flags.append(f"envelope {m['env']:.1f} dB")
            if m['spec'] < 0.85: flags.append(f"spectrum {m['spec']:.2f}")
            if abs(m['att_ep'] - m['att_ref']) > 0.05: flags.append(f"attack {m['att_ep']*1000:.0f} vs {m['att_ref']*1000:.0f} ms")
            if m['click'] > -40: flags.append(f"end {m['click']:.0f} dB")
            if flags:
                bad += 1
                print(f"{inst['program']:3d} {inst['name']:<15} {r['sample.lokey']:3d}-{r['sample.hikey']:<3d} root {r['sound.rootnote']}: " + '; '.join(flags))
        sys.stdout.flush()
    print(f'{bad} ranges flagged')


if __name__ == '__main__':
    main(sys.argv[1], [int(x) for x in sys.argv[2:]])
