#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""MiniTraxGM on a MiniTraxFM: an .mtx to restore (three short demo songs on GM sounds and the GM kit; 16 GM sounds as
the user presets), written by the firmware's own code in the simulator, and a render of each song.

    MINITRAX=~/fm1-minitrax python3 make_minitraxgm_test.py OUTDIR
"""
import json
import os
import sys
import tempfile

from mtx_host import MINITRAX, add_bank, kit, run, sound, step_len

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(MINITRAX, "tools"))
import loom_samples as ls  # noqa: E402

GM = json.load(open(os.path.join(HERE, "..", "data", "minitraxgm.json")))
KIT = json.load(open(os.path.join(HERE, "..", "data", "minitraxgm-kit.json")))
KIT_DB = 3.0                                     # the kit against the sounds: the kick's peak
PRESETS = [1, 5, 13, 18, 26, 28, 31, 34, 39, 49, 54, 57, 62, 66, 74, 91]
PANS = {"closed hat": 74, "pedal hat": 74, "open hat": 74, "ride": 52, "crash": 50, "tambourine": 48, "cabasa": 82}


def snd(n):
    return GM["sounds"][n - 1]


def bank():
    d = os.path.join(HERE, "..", "pack", "drums")
    return ls.build([f"{s['name']}={os.path.join(d, s['file'])}%{KIT['rate']}" for s in KIT["samples"]],
                    rate=KIT["rate"], quiet=True, factory=False)


def drums(hits, length):
    """hits: {GM note: [(step from 0, velocity)]} -> the three drum tracks' kits and pattern 1 (a step holds several
    keys at one velocity: the loudest)"""
    out, keys, rows = [], [[], [], []], [{}, {}, {}]
    for n, hs in hits.items():
        m = KIT["notes"][str(n)]
        t = m["track"] - 1
        s = KIT["samples"][m["sample"]]
        k = (m["sample"], m["pitch"], max(0, round(76 + (KIT_DB + s["gain"]) * 127 / 50)), PANS.get(s["name"], 64), m["choke"])
        if k not in keys[t]:
            keys[t].append(k)
        rows[t].setdefault(keys[t].index(k) + 1, {}).update(hs)
    for t in range(3):
        out += kit(5 + t, keys[t] or [(0, 0, 60, 64, 0)], ["kick_snare", "hats_cymb", "toms_perc"][t])
        out.append(f"mtpat {5 + t} 1 {length} 1 50 0")
        loud = {}
        for hs in rows[t].values():
            for st, v in hs.items():
                loud[st] = max(v, loud.get(st, 0))
        for k, hs in rows[t].items():                    # ("hits": a digit a step, 14 of velocity each)
            line = "".join(str(max(1, min(9, round(loud[st] / 14)))) if st in hs else "." for st in range(length))
            out.append(f"hits {5 + t} 1 {k} {line}")
    return out


def song(bpm, tracks, hits, length=64):
    """tracks: [(GM program, level, pan, [(step, steps long, velocity, notes)])]"""
    out = ["mtclear", f"bpm {bpm}", "mtgroove 0"]
    for i, (n, lev, pan, ev) in enumerate(tracks):
        out += sound(i + 1, snd(n), GM["order"], lev, pan) + [f"mtpat {i + 1} 1 {length} 1 50 0"]
        out += [f"mtstep {i + 1} 1 {st + 1} {step_len(ln)} {v} 0 " + " ".join(map(str, ns)) for st, ln, v, ns in ev]
    return out + drums(hits, length) + ["mtscene 1 1 1 1 1 1 1 1 1", "mtstart 1"]


def every(a, b, step, v=100):
    return [(s, v) for s in range(a, b, step)]


def songs():
    CH = [(60, 64, 67, 71), (57, 60, 64, 67), (53, 57, 60, 64), (55, 59, 62, 65)]          # Cmaj7 Am7 Fmaj7 G7
    ep = [(b * 16 + s, ln, v, c) for b, c in enumerate(CH) for s, ln, v in ((0, 5, 90), (6, 2, 72), (10, 5, 80))]
    st = [(b * 16, 15.5, 74, (c[0] + 12, c[2] + 12, c[3] + 12)) for b, c in enumerate(CH)]
    ba = [(b * 16 + s, ln, v, (r + o,)) for b, r in enumerate((36, 33, 29, 31))
          for s, ln, v, o in ((0, 5, 104, 0), (6, 2, 90, 0), (8, 3, 96, 7), (11, 1, 84, 12), (13, 3, 96, 0))]
    fl = [(0, 6, 92, (79,)), (6, 2, 84, (76,)), (8, 8, 90, (72,)), (18, 2, 84, (74,)), (20, 4, 88, (76,)),
          (24, 8, 92, (72,)), (32, 6, 94, (77,)), (38, 2, 84, (76,)), (40, 4, 88, (72,)), (44, 4, 88, (69,)),
          (48, 6, 92, (71,)), (54, 2, 84, (74,)), (56, 8, 96, (79,))]
    pop = song(100, [(5, 100, 64, ep), (49, 84, 52, st), (34, 104, 64, ba), (74, 100, 74, fl)],
               {36: [(b * 16 + s, 110) for b in range(4) for s in (0, 7, 10)], 38: every(4, 64, 8, 104),
                42: [(s, 96 if s % 4 == 0 else 66) for s in range(0, 64, 2) if s != 62], 46: [(62, 90)],
                49: [(0, 84)], 47: [(60, 96)], 43: [(61, 100)], 37: [(15, 60), (47, 60)]})
    # Pachelbel's Canon (public domain): two bars of its ground, twice
    root = [50, 45, 47, 42, 43, 38, 43, 45]
    tri = [(62, 66, 69), (61, 64, 69), (59, 62, 66), (57, 61, 66), (59, 62, 67), (57, 62, 66), (59, 62, 67), (61, 64, 69)]
    vln = [78, 76, 74, 73, 71, 69, 71, 73]
    canon = song(76, [(26, 100, 46, [(i * 8 + k * 2, 3, 84 - 6 * (k % 2), (n,)) for i, c in enumerate(tri)
                                     for k, n in enumerate((c[0], c[1], c[2], c[1]))]),
                      (41, 96, 76, [(i * 8, 7.8, 88, (n,)) for i, n in enumerate(vln)]),
                      (43, 104, 64, [(i * 8, 7.6, 92, (n,)) for i, n in enumerate(root)]),
                      (49, 80, 64, [(i * 8, 7.9, 70, (c[0], c[2], c[1] + 12)) for i, c in enumerate(tri)])],
                 {54: every(4, 64, 8, 60)})
    pc = [(57, 60, 64, 69), (53, 60, 65, 69), (55, 59, 62, 67), (52, 59, 64, 67)]                 # Am F G Em
    bs = [(b * 16 + s, 1.4, 112 if s % 8 == 0 else 92, (r + (12 if s % 4 == 2 else 0),)) for b, r in enumerate((33, 29, 31, 28))
          for s in range(0, 16, 2)]
    ld = [(0, 3, 100, (76,)), (3, 3, 96, (74,)), (6, 6, 100, (72,)), (14, 2, 90, (69,)), (16, 3, 100, (72,)), (19, 3, 96, (74,)),
          (22, 8, 100, (77,)), (32, 3, 100, (79,)), (35, 3, 96, (77,)), (38, 6, 100, (74,)), (46, 2, 90, (71,)),
          (48, 3, 100, (76,)), (51, 3, 96, (74,)), (54, 10, 100, (71,))]
    br = [(b * 16 + s, 1.5, 100, tuple(n for n in c[1:])) for b, c in enumerate(pc) for s in (3, 6, 12)]
    syn = song(122, [(39, 104, 64, bs), (91, 84, 64, [(b * 16, 15.5, 80, c) for b, c in enumerate(pc)]),
                     (82, 92, 70, ld), (63, 84, 48, br)],
               {36: every(0, 64, 4, 112), 39: every(4, 64, 8, 100), 42: every(0, 64, 4, 70), 46: every(2, 64, 4, 92),
                69: every(1, 64, 2, 60), 56: [(27, 80), (59, 80)], 49: [(0, 90)], 62: [(b * 16 + s, 84) for b in range(4) for s in (6, 9)],
                64: [(b * 16 + 11, 90) for b in range(4)]})
    return [("Pop", 100, pop), ("Canon", 76, canon), ("Synth", 122, syn)]


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as d:
        b = bank()
        path = os.path.join(d, "bank.bin")
        open(path, "wb").write(b)
        lines = [f"samples {path}", "mtclear"]
        for i, n in enumerate(PRESETS):
            lines += sound(1, snd(n), GM["order"]) + [f"usersave 1 {i + 1}"]
        for i, (name, bpm, ls_) in enumerate(songs()):
            lines += ls_ + ["master 4096", "tap PLAY", "wait 200", f"wav {i + 1}-{name}.wav",
                            f"wait {int(2 * 16 * 60000 / bpm)}", "wavstop", "tap PLAY", "wait 300", f"projsave {i + 1} {name}"]
        lines.append("backup out:t.bak")
        txt = run(lines, d)
        print("\n".join(x for x in txt.splitlines() if x.startswith("projsave")))
        add_bank(os.path.join(d, "t.bak"), b, os.path.join(out, "MiniTraxGM test.mtx"))
        for i, (name, *_r) in enumerate(songs()):
            os.replace(os.path.join(d, f"{i + 1}-{name}.wav"), os.path.join(out, f"{i + 1} {name}.wav"))


if __name__ == "__main__":
    main()
