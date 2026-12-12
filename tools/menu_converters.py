#!/usr/bin/env python3
"""Rewrite the "MIDI Converters" dropdown on every page from one list.

Run from the repo root: python3 tools/menu_converters.py
Add a new converter to GROUPS below (and to converters/index.html's grid),
then run this again. Only the <ul> inside the MIDI Converters group changes.
"""
import os, re, subprocess

FINDER = ("converters/", "Converter finder")
GROUPS = [
    ("Make a MIDI file", [("novation/circuit/circuit2midi/", "Circuit2MIDI"),
                          ("teenage-engineering/ep/ep2midi/", "EP2MIDI"),
                          ("native-instruments/maschine/maschine2midi/", "Maschine2MIDI")]),
    ("Make for Circuit", [("novation/circuit/midi2circuit/", "MIDI2Circuit"),
                          ("novation/circuit/midi2rhythm/", "MIDI2Rhythm"),
                          ("novation/circuit/circuit2circuit/", "Circuit2Circuit")]),
    ("Make for Move", [("ableton/move/midi2move/", "MIDI2Move"),
                       ("ableton/move/circuit2move/", "Circuit2Move"),
                       ("ableton/move/ep2move/", "EP2Move")]),
    ("Make for EP", [("teenage-engineering/ep/midi2ep/", "MIDI2EP"),
                     ("teenage-engineering/ep/tracks2ep/", "Tracks2EP"),
                     ("teenage-engineering/ep/rhythm2ep/", "Rhythm2EP"),
                     ("teenage-engineering/ep/ep2ep/", "EP2EP")]),
    ("Make for Maschine", [("native-instruments/maschine/midi2maschine/", "MIDI2Maschine"),
                           ("native-instruments/maschine/circuit2maschine/", "Circuit2Maschine"),
                           ("native-instruments/maschine/ep2maschine/", "EP2Maschine"),
                           ("native-instruments/maschine/move2maschine/", "Move2Maschine")]),
    ("Make for T-8", [("roland/t-8/midi2t8/", "MIDI2T8")]),
]

BLOCK = re.compile(r'(MIDI Converters</button>\n)([ \t]*)<ul[^>]*>.*?\n[ \t]*</ul>', re.S)

def link(page_dir, target, text, ind):
    if os.path.normpath(target) == os.path.normpath(page_dir or "."):
        return f'{ind}<li><a href="./" aria-current="page">{text}</a></li>'
    rel = os.path.relpath(target, page_dir or ".").replace(os.sep, "/") + "/"
    return f'{ind}<li><a href="{rel}">{text}</a></li>'

def build(page, ind):
    d = os.path.dirname(page)
    i2 = ind + "  "
    out = [f'{ind}<ul class="navconv">', link(d, *FINDER, i2)]
    for head, items in GROUPS:
        out.append(f'{i2}<li class="navhead">{head}</li>')
        out += [link(d, t, x, i2) for t, x in items]
    out.append(f'{ind}</ul>')
    return "\n".join(out)

def main():
    files = subprocess.run(["git", "ls-files", "*.html"], capture_output=True, text=True).stdout.split()
    changed = 0
    for f in files:
        s = open(f, encoding="utf-8").read()
        n = BLOCK.sub(lambda m: m.group(1) + build(f, m.group(2)), s, count=1)
        if n != s:
            open(f, "w", encoding="utf-8").write(n); changed += 1
    print(f"{changed} pages updated")

if __name__ == "__main__":
    main()
