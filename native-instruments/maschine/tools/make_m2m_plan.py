#!/usr/bin/env python3
"""MIDI2Maschine web page data: a prepared template and the byte map the page fills.

usage: python3 make_m2m_plan.py <template.mxprj> <mgm-zones.json> <out-dir>

<template.mxprj> is Template 2 (Ian's "Ode to Joy redo", Maschine+ 3.7.1, 8 Dec 2026; see
../docs/midi2maschine-design.md). midi2maschine.py first fills it from an empty song, which bakes
in the structure (each pattern pointed at pad 1's biggest note list, every pattern in every scene,
the drum clip at bar 1, every group on a MaschineGM sound, no project-folder sample paths). Then
every value the page changes is listed as a byte span of that prepared file:

  m2m-template.mxprj  the prepared template
  m2m-plan.json       { archive: start, length, size fields to grow with it; tempo offset;
                        name span; groups: [{ mode, notes: [[lenA, lenB, noteA, velB, posA, posB]],
                        head, lengths, zones, type, names }], clip: { lengths, event, start } }

The page (../js/m2ms-core.js) replaces the spans from the end of the archive backwards, then
grows the size fields by the archive's change in length. Research tool for RosettaGM (MPL-2.0).
"""
import json
import os
import struct
import sys
import tempfile

import mido

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
import midi2maschine as X  # noqa: E402
from make_mgm_sound import load, write  # noqa: E402
from make_zone_test import containers, pstr  # noqa: E402

NAME = 'MIDI2Maschine'
ZONE_ROWS = {7: (1, 2, 3), 11: (1, 2, 3), 14: (1, 2, 3), 18: (1, 2, 3), 34: (1, 2, 3), 38: (1, 2, 3),
             41: (1, 2, 3), 75: (1, 2), 79: (3,)}


def int_spans(d, count):
    """(start, end) of the first `count` portable integers of a row."""
    out, i = [], 0
    for _ in range(count):
        _, j = X.tok(d, i)
        out.append((i, j))
        i = j
    return out


def empty_midi(path):
    mf = mido.MidiFile(ticks_per_beat=480)
    tr = mido.MidiTrack()
    tr.append(mido.MetaMessage('set_tempo', tempo=500000, time=0))
    tr.append(mido.MetaMessage('end_of_track', time=1920))
    mf.tracks.append(tr)
    mf.save(path)


def main(argv):
    if len(argv) < 4:
        print(__doc__); return 1
    template, manifest, out = argv[1:4]
    os.makedirs(out, exist_ok=True)
    tmp = tempfile.mkdtemp()
    empty_midi(os.path.join(tmp, 'empty.mid'))
    prepared = os.path.join(out, 'm2m-template.mxprj')
    X.convert(template, manifest, os.path.join(tmp, 'empty.mid'), prepared)
    # the project's own name, where row 2 starts with it (Template 2; Template 3 has none there)
    b, d0, arc, rows = load(prepared)
    d = rows[2][2]
    has_name = d[:2] == b'\x00\x01' and 0 < d[2] < 128 and all(32 <= c < 127 for c in d[3:3 + d[2]])
    if has_name:
        write(b, d0, arc, rows, {2: b'\x00' + pstr(NAME) + d[3 + d[2]:]}, prepared)

    b, d0, arc, rows = load(prepared)
    a0 = d0 + 24
    at = lambda i, o: a0 + rows[i][1] + o         # noqa: E731  file offset of byte o in row i
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
    assert len(paths) == 16 * X.GROUPS and all(b'Sounds/' in rows[i][2] for i in paths)
    starts = paths[::16]
    group_of = lambda i: max([g for g, s in enumerate(starts) if s < i] or [0])  # noqa: E731
    pats = [i for i, r in enumerate(rows) if r[2] == X.name_row('Pattern 1')]
    clips = [i for i, r in enumerate(rows) if r[2] == X.name_row('Clip 1')]
    lists = X.note_lists(rows)
    plan = {'version': 1, 'ppq': X.PPQ, 'groupsMax': X.GROUPS, 'archive': {'start': a0, 'length': M.u32(b, d0 + 20)},
            'sizes': [[d0 + 12, 8], [d0 + 20, 4]], 'groups': []}
    for off, end in containers(b, 0, []):
        if off < a0 and end >= a0 + plan['archive']['length']:
            plan['sizes'].append([off, 8])
    for o in range(a0 + 0x26, a0 + 0x200):
        v = struct.unpack_from('<f', b, o)[0]
        if 20 <= v <= 1000 and b[o:o + 4] == b[o + 4:o + 8]:
            plan['tempo'] = o
            break
    if has_name:
        plan['name'] = [at(2, 1), at(2, 3 + rows[2][2][2])]
    for g in range(X.GROUPS):
        mine = [(h, v) for h, v in lists if group_of(h) == g]
        head, vals = max(mine, key=lambda hv: len(hv[1]))
        gp = {'mode': None, 'cap': len(vals)}
        clip = [c for c in clips if group_of(c) == g]
        pat = [p for p in pats if group_of(p) == g]
        if clip:
            gp['mode'] = 'clip'
        elif pat:
            gp['mode'] = 'pattern'
            lr = pat[0] + 4
            sp = int_spans(rows[lr][2][1:], 3)
            v3 = X.tok(rows[lr][2], 1 + sp[2][0])[0]
            gp['lengths'] = [[at(lr, 1 + a), at(lr, 1 + e)] for a, e in sp[:3 if v3 else 2]]
        h = rows[head][2]
        sp = X.pos_before_cls(h)
        gp['head'] = [at(head, sp[0]), at(head, sp[1])]
        notes = []
        for k, v in enumerate(vals):
            d = rows[v][2]
            ln, nt, vl = X.values_at(d)
            row = [at(v, ln[0]), at(v, ln[1]), at(v, nt[0]), at(v, vl[1]), 0, 0]
            if k + 1 < len(vals):
                ps = X.pos_before_cls(d, vl[1])
                if ps:
                    row[4:] = [at(v, ps[0]), at(v, ps[1])]
                else:
                    ps2 = X.pos_before_cls(rows[v + 1][2])
                    assert ps2 and ps2[0] == 0
                    row[4:] = [at(v + 1, ps2[0]), at(v + 1, ps2[1])]
            notes.append(row)
        gp['notes'] = notes
        zones = []
        for z in paths[16 * g:16 * g + 16]:
            d = rows[z][2]
            p = d.index(b'Sounds/')
            q = d.index(b'.wav', p) + 4
            assert d[p - 2] == 1 and d[p - 1] == q - p
            zn = {'path': [at(z, p - 2), at(z, q)]}
            for off, idx in ZONE_ROWS.items():
                sp = int_spans(rows[z + off][2], max(idx) + 1)
                zn[str(off)] = [[at(z + off, sp[k][0]), at(z + off, sp[k][1])] for k in idx]
            zones.append(zn)
        gp['zones'] = zones
        tpe = paths[16 * g + 15] + 107
        sp = int_spans(rows[tpe][2], 3)
        gp['type'] = [[at(tpe, sp[k][0]), at(tpe, sp[k][1])] for k in (1, 2)]
        plan['groups'].append(gp)
    # each pad-1 sound's name, in group order (the name row comes just before the group's first
    # sample row, so it can't be placed by group_of; 0.2 gave each group the next group's name)
    nm = pstr('001 Grand Piano')
    names = [(i, r[2].index(nm)) for i, r in enumerate(rows) if nm in r[2] and b'.wav' not in r[2] and len(r[2]) < 40]
    assert len(names) == X.GROUPS, names
    for gp, (i, o) in zip(plan['groups'], names):
        gp['names'] = [[at(i, o), at(i, o + len(nm))]]
    plan['clip'] = {'lengths': []}
    if clips:
        c = clips[0] + 4
        sp = int_spans(rows[c][2][1:], 3)
        ev = [i + 3 for i, r in enumerate(rows) if b'NI::MASCHINE::DATA::ClipEvent' in r[2]][0]
        e1 = X.tok(rows[ev][2], 1)[1]
        plan['clip']['lengths'] = [[at(c, 1 + a), at(c, 1 + e)] for a, e in sp] + [[at(ev, 1), at(ev, e1)]]
    # check: every span lies inside the archive, none overlap
    spans = sorted([s for gp in plan['groups'] for s in
                    [gp['head']] + gp.get('lengths', []) + gp['type'] + gp['names'] +
                    [[n[0], n[1]] for n in gp['notes']] + [[n[2], n[3]] for n in gp['notes']] +
                    [[n[4], n[5]] for n in gp['notes'] if n[5]] +
                    [s2 for zn in gp['zones'] for k, v in zn.items() for s2 in ([v] if k == 'path' else v)]] +
                   plan['clip']['lengths'] + ([plan['name']] if has_name else []))
    for (a, e), (a2, _) in zip(spans, spans[1:]):
        assert a < e <= a2, (a, e, a2)
    assert spans[0][0] >= a0 and spans[-1][1] <= a0 + plan['archive']['length']
    plan['names'] = '001 Grand Piano'
    json.dump(plan, open(os.path.join(out, 'm2m-plan.json'), 'w'), separators=(',', ':'))
    print('wrote', prepared, 'and m2m-plan.json:', len(spans), 'spans,',
          ', '.join('%s %s %d' % ('ABCDEFGH'[g], gp['mode'], gp['cap']) for g, gp in enumerate(plan['groups'])))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
