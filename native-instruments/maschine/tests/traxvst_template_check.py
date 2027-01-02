#!/usr/bin/env python3
"""tools/mplus_traxvst_template.py against the made-up Maschine of traxvst_song_check.py: python3 native-instruments/maschine/tests/traxvst_template_check.py"""
import json
import traxvst_song_check as C
import mplus_traxvst_template as T

C.pats.clear(), C.sections.clear(), C.S.LOG.clear()
C.scenes = 0
saved = []


def fake(tool, args=None, check=True, **_):
    a = args or {}
    if tool == "set_sound_routing" and "midi_output" not in a:
        C.check({"type": "object", **C.TOOLS[tool]}, a, tool)
        return ["{}"], []
    if tool == "set_pattern":
        a = {"length_ticks": C.pats[a["pattern_index"]].get("length_ticks"), **a}
    r = C.fake(tool, a, check)
    if tool == "edit_pattern":
        C.focus = a["pattern_index"]
        if a["action"] == "duplicate":
            C.focus += 1
            C.pats[C.focus] = {**C.pats[C.focus - 1], "index": C.focus}
    if tool == "save_project":
        saved.append(a["path"])
    if tool == "list_patterns":
        r = [json.dumps({"patterns": [{**p, "event_count": p["events"]} for p in C.pats.values()]})], []
    return r


C.S.M.call = fake
T.build(False)
assert len(saved) == 3 and len(C.sections) == 16 and C.scenes == 16 and C.routes[15] == ("S1", 16)
assert {p["events"] for p in C.pats.values()} == {sum(T.ROOM) + 8 * T.ROOM2}
print("ok", len(C.S.LOG), "calls")
