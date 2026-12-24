#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""data/minitrax-base.mtx: what MIDI2MiniTrax starts from when no backup is loaded. A new project's settings and empty
patterns as the firmware writes them (slot 1), the 16 GM user presets, and the whole GM kit as the sample bank.
Run it again after a firmware change that moves the project's layout, then the tests (tests/m2mt_check.mjs).

    MINITRAX=~/fm1-minitrax python3 make_minitrax_base.py
"""
import os
import tempfile

from make_minitraxgm_test import GM, PRESETS, bank, snd
from mtx_host import add_bank, run, sound

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "minitrax-base.mtx")

with tempfile.TemporaryDirectory() as d:
    b = bank()
    open(f"{d}/bank.bin", "wb").write(b)
    lines = [f"samples {d}/bank.bin", "mtclear"]
    for i, n in enumerate(PRESETS):
        lines += sound(1, snd(n), GM["order"]) + [f"usersave 1 {i + 1}"]
    run(lines + ["mtclear", "projsave 1 base", "backup out:t.bak"], d)
    add_bank(f"{d}/t.bak", b, OUT)
print(OUT, os.path.getsize(OUT), "bytes")
