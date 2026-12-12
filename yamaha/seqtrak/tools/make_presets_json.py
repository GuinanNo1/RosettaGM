#!/usr/bin/env python3
"""Build yamaha/seqtrak/data/seqtrak-presets.json from seqtrak-docs' data/presets.csv.

Usage: python3 yamaha/seqtrak/tools/make_presets_json.py path/to/seqtrak-docs/data/presets.csv

presets.csv is from https://github.com/jaeggerr/seqtrak-docs (MIT licence, (c) 2026 Jaeger), itself
extracted from Yamaha's SEQTRAK Data List. Drum, Synth and DX presets share one numbering (1-2032,
Bank MSB 63); SAMPLER presets have their own (1-392, Bank MSB 62). CurrentSound (01 1p 33) = number - 1.
"""
import csv, json, sys, os

rows = list(csv.DictReader(open(sys.argv[1], newline='', encoding='utf-8')))
out = {
    "source": "jaeggerr/seqtrak-docs data/presets.csv (MIT, (c) 2026 Jaeger), from Yamaha's SEQTRAK Data List",
    "fields": ["engine", "name", "category"],
    "msb63": {}, "msb62": {},
}
for r in rows:
    key = "msb62" if r["bank_msb"] == "62" else "msb63"
    out[key][r["number"]] = [r["engine"], r["name"], r["category"]]
dst = os.path.join(os.path.dirname(__file__), "..", "data", "seqtrak-presets.json")
with open(dst, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(out['msb63'])} Drum/Synth/DX + {len(out['msb62'])} SAMPLER presets -> {os.path.normpath(dst)}")
