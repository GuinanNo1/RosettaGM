#!/usr/bin/env python3
"""Record the Circuit Rhythm playing its current project (Tune sweep, 2 Dec 2026).

Run from the lab folder:  .venv/bin/python rec_rhythm.py [seconds] [out.wav]
Records Flow 8 inputs 5/6 (as ct_lab3.py) and plays the Rhythm by MIDI: Start, then MIDI clock
at 120 BPM for the whole recording (with clock input on, the Rhythm waits for clock pulses after
a Start), then Stop. Select the project on the Rhythm first; don't press Play.
"""
import sys, threading, time, wave
import mido
import numpy as np
import sounddevice as sd

SECS = float(sys.argv[1]) if len(sys.argv) > 1 else 16
BPM = 120
OUT = sys.argv[2] if len(sys.argv) > 2 else "rec_tune_sweep.wav"
RATE, CH = 48000, [5, 6]

dev = next((i for i, d in enumerate(sd.query_devices()) if "flow 8" in d["name"].lower() and d["max_input_channels"] > 0), None)
if dev is None:
    sys.exit("No Flow 8 audio input found.")
port_name = next((n for n in mido.get_output_names() if "rhythm" in n.lower()), None)
print("Audio:", sd.query_devices(dev)["name"], "| MIDI:", port_name or "no Rhythm port found (press Play by hand)")

rec = sd.rec(int(SECS * RATE), samplerate=RATE, device=dev, mapping=CH, dtype="float32")
time.sleep(1.0)
port = mido.open_output(port_name) if port_name else None
running = True
def clock():
    tick = 60.0 / (BPM * 24); t = time.perf_counter()
    while running:
        port.send(mido.Message("clock")); t += tick
        time.sleep(max(0.0, t - time.perf_counter()))
if port:
    port.send(mido.Message("stop")); port.send(mido.Message("songpos", pos=0))
    th = threading.Thread(target=clock, daemon=True); th.start()
    time.sleep(0.1); port.send(mido.Message("start"))
    print(f"Playing the Rhythm by MIDI (Start + clock at {BPM} BPM). Don't press Play.")
else:
    print("No Rhythm MIDI port: press Play on the Rhythm now.")
sd.wait()
if port:
    port.send(mido.Message("stop")); running = False; th.join(); port.close()
peak = float(np.abs(rec).max())
with wave.open(OUT, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes((np.clip(rec, -1, 1) * 32767).astype("<i2").tobytes())
print(f"Saved {OUT}: {SECS:.0f} s, peak {20*np.log10(peak+1e-12):.1f} dBFS")
if peak < 0.003:
    print("Very quiet: check the Rhythm is on Flow 8 inputs 5/6 and playing.")
