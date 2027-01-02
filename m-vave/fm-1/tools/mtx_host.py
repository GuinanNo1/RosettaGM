# SPDX-License-Identifier: MPL-2.0
"""MiniTraxFM's host simulator (app/build/host/minitrax_host of a fm1-minitrax checkout, ./build.sh --host) for the
MiniTraxGM tools: sounds, kits and patterns as its import commands (tools/ct2mtx there documents them)."""
import os
import struct
import subprocess
import sys
import tempfile
import zlib

from mtx_synth import MINITRAX

HOST = os.path.join(MINITRAX, "app", "build", "host", "minitrax_host")
TP_LEVEL, TP_PAN, TP_DRUM0, DP_N = 48, 49, 52, 20
DP = dict(MODEL=0, SAMPLE=1, PITCH=2, PAN=6, VOLUME=7, MODE=8, DECAY=11, SEND1=18, SEND2=19)
DM_SAMPLE, PM_ONESHOT, PM_CHOKE1, FIRST_USER_SAMPLE = 10, 0, 3, 17      # (sample.h SMP_NFROWS: the firmware's own come first)


def sound(t, s, order, level=100, pan=64):
    """track t (1..4) takes the sound s (an entry of minitraxgm.json)"""
    p = s["par"]
    first = ["ENGINE", "LTYPE"]
    out = [f"param {t} {order.index(k)} {p[k]}" for k in first + [k for k in order if k not in first]]
    out += [f"param {t} {k} {v}" for k, v in s.get("more", [])]
    return out + [f"param {t} {TP_LEVEL} {level}", f"param {t} {TP_PAN} {pan}", f"mtname {t} {s['short'].replace(' ', '_')}"]


def kit(t, keys, name, reverb=14):
    """drum track t (5..7): keys = [(sample index, pitch in semitones, volume 0..127, pan, choke group 0..3)]"""
    out = []
    for k, (smp, pitch, vol, pan, choke) in enumerate(keys):
        for par, v in (("MODEL", DM_SAMPLE), ("SAMPLE", FIRST_USER_SAMPLE + smp), ("PITCH", 64 + pitch), ("VOLUME", vol),
                       ("PAN", pan), ("DECAY", 127), ("MODE", PM_CHOKE1 + choke - 1 if choke else PM_ONESHOT), ("SEND1", 0), ("SEND2", reverb)):
            out.append(f"param {t} {TP_DRUM0 + k * DP_N + DP[par]} {v}")
    return out + [f"mtname {t} {name}"]


def step_len(steps):
    """a length in steps as the firmware's code (quarter steps to 16 steps, then whole ones)"""
    q = max(1, round(steps * 4))
    return q if q <= 64 else min(112, (q + 3) // 4 + 48)


def run(lines, outdir):
    os.makedirs(outdir, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".xy", delete=False) as f:
        f.write("\n".join(lines) + "\n")
    r = subprocess.run([HOST, f.name, os.path.abspath(outdir)], capture_output=True, text=True,
                       cwd=os.path.join(MINITRAX, "app"))
    os.unlink(f.name)
    if r.returncode and "LAYOUT:" not in r.stdout:       # (the simulator also audits the screen: its text overlaps, the
                                                        # firmware's own, end a run with an error but spoil nothing)
        sys.exit("the simulator failed:\n" + r.stdout[-1500:] + r.stderr[-1500:])
    return r.stdout


def add_bank(backup, bank, out):
    """a backup with the sample bank after it (its "LSMP" section): an .mtx"""
    with open(out, "wb") as f:
        f.write(open(backup, "rb").read() + b"LSMP" + struct.pack("<I", len(bank)) + bank +
                struct.pack("<I", zlib.crc32(bank)))
