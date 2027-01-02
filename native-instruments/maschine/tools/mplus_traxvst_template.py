#!/usr/bin/env python3
"""Makes the template of Circuit2Maschine's TraxVST mode on a Maschine+, and copies it to this computer.

Run it on a computer on the same network, with MCP Server ON and SSH ON (Settings > SYSTEM > ADVANCED):

  /usr/bin/python3 mplus_traxvst_template.py [--discard]

It starts a new project, which Maschine refuses while the open one has unsaved changes; --discard drops them.
Saved on the card, in Projects/RosettaGM template/:
  C2M Trax 1.mxprj   TraxVST on Sound 1, Sounds 1 to 8 as the tracks, 16 Patterns full of notes for the page to rewrite, 16 Scenes
                     and sections, and TraxVST's Scene parameter turned to n at the start of Pattern n
  C2M Trax 2.mxprj   the same with Sounds 9 to 16 too (a Rhythm pack's sample changes), on MIDI channels 9 to 16
  C2M Trax 3.mxprj   2 with a few values changed, which shows where the file keeps them
Needs mplus_mcp.py and mplus_traxvst_song.py in the same folder. The log is traxvst-template-log.json.
"""
import json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mplus_mcp as M  # noqa: E402
import mplus_traxvst_song as S  # noqa: E402

do = S.do
PATTERNS, LENGTH = 16, 122880            # 32 bars
ROOM = [1024] * 2 + [512] * 6            # notes each track has room for in a Pattern
ROOM2 = 128                              # and each Sound of sample changes
CARD = S.FOLDER + "RosettaGM template/"
OLD = S.FOLDER + "Red Hot Car TraxVST.mxprj"
HOST = re.sub(r"^https?://([^:/]+).*$", r"\1", M.URL)
SSH = ["-o", "StrictHostKeyChecking=accept-new", "-o", "ControlMaster=auto", "-o", "ControlPath=/tmp/rgm-mplus-%r@%h", "-o", "ControlPersist=900"]
ME = {"level": "sound", "group_index": 0, "sound_index": 0, "slot_index": 0}


def fill(sounds, room, pitch, patterns):
    for n in patterns:
        do("edit_pattern", {"action": "focus", "group_index": 0, "pattern_index": n})
        for t in sounds:
            gap = LENGTH // room(t)
            notes = [{"position_ticks": gap * i, "length_ticks": gap - 30, "pitch": pitch + t, "velocity": 99} for i in range(room(t))]
            for i in range(0, len(notes), 256):
                do("add_notes", {"sound_index": t, "notes": notes[i:i + 256]})
        got = next(p for p in do("list_patterns", {"group_index": 0})["patterns"] if p.get("index") == n)
        print(f"   Pattern {n + 1} of {PATTERNS}: {got.get('event_count')} events")


def route(t):
    sound = {"group_index": 0, "sound_index": t}
    to = [d["value"] for d in do("get_sound_routing", {**sound, "include_options": True})["midi_output"]["destinations"] if d["value"] == "S1"]
    if not to:
        sys.exit(f"Sound 1 isn't in the MIDI destinations of Sound {t + 1}")
    do("set_sound_routing", {**sound, "midi_output": {"destination": to[0], "channel": t + 1}})


def save(k):
    do("save_project", {"path": f"{CARD}C2M Trax {k}.mxprj", "overwrite": True})
    print(f"   saved C2M Trax {k}")


def build(discard):
    print("1. New project with TraxVST")
    do("new_project", {"discard_changes": True} if discard else None)
    if not do("list_groups").get("groups"):
        do("create_group")
    do("focus_group", {"group_index": 0})
    do("set_group_name", {"group_index": 0, "name": "Circuit group"})
    do("set_tempo", {"bpm": 123})
    do("add_plugin", {"name": "TraxVST", "level": "sound", "group_index": 0, "sound_index": 0, "kind": "instrument"})
    do("set_parameters", {**ME, "parameters": [{"name": "Pack", "value": 1 / 128}, {"name": "Project", "value": 1 / 64}, {"name": "Keys play", "value": 1}]})
    do("get_parameters", ME)
    for t in range(8):
        do("set_sound_properties", {"group_index": 0, "sound_index": t, "name": f"Circuit track {t + 1}"})
        do("set_note_settings", {"group_index": 0, "sound_index": t, "base_key": 60 + t})
        if t:
            route(t)

    print("2. Patterns and Scenes")
    do("create_pattern", {"group_index": 0, "pattern_index": 0})
    do("set_pattern", {"group_index": 0, "pattern_index": 0, "length_ticks": LENGTH})
    fill(range(8), lambda t: ROOM[t], 60, [0])
    for n in range(1, PATTERNS):
        do("edit_pattern", {"action": "duplicate", "group_index": 0, "pattern_index": n - 1})
    made = [(p["index"], p["event_count"], p["length_ticks"]) for p in do("list_patterns", {"group_index": 0})["patterns"]]
    if made != [(n, sum(ROOM), LENGTH) for n in range(PATTERNS)]:
        sys.exit(f"The copies of the Pattern aren't as expected: {made}")
    for n in range(PATTERNS):
        do("edit_pattern", {"action": "focus", "group_index": 0, "pattern_index": n})
        do("set_pattern", {"group_index": 0, "pattern_index": n, "name": f"Circuit pattern {n + 1}"})
        do("add_modulation", {**ME, "name": "Scene", "page_index": 0, "steps": [{"position_ticks": 0, "value": (n + 1) / 16}]}, must=False)
    do("get_modulation", {**ME, "name": "Scene", "page_index": 0}, must=False)
    for _ in range(len(do("list_scenes")["scenes"]), PATTERNS):
        do("create_scene")
    for n in range(PATTERNS):
        do("set_scene", {"scene_index": n, "name": f"Circuit scene {n + 1}", "patterns": [{"group_index": 0, "pattern_index": n}]})
    for s in sorted(do("list_sections").get("sections", []), key=lambda s: -s["index"]):
        do("edit_section", {"action": "remove", "section_index": s["index"]}, must=False)
    for n in range(PATTERNS):
        do("create_section", {"scene_index": n})
    do("set_loop", {"begin_ticks": 0, "length_ticks": 7 * 3840})
    do("set_arranger", {"view": "timeline"})
    do("set_playhead_position", {"ticks": 0}, must=False)
    do("focus_sound", {"sound_index": 0}, must=False)
    save(1)

    print("3. The second one, for Rhythm packs")
    for t in range(8, 16):
        do("set_sound_properties", {"group_index": 0, "sound_index": t, "name": f"Circuit samples {t - 7}"})
        do("set_note_settings", {"group_index": 0, "sound_index": t, "base_key": 60 + t})
        route(t)
    fill(range(8, 16), lambda t: ROOM2, 60, range(PATTERNS))
    do("edit_pattern", {"action": "focus", "group_index": 0, "pattern_index": 0})
    do("focus_sound", {"sound_index": 0}, must=False)
    save(2)

    print("4. The third one, with a few values changed")
    do("set_events", {"sound_index": 0, "events": [{"index": 1, "probability": 37}]}, must=False)
    do("set_sound_routing", {"group_index": 0, "sound_index": 0, "audio_output": {"level": 0.5}}, must=False)
    do("set_parameters", {**ME, "parameters": [{"name": "Pack", "value": 2 / 128}, {"name": "Volume", "value": 0.5}]}, must=False)
    do("get_parameters", ME, must=False)
    save(3)


def main():
    if set(sys.argv[1:]) - {"--discard"}:
        sys.exit(__doc__)
    print("The Maschine+ asks for its SSH password now (the one shown on the ADVANCED page).")
    if subprocess.call(["ssh"] + SSH + [f"root@{HOST}", f"mkdir -p '{CARD}'"]):
        sys.exit("No SSH connection. Is SSH ON in Settings > SYSTEM > ADVANCED?")
    M.connect()
    try:
        build("--discard" in sys.argv)
    finally:
        with open("traxvst-template-log.json", "w") as f:
            json.dump(S.LOG, f)
    print("5. Copying to this computer")
    os.makedirs("traxvst-template", exist_ok=True)
    for path in [f"{CARD}C2M Trax {k}.mxprj" for k in (1, 2, 3)] + [OLD]:
        with open(os.path.join("traxvst-template", os.path.basename(path)), "wb") as f:
            if subprocess.call(["ssh"] + SSH + [f"root@{HOST}", f"cat '{path}'"], stdout=f):
                print("   not copied:", path)
    for n in sorted(os.listdir("traxvst-template")):
        print("  ", n, os.path.getsize(os.path.join("traxvst-template", n)))
    print("Done. Tell Claude it has run.")


if __name__ == "__main__":
    main()
