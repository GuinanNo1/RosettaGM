#!/usr/bin/env python3
"""Reads a project made by Circuit2Maschine's TraxVST mode back from its bytes and compares it with what it should hold.

usage: python3 trax_project_check.py <folder from trax_check.mjs --out>
Also writes state.bin there (the plug-in's state as the project holds it) for trax_play.cpp. MPL-2.0.
"""
import json
import os
import re
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools'))
import mxprj_dump as M  # noqa: E402
from make_mgm_sound import load  # noqa: E402
from make_trax_plan import CAPS, state_span, tok  # noqa: E402

folder = sys.argv[1]
want = json.load(open(folder + '/project.json'))
b, d0, arc, rows = load(folder + '/project.mxprj')
assert M.u64(b, 0) == len(b), 'outer size'
assert len(rows) == 311774, len(rows)                     # the template's object count
row = lambda i: rows[i][2]                                # noqa: E731
string = lambda i: row(i)[3:3 + row(i)[2]].decode() if row(i)[1] else ''   # noqa: E731

assert string(2) == want['name'] and abs(struct.unpack('<f', row(8)[1:5])[0] - want['tempo']) < 1e-4
tables = [i for i in range(len(rows)) if re.match(rb'\x00\x02..\xff\x01\xff\x01\x01?\x10?.{0,12}\x01\x17\x03', row(i), re.S) and row(i - 2)[:1] == b'\0' and b'\x02\x00\x0f\x00\x00' in row(i - 2)]
assert len(tables) == 16
pats = [i - 6 for i in tables]

note_re = re.compile(rb'\x00(\x01.|\x02..|\x03...)(?:\x00\x01\x01)?(.)(\x00|\x01.)\x01(.)', re.S)
CLASS = {b'\x01\x71': b'\x01\x1dNI::MASCHINE::DATA::NoteEvent' + b'\1' * 4, b'\x01\x75': b'\x01\x28NI::MASCHINE::DATA::FloatModulationEvent' + b'\1' * 4}


def read(x):
    """The list whose object id is x, byte by byte (a position can look like an id, so not by rows)
    -> ([[pos, note, vel, len, chance]], [(pos, value)], positions in file order, shared ids, the id at its end)"""
    o = rows[x][1]
    first = arc[o:o + 4] == b'\x00\x01\x04\x02'
    i = x

    def new(seen=b''):
        nonlocal o, i
        i += 1
        want = M.enc(i) + seen
        assert arc[o:o + len(want)] == want, (x, i, arc[o:o + 12].hex())
        o += len(want)
        return i
    if first:
        o += 10; n = 1026
    else:
        n, o = tok(arc, o)
    notes, moves, shared, kinds, order = [], [], [], {}, []
    for _ in range(n):
        pos, o = tok(arc, o)
        cls = arc[o:o + 2]; o += 2; order.append(pos)
        fresh = first and cls not in kinds.values()
        if fresh:
            assert arc.startswith(CLASS[cls], o); o += len(CLASS[cls])
        if cls == b'\x01\x71':
            kinds[new(b'\1\1\0' * fresh)] = cls; new(b'\1\1\0' * fresh); new()
            m = note_re.match(arc, o)
            notes.append([pos, m[3][1] if m[3] != b'\0' else 0, m[4][0], tok(m[1], 0)[0], m[2][0]]); o = m.end()
            if fresh:
                assert arc[o:o + 3] == b'\1\1\0'; o += 3
        else:
            assert cls == b'\x01\x75', (x, i, cls)
            kinds[new(b'\0\0' * fresh)] = cls; new()
            m = re.compile(rb'\x00\x01\x4a\x02\x25\x04(?:\0{4})?\x01\x04\0{4}\x00\x00\x80\x3f\0{8}\x01\x04(....)\0{12}', re.S).match(arc, o)
            moves.append((pos, struct.unpack('<f', m[1])[0])); o = m.end()
        v, p = tok(arc, o)
        if v == i + 1:
            new(); shared.append(i)
        else:
            shared.append(v); o = p
    v, p = tok(arc, o)
    if first:
        new()
    else:
        o = p
    end = v
    assert arc[o:o + 2] == b'\xff\x01'; o += 2
    if arc[o:o + 2] != b'\xff\x01':
        assert arc[o:o + 2] == kinds[tok(arc, o + 2)[0]]
        o = tok(arc, o + 2)[1]
    assert len(set(shared)) == n
    return notes, moves, order, shared, end


used, pool = 0, None
by_id = {}
for k, t in enumerate(tables):
    p = want['patterns'][k]
    name = string(pats[k])
    length = tok(row(t - 2), 1)[0]
    assert name == (p['name'] if p else 'Pattern %d' % (k + 1)) and length == (p['length'] if p else 3840), (k, name, length)
    by_id[pats[k] - 2] = k
    lists = sorted(tok(row(i), 2)[0] for i in range(t, t + 18) if row(i)[:2] == b'\x01\x6c')
    assert len(lists) == 16
    for s, x in enumerate(lists):                         # the Sounds' objects lie in pad order
        notes, moves, order, shared, end = read(x)
        if pool is None:
            pool = set(shared + [end])
        assert set(shared[:-1]) <= pool and len(notes) == CAPS[s]
        mine = p['notes'][s] if p else []
        assert [n for n in notes if n[0] < length] == mine and len(mine) == sum(n[2] > 1 or n[0] < length for n in notes), (k, s)
        assert all(n[0] >= 122880 and n[2] == 1 for n in notes[len(mine):])
        cue = [(0, ((p['scene'] if p else k) + 1) / 16), (240, 0)]
        if k == s == 0 and notes[0][0] > 0 and moves[0][1] == 0:
            cue = [(notes[0][0], 0), (max(240, notes[0][0]), 0)]; print('no cue in Pattern 1: no knob moves, and Synth 1 starts late')
        assert moves == (cue if s == 0 else []), moves
        if order != sorted(order):
            assert k == 0 and s == 0 and order[1:] == sorted(order[1:]); print('THE FIRST NOTE COMES BEFORE THE CUE: Synth 1 starts late in Pattern 1, which has knob moves')
        used += len(mine)

slots = [i for i in range(tables[-1] + 20, tables[-1] + 400) if row(i).endswith(b'\x01\x9d' + row(i)[-4:]) and row(i)[:2] in (b'\x01\x80', b'\xff\x01')]
assert len(slots) == 16
scene_ids = [i - 4 for i in slots]
for k, i in enumerate(slots):
    assert (by_id[tok(row(i), 2)[0]] == k) if want['patterns'][k] else row(i)[:2] == b'\xff\x01', k
secs = [tok(row(i), 2)[0] for i in range(slots[-1], slots[-1] + 200) if row(i)[:2] == b'\x01\x98']
secs = [scene_ids.index(x) for x in secs]
assert len(secs) == 16 and secs[:len(want['order'])] == want['order'] and all(want['patterns'][k] is None for k in secs[len(want['order']):]), secs
sel = row(slots[-1] + 8)
assert scene_ids.index(tok(sel, sel.index(b'\x01\x98') + 2)[0]) == want['order'][0]
loop = [struct.unpack_from('<dd', row(i), 11 - 8 + 0) for i in (54,)]
assert struct.unpack_from('<d', row(54), 11)[0] == want['length'] / 960, loop

sr = [i for i in range(1000, 1100) if b'__dpf_state_begin__' in row(i)][0]
_, (s, e) = state_span(row(sr))
state = row(sr)[s:e]
kv = state.split(b'\0')
assert kv[kv.index(b'project') + 1] == str(want['project']).encode() and kv[kv.index(b'pack') + 1].startswith(b'1|/in this')
assert abs(struct.unpack('<f', row(sr + 13)[1:5])[0] - want['project'] / 64) < 1e-6
open(folder + '/state.bin', 'wb').write(state)
print('ok: %d notes in %d Patterns, sections %s, state %d bytes' % (used, sum(p is not None for p in want['patterns']), ' '.join(str(x + 1) for x in secs), len(state)))
