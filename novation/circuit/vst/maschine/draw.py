#!/usr/bin/env python3
"""Draws the pictures and writes the stylesheet of CircuitVST's Maschine+ page:  python3 maschine/draw.py

Needs Pillow. Pictures with several states are strips of frames, one under the other, as Maschine wants them.
How such a page works follows Native Instruments' panel example ((c) 2026 inMusic NI GmbH, Apache License 2.0)."""
import math
from pathlib import Path
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
OUT, S = HERE / "pictures", 4                       # drawn four times larger
FOLDER = "Maschine/HW/MH1071/CircuitVST/"
KNOB, FRAMES, TAB, PAD = 58, 64, (118, 34), (110, 29)
SCENE, AMBER, GREY = "#5fd0ff", "#ffb057", "#77797f"
SKINS = {
    "tracks": dict(panel="#0b0b0d", ring="#3a3c46", cap="#2a2b33", tab="#1c1d21", edge="#3a3c44", ink="241, 241, 245", dim="165, 167, 178",
                   colors=["#f04bf0", "#4be88a", "#ffb057", "#ffb057"] + ["#ff7a59"] * 4),
    "rhythm": dict(panel="#8a8e95", ring="#5d6067", cap="#1c1d20", tab="#1c1d21", edge="#1c1d21", ink="12, 13, 16", dim="43, 45, 49",
                   colors=["#ff7a59", "#ffb057", "#e8d3a0", "#5fd0ff", "#4f8bff", "#9c8bff", "#f04bf0", "#ff6f9e"]),
}


def rgb(c): return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))
def mix(a, b, t): return tuple(round(x * t + y * (1 - t)) for x, y in zip(rgb(a), rgb(b)))
def canvas(w, h): im = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)
def small(im): return im.resize((im.width // S, im.height // S), Image.LANCZOS)


def strip(name, frames):
    w, h = frames[0].size; im = Image.new("RGBA", (w, h * len(frames)), (0, 0, 0, 0))
    for i, f in enumerate(frames): im.paste(f, (0, i * h))
    im.save(OUT / name)


def box(d, x, y, w, h, r, fill=None, line=None, width=0):
    d.rounded_rectangle([x * S, y * S, (x + w) * S - 1, (y + h) * S - 1], r * S, fill, line, width * S)


def knob(skin, color, n):
    im, d = canvas(KNOB, KNOB); c = KNOB / 2 * S; k = KNOB / 46
    def ring(a, b, col):
        r = 22.5 * k * S; d.arc([c - r, c - r, c + r, c + r], a - 90, b - 90, col, round(5 * k * S))
    at = -135 + 270 * n / (FRAMES - 1); ring(-135, 135, skin["ring"])
    if n: ring(-135, at, color)
    r = 15 * k * S; d.ellipse([c - r, c - r, c + r, c + r], skin["cap"])
    a, q = math.radians(at), 12 * k * S; d.line([c, c, c + q * math.sin(a), c - q * math.cos(a)], "#ffffff", round(3.5 * k * S))
    return small(im)


def tab(skin, color, state):                        # 0 plain, 1 selected, 2 muted
    im, d = canvas(*TAB); w, h = TAB
    box(d, 0, 0, w, h, 5, color); box(d, 0, 4, w, h - 4, 4, "#ffffff" if state == 1 else skin["edge"])
    if state != 1: box(d, 1, 5, w - 2, h - 6, 4, skin["tab"] if state == 0 else "#0b0b0d")
    if state == 2: d.line([14 * S, 20 * S, (w - 14) * S, 20 * S], (*mix(color, "#0b0b0d", .75), 255), round(1.4 * S))
    return small(im)


def pad(color, state):                              # 0 outside the pattern, 1 empty, 2 a hit, 3 empty and playing, 4 a hit and playing
    im, d = canvas(*PAD); w, h = PAD
    fill = "#15161a" if state == 0 else color if state in (2, 4) else mix(color, "#15161a", .26)
    box(d, 0, 0, w, h, 5, "#ffffff" if state > 2 else fill)
    if state > 2: box(d, 3, 3, w - 6, h - 6, 3, fill)
    return small(im)


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.png"): old.unlink()
    css = ["// CircuitVST PAGE (written by draw.py in github.com/GuinanNo1/RosettaGM, novation/circuit/vst/maschine)", ""]
    def rule(sel, **p): css.append(sel + " { " + " ".join(f"{k.replace('_', '-')}: {v};" for k, v in p.items()) + " }")
    def pic(name): return f'url("{FOLDER}{name}")'
    font = dict(font_name="$fontPragmatica", vertical_alignment="center")
    rule("Label.CvBack", width=480, height=272); rule("Label.CvKnob", width=KNOB, height=KNOB)
    rule("Label.CvTab", width=TAB[0], height=TAB[1]); rule("Label.CvPad", width=PAD[0], height=PAD[1])
    rule("Label.CvTabText", width=TAB[0], height=26, font_size=15, horizontal_alignment="center", foreground_color="rgb(233, 234, 239)", **font)
    rule("Label.CvPadText", width=PAD[0], height=PAD[1], font_size=14, horizontal_alignment="center", foreground_color="rgb(212, 214, 222)", **font)
    rule("Label.CvInfo", width=454, height=22, font_size=15, horizontal_alignment="left", foreground_color="rgb(255, 255, 255)", **font)
    rule("Label.CvName", width=120, height=18, font_size=14, horizontal_alignment="center", **font)
    rule("Label.CvValue", width=120, height=18, font_size=16, horizontal_alignment="center", **font)
    rule("Label.CvTabText[ink=dark]", foreground_color="rgb(17, 17, 17)"); rule("Label.CvTabText[ink=dim]", foreground_color="rgb(190, 192, 202)")
    rule("Label.CvPadText[ink=dark]", foreground_color="rgb(17, 17, 17)"); rule("Label.CvPadText[ink=dim]", foreground_color="rgb(94, 97, 107)")
    for key, k in SKINS.items():
        im, d = canvas(480, 272); d.rectangle([0, 0, 480 * S, 272 * S], k["panel"]); box(d, 5, 38, 470, 22, 4, "#000000")
        small(im).convert("RGB").save(OUT / f"{key}-back.png")
        strip(f"{key}-tabs.png", [tab(k, c, s) for c in k["colors"] for s in range(3)])
        strip(f"{key}-pads.png", [pad(c, s) for c in k["colors"] + [SCENE] for s in range(5)])
        rule(f"Label.CvBack[skin={key}]", image=pic(f"{key}-back.png"))
        rule(f"Label.CvTab[skin={key}]", image=pic(f"{key}-tabs.png"), animations=24); rule(f"Label.CvPad[skin={key}]", image=pic(f"{key}-pads.png"), animations=45)
        rule(f"Label.CvName[skin={key}]", foreground_color=f"rgb({k['dim' if key == 'tracks' else 'ink']})"); rule(f"Label.CvValue[skin={key}]", foreground_color=f"rgb({k['ink']})")
        done = {}                                   # a knob strip for each colour: t1..t8 the tracks, amber, grey (muted)
        for name, c in [(f"t{i + 1}", c) for i, c in enumerate(k["colors"])] + [("amber", AMBER), ("grey", GREY)]:
            if c not in done: done[c] = f"{key}-knob-{name}.png"; strip(done[c], [knob(k, c, n) for n in range(FRAMES)])
            rule(f"Label.CvKnob[skin={key}{name}]", image=pic(done[c]), animations=FRAMES)
    css += ["", "// One rule per frame; the values must be words, hence f0 .. f63. After the pictures, and no rule above names a frame."]
    for w in ("Knob", "Tab", "Pad"): css += [f"Label.Cv{w}[frame=f{n}] {{ animation-index: {n}; }}" for n in range({"Knob": 64, "Tab": 24, "Pad": 45}[w])]
    (HERE / "CircuitVSTPage.txt").write_text("\n".join(css) + "\n")
    print(sum(f.stat().st_size for f in OUT.glob("*.png")) // 1024, "KB in", len(list(OUT.glob("*.png"))), "pictures")


main()
