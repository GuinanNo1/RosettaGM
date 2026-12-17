#!/usr/bin/env python3
"""Finishes a converted project on a Maschine+ through its MCP server (system 2.4.0+, MCP Server ON).

Open the project on the Maschine+ first (any converter's output: MIDI2Maschine, Circuit2Maschine, ...), then:

  /usr/bin/python3 mplus_finish.py [--no-limiter] [--probe-empty] [--all-scenes] [--load <path on card>]
                                   [--suffix " MCP"] [log.json]

--probe-empty: after saving, empties the last scene and logs the sections (how long an empty section is);
the open project is then changed: close it without saving.
--all-scenes: a section for every scene, empty ones too (for templates).
--load: open this project on the device first (discarding unsaved changes there).

It:
  1. puts every scene that has patterns on the Timeline, in scene order (one section each), so the song chains;
  2. adds Maschine's Limiter at the end of the master chain (Transparent, threshold 0 dB, release 1 ms,
     ceiling -0.3 dB, the setting NI's demo projects use most);
  3. saves the project next to the original as "<name> MCP.mxprj" (never over the original);
  4. writes what it saw and did to log.json (default mplus-finish-log.json) for Claude to read.

Needs mplus_mcp.py in the same folder. MASCHINE_MCP overrides the address as there.
"""
import json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mplus_mcp as M  # noqa: E402

LIMITER = [("Mode", "Transparent"), ("Threshold", "0 dB"), ("Release", "1 ms"), ("Ceiling", "-0.3 dB")]


def j(tool, args=None, check=True):
    texts, _ = M.call(tool, args, check=check)
    t = "\n".join(texts)
    try:
        return json.loads(t)
    except ValueError:
        return t


def main():
    a = sys.argv[1:]
    limiter = "--no-limiter" not in a
    probe = "--probe-empty" in a
    all_scenes = "--all-scenes" in a
    a = [x for x in a if x not in ("--no-limiter", "--probe-empty", "--all-scenes")]
    load = None
    if "--load" in a:
        i = a.index("--load")
        load = a[i + 1]
        del a[i:i + 2]
    suffix = " MCP"
    if "--suffix" in a:
        i = a.index("--suffix")
        suffix = a[i + 1]
        del a[i:i + 2]
    log_path = a[0] if a else "mplus-finish-log.json"
    log = {"steps": []}

    def note(step, result):
        log["steps"].append({"step": step, "result": result})
        print("-", step)

    M.connect()
    if load:  # reopen the saved file first, dropping unsaved changes on the device
        log["load"] = j("load_project", {"path": load, "discard_changes": True}, check=False)
        print("Loaded", load, str(log["load"])[:200])
    proj = j("get_project")
    log["project_before"] = proj
    print("Project:", json.dumps(proj)[:300])
    path = proj.get("file") if isinstance(proj, dict) else None
    if not path:
        sys.exit("The open project has no file. Open a saved project on the Maschine+ first.")
    dialog = j("get_open_dialog", check=False)
    log["dialog"] = dialog

    scenes = j("list_scenes")
    log["scenes_before"] = scenes
    log["sections_before"] = j("list_sections")
    log["arranger_before"] = j("get_arranger")
    log["master_chain_before"] = j("get_chain", {"level": "master"})
    log["master_routing"] = j("get_master_routing")

    # 1. Timeline: remove the old sections, then one section per scene with patterns.
    sc_list = scenes.get("scenes", scenes) if isinstance(scenes, dict) else []
    use = []
    for s in sc_list:
        pats = s.get("patterns") or s.get("groups") or []
        if any((p.get("pattern_index") is not None) if isinstance(p, dict) else p is not None for p in pats):
            use.append(s.get("index", s.get("scene_index")))
    if all_scenes:  # a template: every scene gets a section, empty ones included
        use = [s.get("index", n) for n, s in enumerate(sc_list) if isinstance(s, dict)]
    if not use:  # unknown reply shape: fall back to every scene
        use = [s.get("index", s.get("scene_index", n)) for n, s in enumerate(sc_list) if isinstance(s, dict)]
    note("scenes with patterns", use)
    if not use:
        sys.exit("No scenes found; nothing changed. Send Claude the log: " + json.dumps(scenes)[:500])
    secs = log["sections_before"]
    sec_list = secs.get("sections", secs) if isinstance(secs, dict) else []
    for s in sorted(sec_list, key=lambda s: -s.get("index", s.get("section_index", 0))):
        idx = s.get("index", s.get("section_index"))
        note(f"remove section {idx}", j("edit_section", {"action": "remove", "section_index": idx}, check=False))
    for n, si in enumerate(use):
        note(f"section for scene {si}", j("create_section", {"scene_index": si}, check=False))
    note("timeline view", j("set_arranger", {"view": "timeline"}, check=False))
    time.sleep(0.5)
    log["sections_after"] = j("list_sections")

    # 2. Master Limiter.
    if limiter:
        r = j("create_module", {"level": "master", "name": "Limiter"}, check=False)
        note("create master Limiter", r)
        slot = r.get("slot_index", r.get("slot")) if isinstance(r, dict) else None
        if slot is None:
            chain = j("get_chain", {"level": "master"})
            note("master chain", chain)
            slots = chain.get("slots", chain) if isinstance(chain, dict) else []
            slot = len(slots) - 1 if isinstance(slots, list) and slots else 0
        log["limiter_params_default"] = j("get_parameters", {"level": "master", "slot_index": slot}, check=False)
        for name, disp in LIMITER:
            note(f"Limiter {name} = {disp}",
                 j("set_parameter", {"level": "master", "slot_index": slot, "name": name, "display": disp},
                   check=False))
        log["limiter_params_after"] = j("get_parameters", {"level": "master", "slot_index": slot}, check=False)
        log["master_chain_after"] = j("get_chain", {"level": "master"})

    # 3. Save as a new file next to the original.
    base, ext = os.path.splitext(path)
    out = base + suffix + (ext or ".mxprj")
    note("save " + out, j("save_project", {"path": out, "overwrite": True}, check=False))
    log["project_after"] = j("get_project")
    # 4. Optional probe (after saving; the open project is left changed, don't save it again):
    # how long is a section whose scene has no patterns? Empties the last scene with patterns.
    if probe and use:
        last = use[-1]
        groups = j("list_groups")
        gl = groups.get("groups", groups) if isinstance(groups, dict) else []
        note("probe: empty scene %d" % last,
             j("set_scene", {"scene_index": last, "patterns": [{"group_index": g} for g in range(len(gl))]},
               check=False))
        log["probe_sections"] = j("list_sections")
        log["probe_project"] = j("get_project")
    with open(log_path, "w") as f:
        json.dump(log, f, indent=1)
    print("Saved", out)
    print("Log:", log_path)


if __name__ == "__main__":
    main()
