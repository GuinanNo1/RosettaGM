#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""A short phrase on each MiniTraxGM sound, played by the firmware's own engines in the simulator: audio/NNN.mp3, and
the demo songs of make_minitraxgm_test.py as audio/demo-NAME.mp3.

    MINITRAX=~/fm1-minitrax python3 make_minitraxgm_previews.py [--only 1,5] [--demos FOLDER with "1 Pop.wav" ...]
"""
import argparse
import concurrent.futures as cf
import glob
import json
import os
import subprocess
import tempfile

from mtx_host import run, sound, step_len

HERE = os.path.dirname(os.path.abspath(__file__))
AUDIO = os.path.join(HERE, "..", "audio")
GM = json.load(open(os.path.join(HERE, "..", "data", "minitraxgm.json")))
BPM = 100
GAIN = -2.0                                              # dB on every clip alike (10 with the firmware of the first 71 clips, whose output was lower)


def line(notes, step=2, ln=1.8, last=8, vel=96):
    return [(i * step, last if i == len(notes) - 1 else ln, vel, (n,)) for i, n in enumerate(notes)]


def tune(shift=0):
    return line([n + shift for n in (60, 64, 67, 72, 71, 67, 69, 67)])


def phrase(n):
    """the sound's part in a song, as (step, steps long, velocity, notes); about 5 s at BPM"""
    chords = [(0, 8, 84, (60, 64, 67)), (8, 7, 80, (57, 60, 65)), (15, 9, 86, (59, 62, 67))]
    if n in (1, 2, 3, 4, 5, 6, 7, 8) or 17 <= n <= 32:
        lo = -12 if 25 <= n <= 32 else 0
        ev = [(i * 2, 6 if n < 17 or n > 24 else 2, 92 - 6 * (i % 2), (x + lo,)) for i, x in enumerate((48 + 12 * (lo < 0), 60, 64, 67, 72, 67))]
        if n in (29, 31):                                # muted and driven guitars: low notes and a fifth
            return line([40, 40, 47, 40, 43, 45], 2, 1.5, 2) + [(12, 12, 100, (40, 47, 52))]
        return ev + [(12, 5, 88, (53 + lo // 2, 60 + lo, 65 + lo, 69 + lo)), (17, 8, 92, (52 + lo // 2, 60 + lo, 67 + lo, 72 + lo))]
    if 9 <= n <= 16 or n in (47, 109):
        return tune(12 if n in (9, 10, 11, 15) else 0)
    if 33 <= n <= 40:
        return line([36, 36, 48, 43, 41, 41, 43, 45], 2, 1.7, 9, 104)
    if n in (44, 58, 59, 68, 71):                        # contrabass, trombone, tuba, baritone sax, bassoon
        return tune({44: -24, 59: -24}.get(n, -12))
    if n in (43,):
        return tune(-12)
    if n == 48:                                          # timpani
        return line([43, 43, 38, 43, 45, 43], 2, 1.8, 8, 104)
    if 45 <= n <= 56 or n in (62, 63, 64) or 89 <= n <= 104:
        return [(s, ln - .3, v, c) for s, ln, v, c in chords]
    if n in (73, 79):
        return tune(12)
    if 41 <= n <= 88 or 105 <= n <= 112:
        return tune(-12 if n in (66, 67, 69, 70, 87, 88, 110) else 0)
    if 113 <= n <= 119:
        k = 67 if n in (113, 114, 115, 116) else 48
        return [(s, 1.8, v, (k + o,)) for s, v, o in ((0, 110, 0), (4, 90, 0), (6, 100, 5), (8, 110, 0), (12, 90, 0), (14, 100, 5), (16, 112, 0))]
    return [(0, 20, 100, (60,))]


def clip(n, wav, mp3, db):
    af = f"volume={db}dB,afade=t=in:d=0.005"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", wav, "-ac", "1", "-af",
                    f"{af},silenceremove=start_periods=1:start_threshold=-60dB:stop_periods=1:stop_duration=0.4:stop_threshold=-62dB",
                    "-c:a", "libmp3lame", "-b:a", "56k", mp3], check=True)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--demos")
    a = ap.parse_args()
    todo = [int(x) for x in a.only.split(",")] if a.only else range(1, 129)
    os.makedirs(AUDIO, exist_ok=True)
    ms = 15000 / BPM
    with tempfile.TemporaryDirectory() as d, cf.ThreadPoolExecutor() as ex:
        jobs = []

        def batch(part):
            lines = []
            for n in part:
                ev = phrase(n)
                end = max(s + ln for s, ln, *_ in ev)
                lines += ["mtclear", f"bpm {BPM}", "mtgroove 0"] + sound(1, GM["sounds"][n - 1], GM["order"])
                lines += ["mtpat 1 1 64 1 50 0"]
                lines += [f"mtstep 1 1 {s + 1} {step_len(ln)} {v} 0 " + " ".join(map(str, ns)) for s, ln, v, ns in ev]
                lines += ["mtscene 1 1 1 1 1 1 1 1 1", "mtstart 1", "master 4096", "wait 300", f"wav {n}.wav", "tap PLAY",
                          f"wait {int(end * ms) + 1500}", "wavstop", "tap PLAY", "wait 1200"]
            run(lines, d)

        todo = list(todo)
        list(ex.map(batch, [todo[i::4] for i in range(4) if todo[i::4]]))
        jobs = [ex.submit(clip, n, f"{d}/{n}.wav", os.path.join(AUDIO, f"{n:03d}.mp3"), GAIN) for n in todo]
        for j in jobs:
            j.result()
    if a.demos:
        for f in sorted(glob.glob(os.path.join(a.demos, "[1-3] *.wav"))):
            out = os.path.join(AUDIO, "demo-" + os.path.basename(f)[2:-4].lower() + ".mp3")
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", f, "-af", "volume=-5.4dB,alimiter=limit=0.95",
                            "-c:a", "libmp3lame", "-b:a", "128k", out], check=True)


if __name__ == "__main__":
    main()
