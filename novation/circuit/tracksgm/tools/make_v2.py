"""Make TracksGM v2 from v1: every mono / mono-AG patch set to poly, nothing else changed.

    python3 tools/make_v2.py      (from novation/circuit/tracksgm/)

Reads TracksGM_v1.circuittrackspack and tracksgm_patches.json (v1, kept as is: the SH4dGM
tone builder reads it), writes TracksGM_v2.circuittrackspack and tracksgm_v2_patches.json.
Patch byte 32 is Voice Polyphony Mode (0 mono, 1 mono AG, 2 poly; Programmer's Reference v3).
"""
import json, zipfile

POLY, HDR = 32, 9  # offset in the 340-byte patch; .syx header length before it

src = zipfile.ZipFile("TracksGM_v1.circuittrackspack")
changed = []
with zipfile.ZipFile("TracksGM_v2.circuittrackspack", "w", zipfile.ZIP_DEFLATED) as out:
    for info in src.infolist():
        data = src.read(info.filename)
        if info.filename.startswith("patches/patch_"):
            b = bytearray(data)
            if b[HDR + POLY] != 2:
                changed.append(int(info.filename[14:-4]))
                b[HDR + POLY] = 2
            data = bytes(b)
        elif info.filename == "index.json":
            data = data.replace(b'"name":"TracksGMv1"', b'"name":"TracksGMv2"', 1)
        zi = zipfile.ZipInfo(info.filename, info.date_time)
        zi.compress_type, zi.external_attr = info.compress_type, info.external_attr
        out.writestr(zi, data)

j = json.load(open("tracksgm_patches.json"))
j["pack"] = "TracksGMv2"
j["source"] = "TracksGM v1 with every mono patch set to poly (Ian, 2026-12-16; tools/make_v2.py). Nothing else changed."
for p in j["patches"]:
    b = bytearray.fromhex(p["data"])
    b[POLY] = 2
    p["data"] = b.hex()
json.dump(j, open("tracksgm_v2_patches.json", "w"), indent=0)
print(f"{len(changed)} patches set to poly:", [s + 1 for s in sorted(changed)])
