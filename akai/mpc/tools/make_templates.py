#!/usr/bin/env python3
"""Make the empty MPC project templates in data/ from files saved by real devices.

usage: python3 -I make_templates.py <mpc-mate> <forceKitMaker> <ugc-tools> <out dir>

The three arguments are checkouts of MIT-licensed projects whose test files and
templates were saved by an MPC Live III (3.10.1.12), an Akai Force (3.10.1.12)
and an MPC Sample (1.3.0.12). Everything musical is removed: names, samples,
notes, effects, clips and Q-Link assignments. What is left is the field list and
the default values, which is what an MPC needs to see.

An MPC tells 1.0 from 1 and uses integers that JavaScript can't hold, so in the
templates every such number is a string that starts with U+0001. mpc-format.js
writes them back exactly.
"""
import copy
import gzip
import json
import sys
from pathlib import Path

MARK = "\u0001"


def load(path):
    raw = gzip.decompress(Path(path).read_bytes())
    parts = raw.split(b"\n", 5)
    header = [p.decode() for p in parts[:5]]
    data = json.loads(
        parts[5],
        parse_float=lambda s: MARK + s,
        parse_int=lambda s: int(s) if abs(int(s)) < 2**53 else MARK + s,
    )
    return header, data["data"]


def clear(node):
    """Drop insert effects and Q-Link targets that name a track."""
    if isinstance(node, dict):
        if "insertsEnabled" in node and "effects" in node:
            node["effects"] = []
        if "fxRackQLinks" in node:
            node["fxRackQLinks"] = []
        if "scaleType" in node and "baseNote" in node:
            node.update(scaleType="Major", baseNote="C")
        if "track" in node and "parameter" in node:
            node["track"] = ""
            node["parameter"] = 2147483647
            node["instrumentIndex"] = 257
        for value in node.values():
            clear(value)
    elif isinstance(node, list):
        for value in node:
            clear(value)


def first_event(sequence, kind):
    for clip in sequence["trackClipMaps"][0]:
        for event in clip["value"]["eventList"]["events"]:
            if event["type"] == kind:
                return copy.deepcopy(event)
    return None


def note_template(event):
    event.update(time=0, selected=False, muted=False)
    note = event["note"]
    defaults = {0: "0.5", 1: "0.5", 5: "0.5", 6: "1.0"}
    for i in range(16):
        note[f"modifierValue{i}"] = MARK + defaults.get(i, "0.0")
        note[f"modifierActiveState{i}"] = False
    note.update(note=60, velocity=MARK + "1.0", length=240, probability=100, ratchet=1)
    return event


def split_program(program):
    """Return (program without instruments, one empty instrument, one empty layer)."""
    program = copy.deepcopy(program)
    instrument = copy.deepcopy(program["drum"]["instruments"][-1])
    layer = instrument["layersv"][-1]
    count = len(instrument["layersv"])
    layer.update(sampleName="", sampleFile="")
    instrument["layersv"] = []
    program["drum"]["instruments"] = []
    program["name"] = ""
    if "samples" in program:
        program["samples"] = []
    return program, instrument, layer, count


def shell(header, project, note_event):
    project = copy.deepcopy(project)
    clear(project)
    buses = [t for t in project["tracks"] if t["program"]["type"] in (7, 8, 9)]
    for track in buses:
        track["mute"] = False
    outer = copy.deepcopy(project["tracks"][0])
    outer["midiInputRoute"] = copy.deepcopy(buses[0]["midiInputRoute"])
    outer.update(name="", program=None, mute=False, colour=0, transposition=0)
    if "samples" in outer:
        outer["samples"] = []
    sequence = copy.deepcopy(project["sequences"][0]["value"])
    clip = copy.deepcopy(sequence["trackClipMaps"][0][-1]["value"])
    clip.update(name="", colour=0)
    clip["eventList"]["events"] = []
    sequence["trackClipMaps"] = [[]]
    sequence["seqEventList"]["events"] = []
    sequence["name"] = ""
    project.update(tracks=[], samples=[], sequences=[], sharedClipMatrixData=[], currentClipRow=0,
                   currentTrackIndex=0, currentSequence=0, key="C Major", engineMode="Sequence")
    for song in project["songs"]:
        song["items"] = []
    project["clipPlayerData"]["trackClipTransportMap"] = []
    if project["locators"].get("positions"):
        project["locators"].update(positions=[], names=[], colours=[])
    return dict(header=header, project=project, buses=buses, track=outer,
                sequence=sequence, clip=clip, note=note_template(note_event))


def write(path, template):
    text = json.dumps(template, separators=(",", ":"))
    path.write_text(text + "\n")
    print(path, len(text) // 1024, "KB")


def main(mate, force, ugc, out):
    out = Path(out)
    header, project = load(Path(mate) / "test/fixtures/Berlin-34-clip-start.xpj")
    note = first_event(project["sequences"][0]["value"], 3)
    if note is None:  # the notes are in the clip rows of this file
        for row in project["sharedClipMatrixData"]:
            for clip in row["clips"]:
                for event in clip["value"]["eventList"]["events"]:
                    if event["type"] == 3:
                        note = note or copy.deepcopy(event)
    template = shell(header, project, note)
    templates = Path(force) / "forcekit/templates"
    for kind, name in (("drum", "drum.xpm"), ("keygroup", "keygroup.xpm")):
        head, program = load(templates / name)
        assert head[1] == header[1]
        program, instrument, layer, count = split_program(program)
        template[kind] = dict(program=program, instrument=instrument, layer=layer, layers=count)
    write(out / "mpc3-template.json", template)

    header, project = load(Path(ugc) / "convert/xpj/template/mpc_project.xpj")
    note = first_event(project["sequences"][0]["value"], 3)
    template = shell(header, project, note)
    drum = copy.deepcopy(project["tracks"][0]["program"])
    clear(drum)
    program, instrument, layer, count = split_program(drum)
    template["drum"] = dict(program=program, instrument=instrument, layer=layer, layers=count)
    write(out / "mpc-sample-template.json", template)


if __name__ == "__main__":
    main(*sys.argv[1:5])
