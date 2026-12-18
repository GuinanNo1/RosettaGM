#!/usr/bin/env python3
"""Marks each group fader of a project with its own value and saves a copy, to find the fader floats in .mxprj.

  /usr/bin/python3 mplus_faders.py --load "<project path on the card>" [--out <folder on the Mac>]

Group n's fader is set to 0.40 + 0.02 * n (n = 0..7: 0.40, 0.42, ... 0.54), the master fader to 0.66. The copy is
saved beside the original as "<name> faders.mxprj" (never over it), the original is reloaded, and the copy is
fetched over SSH (SSH ON; root password) into <out> (default ~/Documents/Claude/Maschine/levels).
Needs mplus_mcp.py in the same folder. Written for RosettaGM (MPL-2.0).
"""
import json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mplus_mcp as M  # noqa: E402
from mplus_levels import HOST, SSH_OPTS, j  # noqa: E402


def main():
    a = sys.argv[1:]
    if "--load" not in a:
        sys.exit(__doc__)
    load = a[a.index("--load") + 1]
    out = os.path.expanduser(a[a.index("--out") + 1]) if "--out" in a else \
        os.path.expanduser("~/Documents/Claude/Maschine/levels")
    M.connect()
    log = {"load": j("load_project", {"path": load, "discard_changes": True}, check=False), "groups": []}
    groups = j("list_groups")
    for g in groups["groups"]:
        log["groups"].append(j("set_group_routing", {"group_index": g["index"],
                                                     "output": {"level": 0.40 + 0.02 * g["index"]}}))
    log["master"] = j("set_master_routing", {"level": 0.66}, check=False)
    saved = os.path.splitext(load)[0] + " faders.mxprj"
    log["save"] = j("save_project", {"path": saved, "overwrite": True}, check=False)
    j("load_project", {"path": load, "discard_changes": True}, check=False)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "faders-log.json"), "w") as f:
        json.dump(log, f, indent=1)
    print("Saved", saved, "\nCopying it to", out, "(password = the Maschine's root password):")
    with open(os.path.join(out, os.path.basename(saved)), "wb") as f:
        rc = subprocess.call(["ssh"] + SSH_OPTS + [f"root@{HOST}", f"cat '{saved}'"], stdout=f)
    print("\nDone." if rc == 0 else "\nscp failed: copy the file by hand (Storage mode).")


if __name__ == "__main__":
    main()
