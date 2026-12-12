#!/usr/bin/env python3
"""MaschineGM: render one General MIDI program from GeneralUser GS as stereo looped zones.

    zones(sf2_path, program, roots) -> {root: (stereo int16 frames (n, 2), loop (start, end) or None)}

Each root note is rendered by FluidSynth (teenage-engineering/ep/tools/fsrender.py, reverb and chorus off) and cut
as EP_GM does (teenage-engineering/ep/tools/make_epgm.py): a sustaining instrument gets a seamless loop found in the
settled part of the note (on the mid signal; the same loop and crossfade go to both channels), a
decaying one plays as rendered down to -60 dB. Unlike EP_GM, the audio stays stereo, at 44.1 kHz,
and a looped zone ends at its loop end plus a short tail (Maschine holds the loop while the note
is down). Research tool for RosettaGM (MPL-2.0); needs numpy, scipy, mido and fluidsynth.
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))  # repo root
sys.path.insert(0, os.path.join(ROOT, 'teenage-engineering', 'ep', 'tools'))
import make_epgm as E  # noqa: E402
from fsrender import render  # noqa: E402

SR = E.OUT_SR
TAIL = 0.1           # after a loop end: the loop played on, fading out (s)


def part(st, root, sustain, settle, periods):
    """One zone from a stereo render: (int16 (n, 2), loop or None)."""
    y = st.copy()
    mono = y.mean(axis=1)
    pk = np.max(np.abs(mono)) or 1.0
    lead = max(0, int(np.argmax(np.abs(mono) > pk * 10 ** (-50 / 20))) - int(0.001 * SR))
    y = y[lead:]
    loop = None
    if sustain:
        mid = y.mean(axis=1)
        before = mid.copy()
        ls, le = E.find_loop(mid, root, settle, periods)      # crossfades `mid` in place
        x = int(E.XFADE * SR)
        t = np.linspace(0, 1, x)
        fi, fo = np.sqrt(t), np.sqrt(1 - t)
        for c in range(2):
            y[le - x:le, c] = y[le - x:le, c] * fo + y[ls - x:ls, c] * fi
        n = int(TAIL * SR)
        cyc = y[ls:le]
        tail = np.tile(cyc, (n // len(cyc) + 1, 1))[:n] * np.linspace(1, 0, n)[:, None]
        y = np.concatenate([y[:le], tail])
        loop = (ls, le)
        del before
    else:
        fr = int(0.01 * SR)
        e = E.env_db(y.mean(axis=1), fr)
        quiet = np.nonzero(e < -60)[0]
        after = quiet[quiet > int(np.argmax(e))]
        cap = int(E.DECAY_CAP * SR)
        stop = min(len(y), cap, int(after[0] * fr) if len(after) else len(y))
        f = int((E.DECAY_FADE if stop >= cap else 0.02) * SR)
        y = y[:stop + (f if stop >= cap else 0)]
        y[-f:] *= np.linspace(1, 0, f)[:, None]
    peak = np.max(np.abs(y)) or 1.0
    y = y * min(1.0, 0.89 / peak)                 # at most -1 dBFS; quieter renders stay as they are
    return (np.clip(y, -1, 1) * 32767).astype('<i2'), loop


def zones(sf2_path, program, roots):
    """program: 0-based GM program. roots: MIDI notes to render."""
    sf = E.SF2(sf2_path)
    prog = program
    sus = any(E.sustains(sf, prog, r) for r in roots)
    hold = (1.0 + E.LOOP_SRC_MAX + 0.4) if sus else E.DECAY_CAP + E.DECAY_FADE + 0.05
    audio = render(sf2_path, prog, sorted(set(roots)), hold, vel=E.render_velocity(sf, prog), stereo=True)
    return {r: part(audio[r], r, sus, E.settle_time(sf, prog, r), E.source_periods(sf, prog, r)) for r in roots}


def drum_zones(sf2_path, notes, kit=0):
    """GM drum notes (channel 10, kit = bank 128 preset; 0 = Standard), each a one-shot zone."""
    audio = render(sf2_path, kit, sorted(set(notes)), E.DECAY_CAP + E.DECAY_FADE + 0.05, vel=100, drum=True, stereo=True)
    return {n: part(audio[n], n, False, 0.1, ()) for n in notes}


if __name__ == '__main__':
    out = zones(sys.argv[1], int(sys.argv[2]) - 1, [36, 48, 60, 72])
    for r, (a, loop) in out.items():
        print(r, a.shape, loop)
