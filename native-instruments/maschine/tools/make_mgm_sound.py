#!/usr/bin/env python3
"""MaschineGM: write General MIDI programs as Maschine Sound presets (.mxsnd) with their samples.

usage: python3 make_mgm_sound.py <template.mxsnd> <GeneralUser-GS.sf2> <out-dir> <program 1-128 | k<kit> | kits> ...

k<kit> writes a drum kit sound, "GM Kit <kit> <name>", from GeneralUser GS's kit with that 1-based
GS number (k1 Standard, k9 Room, k17 Power, k25 Electronic, k26 TR-808, k33 Jazz, k41 Brush,
k49 Orchestra; "kits" writes all eight, 0 is k1): notes 36 (kick) to 51 (ride), one unpitched zone
per note (a key plays its drum at the sample's own pitch). Kits go in mgm-kits.json (by kit number),
and the Standard kit also in mgm-zones.json as "0", where MIDI2Maschine 0.2 and Circuit2Maschine
look for the drum kit. (MaschineGM v0.1 called the Standard kit "GM Drum Kit".)

The template is a 16-zone Sampler Sound saved on the Maschine+ (3.7.1) with samples, whose sample
names contain the template's sound name (Ian's "RGM Zones" / "RGM Clean", made from
make_zone_test.py). Its structure is kept; only values change, in place, as in make_zone_test.py:

- the 16 zones split keys 21-108 evenly (the lowest zone reaches down to 0, the highest up to
  127), each rooted in its middle, and play that root rendered from GeneralUser GS by
  mgm_render.py (stereo, 44.1 kHz; looped where the instrument sustains, loop off where it decays);
- samples sit in the user folder as "Sounds/<name> Samples/<file>.wav", next to "<name>.mxsnd",
  where Save Sound with Samples puts them;
- the sound is renamed "<name>" ("001 Grand Piano", GM numbers 1-based).

Writes <out-dir>/<name>.mxsnd and <out-dir>/<name> Samples/. Research tool for RosettaGM
(MPL-2.0); no third-party code.
"""
import json
import os
import re
import struct
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
from make_zone_test import NOTE, SR, containers, lead, pstr, setv  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))  # repo root
LO, HI, ZONES = 21, 108, 16


def gm_names():
    m = json.load(open(os.path.join(ROOT, 'teenage-engineering', 'ep', 'data', 'epgm-manifest.json')))
    return {i['program']: i['name'] for i in m['instruments']}


def layout():
    """(lowest key, highest key, root) for each zone."""
    edges = [round(LO + (HI - LO + 1) * i / ZONES) for i in range(ZONES + 1)]
    out = []
    for i in range(ZONES):
        a, b = edges[i], edges[i + 1] - 1
        out.append((0 if i == 0 else a, 127 if i == ZONES - 1 else b, (a + b + 1) // 2))
    return out


def load(path):
    b = open(path, 'rb').read()
    root = M.read_item(b, 0)
    data = M.find_chunks(root, 109)[0]['data']
    d0 = b.find(data)
    arc = data[24:24 + M.u32(data, 20)]
    return b, d0, arc, M.split_rows(arc, 0x26)


def write(b, d0, arc, rows, edits, dst):
    new_arc = bytearray(arc[:0x26])
    for i, (oid, pos, d) in enumerate(rows):
        if i > 0:
            new_arc += M.enc(oid)
        new_arc += edits.get(i, d)
    new_arc = bytes(new_arc)
    delta, n, a0 = len(new_arc) - len(arc), len(arc), d0 + 24
    nb = bytearray(b[:a0] + new_arc + b[a0 + n:])
    struct.pack_into('<Q', nb, d0 + 12, M.u64(b, d0 + 12) + delta)
    struct.pack_into('<I', nb, d0 + 20, n + delta)
    for off, end in containers(b, 0, []):
        if off < a0 and end >= a0 + n:
            struct.pack_into('<Q', nb, off, M.u64(b, off) + delta)
    r2 = M.read_item(bytes(nb), 0)
    d2 = M.find_chunks(r2, 109)[0]['data']
    assert d2[24:24 + M.u32(d2, 20)] == new_arc
    open(dst, 'wb').write(bytes(nb))


def ustr(s):
    return struct.pack('<I', len(s)) + s.encode('utf-16le')


def read_ustr(d, o):
    n = M.u32(d, o)
    return d[o + 4:o + 4 + 2 * n].decode('utf-16le'), o + 4 + 2 * n


def soundinfo(d, name, family):
    """The browser's metadata (Soundinfo chunk): u32 x4, name, author, vendor, 36 bytes, u32 1,
    u32 1, bank, u32 tag count, tags, then the rest (properties) as it is. Name -> the GM name,
    author and vendor -> RosettaGM, bank -> MaschineGM, tags -> Instruments, Instruments:<family>."""
    o = 16
    _, o = read_ustr(d, o)
    _, o = read_ustr(d, o)
    _, o = read_ustr(d, o)
    mid = d[o:o + 44]
    o += 44
    _, o = read_ustr(d, o)                        # bank
    n = M.u32(d, o); o += 4
    for _ in range(n):
        _, o = read_ustr(d, o)
    tags = ['\\:Instruments', '\\:Instruments\\:' + family]
    return (d[:16] + ustr(name) + ustr('RosettaGM') + ustr('RosettaGM') + mid + ustr('MaschineGM') +
            struct.pack('<I', len(tags)) + b''.join(ustr(t) for t in tags) + d[o:])


def replace_bytes(b, start, length, new):
    """Replace b[start:start+length] and grow every NI item and chunk that holds it."""
    delta = len(new) - length
    nb = bytearray(b[:start] + new + b[start + length:])
    for off, end in containers(b, 0, []):
        if off < start and end >= start + length:
            struct.pack_into('<Q', nb, off, M.u64(b, off) + delta)
    return bytes(nb)


FAMILIES = ['Piano', 'Chromatic Percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
            'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth Effects', 'Ethnic', 'Percussive', 'Sound Effects']


DRUMS = list(range(36, 52))       # kick 36 to ride 51: one zone per note
# the GM2 / GS drum kits in GeneralUser GS (bank 128): 1-based kit number -> name
KITS = {1: 'Standard', 9: 'Room', 17: 'Power', 25: 'Electronic', 26: 'TR-808', 33: 'Jazz', 41: 'Brush',
        49: 'Orchestra'}


def kit_name(kit):
    return 'GM Kit %03d %s' % (kit, KITS[kit])


def sampler_edits(rows, paths, name, zones, drums=False, folder='Sounds'):
    """Archive edits that point a 16-zone Sampler (zone sample-path rows `paths`) at `zones`
    (dicts: lo, hi, root, file, frames, loop or None), with samples in
    "<folder>/<name> Samples/". Shared by make_mgm_sound.py and midi2maschine.py."""
    edits = {}
    for z, zn in zip(paths, zones):
        lo, hi, root, loop = zn['lo'], zn['hi'], zn['root'], zn['loop']
        old = rows[z][2]
        p = old.find(b'Sounds/')
        if p < 0:                                 # a project saved with samples: "Projects/<x> Samples/"
            p = old.index(b'Projects/')
        q = old.index(b'.wav', p) + 4
        assert old[p - 2] == 1 and old[p - 1] == q - p
        edits[z] = old[:p - 2] + pstr('%s/%s Samples/%s' % (folder, name, zn['file'])) + old[q:]
        last = zn['frames'] - 1
        w48 = round(last * 48000 / SR)
        edits[z + 7] = setv(rows[z + 7][2], 4, {1: last, 2: last, 3: w48})
        if loop:
            ls, le = loop
            edits[z + 11] = setv(rows[z + 11][2], 4, {1: ls, 2: ls, 3: ls + 1})
            edits[z + 14] = setv(rows[z + 14][2], 4, {1: le, 2: le, 3: le + 1})
            edits[z + 18] = setv(rows[z + 18][2], 4, {1: 1, 2: 1, 3: 0})
        else:
            edits[z + 11] = setv(rows[z + 11][2], 4, {1: 0, 2: 0, 3: 0})
            edits[z + 14] = setv(rows[z + 14][2], 4, {1: last, 2: last, 3: w48})
            edits[z + 18] = setv(rows[z + 18][2], 4, {1: 0, 2: 0, 3: 0})
        # The third number in these rows looks like the value before the last edit (root 24 -> 23,
        # loop start 10000 -> 10001); write the value itself.
        edits[z + 34] = setv(rows[z + 34][2], 4, {1: root, 2: root, 3: root})
        edits[z + 38] = setv(rows[z + 38][2], 4, {1: lo, 2: lo, 3: lo})
        edits[z + 41] = setv(rows[z + 41][2], 4, {1: hi, 2: hi, 3: hi})
        edits[z + 75] = setv(rows[z + 75][2], 3, {1: last, 2: last})
        edits[z + 79] = setv(rows[z + 79][2], 4, {3: last})
    tpe = paths[-1] + 107                         # Sampler TYPE: one-shot (0) for drums, ADSR (2)
    assert lead(rows[tpe][2], 3)[0][0] == 0
    edits[tpe] = setv(rows[tpe][2], 3, {1: 0 if drums else 2, 2: 0 if drums else 2})
    return edits


def save_manifest(out, name, program, zones, kit=None, file='mgm-zones.json'):
    """mgm-zones.json in the output folder: every sound's zones, for MIDI2Maschine; drum kits go in
    mgm-kits.json by kit number (the Standard kit in both: "0" in mgm-zones.json)."""
    if kit is not None:
        save_manifest(out, name, kit, zones, file='mgm-kits.json')
        if kit != 1:
            return
    path = os.path.join(out, file)
    m = json.load(open(path)) if os.path.exists(path) else {}
    m[str(program)] = {'name': name, 'zones': zones}
    json.dump(m, open(path, 'w'), indent=0)


def build(template, sf2, out, program, kit=None):
    """program 1-128, or 0 and kit (1-based GS kit number, KITS) for a drum kit (notes 36-51, one zone each)."""
    import mgm_render
    b, d0, arc, rows = load(template)
    tname = None
    paths = []
    for i, r in enumerate(rows):
        m = re.search(rb'Sounds/(.+?) Samples/', r[2])
        if m and b'.wav' in r[2]:
            paths.append(i); tname = m.group(1)
    assert len(paths) == ZONES, 'template needs 16 zones, has %d' % len(paths)
    if not program:
        kit = kit or 1
    name = '%03d %s' % (program, gm_names()[program]) if program else kit_name(kit)

    sdir = os.path.join(out, name + ' Samples')
    os.makedirs(sdir, exist_ok=True)
    if program:
        lay = layout()
        rendered = mgm_render.zones(sf2, program - 1, [r for _, _, r in lay])
    else:
        lay = [(0 if n == DRUMS[0] else n, n, n) for n in DRUMS]
        rendered = mgm_render.drum_zones(sf2, DRUMS, kit - 1)
    zones = []
    for lo, hi, root in lay:
        pcm, loop = rendered[root]
        fname = '%s %03d %s%d.wav' % (name, root, NOTE[root % 12], root // 12 - 1)
        with wave.open(os.path.join(sdir, fname), 'wb') as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes(pcm.tobytes())
        zones.append({'lo': lo, 'hi': hi, 'root': root, 'file': fname, 'frames': len(pcm),
                      'loop': list(loop) if loop else None})
    edits = sampler_edits(rows, paths, name, zones, drums=not program)
    save_manifest(out, name, program, zones, kit if not program else None)
    # the sound's name
    old = pstr(tname.decode())
    hits = [i for i, r in enumerate(rows) if old in r[2] and b'.wav' not in r[2] and i not in edits]
    for i in hits:
        edits[i] = rows[i][2].replace(old, pstr(name), 1)
    dst = os.path.join(out, name + '.mxsnd')
    write(b, d0, arc, rows, edits, dst)
    nb = open(dst, 'rb').read()
    si = M.find_chunks(M.read_item(nb, 0), 108)[0]['data']
    start = nb.find(si)
    nb = replace_bytes(nb, start, len(si), soundinfo(si, name, FAMILIES[(program - 1) // 8] if program else 'Drums'))
    r2 = M.read_item(nb, 0)
    assert M.find_chunks(r2, 108)[0]['data'][:16] == si[:16]
    open(dst, 'wb').write(nb)
    loops = sum(1 for _, l in rendered.values() if l)
    print('%s: %d zones, %d looped, name rows %d' % (name, ZONES, loops, len(hits)))
    return name


def main(argv):
    if len(argv) < 5:
        print(__doc__); return 1
    for p in argv[4:]:
        if p == 'kits':
            for k in KITS:
                build(argv[1], argv[2], argv[3], 0, k)
        elif p.startswith('k'):
            build(argv[1], argv[2], argv[3], 0, int(p[1:]))
        else:
            build(argv[1], argv[2], argv[3], int(p))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
