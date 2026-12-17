#!/usr/bin/env python3
"""Circuit2Maschine 0.4 data: Template 4 prepared, and the byte map the page fills.

usage: python3 make_c2m_plan.py <C2M Template 4.mxprj> <mgm-zones.json> <out-dir>

Template 4 is Ian's "C2M Template 4" (Maschine+ 3.7.1, 8 Dec 2026), made from C2M Base: 8 groups,
each with 001 Grand Piano (16 zones) on pad 1 and 16 patterns of 1,024 notes (32 bars of 1/32 note
repeat on pad 1), 16 scenes, a Plate Reverb on group A pad 15 and a Beat Delay on pad 16; groups B-H
send to them on Aux 1 / Aux 2 from the group, group A from its pad-1 sound. Nothing is added; the
page rewrites values in place (design: ../docs/circuit2maschine-design.md):

  c2m-template.mxprj  the template, its Samplers pointed at the MaschineGM 001 Grand Piano
                      (Ian saved it with samples, so its paths were "Projects/C2M Template 4 Samples/")
  c2m-plan.json       as m2m-plan.json (archive, sizes, tempo, name, per group zones/type/names), plus
                      per group: patterns [16] -> { head, notes, lengths (2), name }, aux [2] -> two
                      float offsets each; scenes [16] -> { slots: [[start, end, group]] } (the span of
                      the slot's pattern reference, "ff 01" or "01 <cls> <id>"); patRef [g][k]: hex of
                      the reference that puts group g's pattern k in a scene slot.

Template 5 (17 Dec 2026) is Template 4 after tools/mplus_finish.py --all-scenes and a loop over 7 bars, saved by
Maschine 3.7.3 ("C2M Template 5"): run this on it, then tools/add_c2m_levels.py on the out dir.

Research tool for RosettaGM (MPL-2.0).
"""
import json
import os
import struct
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
import midi2maschine as X  # noqa: E402
from make_mgm_sound import load, write, sampler_edits  # noqa: E402
from make_zone_test import containers, pstr  # noqa: E402
from make_m2m_plan import ZONE_ROWS, int_spans  # noqa: E402

PATTERNS = 16
SCENES = 16
CAP = 1024


def main(argv):
    if len(argv) < 4:
        print(__doc__); return 1
    template, manifest, out = argv[1:4]
    os.makedirs(out, exist_ok=True)
    zones = json.load(open(manifest))
    prepared = os.path.join(out, 'c2m-template.mxprj')

    # 1. prepare: every Sampler on the pack's 001 Grand Piano, the project named "Circuit2Maschine"
    b, d0, arc, rows = load(template)
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
    assert len(paths) == 16 * X.GROUPS, len(paths)
    edits = {}
    for g in range(X.GROUPS):
        edits.update(sampler_edits(rows, paths[16 * g:16 * g + 16], zones['1']['name'], zones['1']['zones']))
    d = rows[2][2]
    assert d[:2] == b'\x00\x01' and 0 < d[2] < 64
    # The playhead: an int right after the name, 0x280dbd in Ian's Template 4, so projects opened away from
    # 1.1.1 (Ian, 9 Dec). His save stopped at 1.1.1 wrote 0 there. Same byte length: "03 00 00 00" (3-byte 0).
    rest = d[3 + d[2]:]
    if rest[:4] != b'\x00\x00\x00\x00':  # Template 5 (Maschine's own save at 1.1.1) already has "00"
        assert rest[:3] == b'\x00\x00\x00' and rest[3] in (1, 2, 3, 4), rest[:8].hex()
        rest = rest[:4] + bytes(rest[3]) + rest[4 + rest[3]:]
    edits[2] = b'\x00' + pstr('Circuit2Maschine') + rest
    # Note Repeat lock: Ian saved Template 4 with the lock on, and projects opened with it on (tests 3, 3b).
    # His "lock off" save of test 3b changed only row 71: "00 01 01 01 01 00 00 00" (value 1, 1) ->
    # "00 00 00 01 01 00 00" (0, 0). Row 59 "... 01 01 00 00" -> "... 00 00 00" as in C2M Base (0.4.1;
    # meaning unknown, harmless in test 3b).
    if rows[71][2] == bytes.fromhex('0001010101000000'):  # Template 4 only; Template 5 was saved lock off
        edits[71] = bytes.fromhex('00000001010000')
    else:
        print('row 71 left as is:', rows[71][2].hex())
    if rows[59][2] == bytes.fromhex('000102010201010000'):
        edits[59] = bytes.fromhex('0001020102000000')
    # The selected scene: the row after the last scene holds "01 <cls> <scene object>" for the scene the
    # project opens on. Ian made Scene 16 last, so projects opened on Scene 16 (Ian, 9 Dec: "none seem to go
    # to Scene 1"). Point it at Scene 1 (same byte length: both 3-byte ids).
    scn = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00\x01') and r[2][3:9] == b'Scene ' and len(r[2]) < 20]
    o1, o16 = M.enc(scn[0] - 2), M.enc(scn[-1] - 2)
    sel = [i for i in range(scn[-1] + 1, scn[-1] + 40) if b'\x01\x95' + o16 in rows[i][2]]
    if sel:
        assert len(o1) == len(o16), 'selected-scene ids differ in length'
        edits[sel[0]] = rows[sel[0]][2].replace(b'\x01\x95' + o16, b'\x01\x95' + o1, 1)
    else:  # Template 5 (Maschine 3.7.3 save, more classes so the pointer class differs): saved on Scene 1?
        sel = [i for i in range(scn[-1] + 1, scn[-1] + 40) if b'\x00\x00\xf0\x42\x00\x00\xf0\x42' in rows[i][2]]
        assert sel, 'no selected-scene row'
        d = rows[sel[0]][2]
        k = d.index(b'\x00\x00\xf0\x42\x00\x00\xf0\x42') + 17
        assert d[k] == 1 and d[k + 2:k + 2 + len(o1)] == o1, ('not on Scene 1', d[k:k + 8].hex())
    write(b, d0, arc, rows, edits, prepared)

    b, d0, arc, rows = load(prepared)
    a0 = d0 + 24
    at = lambda i, o: a0 + rows[i][1] + o         # noqa: E731  file offset of byte o in row i
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
    assert all(b'Sounds/' in rows[i][2] for i in paths)
    starts = paths[::16]
    group_of = lambda i: max([g for g, s in enumerate(starts) if s < i] or [0])  # noqa: E731

    plan = {'version': 2, 'ppq': X.PPQ, 'groupsMax': X.GROUPS, 'patternsMax': PATTERNS, 'scenesMax': SCENES,
            'archive': {'start': a0, 'length': M.u32(b, d0 + 20)},
            'sizes': [[d0 + 12, 8], [d0 + 20, 4]], 'groups': [], 'scenes': [], 'patRef': [],
            'clip': {'lengths': []}}
    for off, end in containers(b, 0, []):
        if off < a0 and end >= a0 + plan['archive']['length']:
            plan['sizes'].append([off, 8])
    for o in range(a0 + 0x26, a0 + 0x200):
        v = struct.unpack_from('<f', b, o)[0]
        if 20 <= v <= 1000 and b[o:o + 4] == b[o + 4:o + 8]:
            plan['tempo'] = o
            break
    plan['name'] = [at(2, 1), at(2, 3 + rows[2][2][2])]

    # patterns: a name row "Pattern ..." two rows after the pattern object; the group's patterns are
    # stored in slot order (the bank's keys 0-15 precede each one)
    pats = [i for i, r in enumerate(rows) if X.is_name(r[2]) and r[2][3:10] == b'Pattern']
    assert len(pats) == PATTERNS * X.GROUPS, len(pats)
    vals = [i for i, r in enumerate(rows) if X.values_at(r[2]) and r[2][0] == 0]
    cls = None
    for g in range(X.GROUPS):
        mine = [p for p in pats if group_of(p) == g]
        assert len(mine) == PATTERNS
        gp = {'mode': 'patterns', 'cap': CAP, 'patterns': []}
        refs = []
        for p in mine:
            # the pattern's note list: "01 6b <list>" in its pad table
            lst = None
            for i in range(p + 5, p + 30):
                dd = rows[i][2]
                k = dd.find(b'\x01\x6b')
                if k >= 0:
                    lst = X.tok(dd, k + 2)[0]
                    break
            assert lst, 'pattern row %d: no note list' % p
            refs.append(lst)
            pt = {}
            lr = p + 4
            sp = int_spans(rows[lr][2][1:], 3)
            assert X.tok(rows[lr][2], 1)[0] == 122880, rows[lr][2].hex()
            pt['lengths'] = [[at(lr, 1 + a), at(lr, 1 + e)] for a, e in sp[:2]]
            pt['name'] = [at(p, 1), at(p, 3 + rows[p][2][2])]
            pt['list'] = lst
            gp['patterns'].append(pt)
            plan.setdefault('_obj', []).append(p - 2)
        # the lists' notes: values rows between this list's object row and the next list's
        order = sorted(refs)
        for pt in gp['patterns']:
            h = pt.pop('list')
            nxt = [r for r in order if r > h]
            vv = [v for v in vals if h < v < (nxt[0] if nxt else h + 4 * CAP)]
            assert len(vv) == CAP, (g, h, len(vv))
            hd = rows[h][2]
            sp = X.pos_before_cls(hd)
            pt['head'] = [at(h, sp[0]), at(h, sp[1])]
            notes = []
            for k, v in enumerate(vv):
                dd = rows[v][2]
                ln, nt, vl = X.values_at(dd)
                row = [at(v, ln[0]), at(v, ln[1]), at(v, nt[0]), at(v, vl[1]), 0, 0]
                if k + 1 < CAP:
                    ps = X.pos_before_cls(dd, vl[1])
                    if ps:
                        row[4:] = [at(v, ps[0]), at(v, ps[1])]
                    else:
                        ps2 = X.pos_before_cls(rows[v + 1][2])
                        if ps2 and ps2[0] == 0:
                            row[4:] = [at(v + 1, ps2[0]), at(v + 1, ps2[1])]
                        else:
                            # Template 5 (Maschine's own save): now and then the row splits as
                            # "<empty>", "01 70 <pos> ..." (the pointer before the position)
                            d2 = rows[v + 2][2]
                            assert not rows[v + 1][2] and d2[:2] == bytes([1, X.CLS]), \
                                (g, h, k, v, dd.hex(), rows[v + 1][2][:40].hex(), d2[:20].hex())
                            e = X.tok(d2, 2)[1]
                            row[4:] = [at(v + 2, 2), at(v + 2, e)]
                notes.append(row)
            pt['notes'] = notes
        zs = []
        for z in paths[16 * g:16 * g + 16]:
            dd = rows[z][2]
            p = dd.index(b'Sounds/')
            q = dd.index(b'.wav', p) + 4
            assert dd[p - 2] == 1 and dd[p - 1] == q - p
            zn = {'path': [at(z, p - 2), at(z, q)]}
            for off, idx in ZONE_ROWS.items():
                sp = int_spans(rows[z + off][2], max(idx) + 1)
                zn[str(off)] = [[at(z + off, sp[k][0]), at(z + off, sp[k][1])] for k in idx]
            zs.append(zn)
        gp['zones'] = zs
        tpe = paths[16 * g + 15] + 107
        sp = int_spans(rows[tpe][2], 3)
        gp['type'] = [[at(tpe, sp[k][0]), at(tpe, sp[k][1])] for k in (1, 2)]
        plan['groups'].append(gp)
    objs = plan.pop('_obj')

    # scene slots: the pattern reference class, from Scene 1's filled slots
    scenes = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00\x01') and r[2][3:9] == b'Scene ' and len(r[2]) < 20]
    assert len(scenes) == SCENES, len(scenes)
    groups_ids = []
    for s in scenes:
        sl = X.scene_patterns(rows, s)
        assert len(sl) == X.GROUPS, (s, len(sl))
        for i, grp in sl:
            groups_ids.append(X.tok(grp, 0)[0])
            dd = rows[i][2]
            if dd[:2] != b'\xff\x01':
                assert dd[0] == 1
                cls = cls or dd[1]
                assert dd[1] == cls
    gids = sorted(set(groups_ids))
    assert len(gids) == X.GROUPS
    for s in scenes:
        slots = []
        for i, grp in X.scene_patterns(rows, s):
            dd = rows[i][2]
            e = 2 if dd[:2] == b'\xff\x01' else X.tok(dd, 2)[1]
            slots.append([at(i, 0), at(i, e), gids.index(X.tok(grp, 0)[0])])
        plan['scenes'].append({'slots': slots})
    for g in range(X.GROUPS):
        plan['patRef'].append([bytes([1, cls]).hex() + M.enc(o).hex() for o in objs[16 * g:16 * g + 16]])

    # Aux sends: group B-H rows "00 01 05 00 01 16 <group A> 01 17 <pad 15/16 sound> 01 18 <x>", the
    # level floats twice in the row 4 later; group A's pad-1 sound: the first two rows with "00 <f> <f>"
    # floats after its own level rows (rows 328 and 338 in Ian's save)
    dests = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00\x01\x05\x00\x01\x16') and b'\x01\x17' in r[2] and b'\x01\x18' in r[2]]
    assert len(dests) == 2 * (X.GROUPS - 1), dests
    aux = [[] for _ in range(X.GROUPS)]
    for i in dests:
        g = group_of(i)
        aux[g].append(at(i + 4, 1))
    want = struct.unpack('<f', rows[dests[0] + 4][2][1:5])[0]
    a_rows = [i for i in range(starts[0]) if len(rows[i][2]) == 18 and rows[i][2][0] == 0
              and rows[i][2][1:5] == rows[i][2][5:9] and abs(struct.unpack('<f', rows[i][2][1:5])[0] - want) < 0.01]
    assert len(a_rows) == 2, a_rows
    aux[0] = [at(i, 1) for i in a_rows]
    for g, gp in enumerate(plan['groups']):
        assert len(aux[g]) == 2, (g, aux[g])
        gp['aux'] = aux[g]

    # check: every span inside the archive, none overlapping
    spans = []
    for gp in plan['groups']:
        spans += gp['type'] + [s2 for zn in gp['zones'] for k, v in zn.items() for s2 in ([v] if k == 'path' else v)]
        spans += [[o, o + 8] for o in gp['aux']]
        for pt in gp['patterns']:
            spans += [pt['head'], pt['name']] + pt['lengths'] + [[n[0], n[1]] for n in pt['notes']] + \
                [[n[2], n[3]] for n in pt['notes']] + [[n[4], n[5]] for n in pt['notes'] if n[5]]
    spans += [[s, e] for sc in plan['scenes'] for s, e, _ in sc['slots']] + [plan['name']]
    spans.sort()
    for (a, e), (a2, _) in zip(spans, spans[1:]):
        assert a < e <= a2, (a, e, a2)
    assert spans[0][0] >= a0 and spans[-1][1] <= a0 + plan['archive']['length']
    # pad-1 sound names
    nm = pstr('001 Grand Piano')
    names = [(i, r[2].index(nm)) for i, r in enumerate(rows) if nm in r[2] and b'.wav' not in r[2] and len(r[2]) < 40]
    assert len(names) == X.GROUPS, names
    for gp, (i, o) in zip(plan['groups'], names):
        gp['names'] = [[at(i, o), at(i, o + len(nm))]]
    plan['names'] = '001 Grand Piano'
    # Template 5 (17 Dec 2026): Ian's Maschine+ save made through MCP (tools/mplus_finish.py --all-scenes): 16
    # timeline sections (section n plays scene n, auto length) and a Limiter on the master, saved with the
    # loop on over 0..28 beats. The loop is two doubles in beats (begin 0.0, length 28.0) in the project head;
    # the page sets the length to the song's, so the empty sections after the song (1 bar each) don't play.
    head = b[a0:a0 + 4000]
    k = head.find(struct.pack('<dd', 0.0, 28.0))
    if k >= 0 and head.find(struct.pack('<dd', 0.0, 28.0), k + 1) < 0:
        plan['loop'] = a0 + k + 8
        print('loop length double at', plan['loop'])
    else:
        print('no loop (Template 4?)')
    json.dump(plan, open(os.path.join(out, 'c2m-plan.json'), 'w'), separators=(',', ':'))
    print('wrote', prepared, 'and c2m-plan.json:', len(spans), 'spans; pattern class %02x' % cls)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
