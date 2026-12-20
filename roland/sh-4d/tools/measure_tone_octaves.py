#!/usr/bin/env python3
"""Measure which octave each recorded SH-4d tone sounds in (20 Dec 2026).

Each tone preview in audio/tones/ (presets) and audio/sh4dgm/ (SH4dGM user tones) was recorded by
record_sh4d_tones.py playing a known note: C4 (60), C2 (36) for basses, a C4-E4-G4 triad for pads,
poly keys and brass. Most presets carry their own Octave setting (and some sound lower or higher by
design), so the same MIDI note comes out in a different octave on different tones. This finds the
lowest strong partial of each take and compares it with the note played: the result is how many
octaves the tone sounds above (+) or below (-) the written note. Takes whose lowest partial isn't
within a semitone of a C (noise, FX, coarse-tuned tones) are left out (no octave known).

Writes data/sh4d-tone-octaves.json: {"MSB.LSB.PC": octaves}. Needs ffmpeg and numpy.
  python3 roland/sh-4d/tools/measure_tone_octaves.py     (from the repo root)
"""
import json, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SR = 22050
CHORD_CATS, BASS_CATS = {35, 36, 38}, {21}


def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def lowest_partial(x):
    """Frequency of the lowest spectral peak at least 12% of the strongest (25 Hz - 5 kHz)."""
    seg = x[int(0.3 * SR):int(1.6 * SR)]   # the held note, past the attack (note starts at 0.25 s)
    if len(seg) < SR // 2 or np.sqrt(np.mean(seg ** 2)) < 1e-4:
        return None
    n = 1 << 16
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), n))
    f = np.fft.rfftfreq(n, 1 / SR)
    band = (f > 25) & (f < 5000)
    top = spec[band].max()
    idx = np.where(band)[0]
    for i in idx:
        if spec[i] >= 0.12 * top and spec[i] >= spec[i - 1] and spec[i] >= spec[i + 1]:
            # parabolic interpolation for a finer frequency
            a, b, c = np.log(spec[i - 1] + 1e-12), np.log(spec[i] + 1e-12), np.log(spec[i + 1] + 1e-12)
            d = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) else 0
            f0 = (i + d) * SR / n
            # A weak fundamental under the first strong partial (a filtered or layered sound): step down
            # to f/2 or f/3 while there is a real peak there.
            for _ in range(3):
                for div in (2, 3):
                    j = int(round(f0 / div * n / SR))
                    if f0 / div > 25 and spec[j - 2:j + 3].max() >= 0.03 * top and spec[j - 2:j + 3].max() >= 4 * np.median(spec[max(1, j - 40):j + 40]):
                        f0 /= div
                        break
                else:
                    break
            return f0
    return None


def octave_of(path, played):
    f = lowest_partial(load(path))
    if not f:
        return None, None
    semis = 69 + 12 * np.log2(f / 440) - played
    octs = round(semis / 12)
    return (octs if abs(semis - 12 * octs) <= 1.0 and -4 <= octs <= 4 else None), round(float(semis), 2)


def main():
    out, detail = {}, {}
    for folder in ('tones', 'sh4dgm'):
        base = os.path.join(ROOT, 'audio', folder)
        prev = json.load(open(os.path.join(base, 'previews.json')))
        for key, m in prev.items():
            if m.get('kind') != 'tone' or m.get('silent'):
                continue
            if m.get('single'):
                played, msb = (36 if m['cat'] == 'bass' else 60), m['msb']
            else:
                played, msb = (36 if m['cat'] in BASS_CATS else 60), 88
            o, semis = octave_of(os.path.join(base, 'tones', m['file']), played)
            tk = f"{msb}.{m['lsb']}.{m['pc']}"
            detail[tk] = semis
            if o is not None:
                out[tk] = o
            print(f"{tk:10} {m['name'][:22]:22} {semis!s:>7} -> {o}", file=sys.stderr)
    dst = os.path.join(ROOT, 'data', 'sh4d-tone-octaves.json')
    with open(dst, 'w') as fh:
        json.dump({'_comment': 'Octaves each recorded SH-4d tone sounds above (+) or below (-) the written note, '
                   'measured from the ▶ recordings by tools/measure_tone_octaves.py. Missing = not measurable.',
                   'octaves': out}, fh, separators=(',', ':'), sort_keys=True)
    vals = list(out.values())
    print(f'{len(out)} of {len(detail)} tones measured; ' +
          ', '.join(f'{v:+d}: {vals.count(v)}' for v in sorted(set(vals))), file=sys.stderr)


if __name__ == '__main__':
    main()
