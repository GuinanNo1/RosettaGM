#!/usr/bin/env python3
"""MIDI2Maschine 0.1 (research tool): a Standard MIDI File -> a Maschine 3 project for the Maschine+.

usage: python3 midi2maschine.py <template.mxprj> <mgm-zones.json> <song.mid> <out.mxprj> [kit]

kit: the drum kit for channel 10, by 1-based GS kit number (1 Standard, the default; 9 Room, 17 Power,
25 Electronic, 26 TR-808, 33 Jazz, 41 Brush, 49 Orchestra), read from mgm-kits.json next to mgm-zones.json.

The template is Ian's "MIDI2Maschine Template" (Maschine+ 3.7.1, 8 Dec 2026): 8 groups, each with
the RGM Clean Sampler (16 zones) on pad 1 and one 32-bar clip holding 999 notes. Nothing is added
or removed; values are rewritten in place (design: ../docs/midi2maschine-design.md):

- each MIDI channel with notes becomes one group (at most 8, the busiest first), its Sampler
  pointed at the MaschineGM sound for the channel's first program change (channel 10: a drum kit),
  with the samples where the MaschineGM pack installs them ("Sounds/<sound> Samples/");
- the channel's notes go into the group's 999 notes (Maschine's 960 ticks per quarter note);
  unused notes are parked past the clip's end with velocity 1, where Maschine doesn't play them;
- each clip and its arranger clip event get the song's length in whole bars, and the tempo the
  song's first tempo;
- drum notes outside the kit's 36-51 are folded onto the nearest kit sound (FOLD).

mgm-zones.json is written by make_mgm_sound.py next to the sounds it builds. Prints warnings for
what doesn't fit. Research tool for RosettaGM (MPL-2.0); needs mido.
"""
import json
import os
import re
import struct
import sys

import mido

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mxprj_dump as M  # noqa: E402
from make_mgm_sound import load, write, sampler_edits  # noqa: E402
from make_zone_test import pstr  # noqa: E402

PPQ = 960
CLS = 0x70                     # NoteEvent's class id in the template ("01 70" pointers)
GROUPS = 8
TEMPLATE_LEN = 122880           # the template clip: 32 bars
# GM drum notes beyond the kit's 36-51 -> the closest kit sound
FOLD = {35: 36, 52: 49, 53: 51, 54: 42, 55: 49, 56: 37, 57: 49, 58: 39, 59: 51, 60: 50, 61: 48,
        62: 47, 63: 45, 64: 43, 65: 47, 66: 45, 67: 37, 68: 37, 69: 42, 70: 42, 71: 42, 72: 42,
        73: 37, 74: 37, 75: 37, 76: 37, 77: 37, 78: 42, 79: 42, 80: 42, 81: 42, 27: 37, 28: 38,
        29: 39, 30: 39, 31: 37, 32: 37, 33: 37, 34: 37}


def tok(d, i):
    """Portable integer at d[i]: (value, next index)."""
    n = d[i]
    if n <= 8:
        return int.from_bytes(d[i + 1:i + 1 + n], 'little'), i + 1 + n
    k = 256 - n
    return -int.from_bytes(d[i + 1:i + 1 + k], 'little'), i + 1 + k


def values_at(d):
    """A note's values row: 00 <len> [00 01] 64 <note> <vel> ... -> (spans of len, note, vel)."""
    if not d or d[0] != 0:
        return None
    try:
        _, i = tok(d, 1)
        ln = (1, i)
        for _ in range(3):
            if d[i] == 0x64:
                break
            _, i = tok(d, i)
        if d[i] != 0x64:
            return None
        a = i + 1
        note, b = tok(d, a)
        vel, c = tok(d, b)
        if not (0 <= note <= 127 and 0 <= vel <= 127):
            return None
        return ln, (a, b), (b, c)
    except IndexError:
        return None


def pos_before_cls(d, start=0):
    """Span of the integer just before the first "01 70" pointer, reading integers from `start`."""
    i, last = start, None
    try:
        while i < len(d) - 1:
            if last and last[1] == i and d[i] == 1 and d[i + 1] == CLS:
                return last
            v, j = tok(d, i)
            last = (i, j)
            i = j
    except IndexError:
        pass
    return None


def note_lists(rows):
    """[(header row, [values rows])] for every note list. Lists of one sound sit back to back; a new
    one starts after a row ending in "01 6b" (a new NoteEvent list object), its header the next row."""
    vals = [i for i, r in enumerate(rows) if values_at(r[2]) and r[2][0] == 0]
    out, cur, head = [], [vals[0]], vals[0] - 3
    for a, b in zip(vals, vals[1:]):
        split = [k for k in range(a + 1, b) if rows[k][2].endswith(b'\x01\x6b')]
        if b - a > 20 or split:
            out.append((head, cur))
            cur, head = [], (split[0] + 1 if split and b - a <= 20 else b - 3)
        cur.append(b)
    out.append((head, cur))
    return out


def splice(d, spans_vals):
    """Replace (start, end) spans of d with encoded integers (spans in increasing order)."""
    out, last = bytearray(), 0
    for (a, b), v in spans_vals:
        out += d[last:a] + M.enc(v)
        last = b
    return bytes(out + d[last:])


def read_midi(path):
    mf = mido.MidiFile(path)
    scale = PPQ / mf.ticks_per_beat
    tempo, chans, prog, end, sig = None, {}, {}, 0, None
    for tr in mf.tracks:
        t, on = 0, {}
        for m in tr:
            t += m.time
            if m.type == 'time_signature' and sig is None:
                sig = (m.numerator, m.denominator)
            elif m.type == 'set_tempo' and tempo is None:
                tempo = mido.tempo2bpm(m.tempo)
            elif m.type == 'program_change':
                prog.setdefault(m.channel, m.program + 1)
            elif m.type == 'note_on' and m.velocity > 0:
                on.setdefault((m.channel, m.note), []).append((t, m.velocity))
            elif m.type in ('note_off', 'note_on'):
                k = (m.channel, m.note)
                if on.get(k):
                    s, v = on[k].pop(0)
                    chans.setdefault(m.channel, []).append((round(s * scale), m.note, v, max(1, round((t - s) * scale))))
                    end = max(end, round(t * scale))
    return tempo or 120.0, chans, prog, end, sig or (4, 4)


def assign_groups(order, caps):
    """MIDI channels (busiest first) -> {group: channel}: the drums (channel 10) in group A, the
    rest busiest first into the groups that hold the most notes (Template 2: B 4,096, others 999)."""
    groups = sorted(range(len(caps)), key=lambda g: -caps[g])
    out = {}
    if 9 in order:
        out[0] = 9
        groups.remove(0)
    for ch, g in zip([c for c in order if c != 9], groups):
        out[g] = ch
    return out


def is_name(d):
    return 4 < len(d) < 40 and d[:2] == b'\x00\x01' and d[2] == len(d) - 3 and all(32 <= c < 127 for c in d[3:])


def name_row(name):
    return b'\x00' + pstr(name)


def scene_patterns(rows, start):
    """A scene's slots: [(row whose start holds the pattern ref, group ref bytes)]. Each slot row
    names a group ("01 16 <group> 01 99"); the group's pattern ("ff 01" none, or "01 7b <ref>")
    starts the next row."""
    out, i = [], start + 1
    while b'\x01\x16' in rows[i][2]:
        d = rows[i][2]
        g = d.index(b'\x01\x16') + 2
        _, e = tok(d, g)
        out.append((i + 1, d[g:e]))
        i += 1
    return out


def pattern_ref(d):
    """(bytes, end) of the pattern reference at the start of a scene row."""
    if d[:2] == b'\xff\x01':
        return d[:2], 2
    assert d[:2] == b'\x01\x7b', d[:12].hex()
    _, e = tok(d, 2)
    return d[:e], e


def convert(template, manifest, mid, dst, kit=1):
    """Template 2 (Ian's "Ode to Joy redo", 8 Dec 2026): group A plays a clip in the arranger, groups
    B-H each a Pattern 1 held in a scene. Template 1 (only group A has a clip) also works: the other
    groups get notes but no pattern, and the warnings say so."""
    zones = json.load(open(manifest))
    if int(kit) != 1:                             # another drum kit: "0" -> that kit's zones
        kits = json.load(open(os.path.join(os.path.dirname(manifest), 'mgm-kits.json')))
        zones['0'] = kits[str(int(kit))]
    b, d0, arc, rows = load(template)
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b' Samples/' in r[2]]
    assert len(paths) == 16 * GROUPS, len(paths)
    starts = paths[::16]
    pats = [i for i, r in enumerate(rows) if r[2] == name_row('Pattern 1')]
    clips = [i for i, r in enumerate(rows) if r[2] == name_row('Clip 1')]
    lists = note_lists(rows)

    def group_of(i):
        return max([g for g, s in enumerate(starts) if s < i] or [0])
    tempo, chans, prog, end, sig = read_midi(mid)
    warnings = []
    order = sorted(chans, key=lambda c: -len(chans[c]))
    if len(order) > GROUPS:
        warnings.append('%d channels; only the busiest %d are kept' % (len(order), GROUPS))
        order = order[:GROUPS]
    caps = [max(len(v) for h, v in lists if group_of(h) == g) for g in range(GROUPS)]
    assign = assign_groups(order, caps)
    bar = 4 * PPQ * sig[0] // sig[1]           # one bar of the song's meter (12/8: 6 beats)
    length = max(bar, -(-end // bar) * bar)
    edits = {}
    names = []
    filled = set()                                # groups whose Pattern 1 now holds the notes
    for g in range(GROUPS):
        mine = [(h, v) for h, v in lists if group_of(h) == g]
        head, vals = max(mine, key=lambda hv: len(hv[1]))
        cap = len(vals)
        oid = M.enc(rows[head][0])
        clip = [c for c in clips if group_of(c) == g]
        pat = [p for p in pats if group_of(p) == g]
        if clip:
            # the clip's table already points at this list. Notes in a clip are in song time, and
            # the arranger's ClipEvent holds the clip's start (set to bar 1 below; Ian's Template 2
            # had its drum clip moved to bar 129, behind the 128-bar section he recorded)
            mode = 'clip'
        elif pat:
            # the pattern's table: "01 6b <list>" for the pad that has notes; point it at the
            # biggest list of the group's pad-1 sound (Template 2: 32 notes recorded -> 999)
            mode = 'pattern'
            filled.add(g)
            p = pat[0]
            refs = []
            for i in range(p + 5, p + 30):
                d = rows[i][2]
                for h, _ in mine:
                    r = b'\x01\x6b' + M.enc(rows[h][0])
                    if r in d:
                        refs.append((i, r, h))
            if refs:
                i, r, h = refs[0]
                if h != head:
                    edits[i] = rows[i][2].replace(r, b'\x01\x6b' + oid, 1)
            else:
                # an empty pattern (Template 2's group A, whose notes were in its clip): find the
                # list's sound in the clip table (its "01 17 <sound>" row, the list ref starts the
                # next row), give that sound's pattern slot the list and empty the clip's slot, so
                # the drums play with the scene like the other groups (Ian's test 4c: the clip
                # stayed silent once the scenes held patterns)
                assert clip, 'group %s: no note list in its pattern or clip' % 'ABCDEFGH'[g]
                ref = b'\x01\x6b' + oid
                ci = [i for i in range(clip[0] + 5, clip[0] + 30) if rows[i][2].startswith(ref)]
                assert ci, 'group %s: clip table has no slot for list %d' % ('ABCDEFGH'[g], rows[head][0])
                ci = ci[0]
                prev = rows[ci - 1][2]
                k = prev.rindex(b'\x01\x17') + 2
                snd = prev[k:tok(prev, k)[1]]
                pj = [j for j in range(p + 5, p + 30) if b'\x01\x17' + snd + b'\x01' in rows[j][2]]
                assert pj and rows[pj[0] + 1][2].startswith(b'\xff\x01'), 'group %s: no pattern slot' % 'ABCDEFGH'[g]
                j = pj[0] + 1
                edits[j] = ref + rows[j][2][2:]
                edits[ci] = b'\xff\x01' + rows[ci][2][len(ref):]
            lr = p + 4                            # pattern length: len, len, then 2 x len (or 0)
            d = rows[lr][2]
            t1 = tok(d, 1)[1]
            t2 = tok(d, t1)[1]
            v3, t3 = tok(d, t2)
            edits[lr] = splice(d, [((1, t1), length), ((t1, t2), length)] + ([((t2, t3), 2 * length)] if v3 else []))
        else:
            mode = None
            warnings.append('group %s has no pattern or clip in the template, so it stays silent' % 'ABCDEFGH'[g])
        if g in assign:
            ch = assign[g]
            drums = ch == 9
            key = '0' if drums else str(prog.get(ch, 1))
            if key not in zones:
                warnings.append('channel %d: no MaschineGM sound for program %s in %s; using 001' % (ch + 1, key, manifest))
                key = '1'
            notes = sorted(chans[ch])
            if drums:
                notes = [(p_, FOLD.get(n, n if 36 <= n <= 51 else 39), v, ln) for p_, n, v, ln in notes]
            if len(notes) > cap:
                warnings.append('channel %d: %d notes, the first %d are kept' % (ch + 1, len(notes), cap))
                notes = notes[:cap]
            snd = zones[key]
            edits.update(sampler_edits(rows, paths[16 * g:16 * g + 16], snd['name'], snd['zones'], drums=drums))
            names.append(snd['name'])
        else:
            notes = []
            names.append(None)
            if b'Sounds/' not in rows[paths[16 * g]][2]:     # a project saved with samples: no
                snd = zones['1']                             # dangling paths, point it at a pack sound
                edits.update(sampler_edits(rows, paths[16 * g:16 * g + 16], snd['name'], snd['zones']))
                names[-1] = snd['name']
        # spare notes: past the end, quiet (past the template's 32 bars too, in case a clip keeps its own length)
        park = max(length, TEMPLATE_LEN)
        notes = notes + [(park + 240 * k, 60, 1, 120) for k in range(cap - len(notes))]
        h = rows[head][2]
        sp = pos_before_cls(h)
        assert sp, 'no first position in row %d' % head
        edits[head] = splice(h, [(sp, notes[0][0])])
        for k, v in enumerate(vals):
            d = rows[v][2]
            ln, nt, vl = values_at(d)
            p_, note, vel, dur = notes[k]
            spans = [(ln, dur), (nt, note), (vl, max(1, min(127, vel)))]
            if k + 1 < cap:                       # the next note's position: this row, or the next
                ps = pos_before_cls(d, vl[1])
                if ps:
                    spans.append((ps, notes[k + 1][0]))
                else:
                    n2 = rows[v + 1][2]
                    ps2 = pos_before_cls(n2)
                    assert ps2 and ps2[0] == 0, 'no position after row %d' % v
                    edits[v + 1] = splice(n2, [(ps2, notes[k + 1][0])])
            edits[v] = splice(d, spans)
    # clip lengths: the clip row ("00 len len x") and the arranger's ClipEvent playing it ("00 len 01 7b";
    # Ian's test 4: with only the clip changed, an 8-bar clip looped for 32 bars)
    for c in clips:
        i = c + 4
        d = rows[i][2]
        t1 = tok(d, 1)[1]
        t2 = tok(d, t1)[1]
        t3 = tok(d, t2)[1]
        edits[i] = splice(d, [((1, t1), length), ((t1, t2), length), ((t2, t3), length)])
    events = [i + 3 for i, r in enumerate(rows) if b'NI::MASCHINE::DATA::ClipEvent' in r[2]]
    assert len(events) == len(clips), (clips, events)
    for i in events:
        c = rows[i - 3][2]                        # "01 01 <start> 01 84 ...ClipEvent": start at bar 1
        assert c[:2] == b'\x01\x01', c[:8].hex()
        edits[i - 3] = splice(c, [((2, tok(c, 2)[1]), 0)])
        d = rows[i][2]
        assert d[0] == 0 and d[tok(d, 1)[1]:tok(d, 1)[1] + 2] == b'\x01\x7b', d[:12].hex()
        edits[i] = splice(d, [((1, tok(d, 1)[1]), length)])
    # scenes: every pattern we filled goes in every scene, so whichever scene the arranger plays has them
    scenes = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00\x01') and r[2][3:9] == b'Scene ' and len(r[2]) < 20]
    slots = {s: scene_patterns(rows, s) for s in scenes}
    full = {}
    for s in scenes:
        for i, grp in slots[s]:
            ref, _ = pattern_ref(rows[i][2])
            if ref != b'\xff\x01' and group_of(tok(ref, 2)[0]) in filled:
                full.setdefault(grp, ref)
    for s in scenes:
        for i, grp in slots[s]:
            d = edits.get(i, rows[i][2])
            ref, e = pattern_ref(d)
            if ref == b'\xff\x01' and grp in full:
                edits[i] = full[grp] + d[e:]
    # names: each group's sound -> the MaschineGM sound
    for g in range(GROUPS):
        if not names[g]:
            continue
        # the sound's name: the last short name row before its first zone (Template 3: "RGM Clean",
        # though its samples are named "RGM Zones ...")
        z0 = paths[16 * g]
        k = [i for i in range(max(0, z0 - 900), z0) if is_name(rows[i][2])]
        # (8 Dec: rename that row only; matching rows by group_of(i + 1) renamed the next group's)
        i = k[-1]
        old = rows[i][2][3:].decode()
        edits[i] = edits.get(i, rows[i][2]).replace(pstr(old), pstr(names[g]), 1)
    write(b, d0, arc, rows, edits, dst)
    # tempo: the float written twice near the start of the archive
    nb = bytearray(open(dst, 'rb').read())
    a0 = d0 + 24
    for o in range(a0 + 0x26, a0 + 0x200):
        v = struct.unpack_from('<f', nb, o)[0]
        if 20 <= v <= 1000 and nb[o:o + 4] == nb[o + 4:o + 8]:
            struct.pack_into('<ff', nb, o, tempo, tempo)
            break
    open(dst, 'wb').write(bytes(nb))
    used = ['%s %s' % ('ABCDEFGH'[g], names[g]) for g in sorted(assign)]
    return {'tempo': tempo, 'bars': length // bar, 'groups': used, 'warnings': warnings}


if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__); sys.exit(1)
    r = convert(*sys.argv[1:6])
    print('%s: %.1f BPM, %d bars, groups: %s' % (os.path.basename(sys.argv[4]), r['tempo'], r['bars'], ', '.join(r['groups'])))
    for w in r['warnings']:
        print('warning:', w)
