"""Read back a MIDI2Maschine project: per group, the notes inside the clip, the clip length,
tempo, sound names and the first sample path. usage: python3 m2m_verify.py <out.mxprj>"""
import os, struct, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools'))
import mxprj_dump as M
import midi2maschine as X
from make_mgm_sound import load

b, d0, arc, rows = load(sys.argv[1])
L = M.enc(0)
lens = [M.tokens(r[2])[:2] for r in rows if r[2][:1] == b'\x00' and len(M.tokens(r[2])) >= 4
        and M.tokens(r[2])[1] == M.tokens(r[2])[2] and M.tokens(r[2])[1] % 3840 == 0 and M.tokens(r[2])[1] >= 3840 * 2]
paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b'Sounds/' in r[2]]
for o in range(0x26, 0x200):
    v = struct.unpack_from('<f', arc, o)[0]
    if 20 <= v <= 400 and arc[o:o + 4] == arc[o + 4:o + 8]:
        print('tempo', v); break
out = []
for g, (head, vals) in enumerate(X.note_lists(rows)):
    h = rows[head][2]
    sp = X.pos_before_cls(h)
    pos = X.tok(h, sp[0])[0]
    notes = []
    for k, v in enumerate(vals):
        d = rows[v][2]
        ln, nt, vl = X.values_at(d)
        notes.append((pos, X.tok(d, nt[0])[0], X.tok(d, vl[0])[0], X.tok(d, ln[0])[0]))
        ps = X.pos_before_cls(d, vl[1])
        if ps:
            pos = X.tok(d, ps[0])[0]
        elif k + 1 < len(vals):
            n2 = rows[v + 1][2]; pos = X.tok(n2, X.pos_before_cls(n2)[0])[0]
    out.append(notes)
    z = rows[paths[16 * g]][2]
    s = z[z.index(b'Sounds/'):z.index(b'.wav') + 4].decode()
    print('group', g + 1, len(notes), 'notes; first', notes[:3], '| sample', s)
print('clip-length-like rows', lens[:4])
