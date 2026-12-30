#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""MiniTraxGM's sounds whose engine MiniTraxFM left out (rayon, bellows, cane, voile: silent there), remade on knit.

    MINITRAX=~/fm1-minitrax python3 make_minitraxgm_knit.py [--only 5,17] [--out FILE]

A sound starts from what already comes closest to the same GM program in EP_GM (GeneralUser GS): its TracksGM patch turned
into knit's settings by fm1-minitrax's tools/ct2mtx/knitmap.py, or one of MiniTraxGM's own knit sounds. The three best
starts are tuned as make_minitraxgm.py does, the closest one is kept and levelled. Writes data/minitraxgm.json: "par" as
before, "more" the [parameter number, value] pairs past them (knit's second page, mod envelopes, effect slots).
"""
import argparse
import json
import os
import sys
from multiprocessing import Pool

import make_minitraxgm as g
import mtx_synth as mx
import numpy as np
from gm_recipes import GM, KNIT, RAYON, BELLOWS, CANE, VOILE

sys.path.insert(0, os.path.join(mx.MINITRAX, "tools", "ct2mtx"))
import knitmap  # noqa: E402

PATCHES = os.path.join(mx.ROOT, "novation", "circuit", "tracksgm", "tracksgm_v2_patches.json")
GONE = (RAYON, BELLOWS, CANE, VOILE)
LIMITS = dict(E1=30, CUT=26, FENV=20, FD=24, D=20, RES=20, X2=30, X4=10, A=12, KTRK=20, S=24)
STARTS, ROUNDS = 3, 170


def patches():
    return [bytes.fromhex(p["data"]) for p in json.load(open(PATCHES))["patches"]]


def from_patch(p):
    """a TracksGM patch on knit: ({name: value}, [[number, value]])"""
    v, _, _ = knitmap.to_knit(p)
    base = (g.mx.ctypes.c_uint8 * mx.lib().ntp_sound())()
    mx.lib().defaults(base, KNIT)
    par = dict(zip(g.ORDER, base))
    par.update({g.ORDER[int(k)]: int(x) for k, x in v.items() if int(k) < len(g.ORDER)})
    return par, sorted([int(k), int(x)] for k, x in v.items() if int(k) >= len(g.ORDER))


def sound(par, more, notes, secs):
    return mx.render(g.par_bytes(par), notes, secs, more=more)


def loss(par, more, rf):
    tot = w = 0.0
    for root, m, wt in rf:
        a = g.mel(sound(par, more, [(0, 2.0, root, 110)], 1.3).mean(1).astype(np.float64))
        k = min(len(a), len(m))
        d, l = np.abs(a[:k] - m[:k]), np.maximum(m[:k], a[:k]) + 66.0
        tot += wt * (d * l).sum() / l.sum()
        w += wt
    return tot / w


def tune(start, more, rf, seed):
    keys = [k for k in LIMITS if not (k in ("FENV", "FD") and start["FENV"] == 64) and not (k in ("X2", "RES") and start[k] == 0)]
    rng, p, size = np.random.default_rng(seed), dict(start), 0.6

    def cost(q):
        return loss(q, more, rf) + 1.0 * np.mean([((q[k] - start[k]) / LIMITS[k]) ** 2 for k in keys])
    best = cost(p)
    for _ in range(ROUNDS):
        q = dict(p)
        for k in rng.choice(keys, size=min(len(keys), 1 + int(rng.integers(3))), replace=False):
            v = q[k] + rng.normal() * LIMITS[k] * size
            q[k] = int(round(min(127, max(0, start[k] + max(-LIMITS[k], min(LIMITS[k], v - start[k]))))))
        c = cost(q)
        if c < best:
            best, p = c, q
        size = max(0.12, size * 0.988)
    return loss(p, more, rf), p


def level(n, par, more):
    par = dict(par, VOLUME=100)
    v = []
    for d in (-5, 0, 7):
        x = sound(par, more, [(0, 1.6, GM[n]["reg"] + d, 100)], 2.0)
        e = sum(g.k_weight(x[:, c].astype(np.float64)) ** 2 for c in (0, 1)) / 2
        c = np.concatenate([[0], np.cumsum(e)])
        w = int(.2 * mx.SR)
        v.append(((c[w:] - c[:-w]) / w).max())
    loud = float(10 * np.log10(np.mean(v) + 1e-12))
    vol = 100 * 10 ** ((g.TARGET + GM[n]["db"] - loud) / 40)
    return dict(par, VOLUME=int(round(max(12, min(127, vol))))), 40 * np.log10(vol / max(12, min(127, vol)))


def job(a):
    n, starts = a
    rf = g.refs(n, GM[n]["reg"])
    if not rf:                                        # (nothing to compare with: the patch as it is)
        name, par, more = starts[0]
        return n, name, None, None, par, more
    one = rf[:1]
    order = sorted(starts, key=lambda s: loss(s[1], s[2], one))[:STARTS]
    if not any(s is starts[0] for s in order):
        order[-1] = starts[0]                         # (its own patch always gets a try)
    first = loss(starts[0][1], starts[0][2], rf)
    done = [(*tune(s[1], s[2], rf, n * 10 + i), s) for i, s in enumerate(order)]
    # (one that is too quiet even at full volume only when every start is)
    best = min(done, key=lambda x: x[0] + 3 * max(0.0, level(n, x[1], x[2][2])[1] - 2))
    return n, best[2][0], first, best[0], best[1], best[2][2]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--out", default=g.OUT)
    a = ap.parse_args()
    mx.lib()
    data, tracks = json.load(open(g.OUT)), patches()
    old = {s["program"]: s for s in data["sounds"]}
    gone = [n for n in sorted(GM) if GM[n]["par"]["ENGINE"] in GONE]
    want = [int(x) for x in a.only.split(",")] if a.only else gone
    own = [(old[n]["short"], old[n]["par"], []) for n in sorted(GM) if GM[n]["par"]["ENGINE"] == KNIT]
    jobs = [(n, [("its patch", *from_patch(tracks[n - 1]))] + own) for n in want]
    with Pool(int(os.environ.get("JOBS", os.cpu_count()))) as pool:
        for n, name, l0, l1, par, more in pool.imap_unordered(job, jobs):
            r = GM[n]["par"]
            par = {k: int(v) for k, v in dict(par, SEND1=r["SEND1"], SEND2=r["SEND2"], VMODE=r["VMODE"], PORTA=r["PORTA"], BEND=r["BEND"]).items()}
            par, off = level(n, par, more)
            old[n].update(par=par)
            old[n].pop("more", None)
            if more:
                old[n]["more"] = more
            print(f"{n:3d} {old[n]['name']:24s} from {name:14s} match {l0 or 0:5.1f} -> {l1 or 0:5.1f} dB  volume {par['VOLUME']:3d}"
                  + (f"  LEVEL {off:+.1f}" if abs(off) > .7 else ""), flush=True)
    with open(a.out, "w") as f:
        f.write('{\n "name": "MiniTraxGM",\n "version": "0.2",\n "order": ' + json.dumps(data["order"]) + ',\n "sounds": [\n')
        f.write(",\n".join("  " + json.dumps(old[n], separators=(",", ":")) for n in sorted(old)) + "\n ]\n}\n")


if __name__ == "__main__":
    main()
