#!/usr/bin/env python3
"""MaschineGM: a General MIDI drum kit as a Maschine group (one drum per pad), from a 16-pad kit.

usage: python3 make_mgm_kit.py <kit.mxprj> <GeneralUser-GS.sf2> <out-dir> [name]

The template is a project whose group A is a 16-pad kit with one Sampler zone per pad and no
effects (Ian's "909 kit", Maschine+ 3.7.1, 8 Dec 2026). Each pad keeps its settings; only its
sample changes, in place, to GeneralUser GS's Standard kit (mgm_render.drum_zones), in the order
of PADS (Maschine's usual kit layout), and the pad is renamed. Samples go in the user folder at
"Projects/<name> Samples/", next to "<name>.mxprj". On the Maschine+ the group can then be saved
as a Group (.mxgrp) for the browser. Research tool for RosettaGM (MPL-2.0); no third-party code.
"""
import os
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
from make_mgm_sound import load, write  # noqa: E402
from make_zone_test import NOTE, SR, lead, pstr, setv  # noqa: E402

# pad (1-16, bottom left first) -> GM drum note and name, following the 909 kit's order
PADS = [(36, 'Kick'), (38, 'Snare'), (42, 'Closed Hi-Hat'), (46, 'Open Hi-Hat'),
        (35, 'Kick 2'), (39, 'Hand Clap'), (37, 'Side Stick'), (44, 'Pedal Hi-Hat'),
        (50, 'High Tom'), (48, 'Hi-Mid Tom'), (47, 'Low-Mid Tom'), (45, 'Low Tom'),
        (49, 'Crash'), (40, 'Snare 2'), (51, 'Ride'), (54, 'Tambourine')]
USER_ROOT = '/run/media/mmcblk0p1/Native Instruments/Maschine 3'


def user_sample_row(old, path):
    """A library sample row -> a user-folder sample row (location 1, Standard User Directory)."""
    p = old.index(b'Samples/')
    q = old.index(b'.wav', p) + 4
    assert old[p - 4:p - 2] in (b'\x01\x02', b'\x01\x01') and old[p - 2] == 1 and old[p - 1] == q - p
    r = old.index(b'/', q)                        # the library root string starts with '/'
    assert old[r - 2] == 1
    lib = r + old[r - 1]                          # end of the root string
    assert old[lib] == 1 and lib + 2 + old[lib + 1] == len(old)
    return (old[:p - 4] + b'\x01\x01' + pstr(path) + old[q:r - 2] + pstr(USER_ROOT) +
            pstr('Standard User Directory'))


def main(argv):
    if len(argv) < 4:
        print(__doc__); return 1
    src, sf2, out = argv[1], argv[2], argv[3]
    name = argv[4] if len(argv) > 4 else 'GM Kit'
    import mgm_render
    b, d0, arc, rows = load(src)
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b'Samples/' in r[2]][:16]
    assert len(paths) == 16
    # pad names: the short name row before each pad's first device
    sounds = []
    for z in paths:
        def is_name(d):
            return 4 < len(d) < 40 and d[:2] == b'\x00\x01' and d[2] == len(d) - 3 and all(32 <= c < 127 for c in d[3:])
        k = max(i for i in range(z - 60, z) if is_name(rows[i][2]))
        sounds.append(k)
    sdir = os.path.join(out, name + ' Samples')
    os.makedirs(sdir, exist_ok=True)
    audio = mgm_render.drum_zones(sf2, [n for n, _ in PADS])
    edits = {}
    for pad, (z, k, (note, label)) in enumerate(zip(paths, sounds, PADS)):
        pcm, _ = audio[note]
        fname = '%s %02d %s.wav' % (name, pad + 1, label)
        with wave.open(os.path.join(sdir, fname), 'wb') as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        last = len(pcm) - 1
        edits[z] = user_sample_row(rows[z][2], 'Projects/%s Samples/%s' % (name, fname))
        for off in (7, 14):
            v = lead(rows[z + off][2], 4)[0]
            edits[z + off] = setv(rows[z + off][2], 4, {1: last, 2: last, 3: last if off == 14 else last - 1})
        edits[z + 75] = setv(rows[z + 75][2], 3, {1: last, 2: last})
        edits[z + 79] = setv(rows[z + 79][2], 4, {3: last})
        edits[k] = b'\x00' + pstr(label)
        print('pad %2d  %-14s GM %d  %s  %.2f s' % (pad + 1, label, note, NOTE[note % 12] + str(note // 12 - 2), len(pcm) / SR))
    for i, r in enumerate(rows):                   # the group's name
        if r[2] == b'\x00' + pstr('909 Kit'):
            edits[i] = b'\x00' + pstr(name)
    dst = os.path.join(out, name + '.mxprj')
    write(b, d0, arc, rows, edits, dst)
    print('wrote', dst)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
