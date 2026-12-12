#!/usr/bin/env python3
"""Render the sounds for the first Polyend Tracker hardware test from GeneralUser GS.

    python3 polyend/tracker/tools/make_test_audio.py /path/to/GeneralUser-GS.sf2 OUTDIR

Writes OUTDIR/<name>.wav (16-bit stereo, 44.1 kHz) and OUTDIR/sounds.json, which
polyend/tracker/tests/make_hw_test.mjs turns into a Tracker project with ptfile.js:

- 001 Grand Piano: note 60, one-shot, decay trimmed at -60 dB (2.5 s at most).
- 017 Drawbar Organ and 049 String Ensemble 1: note 60, held, with a forward loop in the steady
  part. The organ repeats exactly (a click means the Tracker moved a loop point); the strings are a
  layered, detuned sound that never repeats exactly, so they rely on the crossfade. Both loop frames sit on left-channel zero crossings (the Tracker's snap-to-zero would
  otherwise move them) and the loop end is crossfaded into the audio before the loop start.
- GM Kit: GM drum notes 35..81 rendered one by one and joined, with each hit's start frame for a
  Beat Slice instrument (slice n = GM note 35 + n, played by Tracker note 24 + n).

Needs the fluidsynth command, numpy, scipy and mido (teenage-engineering/ep/tools/fsrender.py renders the notes).
Part of RosettaGM (MPL-2.0). Samples: GeneralUser GS by S. Christian Collins.
"""
import json
import os
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))  # repo root
sys.path.insert(0, os.path.join(ROOT, 'teenage-engineering', 'ep', 'tools'))
sys.path.insert(0, os.path.join(ROOT, 'ableton', 'move', 'tools'))
from fsrender import render  # noqa: E402
from sf2 import SF2  # noqa: E402
import make_epgm as E  # noqa: E402  (settle_time, source_periods, render_velocity)

SR = 44100
PEAK = 10 ** (-1 / 20)          # normalise to -1 dBFS
GUARD = 0.02                    # silence after each drum hit (s)
DRUM_MAX = 1.2                  # longest drum hit (s); cymbals get CYMBAL_MAX
CYMBAL_MAX = 2.0
CYMBALS = {49, 51, 52, 53, 55, 57, 59}
SNAP = 10                       # kSnapToZeroThreshold in the firmware's play_memory.h
XFADE = 0.1


def write_wav(path, st):
    pcm = np.clip(np.round(st * 32767), -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return pcm


def trim_lead(st):
    m = np.abs(st).max(axis=1)
    pk = m.max() or 1.0
    lead = max(0, int(np.argmax(m > pk * 10 ** (-50 / 20))) - int(0.001 * SR))
    return st[lead:]


def decay_end(st, cap):
    fr = int(0.01 * SR)
    e = E.env_db(st.mean(axis=1), fr)
    peak_i = int(np.argmax(e))
    quiet = np.nonzero(e < -60)[0]
    after = quiet[quiet > peak_i]
    stop = min(len(st), int(cap * SR), int(after[0] * fr) if len(after) else len(st))
    st = st[:stop].copy()
    f = min(stop, int(0.02 * SR) if stop < int(cap * SR) else int(0.3 * SR))
    st[-f:] *= np.linspace(1, 0, f)[:, None]
    return st


def zero_crossings(left, lo, hi):
    """Frames in [lo, hi) where the left channel changes sign upwards (the frame after the change)."""
    seg = left[lo - 1:hi]
    return [lo + i for i in range(len(seg) - 1) if seg[i] < 0 <= seg[i + 1]]


def make_snappable(left_pcm, i):
    """Make frame i count as a zero crossing for the firmware: |v| <= 10 with a sign change next to it."""
    if abs(int(left_pcm[i])) > SNAP:
        left_pcm[i] = 0


def looped(sf, sf_path, prog, note=60):
    hold = 1.0 + E.LOOP_SRC_MAX + 0.6
    st = render(sf_path, prog, [note], hold, vel=E.render_velocity(sf, prog), stereo=True)[note]
    st = trim_lead(st)
    mono = st.mean(axis=1)
    settle = E.settle_time(sf, prog, note)
    period = SR / (440.0 * 2 ** ((note - 69) / 12))
    x = int(XFADE * SR)
    # Loop start: the first rising zero crossing of the left channel after the sound settles.
    ls = zero_crossings(st[:, 0], max(x + 1, int(settle * SR)), len(st))[0]
    # Loop length: whole periods (and multiples of the SoundFont's own loops) as in EP_GM, scored by
    # how well the audio after the end matches the audio after the start; then moved to the
    # nearest left-channel rising zero crossing.
    cands = set()
    k = max(1, int(np.ceil(E.LOOP_MIN * SR / period)))
    while k * period <= E.LOOP_MAX * SR:
        cands.add(int(round(k * period)))
        k += 1
    for p in E.source_periods(sf, prog, note):
        m = 1
        while m * p <= E.LOOP_SRC_MAX * SR:
            if m * p >= E.LOOP_MIN * SR * 0.6:
                cands.add(int(round(m * p)))
            m += 1
    w = 4096
    ref = mono[ls - x:ls + w]
    best = None
    for L in sorted(c for c in cands if ls + c + w < len(mono)):
        for le in zero_crossings(st[:, 0], ls + L - 6, ls + L + 7):
            c = mono[le - x:le + w]
            v = float(np.dot(ref, c) / (np.linalg.norm(ref) * np.linalg.norm(c) + 1e-12)) - 0.04 * (L / SR)
            if best is None or v > best[0]:
                best = (v, le)
    le = best[1]
    t = np.linspace(0, 1, x)[:, None]
    st[le - x:le] = st[le - x:le] * np.sqrt(1 - t) + st[ls - x:ls] * np.sqrt(t)
    # After the loop: the loop played on and faded (release), then a little silence.
    n = int(0.3 * SR)
    cyc = st[ls:le]
    tail = np.tile(cyc, (n // len(cyc) + 1, 1))[:n] * np.linspace(1, 0, n)[:, None]
    st = np.concatenate([st[:le], tail, np.zeros((int(0.02 * SR), 2))])
    return st, ls, le, best[0]


def piano(sf, sf_path):
    prog, note = 0, 60
    st = render(sf_path, prog, [note], E.DECAY_CAP + 0.4, vel=E.render_velocity(sf, prog), stereo=True)[note]
    return decay_end(trim_lead(st), E.DECAY_CAP)


def kit(sf_path):
    notes = list(range(35, 82))
    audio = render(sf_path, 0, notes, CYMBAL_MAX + 0.2, vel=100, drum=True, stereo=True)
    parts, starts, pos = [], [], 0
    for n in notes:
        st = decay_end(trim_lead(audio[n]), CYMBAL_MAX if n in CYMBALS else DRUM_MAX)
        st = np.concatenate([st, np.zeros((int(GUARD * SR), 2))])
        starts.append(pos)
        parts.append(st)
        pos += len(st)
    return np.concatenate(parts), notes, starts


def main(sf_path, out):
    os.makedirs(out, exist_ok=True)
    sf = SF2(sf_path)
    sounds = []

    p = piano(sf, sf_path)
    p *= PEAK / np.abs(p).max()
    write_wav(os.path.join(out, '001 Grand Piano.wav'), p)
    sounds.append({'name': '001 Grand Piano', 'file': '001 Grand Piano.wav', 'playMode': 'oneShot', 'frames': len(p)})

    for prog, name in ((16, '017 Drawbar Organ'), (48, '049 String Ensemble 1')):
        s, ls, le, score = looped(sf, sf_path, prog)
        s *= PEAK / np.abs(s).max()
        path = os.path.join(out, name + '.wav')
        pcm = np.clip(np.round(s * 32767), -32768, 32767).astype('<i2')
        make_snappable(pcm[:, 0], ls)
        make_snappable(pcm[:, 0], le)
        with wave.open(path, 'wb') as w:
            w.setnchannels(2), w.setsampwidth(2), w.setframerate(SR), w.writeframes(pcm.tobytes())
        sounds.append({'name': name, 'file': name + '.wav', 'playMode': 'loopForward', 'frames': len(s),
                       'loop': [ls, le], 'loopMatch': round(score + 0.04 * (le - ls) / SR, 3)})

    k, notes, starts = kit(sf_path)
    k *= PEAK / np.abs(k).max()
    write_wav(os.path.join(out, 'GM Kit.wav'), k)
    sounds.append({'name': 'GM Kit', 'file': 'GM Kit.wav', 'playMode': 'beatSlice', 'frames': len(k),
                   'sliceNotes': notes, 'slices': starts})

    json.dump({'source': 'GeneralUser GS (S. Christian Collins)', 'sounds': sounds},
              open(os.path.join(out, 'sounds.json'), 'w'), indent=1)
    for x in sounds:
        print(x['name'], x['frames'], 'frames', f"{x['frames'] / SR:.2f} s", x.get('loop', ''), x.get('loopMatch', ''))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
