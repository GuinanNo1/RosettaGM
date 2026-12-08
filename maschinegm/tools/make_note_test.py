#!/usr/bin/env python3
"""MaschineGM test 3: rewrite the notes of an existing pattern in place (same note count).

usage: python3 make_note_test.py <RGM Strings.mxprj from test 2> <out.mxprj>

The 14 notes of group B are rewritten as a C major scale in quarter notes; the other 6 are parked
past the pattern length (16000+ ticks, velocity 1), where Maschine does not play them. Research tool
for RosettaGM (MPL-2.0)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M
from make_mgm_sound import load, write
src, dst = sys.argv[1], sys.argv[2]
b, d0, arc, rows = load(src)
k = next(i for i,r in enumerate(rows) if r[2].startswith(bytes.fromhex('0002490164013c017f')))
lo, hi = k - 8, k + 50
def tail_pos(d):
    """(start, end) of the portable int before a trailing 01 74."""
    if len(d) < 3 or d[-2:] != b'\x01\x74': return None
    for n in range(0, 4):
        j = len(d) - 3 - n
        if j >= 0 and d[j] == n: return (j, len(d) - 2)
    if d[-4:-2] == b'\xff\x01': return None
    return None
def is_values(d):
    try:
        if d[0] != 0: return False
        n = d[1]; 
        if n > 3: return False
        i = 2 + n
        if d[i] != 0x64: return False
        return True
    except IndexError: return False
seq = []   # ('pos', row) / ('val', row)
for i in range(lo, hi):
    d = rows[i][2]
    if is_values(d): seq.append(('val', i))
    if tail_pos(d): seq.append(('pos', i))
print(seq)
vals = [i for t,i in seq if t=='val']; poss = [i for t,i in seq if t=='pos']
print(len(vals), len(poss))
assert len(vals) == 14 and len(poss) == 14
scale = [60, 62, 64, 65, 67, 69, 71, 72]
notes = [(i*960, scale[i], 100, 900) for i in range(8)] + [(16000 + i*10, 60, 1, 10) for i in range(6)]
edits = {}
def enc(v): return M.enc(v)
for (pos, note, vel, ln), pr, vr in zip(notes, poss, vals):
    d = edits.get(pr, rows[pr][2]); a, z = tail_pos(d)
    edits[pr] = d[:a] + enc(pos) + d[z:]
    d = edits.get(vr, rows[vr][2])
    n = d[1]; i = 2 + n           # flag 00, len, raw 64, note, vel
    j = i + 1; nn = d[j]; jj = j + 1 + nn; vn = d[jj]; end = jj + 1 + vn
    edits[vr] = b'\x00' + enc(ln) + b'\x64' + enc(note) + enc(vel) + d[end:]
write(b, d0, arc, rows, edits, dst)
print('ok')
