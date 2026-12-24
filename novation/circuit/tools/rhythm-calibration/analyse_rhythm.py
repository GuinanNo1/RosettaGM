#!/usr/bin/env python3
"""Analyse rhythm_cal/rec (calibrate_rhythm.py takes) -> rhythm_cal/rhythm-calibration.json + printed tables."""
import json, os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'rec')
meta = json.load(open(os.path.join(REC, 'takes.json')))
RATE = meta['rate']; ON = int(0.2 * RATE)
F0 = 261.63


def load(f):
    with wave.open(os.path.join(REC, f)) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32768
    return a.reshape(-1, 2)


db = lambda x: 20 * np.log10(max(x, 1e-9))
rms = lambda a: float(np.sqrt(np.mean(a ** 2)))
T = {}
for t in meta['takes']:
    T.setdefault(t['sweep'], []).append(t)


def seg(a, t0, t1):
    return a[ON + int(t0 * RATE): ON + int(t1 * RATE)]


def spec(x):
    """Welch power spectrum of mono x (4096 Hann)."""
    n = 4096; w = np.hanning(n); hop = n // 2
    fr = [np.abs(np.fft.rfft(x[i:i + n] * w)) ** 2 for i in range(0, len(x) - n, hop)]
    return np.fft.rfftfreq(n, 1 / RATE), np.mean(fr, axis=0)


BANDS = 2000 * 2 ** (np.arange(-60, 37) / 12)          # ~16 Hz .. 16 kHz, 1/12 octave


def bands(x):
    f, p = spec(x)
    out = []
    for c in BANDS:
        m = (f >= c * 2 ** (-1 / 24)) & (f < c * 2 ** (1 / 24))
        out.append(p[m].mean() if m.any() else np.nan)
    return np.array(out)


def corner(ratio_db, lowpass):
    """first band (from the passband side) where the response falls 3 dB below its passband."""
    r = ratio_db
    ok = (BANDS > 40) & (BANDS < 14000)
    if lowpass:   # passband reference: the open-filter level (0 dB); corner = highest band still within 3 dB
        hit = np.where(ok & (r >= -3))[0]
        return round(float(BANDS[hit[-1]])) if len(hit) else None
    hit = np.where(ok & (r >= -3))[0]
    return round(float(BANDS[hit[0]])) if len(hit) else None


res = {}
mono = lambda a: a.mean(axis=1)
NOISE_WIN = (0.05, 1.6)


def filt(name, refsel, lowpass_of):
    if name not in T: return
    rows = []
    takes = T[name]
    ref = next(t for t in takes if refsel(t['value']))
    rb = bands(mono(seg(load(ref['file']), *NOISE_WIN)))
    rr = rms(seg(load(ref['file']), *NOISE_WIN))
    for t in takes:
        a = seg(load(t['file']), *NOISE_WIN)
        b = 10 * np.log10(bands(mono(a)) / rb)
        lp = lowpass_of(t['value'])
        b_s = np.convolve(np.nan_to_num(b, nan=-120), np.ones(3) / 3, 'same'); b_s[(BANDS < 40) | (BANDS > 14000)] = np.nan
        pk = int(np.nanargmax(b_s))
        rows.append({'value': t['value'], 'type': 'LP' if lp else 'HP', 'corner_hz': corner(b_s, lp),
                     'gain_db': round(db(rms(a)) - db(rr), 1), 'peak_db': round(float(b_s[pk]), 1), 'peak_hz': round(float(BANDS[pk]))})
    res[name] = rows


filt('lpf', lambda v: v == 127, lambda v: True)
filt('hpf', lambda v: v == 0, lambda v: False)
filt('mfilt', lambda v: v == 64, lambda v: v < 64)
for r in ('res_lp', 'res_hp'):
    filt(r, lambda v: v == 0, lambda v, r=r: r == 'res_lp')


def simple(name, ref_v, fn):
    if name not in T: return
    ref = next((t for t in T[name] if t['value'] == ref_v), None)
    r0 = fn(load(ref['file'])) if ref else None
    res[name] = [dict(value=t['value'], **fn(load(t['file']), r0)) for t in T[name]]


def lvl(a, r0=None):
    x = seg(a, 0.05, 1.5); l, r = db(rms(x[:, 0])), db(rms(x[:, 1]))
    d = {'L_db': round(l, 1), 'R_db': round(r, 1), 'rms_db': round(db(rms(x)), 1)}
    if r0: d['rel_db'] = round(d['rms_db'] - r0['rms_db'], 1)
    return d


def thd(a, r0=None):
    d = lvl(a, r0)
    f, p = spec(mono(seg(a, 0.05, 1.5)))
    # +-40 Hz holds the whole Hann lobe. (Until 24 Dec 2026 this was +-3%, which cut the
    # fundamental's lobe and read every THD 1.31 times too high.)
    h = [p[np.abs(f - F0 * k) < 40].sum() for k in range(1, 11)]
    d['thd_pct'] = round(100 * np.sqrt(sum(h[1:]) / max(h[0], 1e-20)), 1)
    return d


def pitch(a, r0=None):
    x = mono(seg(a, 0.05, 1.0)); n = len(x)
    sp = np.abs(np.fft.rfft(x * np.hanning(n), 8 * n)); f = np.fft.rfftfreq(8 * n, 1 / RATE)
    m = f > 40; hz = float(f[m][np.argmax(sp[m])])
    return {'hz': round(hz, 1), 'semitones': round(12 * np.log2(hz / F0), 2)}


def env(a, r0=None):
    x = mono(a)[ON:]; w = int(0.01 * RATE)
    e = np.array([rms(x[i:i + w]) for i in range(0, len(x) - w, w)])
    pk = e.max(); edb = 20 * np.log10(e / pk + 1e-9)
    above = np.where(edb > -40)[0]
    d = {'peak_db': round(db(pk), 1), 'dur_s': round((above[-1] + 1) * 0.01, 2) if len(above) else 0,
         'env_db_per_0.2s': [round(float(edb[i]), 1) for i in range(0, min(len(edb), 200), 20)]}
    if r0: d['rel_peak_db'] = round(d['peak_db'] - r0['peak_db'], 1)
    return d


def send(a, r0=None):
    x = mono(a)
    direct = rms(x[ON:ON + int(0.15 * RATE)]); tail = rms(x[ON + int(0.4 * RATE): ON + int(4.0 * RATE)])
    xl, xr = a[ON + int(0.4 * RATE):, 0], a[ON + int(0.4 * RATE):, 1]
    d = {'direct_db': round(db(direct), 1), 'tail_db': round(db(tail), 1), 'tail_rel_db': round(db(tail) - db(direct), 1),
         'tail_LR_db': [round(float(db(rms(xl))), 1), round(float(db(rms(xr))), 1)]}
    # first echo (delay): first 10 ms window after 0.3 s above -30 dB of the direct level
    w = int(0.01 * RATE); e = [rms(x[ON + i: ON + i + w]) for i in range(int(0.3 * RATE), int(3.5 * RATE), w)]
    hit = next((k for k, v in enumerate(e) if db(v) > db(direct) - 30), None)
    d['first_tail_s'] = round(0.3 + hit * 0.01, 2) if hit is not None else None
    return d


simple('level', 100, lvl); simple('pan', 64, lvl); simple('vel', 127, lvl)
simple('dist', 0, thd); simple('tune', 64, pitch)
simple('slope', 64, env); simple('length', 127, env); simple('start', 0, env)
simple('rev', 0, send); simple('dly', 0, send)

json.dump({'source': 'calibrate_rhythm.py takes, Flow 8 in 5/6 at 0 dB', 'results': res},
          open(os.path.join(HERE, 'rhythm-calibration.json'), 'w'), indent=1)
for k, rows in res.items():
    print(f'\n## {k}')
    for r in rows:
        print('  ' + ', '.join(f'{a}={b}' for a, b in r.items()))
