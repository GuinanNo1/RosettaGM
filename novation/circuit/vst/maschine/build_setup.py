#!/usr/bin/env python3
"""Makes the setup page, one file that works offline:  build_setup.py <out.html> [CircuitVST.vst3 for Maschine+]"""
import base64
import json
import sys
from pathlib import Path

here, out, plugin = Path(__file__).resolve().parent, Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None
b64 = lambda f: base64.b64encode(f.read_bytes()).decode()
files = {"Scripts/Maschine/MaschineMH1071/Pages/CircuitVSTPage.lua": b64(here / "CircuitVSTPage.lua"),
         "stylesheets/Maschine/HW/MaschineMH1071/CircuitVSTPage.txt": b64(here / "CircuitVSTPage.txt")}
files.update({"pictures/Maschine/HW/MH1071/CircuitVST/" + f.name: b64(f) for f in sorted((here / "pictures").glob("*.png"))})
own = {"VST/CircuitVST.vst3/" + f.relative_to(plugin).as_posix(): b64(f) for f in sorted(plugin.rglob("*")) if f.is_file()} if plugin else {}
page = (here / "setup.template.html").read_text(encoding="utf-8")
for mark, text in (("/*CORE*/", (here / "setup-core.js").read_text(encoding="utf-8")), ("/*FILES*/{}", json.dumps(files)), ("/*PLUGIN*/{}", json.dumps(own))):
    assert page.count(mark) == 1, mark
    page = page.replace(mark, text)
out.write_text(page, encoding="utf-8")
print(out, len(page) // 1024, "KB")
