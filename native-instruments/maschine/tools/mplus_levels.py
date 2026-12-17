#!/usr/bin/env python3
"""Renders every group pattern of a converted project on a Maschine+ (MCP Server ON) so Claude can measure levels.

  /usr/bin/python3 mplus_levels.py --load "<project path on the card>" [--out <folder on the Mac>]

It:
  1. opens the project (discarding unsaved changes on the device) and logs groups, their mixer settings
     (fader, pan, sends), the master chain and every scene's patterns;
  2. renders each pattern a scene uses, once, at group level with export_audio, into
     /run/media/mmcblk0p1/RosettaGM-levels/<project>/ on the card (one folder per pattern);
  3. checks once whether a render includes the group fader: renders group 1's first pattern again with the
     fader 6 dB lower (the project is never saved, and is reloaded at the end, so nothing changes);
  4. copies the renders to the Mac with scp (SSH must be ON; asks for the root password once, at the start),
     into <out>/<project name with dashes>/ (default ~/Documents/Claude/Maschine/levels), with levels-log.json beside them.

If scp fails, copy the card folder RosettaGM-levels by hand (Storage mode) into the same place.
Needs mplus_mcp.py in the same folder. MASCHINE_MCP overrides the address as there. Written for RosettaGM (MPL-2.0).
"""
import json, os, re, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mplus_mcp as M  # noqa: E402

CARD = "/run/media/mmcblk0p1"
HOST = re.sub(r"^https?://([^:/]+).*$", r"\1", M.URL)
# One SSH connection (one password prompt) for mkdir now and scp at the end.
SSH_OPTS = ["-o", "StrictHostKeyChecking=accept-new", "-o", "ControlMaster=auto",
            "-o", "ControlPath=/tmp/rgm-mplus-%r@%h", "-o", "ControlPersist=900"]


def j(tool, args=None, check=True):
    texts, _ = M.call(tool, args, check=check)
    t = "\n".join(texts)
    try:
        return json.loads(t)
    except ValueError:
        return t


def db_of(display):
    m = re.search(r"(-?inf|-?\d+(?:\.\d+)?)", str(display or ""))
    return None if not m else (-999.0 if "inf" in m.group(1) else float(m.group(1)))


def fader_for(gi, want_db, lo=0.0, hi=1.0):
    """Finds the fader position whose display reads want_db (bisection on the device's own law)."""
    for _ in range(18):
        mid = (lo + hi) / 2
        r = j("set_group_routing", {"group_index": gi, "output": {"level": mid}})
        d = db_of(r["output"]["level_display"] if "output" in r else r.get("level_display"))
        if d is None:
            break
        if abs(d - want_db) < 0.05:
            return mid, d
        lo, hi = (mid, hi) if d < want_db else (lo, mid)
    return mid, d


def main():
    a = sys.argv[1:]
    if "--load" not in a:
        sys.exit(__doc__)
    load = a[a.index("--load") + 1]
    out = os.path.expanduser(a[a.index("--out") + 1]) if "--out" in a else \
        os.path.expanduser("~/Documents/Claude/Maschine/levels")
    M.connect()
    log = {"load": j("load_project", {"path": load, "discard_changes": True}, check=False)}
    proj = j("get_project")
    name = proj["name"] if isinstance(proj, dict) else os.path.splitext(os.path.basename(load))[0]
    log["project"] = proj
    safe = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")
    remote = f"{CARD}/RosettaGM-levels/{safe}"
    log["remote"] = remote
    groups = j("list_groups")
    log["groups"] = groups
    glist = groups["groups"] if isinstance(groups, dict) else groups
    log["routing"] = [j("get_group_routing", {"group_index": g["index"]}) for g in glist]
    log["master_routing"] = j("get_master_routing")
    log["master_chain"] = j("get_chain", {"level": "master"})
    log["group_chains"] = [j("get_chain", {"level": "group", "group_index": g["index"]}, check=False)
                           for g in glist]
    log["patterns"] = [j("list_patterns", {"group_index": g["index"]}) for g in glist]
    scenes = j("list_scenes")
    log["scenes"] = scenes
    log["exports"] = {}
    used = sorted({(p["group_index"], p["pattern_index"]) for sc in scenes["scenes"] for p in sc["patterns"]})
    dirs = [f"{remote}/g{gi + 1}-p{pi + 1}" for gi, pi in used] + [f"{remote}/fadercheck"]
    print("Making the render folders on the card (password = the root password set on the ADVANCED page):")
    if subprocess.call(["ssh"] + SSH_OPTS + [f"root@{HOST}", "mkdir -p " + " ".join(f"'{d}'" for d in dirs)]):
        sys.exit("ssh failed: is SSH ON on the ADVANCED page?")
    done = set()
    t0 = time.time()
    for sc in scenes["scenes"]:
        if not sc["patterns"]:
            continue
        j("edit_scene", {"action": "focus", "scene_index": sc["index"]})
        for p in sc["patterns"]:
            if p["pattern_id"] in done:
                continue
            done.add(p["pattern_id"])
            gi, pi = p["group_index"], p["pattern_index"]
            j("edit_pattern", {"action": "focus", "group_index": gi, "pattern_index": pi})
            d = f"{remote}/g{gi + 1}-p{pi + 1}"
            r = j("export_audio", {"directory": d, "group_index": gi, "level": "group"}, check=False)
            log["exports"][f"g{gi + 1}-p{pi + 1}"] = r
            print(f"scene {sc['index'] + 1}: group {gi + 1} pattern {pi + 1} rendered ({time.time() - t0:.0f} s)")
    # Does a render include the group fader? Render one pattern again 6 dB lower.
    first = next((sc for sc in scenes["scenes"] if sc["patterns"]), None)
    if first:
      try:
        p = first["patterns"][0]
        gi, pi = p["group_index"], p["pattern_index"]
        before = log["routing"][gi]
        bdb = db_of(before["output"]["level_display"] if "output" in before else before.get("level_display"))
        j("edit_scene", {"action": "focus", "scene_index": first["index"]})
        j("edit_pattern", {"action": "focus", "group_index": gi, "pattern_index": pi})
        pos, got = fader_for(gi, (bdb or 0.0) - 6.0)
        r = j("export_audio", {"directory": f"{remote}/fadercheck", "group_index": gi, "level": "group"}, check=False)
        log["fader_check"] = {"group": gi + 1, "pattern": pi + 1, "fader_db_before": bdb, "fader_db_after": got,
                              "fader_pos_after": pos, "export": r}
        print("fader check rendered")
      except SystemExit as err:
        log["fader_check"] = {"error": str(err)}
    j("load_project", {"path": load, "discard_changes": True}, check=False)  # leave the project as it was
    dest = os.path.join(out, safe)
    os.makedirs(dest, exist_ok=True)
    with open(os.path.join(dest, "levels-log.json"), "w") as f:
        json.dump(log, f, indent=1)
    print(f"\nLog: {dest}/levels-log.json\nCopying the renders from the Maschine:")
    rc = subprocess.call(["scp", "-r"] + SSH_OPTS + [
                          f"root@{HOST}:{remote}", out])
    if rc == 0:
        print("\nDone. Tell Claude the renders are in", dest)
    else:
        print(f"\nscp failed. Copy the card folder RosettaGM-levels/{safe} into {out} by hand (Storage mode).")


if __name__ == "__main__":
    main()
