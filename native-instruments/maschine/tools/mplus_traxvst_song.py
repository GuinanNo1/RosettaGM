#!/usr/bin/env python3
"""Builds a Circuit Project on a Maschine+ as Maschine Scenes and Patterns that play TraxVST (0.5.0 or later).

Run it on a computer on the same network, with MCP Server ON (Settings > SYSTEM > ADVANCED):

  /usr/bin/python3 mplus_traxvst_song.py song.json "Name of the new project" [--pack N] [--discard]

song.json comes from novation/circuit/vst/tests/host_notes.cpp. --pack: TraxVST's Pack number, 1 = the first pack of its
folder (default 1). It starts a new project, which Maschine refuses while the open one has unsaved changes; --discard drops them.
One Group: TraxVST on Sound 1, and Sounds 1 to 8 are the tracks, which send their notes to it on MIDI channels 1 to 8.
Everything it did goes to traxvst-song-log.json. Needs mplus_mcp.py in the same folder.
"""
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mplus_mcp as M  # noqa: E402

FOLDER = "/run/media/mmcblk0p1/Native Instruments/Maschine 3/Projects/"
TRACKS = ["Synth 1", "Synth 2", "MIDI 1", "MIDI 2", "Drum 1", "Drum 2", "Drum 3", "Drum 4"]
LOG = []


def do(tool, args=None, must=True):
    texts, _ = M.call(tool, args, check=False)
    text = "\n".join(texts)
    try:
        out = json.loads(text)
    except ValueError:
        out = text
    LOG.append({"tool": tool, "args": args if len(json.dumps(args or {})) < 600 else "(long)", "result": out if len(text) < 20000 else text[:20000]})
    if must and not isinstance(out, dict):
        sys.exit(f"Stopped at {tool}: {text[:400]}")
    return out


def squash(s):
    return "".join(c for c in str(s).lower() if c.isalnum())


def strings(x):
    """Every string inside a reply."""
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from strings(v)
    elif isinstance(x, list):
        for v in x:
            yield from strings(v)


def build(song, name, pack, discard):
    print("1. New project")
    do("new_project", {"discard_changes": True} if discard else None)
    if not do("list_groups").get("groups"):
        do("create_group")
    do("focus_group", {"group_index": 0})
    do("set_tempo", {"bpm": song["bpm"]})

    print("2. TraxVST on Sound 1")
    do("add_plugin", {"name": "TraxVST", "level": "sound", "group_index": 0, "sound_index": 0, "kind": "instrument"})
    me = {"level": "sound", "group_index": 0, "sound_index": 0, "slot_index": 0}
    # Pack is 0 to 128, Project 0 to 64 (from 1), Keys play 0 to 2
    do("set_parameters", {**me, "parameters": [{"name": "Pack", "value": pack / 128}, {"name": "Project", "value": song["project"] / 64},
                                               {"name": "Keys play", "value": 1}]})
    keys = [p for page in do("get_parameters", me).get("pages", []) for p in page.get("parameters", []) if p.get("name") == "Keys play"]
    if not keys or "pattern" not in str(keys[0].get("display", "")).lower():
        sys.exit(f"This TraxVST can't play Maschine's patterns: 0.5.0 is needed, and a restart after installing it. It says {keys[:1]}")

    print("3. Eight tracks")
    for t, track in enumerate(TRACKS):
        sound = {"group_index": 0, "sound_index": t}
        do("set_sound_properties", {**sound, "name": track})
        do("set_note_settings", {**sound, "base_key": song["pad"][t]})
        if t:
            options = do("get_sound_routing", {**sound, "include_options": True})
            to = next((s for s in strings(options.get("midi_output", options)) if "traxvst" in squash(s)), None)
            if not to:
                sys.exit("TraxVST isn't in the MIDI destinations of " + track)
            do("set_sound_routing", {**sound, "midi_output": {"destination": to, "channel": t + 1}})

    scenes = sorted(song["scenes"], key=int)
    place = {}
    for n, sc in enumerate(scenes):
        s, want = song["scenes"][sc], 0
        label = f"Scene {int(sc) + 1}"
        do("create_pattern", {"group_index": 0, "pattern_index": n})
        do("set_pattern", {"group_index": 0, "pattern_index": n, "name": label, "length_ticks": s["length"]})
        for t, notes in enumerate(s["tracks"]):
            for i in range(0, len(notes), 200):
                do("add_notes", {"sound_index": t, "notes": [dict(zip(("position_ticks", "length_ticks", "pitch", "velocity"), x)) for x in notes[i:i + 200]]})
            want += len(notes)
        got = next(p for p in do("list_patterns", {"group_index": 0})["patterns"] if p.get("index") == n)
        if got.get("length_ticks") != s["length"] or want not in got.values():
            print("   check this one:", label, "wanted", s["length"], want, "got", json.dumps(got)[:300])
        place[int(sc)] = n
        print(f"4. Pattern {n + 1} of {len(scenes)}: {want} notes")

    print("5. Scenes")
    have = len(do("list_scenes")["scenes"])
    for _ in range(have, len(scenes)):
        do("create_scene")
    for n, sc in enumerate(scenes):
        do("set_scene", {"scene_index": n, "name": f"Scene {int(sc) + 1}", "patterns": [{"group_index": 0, "pattern_index": n}]})
    for s in sorted(do("list_sections").get("sections", []), key=lambda s: -s["index"]):
        do("edit_section", {"action": "remove", "section_index": s["index"]}, must=False)
    for sc in song["order"]:
        do("create_section", {"scene_index": place[sc]})
    total = sum(song["scenes"][str(sc)]["length"] for sc in song["order"])
    do("set_loop", {"begin_ticks": 0, "length_ticks": total})
    end = do("list_sections")["sections"][-1]
    if end["position_ticks"] + end["length_ticks"] != total:
        print("   check the timeline: it ends at", end["position_ticks"] + end["length_ticks"], "and not", total)
    do("set_arranger", {"view": "timeline"})
    do("set_playhead_position", {"ticks": 0}, must=False)
    do("focus_sound", {"sound_index": 0}, must=False)

    print("6. Save")
    do("save_project", {"path": FOLDER + name + ".mxprj", "overwrite": True})
    print(f'Done: "{name}" is open on the Maschine+ and saved. Press Play.')


def main():
    a = sys.argv[1:]
    discard, pack = "--discard" in a, 1
    a = [x for x in a if x != "--discard"]
    if "--pack" in a:
        i = a.index("--pack")
        pack = int(a[i + 1])
        del a[i:i + 2]
    if len(a) != 2 or "/" in a[1]:
        sys.exit(__doc__)
    with open(a[0]) as f:
        song = json.load(f)
    M.connect()
    try:
        build(song, a[1], pack, discard)
    finally:
        with open("traxvst-song-log.json", "w") as f:
            json.dump(LOG, f, indent=1)


if __name__ == "__main__":
    main()
