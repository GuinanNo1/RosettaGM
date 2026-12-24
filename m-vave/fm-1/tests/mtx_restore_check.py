#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""An .mtx, as the FM-1 restores it: read with fm1-base's own restore tool, its objects and samples put into a fresh
simulator, each project loaded and played. Fails on a silent project.

    MINITRAX=~/fm1-minitrax python3 m-vave/fm-1/tests/mtx_restore_check.py FILE.mtx [folder with "1 Name.wav" renders]
"""
import glob
import os
import struct
import sys
import tempfile
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
from mtx_host import MINITRAX, run  # noqa: E402

sys.path.insert(0, os.path.join(MINITRAX, "base", "tools"))
import fm1_backup as fb  # noqa: E402

NOBJ = 2 + 21 + 1                                        # app.h OBJ_*: panel, presets, 3 projects of 7, the radio


def level(path):
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float) / 32768
    return 20 * np.log10(np.std(x) + 1e-9)


def main():
    data = open(sys.argv[1], "rb").read()
    image, sections = fb.split(data)
    parsed = fb.parse(image)
    objs = dict(next(p for p in (parsed if isinstance(parsed, tuple) else (parsed,)) if isinstance(p, (list, dict))))
    bank = dict(sections)["LSMP"]
    renders = sorted(glob.glob(os.path.join(sys.argv[2], "[1-3] *.wav"))) if len(sys.argv) > 2 else []
    with tempfile.TemporaryDirectory() as d:
        open(f"{d}/bank.bin", "wb").write(bank)
        with open(f"{d}/store.bin", "wb") as f:
            for o in range(NOBJ):
                b = objs.get(o)
                f.write(struct.pack("<i", -1 if b is None else len(b)) + (b or b""))
        lines = [f"samples {d}/bank.bin", f"storeload {d}/store.bin"]
        for s in (1, 2, 3):
            lines += [f"projload {s}", "master 4096", "wait 200", "tap PLAY", "wait 200", f"wav {s}.wav", "wait 5000", "wavstop",
                      "tap PLAY", "wait 1500"]
        run(lines, d)
        bad = 0
        for s in (1, 2, 3):
            v = level(f"{d}/{s}.wav")
            ref = level(renders[s - 1]) if len(renders) >= s else None
            ok = v > -45 and (ref is None or abs(v - ref) < 3)
            bad += not ok
            print(f"project {s}: {v:.1f} dB" + (f" (made at {ref:.1f})" if ref is not None else "") + ("" if ok else "  FAILED"))
    print(f"{len(objs)} objects, {len(bank)} bytes of samples: " + ("FAILED" if bad else "restores"))
    return bad


if __name__ == "__main__":
    sys.exit(main())
