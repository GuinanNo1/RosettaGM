#!/usr/bin/env python3
"""Rank SH-4d presets against each General MIDI instrument by sound (SH4dGM suggestions).

Compares the SH-4d tone recordings (roland/sh-4d/audio/tones/, see docs/sh4d-tone-recording.md) with
the EP_GM samples (GeneralUser GS, teenage-engineering/ep/pack/EP_GM/inst/), played at the same note
(or C-E-G triad) as each SH-4d recording. Features: spectral envelope (log-mel shape and MFCCs),
brightness and its change over the note, noisiness, and the level envelope over the 1.6 s hold.
A small bonus for the SH-4d category a GM family usually needs (bass for basses, pads for pads...).
Writes roland/sh-4d/data/sh4d-gm-suggest.json: {"programs": [[ [group, name, score], ... top 5 ], ...]}.
Needs numpy and ffmpeg. Run from the repo root: python3 roland/sh-4d/tools/rank_sh4dgm.py
"""
import json, struct, subprocess, sys
from pathlib import Path
import numpy as np

SR = 22050
ROOT = Path(__file__).resolve().parents[3]
SH = ROOT / 'roland/sh-4d'
EP = ROOT / 'teenage-engineering/ep'
HOLD = 1.6

def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def mel_fb(n_fft=2048, n=40, fmin=40, fmax=10000):
    m = lambda f: 2595 * np.log10(1 + f / 700)
    pts = 700 * (10 ** (np.linspace(m(fmin), m(fmax), n + 2) / 2595) - 1)
    bins = np.floor((n_fft + 1) * pts / SR).astype(int)
    fb = np.zeros((n, n_fft // 2 + 1))
    for i in range(n):
        a, b, c = bins[i], bins[i + 1], bins[i + 2]
        fb[i, a:b] = (np.arange(a, b) - a) / max(b - a, 1)
        fb[i, b:c] = (c - np.arange(b, c)) / max(c - b, 1)
    return fb
FB = mel_fb()
DCT = np.cos(np.pi / 40 * (np.arange(40)[None, :] + 0.5) * np.arange(1, 13)[:, None])

def features(x):
    x = x[: int(SR * HOLD)]
    if len(x) < SR * HOLD: x = np.pad(x, (0, int(SR * HOLD) - len(x)))
    peak = np.max(np.abs(x)) or 1.0
    x = x / peak
    hop, n = 512, 2048
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (0, n)), n)[::hop][: len(x) // hop]
    S = np.abs(np.fft.rfft(frames * np.hanning(n), axis=1)) ** 2
    rms = np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-6
    mel = np.log(S @ FB.T + 1e-9)
    loud = rms > rms.max() * 0.05
    m = mel[loud].mean(axis=0) if loud.any() else mel.mean(axis=0)
    shape = m - m.mean()
    mfcc = DCT @ m
    f = np.fft.rfftfreq(n, 1 / SR)
    cent = (S @ f) / (S.sum(axis=1) + 1e-12)
    q = len(cent) // 4
    bright = np.log([cent[:q].mean() + 1, cent[-q:].mean() + 1])
    flat = np.exp(np.mean(np.log(S[:, 5:400] + 1e-12), axis=1)) / (np.mean(S[:, 5:400], axis=1) + 1e-12)
    env = 20 * np.log10(np.interp(np.linspace(0, len(rms) - 1, 12), np.arange(len(rms)), rms) / rms.max())
    attack = np.argmax(rms > rms.max() * 0.7) * hop / SR
    return {'shape': shape / 3, 'mfcc': mfcc[1:] / 20, 'bright': np.r_[bright, bright[1] - bright[0]],
            'flat': np.array([np.log(flat.mean() + 1e-6)]), 'env': np.maximum(env, -40) / 10,
            'attack': np.array([np.log(attack + 0.005) ]) }
WEIGHTS = {'shape': 1.0, 'mfcc': 1.0, 'bright': 1.5, 'flat': 1.0, 'env': 1.5, 'attack': 1.5}

# EP_GM: one WAV per program, regions (TNGE JSON in LIST) with key ranges and roots.
def epgm(program):
    f = next((EP / 'pack/EP_GM/inst').glob(f'{program:03d} *.wav')).read_bytes()
    p, regions, data = 12, None, None
    while p < len(f):
        cid, size = f[p:p + 4], struct.unpack('<I', f[p + 4:p + 8])[0]
        body = f[p + 8:p + 8 + size]
        if cid == b'data': data = np.frombuffer(body, '<i2').astype(np.float64) / 32768
        elif cid == b'LIST' and b'TNGE' in body:
            j = body[body.index(b'{'):]
            regions = json.loads(j[: j.rindex(b'}') + 1])
        p += 8 + size + (size & 1)
    return data, regions

def play(data, regions, note):
    """GM sample at `note`: the region holding it, resampled by its root, looped to the hold length."""
    rs = regions.get('regions') or [{'sample.start': 0, 'sample.end': len(data), 'sample.lokey': 0, 'sample.hikey': 127,
                                      'sound.rootnote': regions.get('sound.rootnote', 60), 'sound.loopstart': -1, 'sound.loopend': -1}]
    r = next((r for r in rs if r['sample.lokey'] <= note <= r['sample.hikey']), rs[-1])
    seg = data[r['sample.start']:r['sample.end']]
    ls, le = r.get('sound.loopstart', -1), r.get('sound.loopend', -1)
    need = int(44100 * HOLD * 2 ** ((note - r['sound.rootnote']) / 12)) + 2
    if ls is not None and ls >= 0 and le > ls and len(seg) < need:
        loop = seg[ls:le]; seg = np.r_[seg[:le], np.tile(loop, need // max(len(loop), 1) + 1)]
    ratio = 2 ** ((note - r['sound.rootnote']) / 12) * 44100 / SR
    idx = np.arange(0, len(seg) - 1, ratio)
    return np.interp(idx, np.arange(len(seg)), seg)[: int(SR * HOLD)]

def gm_render(program, notes):
    data, regions = epgm(program)
    parts = [play(data, regions, n) for n in notes]
    L = max(len(p) for p in parts)
    return sum(np.pad(p, (0, L - len(p))) for p in parts)

FAM_CATS = [  # preferred SH-4d categories per GM family (8 programs each)
    ['Synth PolyKey'], ['Bell', 'Synth PolyKey'], ['Synth PolyKey', 'Synth Pad/Str'], ['Synth PolyKey', 'Synth Seq/Pop', 'Synth Lead'],
    ['Synth Bass'], ['Synth Pad/Str'], ['Synth Pad/Str'], ['Synth Brass', 'Synth Lead'], ['Synth Lead', 'Synth Brass'],
    ['Synth Lead', 'Synth Pad/Str'], ['Synth Lead'], ['Synth Pad/Str'], ['Synth FX', 'Synth Pad/Str', 'Bell'],
    ['Synth PolyKey', 'Synth Seq/Pop', 'Bell'], ['Hit', 'Bell', 'Synth FX'], ['Synth FX', 'Hit']]
CAT_BONUS = 0.35   # in feature-distance units (z-scored)
# Bass tones are recorded at C2 and compared at C2, which hides their register: keep them to GM's low
# instruments (basses, contrabass, tuba, bassoon; 0-based programs).
LOW = set(range(32, 40)) | {43, 58, 70}
BASS_PENALTY = 0.6
SKIP = {'NothinButTheRain'}   # hisses with no notes (Ian, 12 Dec 2026): never a default

def main():
    tones = json.loads((SH / 'data/sh4d-tones.json').read_text())
    audio = json.loads((SH / 'audio/tones/index.json').read_text())['tones']
    cats = tones['categories']
    sh = []
    for g in tones['groups']:
        for name, cat, lsb, pc in g['tones']:
            f = audio.get(f'88.{lsb}.{pc}')
            if not f or name in SKIP: continue
            c = cats.get(str(cat), '')
            notes = [36] if c == 'Synth Bass' else [60, 64, 67] if c in ('Synth Pad/Str', 'Synth PolyKey', 'Synth Brass') else [60]
            sh.append({'group': g['name'], 'name': name, 'cat': c, 'notes': notes, 'f': features(decode(SH / 'audio/tones' / f))})
    print(len(sh), 'SH-4d recordings', file=sys.stderr)
    keys = list(WEIGHTS)
    vec = lambda f: np.concatenate([f[k] * WEIGHTS[k] for k in keys])
    M = np.array([vec(t['f']) for t in sh])
    mu, sd = M.mean(0), M.std(0) + 1e-6
    Z = (M - mu) / sd
    out = []
    for p in range(1, 129):
        refs = {}
        for t in sh: refs.setdefault(tuple(t['notes']), None)
        for nt in refs: refs[nt] = (vec(features(gm_render(p, list(nt)))) - mu) / sd
        d = np.array([np.sqrt(np.mean((Z[i] - refs[tuple(t['notes'])]) ** 2)) for i, t in enumerate(sh)])
        d -= CAT_BONUS * np.array([t['cat'] in FAM_CATS[(p - 1) // 8] for t in sh])
        if p - 1 not in LOW: d += BASS_PENALTY * np.array([t['cat'] == 'Synth Bass' for t in sh])
        top = np.argsort(d)[:5]
        out.append([[sh[i]['group'], sh[i]['name'], round(float(d[i]), 3)] for i in top])
        print(p, ' | '.join(f'{sh[i]["name"]} ({sh[i]["group"]}) {d[i]:.2f}' for i in top[:3]), file=sys.stderr)
    (SH / 'data/sh4d-gm-suggest.json').write_text(json.dumps({
        '_comment': 'SH4dGM suggestions: top 5 SH-4d presets per GM program (1-128, list index = program - 1) '
                    'by sound, from tools/rank_sh4dgm.py. [group, name, distance]; lower is closer.',
        'programs': out}, separators=(',', ':')) + '\n')

if __name__ == '__main__':
    main()
