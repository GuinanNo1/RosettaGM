#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""MiniTraxGM: builds data/minitraxgm.json (128 GM sounds for MiniTraxFM) from gm_recipes.py.

    MINITRAX=~/fm1-minitrax python3 make_minitraxgm.py [--only 1,5,9] [--no-tune]

1. Tuning: each recipe's timbre knobs are moved a little (LIMITS) where that brings its spectrum over time closer to the
   same GM program in EP_GM (GeneralUser GS renders, teenage-engineering/ep/pack/EP_GM/inst). A large move costs, so
   the design stays the recipe's.
2. Levels: VOLUME is set so every sound's loudest 200 ms (K-weighted, as LUFS) at its usual note is the same.
"""
import argparse
import os

for _v in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS"):   # (one process a core: before numpy loads)
    os.environ[_v] = "1"
import glob
import json
import re
import struct
import sys
from multiprocessing import Pool

import numpy as np

import mtx_synth as mx
from gm_recipes import GM, KNIT, RAYON, JACQUARD, BELLOWS, CANE, VOILE

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "minitraxgm.json")
REF = os.path.join(HERE, "..", "..", "..", "teenage-engineering", "ep", "pack", "EP_GM", "inst")
NAMES_JS = os.path.join(HERE, "..", "..", "..", "novation", "circuit", "js", "midifile.js")
# the sound's bytes in the firmware's order (app/dsp/synth.h's enum, up to TP_PLAYER)
ORDER = ("ENGINE E1 E2 E3 E4 VMODE PORTA BEND VOLUME A D S R FA FD FS FR CUT RES FENV KTRK FTYPE SEND1 SEND2 LTYPE LSPEED "
         "LAMT LDEST LX LX2 CTYPE CAMT CTONE CMIX X1 X2 X3 X4 OCT").split()
TARGET = -23.0                                  # K-weighted dB, the loudest 200 ms of one note at velocity 100
LIMITS = {
    KNIT: dict(E1=26, CUT=22, FENV=18, FD=20, D=14, RES=14, X2=24, X4=5, A=10, KTRK=20),
    RAYON: dict(E1=18, E3=16, E4=26, X1=24, X2=20, CUT=16, D=16),
    JACQUARD: dict(E2=26, E3=16, CUT=24, D=14, FENV=14),
    BELLOWS: dict(CUT=30),
    CANE: dict(E2=18, E3=26, E4=30, CUT=24, D=16),
    VOILE: dict(E2=14, E3=24, E4=14, CUT=24),
}


def par_bytes(p):
    return [p[k] for k in ORDER]


def gm_names():
    js = open(NAMES_JS).read()
    return re.findall(r"'([^']+)'", js[js.index("GM_NAMES = ["):js.index("];", js.index("GM_NAMES = ["))])


def ref_zones(n):
    """the EP_GM sound's samples: [(root note, mono floats)]"""
    b = open(glob.glob(os.path.join(REF, f"{n:03d} *.wav"))[0], "rb").read()
    i, ch, meta, data = 12, 1, None, b""
    while i < len(b) - 8:
        t, k = b[i:i + 4], struct.unpack("<I", b[i + 4:i + 8])[0]
        c = b[i + 8:i + 8 + k]
        if t == b"fmt ":
            ch = struct.unpack("<H", c[2:4])[0]
        elif t == b"LIST" and b"{" in c:
            meta = json.loads(c[c.index(b"{"):c.rindex(b"}") + 1])
        elif t == b"data":
            data = c
        i += 8 + k + (k & 1)
    x = np.frombuffer(data[:len(data) // (2 * ch) * 2 * ch], "<i2").reshape(-1, ch).mean(1) / 32768.0
    if not meta or "regions" not in meta:
        return [((meta or {}).get("sound.rootnote", 60), x)]
    return [(r["sound.rootnote"], x[r["sample.start"]:r["sample.end"]]) for r in meta["regions"]]


NFFT, HOP = 2048, 1024
_f = np.fft.rfftfreq(NFFT, 1 / mx.SR)
_edges = 700 * (10 ** (np.linspace(2595 * np.log10(1 + 50 / 700), 2595 * np.log10(1 + 14000 / 700), 46) / 2595) - 1)
FB = np.maximum(0, np.minimum((_f[None] - _edges[:-2, None]) / (_edges[1:-1] - _edges[:-2])[:, None],
                              (_edges[2:, None] - _f[None]) / (_edges[2:] - _edges[1:-1])[:, None]))
FB /= FB.sum(1, keepdims=True) + 1e-9
WIN = np.hanning(NFFT)


def mel(x):
    fr = np.lib.stride_tricks.sliding_window_view(x, NFFT)[::HOP] * WIN
    m = (np.abs(np.fft.rfft(fr, axis=1)) ** 2) @ FB.T
    return np.maximum(10 * np.log10(m / (m.max() + 1e-20) + 1e-12), -60.0)


def refs(n, reg):
    z = sorted(ref_zones(n), key=lambda r: abs(r[0] - reg))[:3]
    out = []
    for k, (root, x) in enumerate(z):
        if len(x) > 6000 and abs(root - reg) < 30:
            out.append((root, mel(x[:int(1.25 * mx.SR)]), (1.0, .5, .3)[k]))
    return out


def loss(p, rf):
    tot = w = 0.0
    for root, m, wt in rf:
        a = mel(mx.render(par_bytes(p), [(0, 2.0, root, 110)], 1.3).mean(1).astype(np.float64))
        k = min(len(a), len(m))
        d = np.abs(a[:k] - m[:k])
        g = np.maximum(m[:k], a[:k]) + 66.0           # loud parts count most
        tot += wt * (d * g).sum() / g.sum()
        w += wt
    return tot / w


def tune(n):
    r = GM[n]
    p, rf = dict(r["par"]), refs(n, r["reg"])
    if not rf:
        return n, p, 0, 0
    lim = LIMITS[p["ENGINE"]]
    keys = [k for k in lim if not (k == "FENV" and p["FENV"] == 64) and not (k == "FD" and p["FENV"] == 64)
            and not (k == "D" and p["S"] > 115) and not (k == "X2" and p["ENGINE"] == KNIT and p["X2"] == 0)
            and not (k == "RES" and p["RES"] == 0) and not (k == "X4" and p["X4"] == 0)
            and not (k == "E3" and p["ENGINE"] == RAYON and p["E3"] == 0)]
    rng = np.random.default_rng(n)
    first = best = loss(p, rf)
    if not r["tune"]:
        return n, p, first, first

    def cost(q):
        return loss(q, rf) + 1.2 * np.mean([((q[k] - r["par"][k]) / lim[k]) ** 2 for k in keys])
    best = cost(p)
    size = 0.6
    for it in range(260):
        q = dict(p)
        for k in rng.choice(keys, size=min(len(keys), 1 + int(rng.integers(3))), replace=False):
            v = q[k] + rng.normal() * lim[k] * size
            q[k] = int(round(min(127, max(0, r["par"][k] + max(-lim[k], min(lim[k], v - r["par"][k]))))))
        c = cost(q)
        if c < best:
            best, p = c, q
        size = max(0.12, size * 0.992)
    return n, p, first, loss(p, rf)


def k_weight(x):
    """BS.1770's weighting (a high-pass at 38 Hz, +4 dB from about 1.7 kHz up), by its response"""
    S = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / mx.SR)
    hp = f ** 2 / (f ** 2 + 38.0 ** 2)
    shelf = np.sqrt((1 + (f / 1100.0) ** 4 * 10 ** .4) / (1 + (f / 1100.0) ** 4))
    return np.fft.irfft(S * hp * shelf, len(x))


def loud(p, reg):
    """K-weighted dB of the loudest 200 ms, over three notes about the usual one"""
    v = []
    for d in (-5, 0, 7):
        x = mx.render(par_bytes(p), [(0, 1.6, reg + d, 100)], 2.0)
        e = sum(k_weight(x[:, c].astype(np.float64)) ** 2 for c in (0, 1)) / 2
        w = int(.2 * mx.SR)
        c = np.concatenate([[0], np.cumsum(e)])
        v.append(((c[w:] - c[:-w]) / w).max())
    return float(10 * np.log10(np.mean(v) + 1e-12))


def level(n, p):
    r = GM[n]
    p = dict(p, VOLUME=100)
    L = loud(p, r["reg"])
    want = TARGET + r["db"]
    v = 100 * 10 ** ((want - L) / 40)             # (the voice's gain goes with VOLUME squared)
    p["VOLUME"] = int(round(max(12, min(127, v))))
    return p, L, loud(p, r["reg"]) - want


def job(a):
    n, do = a
    n, p, l0, l1 = tune(n) if do else (n, dict(GM[n]["par"]), 0, 0)
    p, L, off = level(n, p)
    return n, p, l0, l1, off


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--no-tune", action="store_true")
    a = ap.parse_args()
    mx.lib()
    names = gm_names()
    old = json.load(open(OUT)) if os.path.exists(OUT) else None
    want = [int(x) for x in a.only.split(",")] if a.only else sorted(GM)
    res = {}
    with Pool() as pool:
        for n, p, l0, l1, off in pool.imap_unordered(job, [(n, not a.no_tune) for n in want]):
            res[n] = p
            print(f"{n:3d} {names[n - 1]:24s} match {l0:5.1f} -> {l1:5.1f} dB  volume {p['VOLUME']:3d}"
                  + (f"  LEVEL {off:+.1f}" if abs(off) > .7 else ""), flush=True)
    sounds = []
    for n in sorted(GM):
        if n in res:
            sounds.append(dict(program=n, name=names[n - 1], short=f"{n:03d} {GM[n]['short']}", par=res[n]))
        elif old:
            sounds.append(old["sounds"][n - 1])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        f.write('{\n "name": "MiniTraxGM",\n "version": "0.1",\n "order": ' + json.dumps(ORDER) + ',\n "sounds": [\n')
        f.write(",\n".join("  " + json.dumps(s, separators=(",", ":")) for s in sounds) + "\n ]\n}\n")


if __name__ == "__main__":
    main()
