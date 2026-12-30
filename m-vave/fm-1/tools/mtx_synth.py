# SPDX-License-Identifier: MPL-2.0
"""MiniTraxFM's own synth code, rendered offline (dry): compiled from a checkout of fm1-minitrax.

    MINITRAX=~/fm1-minitrax   where the checkout is (./build.sh --host run there once: it makes app/build/gen)
"""
import ctypes
import os
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
MINITRAX = os.path.expanduser(os.environ.get("MINITRAX", os.path.join(ROOT, "..", "fm1-minitrax")))
SR = 44100
_lib = None


def lib():
    global _lib
    if _lib is None:
        app = os.path.join(MINITRAX, "app")
        if not os.path.exists(os.path.join(app, "build", "gen", "presets.h")):
            sys.exit(f"no host build in {MINITRAX}: run ./build.sh --host there (or set MINITRAX)")
        so = os.path.join(tempfile.mkdtemp(), "mtx.so")
        src = [os.path.join(HERE, "mtx_synth.c")] + [os.path.join(app, "dsp", f + ".c") for f in (
            "synth", "circuit", "efx", "drumline", "d909", "digisophie", "sample", "bass303")]
        src = [f for f in src if os.path.exists(f)]    # (a firmware has some of these: MiniTraxFM left the last ones out)
        subprocess.run(["cc", "-O2", "-w", "-std=gnu11", "-shared", "-fPIC", "-DPLAT_HOST", "-I" + os.path.join(app, "dsp"),
                        "-I" + app, "-I" + os.path.join(MINITRAX, "base", "include"),
                        "-I" + os.path.join(app, "build", "gen"), "-o", so, *src, "-lm"], check=True)
        _lib = ctypes.CDLL(so)
    return _lib


def render(par, notes, secs, o2fine=64, more=()):
    """par: the sound's bytes; more: (parameter, value) pairs on top; notes: (start s, length s, note, velocity); (frames, 2) floats, dry"""
    ev = []
    for t, d, n, v in notes:
        ev += [(int(t * SR), 1, n, v), (int((t + d) * SR), 0, n, 0)]
    ev.sort()
    a = np.array([(t, n, v) for t, _, n, v in ev], dtype=np.int32)
    fr = int(secs * SR)
    l, r = np.zeros(fr, np.float32), np.zeros(fr, np.float32)
    p, x = np.asarray(par, dtype=np.uint8), np.array(more, dtype=np.int32).reshape(-1, 2)
    f = ctypes.POINTER(ctypes.c_float)
    lib().render(p.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8)), len(p),
                 x.ctypes.data_as(ctypes.POINTER(ctypes.c_int)), len(x), int(o2fine),
                 a.ctypes.data_as(ctypes.POINTER(ctypes.c_int)), len(a), l.ctypes.data_as(f), r.ctypes.data_as(f), fr)
    return np.stack([l, r], 1)
