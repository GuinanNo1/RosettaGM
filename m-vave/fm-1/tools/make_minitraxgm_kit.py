#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""MiniTraxGM's drum kit: short samples cut from EP_GM's drums (GeneralUser GS), 22050 Hz mono, and which one, at which
pitch and on which drum track, plays each GM drum note. Writes pack/drums/*.wav and data/minitraxgm-kit.json.

The firmware plays three drum tracks at once (a fourth stays silent), 11 keys and 8 voices each. A step can hold
several keys but has one velocity, so the tracks group what is played alike: kicks and snares; hats and cymbals; toms
and percussion. The hats cut each other (choke 1), and so do the triangles (choke 2); the rest rings on."""
import json
import os
import sys
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "..", "..", "teenage-engineering", "ep", "pack", "EP_GM", "drums")
DRUMS = os.path.join(HERE, "..", "pack", "drums")
OUT = os.path.join(HERE, "..", "data", "minitraxgm-kit.json")
RATE = 22050
# short name, EP_GM file, seconds kept, level in the kit (dB, its peak against the kick's)
SAMPLES = [
    ("kick", "001 Std Kick", .2, 0), ("kick 2", "009 Std Kick2", .2, 0), ("snare", "002 Std Snare", .4, -2),
    ("snare 2", "010 Std Snare2", .4, -2), ("rim", "011 Std Rim", .17, -6), ("clap", "003 Std Clap", .26, -4),
    ("closed hat", "004 Std CH", .16, -12), ("pedal hat", "012 Std PedalHH", .1, -14), ("open hat", "005 Std OH", .7, -11),
    ("tom", "006 Std Tom", .7, -3), ("low tom", "014 Std TomLo", .8, -2), ("crash", "007 Std Crash", 1.5, -7),
    ("ride", "013 Std Ride", .9, -11), ("ride bell", "088 Jazz Bell", .7, -12), ("splash", "104 Brush Splash", .7, -9),
    ("china", "023 Room China", 1.0, -8), ("tambourine", "008 Std Tamb", .3, -11), ("cowbell", "016 Std Cowbell", .17, -9),
    ("conga", "024 Room Conga", .23, -5), ("cabasa", "101 Brush Cabasa", .09, -11), ("maracas", "064 Elec Maracas", .1, -12),
    ("claves", "080 808 Claves", .06, -9), ("woodblock", "116 Orch WoodBlk", .11, -8), ("triangle", "117 Orch Triangle", .7, -13),
]
# GM note: (sample, semitones, drum track 1..3)
MAP = {
    35: ("kick 2", 0, 1), 36: ("kick", 0, 1), 37: ("rim", 0, 1), 38: ("snare", 0, 1), 39: ("clap", 0, 1),
    40: ("snare 2", 0, 1), 41: ("low tom", -3, 3), 42: ("closed hat", 0, 2), 43: ("low tom", 0, 3),
    44: ("pedal hat", 0, 2), 45: ("tom", -3, 3), 46: ("open hat", 0, 2), 47: ("tom", 0, 3), 48: ("tom", 3, 3),
    49: ("crash", 0, 2), 50: ("tom", 6, 3), 51: ("ride", 0, 2), 52: ("china", 0, 2), 53: ("ride bell", 0, 2),
    54: ("tambourine", 0, 2), 55: ("splash", 0, 2), 56: ("cowbell", 0, 3), 57: ("crash", 2, 2), 58: ("cabasa", -8, 3),
    59: ("ride", 2, 2), 60: ("conga", 9, 3), 61: ("conga", 5, 3), 62: ("conga", 2, 3), 63: ("conga", 0, 3),
    64: ("conga", -5, 3), 65: ("tom", 9, 3), 66: ("tom", 5, 3), 67: ("cowbell", 7, 3), 68: ("cowbell", 3, 3),
    69: ("cabasa", 0, 3), 70: ("maracas", 0, 3), 71: ("triangle", 3, 3), 72: ("triangle", 0, 3), 73: ("cabasa", 3, 3),
    74: ("cabasa", -4, 3), 75: ("claves", 0, 3), 76: ("woodblock", 0, 3), 77: ("woodblock", -5, 3),
    78: ("conga", 7, 3), 79: ("conga", 3, 3), 80: ("triangle", 0, 3), 81: ("triangle", 0, 3),
}
NAMES = ("Acoustic Bass Drum|Bass Drum 1|Side Stick|Acoustic Snare|Hand Clap|Electric Snare|Low Floor Tom|Clos"
         "ed Hi-Hat|High Floor Tom|Pedal Hi-Hat|Low Tom|Open Hi-Hat|Low-Mid Tom|Hi-Mid Tom|Crash Cymbal 1|High"
         " Tom|Ride Cymbal 1|Chinese Cymbal|Ride Bell|Tambourine|Splash Cymbal|Cowbell|Crash Cymbal 2|Vibrasla"
         "p|Ride Cymbal 2|Hi Bongo|Low Bongo|Mute Hi Conga|Open Hi Conga|Low Conga|High Timbale|Low Timbale|Hi"
         "gh Agogo|Low Agogo|Cabasa|Maracas|Short Whistle|Long Whistle|Short Guiro|Long Guiro|Claves|Hi Wood B"
         "lock|Low Wood Block|Mute Cuica|Open Cuica|Mute Triangle|Open Triangle").split("|")               # GM notes 35 to 81
CHOKE = {42: 1, 44: 1, 46: 1, 80: 2, 81: 2}             # the rest: one-shots


def load(path):
    with wave.open(path, "rb") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, w.getnchannels()).mean(1) / 32768.0
        return x, w.getframerate()


def resample(x, sr):
    """to RATE, by the spectrum (nothing above half of it left)"""
    n = int(len(x) * RATE / sr)
    pad = np.concatenate([x, np.zeros(sr // 4)])
    m = int(len(pad) * RATE / sr)
    X = np.fft.rfft(pad)[:m // 2 + 1]
    f = np.fft.rfftfreq(m, 1 / RATE)[:len(X)]
    X = X * np.clip((RATE / 2 - f) / 700, 0, 1)
    return np.fft.irfft(X, m)[:n] * m / len(pad)


def main():
    os.makedirs(DRUMS, exist_ok=True)
    names, rows, total = [], [], 0
    for i, (name, src, secs, db) in enumerate(SAMPLES):
        x, sr = load(os.path.join(SRC, src + ".wav"))
        x = x[:int(secs * sr)]
        k = min(len(x), int(max(.01, secs * .35) * sr))      # the cut's fade
        if len(x) == int(secs * sr):
            x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
        y = resample(x, sr)
        peak = float(np.abs(y).max())
        y = y / peak * .92                                   # each at full scale; "gain" is its level in the kit
        fn = f"{i + 1:02d} {name}.wav"
        with wave.open(os.path.join(DRUMS, fn), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((y * 32767).astype("<i2").tobytes())
        total += len(y) // 2
        names.append(name)
        rows.append(dict(name=name, file=fn, seconds=round(len(y) / RATE, 3), gain=db))
    notes = {str(n): dict(name=NAMES[n - 35], sample=names.index(s), pitch=p, track=t, choke=CHOKE.get(n, 0)) for n, (s, p, t) in sorted(MAP.items())}
    for t in range(1, 4):
        keys = {(v["sample"], v["pitch"], v["choke"]) for v in notes.values() if v["track"] == t}
        if len(keys) > 11:
            print(f"drum track {t}: {len(keys)} sounds; a track holds 11, so a converter picks those a song plays")
    json.dump(dict(name="MiniTraxGM Standard Kit", rate=RATE, samples=rows, notes=notes), open(OUT, "w"), indent=1)
    print(f"{len(rows)} samples, {sum(r['seconds'] for r in rows):.1f} s, about {total / 1024:.0f} KB of the bank's 214")


if __name__ == "__main__":
    sys.exit(main())
