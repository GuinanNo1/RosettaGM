"""Read back a MIDI2Maschine project: per group, the note list its pattern (or clip) points at, the
notes that fall inside the pattern/clip length, the sound and first sample; the tempo, the clip
events and each scene's patterns. usage: python3 m2m_verify.py <out.mxprj>"""
import os, re, struct, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools'))
import mxprj_dump as M
import midi2maschine as X
from make_mgm_sound import load

b, d0, arc, rows = load(sys.argv[1])
for o in range(0x26, 0x200):
    v = struct.unpack_from('<f', arc, o)[0]
    if 20 <= v <= 1000 and arc[o:o + 4] == arc[o + 4:o + 8]:
        print('tempo %.1f' % v); break
paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
starts = paths[::16]
group_of = lambda i: max([g for g, s in enumerate(starts) if s < i] or [0])
byid = {rows[h][0]: (h, v) for h, v in X.note_lists(rows)}


def notes(head, vals):
    h = rows[head][2]
    pos = X.tok(h, X.pos_before_cls(h)[0])[0]
    out = []
    for v in vals:
        d = rows[v][2]
        ln, nt, vl = X.values_at(d)
        out.append((pos, X.tok(d, nt[0])[0], X.tok(d, vl[0])[0], X.tok(d, ln[0])[0]))
        ps = X.pos_before_cls(d, vl[1])
        if ps:
            pos = X.tok(d, ps[0])[0]
        elif v + 1 < len(rows) and X.pos_before_cls(rows[v + 1][2]):
            pos = X.tok(rows[v + 1][2], 0)[0]
    return out


for kind in ('Pattern 1', 'Clip 1'):
    for p in [i for i, r in enumerate(rows) if r[2] == X.name_row(kind)]:
        g = group_of(p)
        ln = X.tok(rows[p + 4][2], 1)[0]
        refs = []
        for i in range(p + 5, p + 30):
            for m in re.finditer(rb'\x01\x6b', rows[i][2]):
                oid = X.tok(rows[i][2], m.end())[0]
                if oid in byid and len(byid[oid][1]) > 1:
                    refs.append(oid)
        for oid in refs:
            ns = notes(*byid[oid])
            inside = [n for n in ns if n[0] < ln]
            if not inside:
                continue
            z = rows[paths[16 * g]][2]
            print('group %s %-9s %3d bars  list %d (%d notes, %d inside)  %s' % (
                'ABCDEFGH'[g], kind, ln // 3840, oid, len(ns), len(inside),
                re.search(rb'Samples/([^/]+)\.wav', z).group(1).decode()))
            print('   first', inside[:4], 'last', inside[-1])
for i, r in enumerate(rows):
    if b'NI::MASCHINE::DATA::ClipEvent' in r[2]:
        print('clip event length', X.tok(rows[i + 3][2], 1)[0] // 3840, 'bars')
for s in [i for i, r in enumerate(rows) if r[2].startswith(b'\x00\x01') and r[2][3:9] == b'Scene ' and len(r[2]) < 20]:
    sl = X.scene_patterns(rows, s)
    print(rows[s][2][3:].decode(), sum(1 for i, _ in sl if X.pattern_ref(rows[i][2])[0] != b'\xff\x01'), 'patterns of', len(sl))
