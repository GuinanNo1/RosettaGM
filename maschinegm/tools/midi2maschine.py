#!/usr/bin/env python3
"""MIDI2Maschine 0.1 (research tool): a Standard MIDI File -> a Maschine 3 project for the Maschine+.

usage: python3 midi2maschine.py <template.mxprj> <mgm-zones.json> <song.mid> <out.mxprj>

The template is Ian's "MIDI2Maschine Template" (Maschine+ 3.7.1, 8 Dec 2026): 8 groups, each with
the RGM Clean Sampler (16 zones) on pad 1 and one 32-bar clip holding 999 notes. Nothing is added
or removed; values are rewritten in place (design: ../docs/midi2maschine-design.md):

- each MIDI channel with notes becomes one group (at most 8, the busiest first), its Sampler
  pointed at the MaschineGM sound for the channel's first program change (channel 10: GM Drum Kit),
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
    """[(header row, [values rows])] for every run of note values rows (one per group)."""
    vals = [i for i, r in enumerate(rows) if values_at(r[2]) and r[2][0] == 0]
    runs, cur = [], [vals[0]]
    for a, b in zip(vals, vals[1:]):
        if b - a > 20:
            runs.append(cur); cur = []
        cur.append(b)
    runs.append(cur)
    return [(r[0] - 3, r) for r in runs]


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
    tempo, chans, prog, end = None, {}, {}, 0
    for tr in mf.tracks:
        t, on = 0, {}
        for m in tr:
            t += m.time
            if m.type == 'set_tempo' and tempo is None:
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
    return tempo or 120.0, chans, prog, end


def convert(template, manifest, mid, dst):
    zones = json.load(open(manifest))
    b, d0, arc, rows = load(template)
    lists = note_lists(rows)
    assert len(lists) == GROUPS, 'template should have 8 note lists, has %d' % len(lists)
    paths = [i for i, r in enumerate(rows) if b'.wav' in r[2] and b'Sounds/' in r[2]]
    assert len(paths) == 16 * GROUPS
    tempo, chans, prog, end = read_midi(mid)
    warnings = []
    order = sorted(chans, key=lambda c: -len(chans[c]))
    if len(order) > GROUPS:
        warnings.append('%d channels; only the busiest %d are kept' % (len(order), GROUPS))
        order = order[:GROUPS]
    bar = 4 * PPQ
    length = max(bar, -(-end // bar) * bar)
    edits = {}
    names = []
    for g, (head, vals) in enumerate(lists):
        cap = len(vals)
        if g < len(order):
            ch = order[g]
            drums = ch == 9
            key = '0' if drums else str(prog.get(ch, 1))
            if key not in zones:
                warnings.append('channel %d: no MaschineGM sound for program %s in %s; using 001' % (ch + 1, key, manifest))
                key = '1'
            notes = sorted(chans[ch])
            if drums:
                notes = [(p, FOLD.get(n, n if 36 <= n <= 51 else 39), v, ln) for p, n, v, ln in notes]
            if len(notes) > cap:
                warnings.append('channel %d: %d notes, the first %d are kept' % (ch + 1, len(notes), cap))
                notes = notes[:cap]
            snd = zones[key]
            edits.update(sampler_edits(rows, paths[16 * g:16 * g + 16], snd['name'], snd['zones'], drums=drums))
            names.append(snd['name'])
        else:
            notes = []
            names.append(None)
        # spare notes: past the clip's end, quiet
        # (past the template's 32 bars too, in case a clip keeps its own length)
        park = max(length, TEMPLATE_LEN)
        notes = notes + [(park + 240 * k, 60, 1, 120) for k in range(cap - len(notes))]
        # first note's position: in the list header
        h = rows[head][2]
        sp = pos_before_cls(h)
        assert sp, 'no first position in row %d' % head
        edits[head] = splice(h, [(sp, notes[0][0])])
        for k, v in enumerate(vals):
            d = rows[v][2]
            ln, nt, vl = values_at(d)
            p, note, vel, dur = notes[k]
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
    # lengths: each clip ("00 len len x") and each arranger clip event playing it ("00 len 01 7b",
    # a ClipEvent; Ian's test 4: with only the clip changed, the 8-bar clip looped for 32 bars)
    L = M.enc(TEMPLATE_LEN)
    n = len(L)
    clips = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00' + L + L)]
    events = [i for i, r in enumerate(rows) if r[2].startswith(b'\x00' + L + b'\x01\x7b')]
    assert clips and len(events) == len(clips), (clips, events)
    for i in clips:
        d = rows[i][2]
        e3 = 1 + 2 * n + 1 + d[1 + 2 * n]
        edits[i] = splice(d, [((1, 1 + n), length), ((1 + n, 1 + 2 * n), length), ((1 + 2 * n, e3), length)])
    for i in events:
        edits[i] = splice(rows[i][2], [((1, 1 + n), length)])
    if len(clips) < GROUPS:
        warnings.append('the template has %d clip(s) for %d groups: groups without a clip stay silent' % (len(clips), GROUPS))
    # names: each group's sound "RGM Clean" -> the MaschineGM sound
    old = pstr('RGM Clean')
    hits = [i for i, r in enumerate(rows) if old in r[2] and b'.wav' not in r[2] and len(r[2]) < 40]
    for i in hits:
        # name rows sit before their group's zones: the group whose first zone follows
        nxt = [k for k, p in enumerate(paths[::16]) if p > i]
        g = nxt[0] if nxt else GROUPS - 1
        if names[g]:
            edits[i] = rows[i][2].replace(old, pstr(names[g]), 1)
    write(b, d0, arc, rows, edits, dst)
    # tempo: the float written twice near the start of the archive
    nb = bytearray(open(dst, 'rb').read())
    a0 = d0 + 24
    for o in range(a0 + 0x26, a0 + 0x200):
        v = struct.unpack_from('<f', nb, o)[0]
        if 20 <= v <= 400 and nb[o:o + 4] == nb[o + 4:o + 8]:
            struct.pack_into('<ff', nb, o, tempo, tempo)
            break
    open(dst, 'wb').write(bytes(nb))
    used = [n for n in names if n]
    return {'tempo': tempo, 'bars': length // bar, 'groups': used, 'warnings': warnings}


if __name__ == '__main__':
    if len(sys.argv) < 5:
        print(__doc__); sys.exit(1)
    r = convert(*sys.argv[1:5])
    print('%s: %.1f BPM, %d bars, groups: %s' % (os.path.basename(sys.argv[4]), r['tempo'], r['bars'], ', '.join(r['groups'])))
    for w in r['warnings']:
        print('warning:', w)
