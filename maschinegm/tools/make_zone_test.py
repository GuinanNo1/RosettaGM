#!/usr/bin/env python3
"""MaschineGM test 1: a Maschine 3 project whose multi-zone Sampler plays our own looped WAVs.

usage: python3 make_zone_test.py <template.mxprj> <out-dir> [name] [--gm <program 1-128> <GeneralUser-GS.sf2>]

With --gm the zones play that General MIDI program rendered from GeneralUser GS (mgm_render.py:
stereo, looped when the instrument sustains) instead of test tones (test 2).

The template is Ian's ugly.mxprj (Maschine+ 3.7.1), whose group B holds the Fatpack Bass Sampler:
16 zones. This script keeps that file's structure and only edits values in place (format notes:
../docs/maschine-file-format.md, "Sampler zones" and "Loop, Sampler type and a user sample"):

- each zone's sample becomes a user sample (location 1, where library samples have 2), "Projects/<name> Samples/<file>.wav" under
  "Native Instruments/Maschine 3" ("Standard User Directory"), as Save Project with Samples writes it;
- the WAV is a test tone (stereo, 16-bit, 44.1 kHz) at the zone's root note, with a loop made of
  whole periods, and the zone's play end, loop on, loop start and loop end are set to match;
- the group and sound are renamed to <name>. Sampler TYPE is already ADSR (2) in the template;
  polyphony is set to the Sampler's default 8 voices (the template is a mono legato bass).

The archive grows or shrinks with the new strings and numbers, so the size fields of every
enclosing NI container item and chunk are corrected. Writes <out-dir>/<name>.mxprj and
<out-dir>/<name> Samples/. Research tool for RosettaGM (MPL-2.0); no third-party code.
"""
import math, os, struct, sys, wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402

SR = 44100
NOTE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']


def portable(v):
    """Boost portable binary integer (negative numbers: size byte 256 - n)."""
    if v == 0:
        return b'\x00'
    if v < 0:
        n = ((-v).bit_length() + 7) // 8
        return bytes([256 - n]) + (-v).to_bytes(n, 'little')
    return M.enc(v)


def lead(d, count):
    """The first `count` portable integers of a row and the bytes after them."""
    out, i = [], 0
    for _ in range(count):
        n = d[i]
        if n <= 8:
            out.append(int.from_bytes(d[i + 1:i + 1 + n], 'little')); i += 1 + n
        else:
            k = 256 - n
            out.append(-int.from_bytes(d[i + 1:i + 1 + k], 'little')); i += 1 + k
    return out, d[i:]


def setv(d, count, values):
    vals, rest = lead(d, count)
    for k, v in values.items():
        vals[k] = v
    return b''.join(portable(v) for v in vals) + rest


def pstr(s):
    b = s.encode('utf-8')
    return portable(len(b)) + b


def tone(note, path):
    """A test tone at `note`: 3 s, saw-like (8 harmonics), right channel a little brighter.
    Returns (frames, loop start, loop end) with the loop a whole number of periods."""
    f = 440 * 2 ** ((note - 69) / 12)
    n = 3 * SR
    per = SR / f
    best = min(range(max(1, int(0.3 * SR / per)), int(0.6 * SR / per) + 1),
               key=lambda m: abs(m * per - round(m * per)))
    start = SR                                   # 1 s in
    end = start + round(best * per)
    frames = bytearray()
    for i in range(n):
        env = min(1.0, i / (0.01 * SR))
        ph = 2 * math.pi * f * i / SR
        l = sum(math.sin(h * ph) / h for h in range(1, 9))
        r = sum(math.sin(h * ph) / h ** 0.8 for h in range(1, 9))
        frames += struct.pack('<hh', int(env * 0.3 * 32767 * l / 1.8), int(env * 0.3 * 32767 * r / 2.2))
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(bytes(frames))
    with open(path, 'ab') as fh:                 # smpl chunk with the loop, for other samplers
        smpl = struct.pack('<9I', 0, 0, int(1e9 / SR), note, 0, 0, 0, 1, 0) + \
            struct.pack('<6I', 0, 0, start, end - 1, 0, 0)
        fh.write(b'smpl' + struct.pack('<I', len(smpl)) + smpl)
    with open(path, 'r+b') as fh:                # fix the RIFF size after the appended chunk
        size = os.path.getsize(path)
        fh.seek(4); fh.write(struct.pack('<I', size - 8))
    return n, start, end


def containers(b, o, found):
    """Every NI item and DSIN chunk under the item at `o`, as (offset of its u64 size, end)."""
    found.append((o, o + M.u64(b, o)))
    p = o + 40                                    # the chunk stack: each chunk holds the next
    stack_end = p + M.u64(b, p)
    while True:
        found.append((p, p + M.u64(b, p)))
        if M.u32(b, p + 12) == 1:
            break
        p += 20
    p = stack_end
    count = M.u32(b, p + 4)
    p += 8
    for _ in range(count):
        child = p + 12
        containers(b, child, found)
        p = child + M.u64(b, child)
    return found


def main(argv):
    if len(argv) < 3:
        print(__doc__); return 1
    gm = None
    if '--gm' in argv:
        i = argv.index('--gm'); gm = (int(argv[i + 1]), argv[i + 2]); argv = argv[:i] + argv[i + 3:]
    src, out = argv[1], argv[2]
    name = argv[3] if len(argv) > 3 else 'RGM Zones'
    b = open(src, 'rb').read()
    root = M.read_item(b, 0)
    data = M.find_chunks(root, 109)[0]['data']
    d0 = b.find(data)
    n = M.u32(data, 20)
    arc = data[24:24 + n]
    rows = M.split_rows(arc, 0x26)
    paths = [i for i, r in enumerate(rows) if b'Fatpack Bass' in r[2] and b'.wav' in r[2]]
    if len(paths) != 16:
        print('template has no 16-zone Fatpack Bass'); return 1
    sdir = os.path.join(out, name + ' Samples')
    os.makedirs(sdir, exist_ok=True)
    edits = {}                                    # row index -> new bytes

    def row(i):
        return edits.get(i, rows[i][2])

    rendered = None
    if gm:
        import mgm_render
        roots = [lead(rows[z + 34][2], 2)[0][1] for z in paths]
        rendered = mgm_render.zones(gm[1], gm[0] - 1, roots)

    for z in paths:
        rootnote = lead(rows[z + 34][2], 2)[0][1]
        fname = '%s %03d %s%d.wav' % (name, rootnote, NOTE[rootnote % 12], rootnote // 12 - 1)
        if rendered:
            pcm, loop = rendered[rootnote]
            with wave.open(os.path.join(sdir, fname), 'wb') as w:
                w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
                w.writeframes(pcm.tobytes())
            frames = len(pcm)
            ls, le = loop if loop else (0, frames - 1)
        else:
            loop = True
            frames, ls, le = tone(rootnote, os.path.join(sdir, fname))
        old = rows[z][2]
        path_old = old[old.index(b'Samples/'):old.index(b'.wav') + 4]
        p0 = old.index(path_old) - 2
        new = old.replace(old[p0:p0 + 2 + len(path_old)], pstr('Projects/%s Samples/%s' % (name, fname)), 1)
        # the integer before the path: 2 for a library sample, 1 for one in the user folder (LOOP.mxprj)
        assert new[p0 - 2:p0] == b'\x01\x02', new[:8].hex()
        new = new[:p0 - 2] + b'\x01\x01' + new[p0:]
        r0 = new.index(b'/run/media/')
        rend = new.index(b'\x01', r0)
        new = new[:r0 - 2] + pstr('/run/media/mmcblk0p1/Native Instruments/Maschine 3') + new[rend:]
        l0 = new.index(b'Aquarius Earth', r0 - 2 + 20)
        new = new[:l0 - 2] + pstr('Standard User Directory') + new[l0 + 14:]
        edits[z] = new
        last = frames - 1
        w48 = round(last * 48000 / SR)
        edits[z + 7] = setv(rows[z + 7][2], 4, {1: last, 2: last, 3: w48})
        if loop:
            edits[z + 11] = setv(rows[z + 11][2], 4, {1: ls, 2: ls, 3: ls + 1})
            edits[z + 14] = setv(rows[z + 14][2], 4, {1: le, 2: le, 3: le + 1})
            edits[z + 18] = setv(rows[z + 18][2], 4, {1: 1, 2: 1, 3: 0})
        else:                                     # no loop: loop end follows the play end
            edits[z + 14] = setv(rows[z + 14][2], 4, {1: last, 2: last, 3: w48})
        edits[z + 75] = setv(rows[z + 75][2], 3, {1: last, 2: last})
        edits[z + 79] = setv(rows[z + 79][2], 4, {3: last})
        print('zone root %3d  %s  %d frames, %s' % (rootnote, fname, frames, 'loop %d-%d' % (ls, le) if loop else 'no loop'))
    tpe = lead(rows[paths[-1] + 107][2], 3)[0]
    # Polyphony (Sampler voice settings): Fatpack Bass is a mono legato bass, row +89 = 0 and glide
    # on (+140). LOOP.mxprj and the Sacred Geometry kick have the default, 8 voices: [0, 4, 4]
    # (values 0 Legato?, 1, 2, 4, 8 ...), glide 0. Copy that (Ian, 7 Dec: test 1 played monophonic).
    assert lead(rows[paths[-1] + 89][2], 3)[0] == [0, 0, 0]
    edits[paths[-1] + 89] = bytes.fromhex('0001040104000000')
    edits[paths[-1] + 140] = bytes.fromhex('000000000000')
    print('Sampler TYPE row:', tpe)
    for i, r in enumerate(rows):                  # group / sound name
        if b'\x01\x0cFatpack Bass' in r[2] and b'.wav' not in r[2]:
            edits[i] = r[2].replace(b'\x01\x0cFatpack Bass', pstr(name), 1)
    new_arc = bytearray(arc[:0x26])
    for i, (oid, pos, d) in enumerate(rows):
        if i > 0:
            new_arc += M.enc(oid)
        new_arc += row(i)
    new_arc = bytes(new_arc)
    # check: the untouched archive rebuilds to itself
    same = bytearray(arc[:0x26])
    for i, (oid, pos, d) in enumerate(rows):
        if i > 0:
            same += M.enc(oid)
        same += d
    assert bytes(same) == arc, 'row split does not rebuild the archive'
    delta = len(new_arc) - len(arc)
    a0 = d0 + 24
    nb = bytearray(b[:a0] + new_arc + b[a0 + len(arc):])
    struct.pack_into('<Q', nb, d0 + 12, M.u64(b, d0 + 12) + delta)
    struct.pack_into('<I', nb, d0 + 20, n + delta)
    for off, end in containers(b, 0, []):
        if off < a0 and end >= a0 + len(arc):
            struct.pack_into('<Q', nb, off, M.u64(b, off) + delta)
    dst = os.path.join(out, name + '.mxprj')
    open(dst, 'wb').write(bytes(nb))
    # read it back
    r2 = M.read_item(bytes(nb), 0)
    d2 = M.find_chunks(r2, 109)[0]['data']
    assert d2[24:24 + M.u32(d2, 20)] == new_arc
    print('wrote', dst, len(nb), 'bytes (archive %+d)' % delta)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
