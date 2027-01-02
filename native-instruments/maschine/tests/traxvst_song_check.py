#!/usr/bin/env python3
"""tools/mplus_traxvst_song.py against a made-up Maschine that checks every call with the real tools' argument lists:
   python3 native-instruments/maschine/tests/traxvst_song_check.py [song.json]   (its replies are guesses where no log shows them)"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../tools"))
import mplus_traxvst_song as S  # noqa: E402

d = json.load(open(os.path.join(HERE, "../data/mplus-tools-3.7.3.json")))
TOOLS = {t["name"]: t["inputSchema"] for t in (d if isinstance(d, list) else d["tools"])}
TYPES = {"integer": int, "string": str, "boolean": bool, "array": list, "object": dict, "number": (int, float)}


def check(schema, value, where):
    kind = schema.get("type")
    assert isinstance(value, TYPES[kind]) and not (kind in ("integer", "number") and isinstance(value, bool)), (where, kind, value)
    assert value in schema.get("enum", [value]), (where, value)
    if kind == "object" and "properties" in schema:
        for k, v in value.items():
            assert k in schema["properties"], (where, "has no", k)
            check(schema["properties"][k], v, where + "." + k)
        assert not set(schema.get("required", [])) - set(value), (where, "needs", schema["required"])
    if kind == "array":
        for v in value:
            check(schema["items"], v, where + "[]")


pats, scenes, sections, routes, pars, focus = {}, 0, [], {}, {}, 0


def fake(tool, args=None, check_=True, **_):
    global scenes, focus
    a = args or {}
    check({"type": "object", **TOOLS[tool]}, a, tool)
    r = {}
    if tool == "list_groups": r = {"groups": [{"index": 0}]}
    elif tool == "set_parameters": pars.update({p["name"]: p["value"] for p in a["parameters"]})
    elif tool == "get_parameters": r = {"pages": [{"parameters": [{"name": "Keys play", "display": "Host's patterns" if pars.get("Keys play") == 1 else "?"}]}]}
    elif tool == "get_sound_routing": r = {"midi_output": {"destination": "None", "destinations": [{"label": "None", "value": "None"}, {"label": "S1 - Synth 1", "value": "S1"}]}}
    elif tool == "set_sound_routing": routes[a["sound_index"]] = (a["midi_output"]["destination"], a["midi_output"]["channel"])
    elif tool == "create_pattern": focus = a["pattern_index"]; pats[focus] = {"index": focus, "events": 0}; scenes = scenes or 1
    elif tool == "set_pattern": pats[a["pattern_index"]]["length_ticks"] = a["length_ticks"]
    elif tool == "add_notes":
        for n in a["notes"]: assert 0 <= n["pitch"] < 128 and 0 < n["velocity"] < 128 and n["length_ticks"] > 0 and n["position_ticks"] + n["length_ticks"] <= pats[focus]["length_ticks"], n
        pats[focus]["events"] += len(a["notes"])
    elif tool == "list_patterns": r = {"patterns": list(pats.values())}
    elif tool == "list_scenes": r = {"scenes": [{}] * scenes}
    elif tool == "create_scene": scenes += 1
    elif tool == "create_section": at = sum(s["length_ticks"] for s in sections); sections.append({"index": len(sections), "position_ticks": at, "length_ticks": pats[a["scene_index"]]["length_ticks"]})
    elif tool == "list_sections": r = {"sections": sections}
    return [json.dumps(r)], []


S.M.call = fake
song = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else {"project": 1, "bpm": 120, "order": [0, 2, 0], "pad": [60] * 4 + [1, 2, 3, 4],
    "scenes": {k: {"length": 3840, "tracks": [[[0, 240, 60, 100]]] + [[] for _ in range(3)] + [[[960 * i, 40, 2, 90] for i in range(4)]] + [[] for _ in range(3)]} for k in ("0", "2")}}
S.build(song, "check", 1, False)
assert routes == {t: ("S1", t + 1) for t in range(1, 8)} and len(sections) == len(song["order"]) and scenes == len(song["scenes"])
print("ok", len(pats), "patterns,", sum(p["events"] for p in pats.values()), "notes,", len(S.LOG), "calls")
