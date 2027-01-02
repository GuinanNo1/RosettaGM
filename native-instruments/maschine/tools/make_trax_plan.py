#!/usr/bin/env python3
"""Circuit2Maschine's TraxVST mode: the project template and the map of where the page writes into it.

usage: python3 make_trax_plan.py <C2M Trax 2.mxprj> [out-dir]

The input is made on a Maschine+ by tools/mplus_traxvst_template.py: one Group, TraxVST on Sound 1, 16 Patterns with a fixed
number of notes on each of the 16 Sounds, 16 Scenes, 16 timeline sections. Written to ../data (or out-dir):

  trax-template.mxprj  the project without TraxVST's copy of the song (Ian's own pack, never in the repo) and with every note list
                       cut out, so it isn't a project until js/trax-core.js has written the lists back in
  trax-plan.json       offsets into that file; "full" is its length with the lists, which the size fields count

Note lists (archive rows, one id per row; docs/maschine-file-format.md): `<count>`, then per event `<position> 01 <class>`, its ids
(a note has three, a knob move two), its values, and a small object that events share: written out the first time (the whole first
list), by its id after that. Any list can use any of them, in any order, as Maschine's own saves do. The end is
`<shared object> ff 01` and a pointer to an event (Maschine: the last one added) or `ff 01`.
Research tool for RosettaGM (MPL-2.0).
"""
import json
import os
import re
import struct
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
from make_mgm_sound import load, write  # noqa: E402
from make_zone_test import containers, pstr  # noqa: E402

CAPS = [1024] * 2 + [512] * 6 + [128] * 8
BLANK = b'\0'.join([b'__dpf_state_begin__', b'pack', b'', b'song', b'', b'window', b'100', b'__dpf_state_end__']) + b'\0'


def tok(d, i):
    n = d[i]
    assert n <= 8, (d[i:i + 12].hex(), i)
    return int.from_bytes(d[i + 1:i + 1 + n], 'little'), i + 1 + n


def state_span(d):
    """The plug-in's state inside its row: (start of the length in front, end), (start, end of the state itself)."""
    s, e = d.index(b'__dpf_state_begin__'), d.index(b'__dpf_parameters_end__\0\xfe\0') + 25
    n = e - s
    a = s - 60                                       # u32 1, u32 1, u32 n + 96, "VST3", u32 1, class id, u64 n + 48
    assert struct.unpack_from('<III', d, a) == (1, 1, n + 96) and d[a + 12:a + 20] == b'VST3\1\0\0\0' and M.u64(d, s - 8) == n + 48
    tail = b'List' + struct.pack('<I', 2) + b'Comp' + struct.pack('<QQ', 48, n) + b'Cont' + struct.pack('<QQ', n + 48, 0)
    assert d[e:e + 48] == tail
    size = M.enc(n + 108)
    assert d[a - len(size):a] == size
    return (a - len(size), e + 48), (s, e)


def blob(cid, state):
    n = len(state)
    body = struct.pack('<III', 1, 1, n + 96) + b'VST3\1\0\0\0' + cid + struct.pack('<Q', n + 48) + state + b'List' + struct.pack('<I', 2) + \
        b'Comp' + struct.pack('<QQ', 48, n) + b'Cont' + struct.pack('<QQ', n + 48, 0)
    return M.enc(len(body)) + body


def find(rows, pat):
    return [i for i, r in enumerate(rows) if re.match(rb'\x00\x01.' + pat, r[2], re.S)]


def main(argv):
    if len(argv) < 2:
        print(__doc__); return 1
    out = argv[2] if len(argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
    b, d0, arc, rows = load(argv[1])

    # 1. no song, a neutral name, open on Scene 1
    sr = [i for i, r in enumerate(rows) if b'__dpf_state_begin__' in r[2]]
    assert len(sr) == 1
    d = rows[sr[0]][2]
    (a, e), (s, t) = state_span(d)
    st = d[s:t]
    st = BLANK + st[st.index(b'__dpf_state_end__\0') + 18:]
    edits = {sr[0]: d[:a] + blob(d[s - 40:s - 8], st) + d[e:]}
    d = rows[2][2]
    assert d[:2] == b'\x00\x01'
    edits[2] = b'\x00' + pstr('Circuit2Maschine') + d[3 + d[2]:]
    tmp = os.path.join(tempfile.mkdtemp(), 'full.mxprj')
    write(b, d0, arc, rows, edits, tmp)

    b, d0, arc, rows = load(tmp)
    a0 = d0 + 24
    at = lambda i, o: a0 + rows[i][1] + o         # noqa: E731
    plan = {'version': 1, 'full': len(b), 'sizes': [[d0 + 12, 8], [d0 + 20, 4]]}
    for off, end in containers(b, 0, []):
        if off < a0 and end >= a0 + len(arc):
            plan['sizes'].append([off, 8])
    name_span = lambda i: [at(i, 1), at(i, 3 + rows[i][2][2])]   # noqa: E731
    d = rows[8][2]
    assert d[1:5] == d[5:9] and 20 < struct.unpack('<f', d[1:5])[0] < 999
    plan['tempo'] = at(8, 1)
    plan['name'] = name_span(2)
    plan['group'] = name_span(find(rows, b'Circuit group')[0])
    loop = [(i, r[2].index(struct.pack('<dd', 0, 28))) for i, r in enumerate(rows[:200]) if struct.pack('<dd', 0, 28) in r[2]]
    assert len(loop) == 1 and rows[loop[0][0] - 6][2] == bytes(6)         # the row before it: Loop is off
    plan['loop'] = at(*loop[0]) + 8

    # 2. the Sounds: name and base key (written twice)
    sounds = find(rows, b'Circuit (?:track|samples) ')
    assert len(sounds) == 16
    plan['sounds'] = []
    for n, i in enumerate(sounds):
        d = rows[i - 571][2]
        v, p = tok(d, 1); w, q = tok(d, p)
        assert v == w == 60 + n and d[0] == 0, (n, d.hex())
        plan['sounds'].append({'name': name_span(i), 'key': [at(i - 571, 1), at(i - 571, q)]})

    # 3. the plug-in's state, and its parameters as Maschine keeps them beside it (0..1), in the state's order
    sr = [i for i, r in enumerate(rows) if b'__dpf_state_begin__' in r[2]][0]
    d = rows[sr][2]
    (a, e), (s, t) = state_span(d)
    plan['state'] = {'span': [at(sr, a), at(sr, e)], 'id': at(sr, s - 40), 'data': [at(sr, s), at(sr, t)]}
    kv = d[d.index(b'__dpf_parameters_begin__'):t].split(b'\0')[1:]
    values = {kv[k].decode(): float(kv[k + 1]) for k in range(0, kv.index(b'__dpf_parameters_end__'), 2)}
    floats, i = [], sr + 1
    while len(floats) < len(values):
        d = rows[i][2]
        if len(d) >= 18 and d[0] == 0 and d[1:5] == d[5:9]:
            floats.append((at(i, 1), struct.unpack('<f', d[1:5])[0]))
        i += 1
    here = dict(zip(values, floats))
    want = {'pack': 1 / 128, 'project': 1 / 64, 'scene': 0, 'keys': 1}
    for k, v in want.items():
        assert abs(here[k][1] - v) < 1e-6, (k, here[k], values[k])
    plan['params'] = {'project': {'at': here['project'][0], 'of': 64}}

    # 4. Patterns, and the note list of each Sound in each
    pats = find(rows, b'Circuit pattern ')
    assert len(pats) == 16
    lists, plan['patterns'] = {}, []
    for k, p in enumerate(pats):
        d = rows[p + 4][2]
        v, q = tok(d, 1); w, z = tok(d, q)
        assert v == w == 122880
        plan['patterns'].append({'name': name_span(p), 'lengths': [at(p + 4, 1), at(p + 4, z)], 'object': p - 2})
        for i in range(p + 6, p + 24):
            d = rows[i][2]
            if d[:2] == b'\x01\x6c':
                x = tok(d, 2)[0]
                lists[x] = (k, max(j for j, n in enumerate(sounds) if n < x))
    assert len(set(lists.values())) == len(lists) == 256
    order = sorted(lists)
    cuts, shared, inside = [], [], set()
    note = re.compile(rb'\x00(\x01.|\x02..)\x64\x01(.)\x01\x63', re.S)
    for n, x in enumerate(order):
        k, snd = lists[x]
        cap, moves = CAPS[snd], 2 if snd == 0 else 0
        first = n == 0
        # every id of the list, from its own row to the row of its end
        ids = x + 3 * cap + 2 * moves + (cap + moves if first else 0)
        # read it as the page will write it
        d = rows[x][2]
        if first:
            head = b'\x00\x01\x04\x02\x02\x04\x00\x00\x00\x00'
            assert d.startswith(head + b'\x00\x01\x71\x01\x1dNI::MASCHINE::DATA::NoteEvent\x01\x01\x01\x01'), d.hex()
            o = len(head)
        else:
            v, o = tok(d, 0)
            assert v == cap + moves, (k, snd, d.hex())
        cut = at(x, o)
        seen, got, i, inline = [], 0, x, 0
        want_pos = [j * 122880 // cap for j in range(cap)]
        nn = 0
        while True:
            # position and class at the end of row i, from o
            pos, o2 = tok(rows[i][2], o)
            cls = rows[i][2][o2:o2 + 2]
            assert cls in (b'\x01\x71', b'\x01\x75'), (k, snd, i, rows[i][2].hex())
            if cls == b'\x01\x71':
                i += 3
                m = note.match(rows[i][2])
                if not m and first and nn == 0:
                    assert rows[i][2] == b'\x00\x01\x5a\x00\x01\x01\x64\x01\x3c\x01\x63\x01\x01\x00'
                    o = len(rows[i][2])
                else:
                    assert m and m.group(2)[0] == 60 + snd, (k, snd, i, rows[i][2].hex())
                    o = m.end()
                assert pos == want_pos[nn], (k, snd, nn, pos)
                nn += 1
            else:
                assert snd == 0
                i += 2
                d = rows[i][2]
                f = struct.pack('<f', (k + 1) / 16 if pos == 0 else 0)
                body = (b'\x00\x01\x4a\x02\x25\x04' + (b'\0' * 4 if not any(seen) else b'') * first + b'\x01\x04' + bytes(4) + b'\x00\x00\x80\x3f' + bytes(8) + b'\x01\x04' + f + bytes(12))
                assert pos in (0, 240) and d.startswith(body), (k, pos, d.hex(), body.hex())
                o = len(body)
                seen.append(True)
                ev = i - 1
            got += 1
            if o == len(rows[i][2]):                  # its shared object is written out here
                i += 1; o = 0; inline += 1
                if first:
                    shared.append(i)
            else:
                _, o = tok(rows[i][2], o)
            if got == cap + moves:
                break
        # the end
        d = rows[i][2]
        if first:
            assert o == 0 and not d; i += 1; d = rows[i][2]
            shared.append(i)
            inline += 1
        else:
            _, o = tok(d, o)
        assert d[o:o + 2] == b'\xff\x01', (k, snd, d[o:].hex())
        o += 2
        last = None
        if d[o:o + 2] in (b'\x01\x71', b'\x01\x75'):
            v, o3 = tok(d, o + 2)
            last = d[o + 1]
            assert v == (ev if last == 0x75 else i - 2 - (inline > 0)), (k, snd, v, i, ev if snd == 0 else 0)
            o = o3
        else:
            assert d[o:o + 2] == b'\xff\x01'
            o += 2
        assert inline == (cap + moves + 1 if first else inline) and (first or inline < 2)
        e = at(i, o)
        cuts.append((cut, e))
        inside.update(range(x, i + 1))
        plan['lists'] = plan.get('lists', []) + [[cut, k, snd, x + 1, {True: 2, False: inline}[first], int(last is not None)]]
    print('lists read:', len(cuts), 'with', sum(CAPS) * 16, 'notes; more than one shared object written out in', sum(1 for l in plan['lists'] if l[4]))

    # Empty lists elsewhere name one of the shared objects too, and their ids move when the knob moves take another place in the first list
    assert len(shared) == CAPS[0] + 3
    plan['refs'] = []
    for i in range(shared[-1] + 1, len(rows)):
        d = rows[i][2]
        for m in re.finditer(rb'\x02..', d, re.S) if i not in inside else ():
            if int.from_bytes(m.group()[1:], 'little') in shared:
                assert m.start() == 1 and d[0] == 0 and d[4:8] == b'\xff\x01\xff\x01', (i, d.hex())
                plan['refs'].append([at(i, 1), shared.index(int.from_bytes(m.group()[1:], 'little'))])
    print(len(plan['refs']), 'other uses of the shared objects')

    # 5. Scenes, the scene the project opens on, and the timeline's sections
    scenes = find(rows, b'Circuit scene ')
    assert len(scenes) == 16
    plan['scenes'] = []
    for k, n in enumerate(scenes):
        d = rows[n + 2][2]
        v, q = tok(d, 2)
        assert d[:2] == b'\x01\x80' and v in [x['object'] for x in plan['patterns']], (k, d.hex())   # Scene 16 came with Pattern 1; the page writes them all
        plan['scenes'].append({'name': name_span(n), 'slot': [at(n + 2, 0), at(n + 2, q)], 'object': n - 2})
    ids = [x['object'] for x in plan['scenes']]
    d = rows[scenes[-1] + 10][2]
    q = d.index(b'\x01\x98') + 2
    assert tok(d, q)[0] == ids[-1]
    plan['selected'] = [at(scenes[-1] + 10, q), at(scenes[-1] + 10, tok(d, q)[1])]
    plan['sections'] = []
    for i in range(scenes[-1] + 11, scenes[-1] + 200):
        d = rows[i][2]
        if d[:2] == b'\x01\x98':
            v, q = tok(d, 2)
            assert v == ids[len(plan['sections'])]
            plan['sections'].append([at(i, 2), at(i, q)])
    assert len(plan['sections']) == 16

    # 6. cut the lists out and move every offset along
    def moved(o):
        return o - sum(min(o, e) - a for a, e in cuts if a < o)

    def shift(v):
        return [moved(x) for x in v]
    for k in ('name', 'group', 'selected'):
        plan[k] = shift(plan[k])
    for k in ('tempo', 'loop'):
        plan[k] = moved(plan[k])
    plan['sizes'] = [[moved(o), n] for o, n in plan['sizes']]
    plan['sections'] = [shift(x) for x in plan['sections']]
    for k in ('sounds', 'patterns', 'scenes'):
        plan[k] = [{f: shift(v) if isinstance(v, list) else v for f, v in x.items()} for x in plan[k]]
    plan['state'] = {k: shift(v) if isinstance(v, list) else moved(v) for k, v in plan['state'].items()}
    plan['params']['project']['at'] = moved(plan['params']['project']['at'])
    plan['lists'] = [[moved(a)] + r for a, *r in plan['lists']]
    plan['refs'] = [[moved(a), k] for a, k in plan['refs']]
    small, last = bytearray(), 0
    for a, e in cuts:
        small += b[last:a]; last = e
    small += b[last:]
    assert b'/mnt/' not in small and b'run/media' not in small and len(small) < 1000000
    with open(os.path.join(out, 'trax-template.mxprj'), 'wb') as f:
        f.write(small)
    with open(os.path.join(out, 'trax-plan.json'), 'w') as f:
        json.dump(plan, f, separators=(',', ':'))
    print('wrote trax-template.mxprj (%d bytes) and trax-plan.json' % len(small))
    if len(argv) > 3:                             # the full file, to compare the page's own writing with
        open(argv[3], 'wb').write(b)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
