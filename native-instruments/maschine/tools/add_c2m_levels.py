#!/usr/bin/env python3
"""Add sound volume, zone gain and group fader float offsets to data/c2m-plan.json (Move2Maschine 0.1.1).

usage: python3 add_c2m_levels.py [data-dir]

Template 4's prepared copy (data/c2m-template.mxprj) is read again; nothing in it changes. Each Sampler
zone has a float row at zone path row + 52 ("00 <f32> <f32>", 0.75 in every zone: the zone's gain), and
each sound has two such rows before its first zone, at -725 and -716 (0.75, 0.75: its level rows; its own
Aux levels follow). The plan gets, per group, "gain": [16] float offsets (one per zone) and "volume": the
offset of the -725 row's floats. Like the Aux floats, each is written twice (offset and offset + 4).
The meaning of these rows is a guess until a Maschine+ test confirms it (0.75 = 0 dB, as for Aux).

Research tool for RosettaGM (MPL-2.0).
"""
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_mgm_sound import load  # noqa: E402

def main(argv):
    data = argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
    b, d0, arc, rows = load(os.path.join(data, 'c2m-template.mxprj'))
    plan_path = os.path.join(data, 'c2m-plan.json')
    plan = json.load(open(plan_path))
    a0 = d0 + 24
    assert a0 == plan['archive']['start'], (a0, plan['archive'])
    at = lambda i, o: a0 + rows[i][1] + o  # noqa: E731
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
    assert len(paths) == 16 * len(plan['groups'])
    def float_row(i):
        d = rows[i][2]
        assert len(d) == 18 and d[0] == 0 and d[1:5] == d[5:9] and abs(struct.unpack('<f', d[1:5])[0] - 0.75) < 1e-6, (i, d.hex())
        return at(i, 1)
    for g, gp in enumerate(plan['groups']):
        z = paths[16 * g:16 * g + 16]
        gp['gain'] = [float_row(i + 52) for i in z]
        gp['volume'] = float_row(z[0] - 725)
        float_row(z[0] - 716)
    # sanity: group A's Aux floats sit 26 and 36 rows after its volume row (rows 328/338 vs 302)
    assert plan['groups'][0]['aux'][0] == at(paths[0] - 699, 1), (plan['groups'][0]['aux'], at(paths[0] - 699, 1))
    # Group faders (18 Dec 2026, found with mplus_faders.py: each group's fader marked 0.40 + 0.02 n on the device):
    # after each group's "00 01 01 ff 01 ff 01 ff 01 ff 01" row, eight object refs, then "00 <f32> <f32>" = the fader.
    marks = [m.start() for m in re.finditer(re.escape(b'\x00\x01\x01\xff\x01\xff\x01\xff\x01\xff\x01'), b)]
    assert len(marks) == len(plan['groups']), marks
    for gp, m in zip(plan['groups'], marks):
        o = b.index(struct.pack('<ff', 0.75, 0.75), m)
        assert o - m in (42, 50) and b[o - 1] == 0, (m, o)
        gp['fader'] = o
    with open(plan_path, 'w') as f:
        json.dump(plan, f, separators=(',', ':'))
    print('added gain/volume offsets for', len(plan['groups']), 'groups')

if __name__ == '__main__':
    sys.exit(main(sys.argv))
