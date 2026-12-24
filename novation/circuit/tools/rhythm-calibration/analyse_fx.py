#!/usr/bin/env python3
"""Turn calibrate_fx.py's recordings (fx_rec/) into one small file, fx_rec/rhythm-fx.json.gz.

Per take, with t = 0 at the start of the recording (first note at `start`, Grid FX on at `fx_on`):
  env      level of left and right every 10 ms, dBFS
  bands    level in 28 third-octave bands (40 Hz - 20 kHz, `band_hz`), mid, every 40 ms, dBFS
  corr     left/right correlation every 40 ms
  pitch    strongest partial every 20 ms, Hz (sine takes; 0 when silent)
  lines    the 40 strongest partials of a steady second, [Hz, dBFS] (sine takes)
  harm     harmonics 1-20 of C4 there, dBFS (sine takes)
Run again at any time: .venv/bin/python rhythm_cal/analyse_fx.py
"""
import gzip, json, os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
F0 = 261.63
BAND_HZ = 40 * 2 ** (np.arange(28) / 3)
dbs = lambda x: np.round(20 * np.log10(np.maximum(x, 1e-7)), 1)


def load(path):
    with wave.open(path) as w:
        n, width, raw = w.getnframes(), w.getsampwidth(), np.frombuffer(w.readframes(w.getnframes()), 'u1')
    b = raw.reshape(-1, width)
    x = np.zeros((len(b), 4), 'u1'); x[:, 4 - width:] = b
    return x.view('<i4').reshape(n, 2).astype(float) / 2 ** 31


def frames(x, size, hop):
    n = max(1, 1 + (len(x) - size) // hop)
    return np.lib.stride_tricks.sliding_window_view(x, size)[::hop][:n]


def partials(x, rate, count=40):
    """[Hz, amplitude] of the strongest peaks of a steady sound (Blackman window, a sine reads its own amplitude)."""
    w = np.blackman(len(x)); s = np.abs(np.fft.rfft(x * w)) * 2 / w.sum()
    k = np.where((s[1:-1] > s[:-2]) & (s[1:-1] >= s[2:]))[0] + 1
    k = k[k > 20]; k = k[np.argsort(-s[k])][:count]
    a, b, c = (np.log(np.maximum(s[k + d], 1e-12)) for d in (-1, 0, 1))
    off = 0.5 * (a - c) / np.where(np.abs(a - 2 * b + c) < 1e-9, 1e-9, a - 2 * b + c)
    return [[round(float((i + o) * rate / len(x)), 1), float(s[i])] for i, o in zip(k, off)]


def features(x, t, rate, fx_on, start):
    mid = x.mean(axis=1)
    out = {'env': [dbs(np.sqrt(np.mean(x[:len(x) // 480 * 480, c].reshape(-1, 480) ** 2, axis=1))).tolist() for c in (0, 1)]}
    f = frames(mid, 4096, 1920); win = np.hanning(4096)
    p = (np.abs(np.fft.rfft(f * win, axis=1)) ** 2) * 2 / (win ** 2).sum() / 4096
    hz = np.fft.rfftfreq(4096, 1 / rate)
    band = [(hz >= c * 2 ** (-1 / 6)) & (hz < c * 2 ** (1 / 6)) for c in BAND_HZ]
    out['bands'] = np.stack([dbs(np.sqrt(p[:, m].sum(axis=1))) for m in band], axis=1).tolist()
    l, r = (frames(x[:, c], 1920, 1920) for c in (0, 1))
    out['corr'] = np.round((l * r).sum(1) / np.maximum(np.sqrt((l ** 2).sum(1) * (r ** 2).sum(1)), 1e-12), 2).tolist()
    if t['play'] != 'none' and t['track'].get('sample', 0) == 0:
        fr = frames(mid, 1920, 960); s = np.abs(np.fft.rfft(fr * np.hanning(1920), 16384, axis=1)); h = np.fft.rfftfreq(16384, 1 / rate)
        s[:, h < 60] = 0
        out['pitch'] = np.where(np.sqrt((fr ** 2).mean(1)) > 1e-4, np.round(h[s.argmax(1)], 1), 0).tolist()
        if t['play'] != 'stairs':
            t0 = fx_on + 0.3 if t['on'] else start + 0.2
            seg = mid[int(t0 * rate):int((t0 + 1.0) * rate)]
            pk = partials(seg, rate)
            out['lines'] = [[a, float(dbs(b))] for a, b in pk]
            near = lambda k: max([b for a, b in pk if abs(a - k * F0) < 12] or [1e-7])
            out['harm'] = [float(dbs(near(k))) for k in range(1, 21)]
    return out


def main(rec=os.path.join(HERE, 'fx_rec')):
    meta = json.load(open(os.path.join(rec, 'takes.json')))
    out = {'source': 'calibrate_fx.py takes, Flow 8 in 5/6 at 0 dB', 'rate': meta['rate'], 'start': meta['start'], 'fx_on': meta['fx_on'],
           'band_hz': np.round(BAND_HZ, 1).tolist(), 'takes': []}
    for t in meta['takes']:
        x = load(os.path.join(rec, t['name'] + '.wav'))
        out['takes'].append({**t, **features(x, t, meta['rate'], meta['fx_on'], meta['start'])})
    path = os.path.join(rec, 'rhythm-fx.json.gz')
    with gzip.open(path, 'wt') as f: json.dump(out, f, separators=(',', ':'))
    print(f'Summary: {path} ({os.path.getsize(path) / 1e6:.1f} MB, {len(out["takes"])} takes)')


if __name__ == '__main__':
    main(*sys.argv[1:2])
