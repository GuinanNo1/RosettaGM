"""Render notes of a General MIDI program through FluidSynth (the SoundFont as its author meant it:
every layer, envelope, filter and modulator), for make_epgm.py and the EP_GM checks.

    render(sf2, program, notes, hold, vel=100) -> {note: mono float64 array at 44.1 kHz}
    render(..., stereo=True) -> {note: (frames, 2) array} (MaschineGM)

Each note is held for `hold` seconds and rendered on its own (reverb and chorus off), one MIDI file
per call, then cut out of FluidSynth's output. Needs the fluidsynth command and mido.
"""
import os
import subprocess
import tempfile
import wave

import mido
import numpy as np

SR = 44100
GAP = 0.5           # after each note's hold, before all-sound-off and the next note


def render(sf2, program, notes, hold, vel=100, bank=0, drum=False, stereo=False):
    ch = 9 if drum else 0
    tpb = 480
    sec = lambda s: int(round(s * tpb * 2))          # 120 BPM: 960 ticks per second
    mid = mido.MidiFile(ticks_per_beat=tpb)
    tr = mido.MidiTrack()
    mid.tracks.append(tr)
    tr.append(mido.MetaMessage('set_tempo', tempo=500000, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=0, value=bank, time=0))
    # on the drum channel the program picks the kit (GS numbering, 0-based: 0 Standard, 25 TR-808)
    tr.append(mido.Message('program_change', channel=ch, program=program, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=91, value=0, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=93, value=0, time=0))
    slot = hold + GAP
    for n in notes:
        tr.append(mido.Message('note_on', channel=ch, note=n, velocity=vel, time=sec(0.1)))
        tr.append(mido.Message('note_off', channel=ch, note=n, velocity=0, time=sec(hold)))
        tr.append(mido.Message('control_change', channel=ch, control=120, value=0, time=sec(GAP - 0.1)))
    tr.append(mido.MetaMessage('end_of_track', time=sec(0.5)))
    with tempfile.TemporaryDirectory() as d:
        mp, wp = os.path.join(d, 'n.mid'), os.path.join(d, 'n.wav')
        mid.save(mp)
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.5', '-r', str(SR), '-o', 'synth.reverb.active=0',
                        '-o', 'synth.chorus.active=0', '-o', 'synth.polyphony=256', '-F', wp, '-T', 'wav', sf2, mp],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with wave.open(wp) as w:
            a = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64).reshape(-1, w.getnchannels())
    a = (a if stereo else a.mean(axis=1)) / 32768.0
    out = {}
    for i, n in enumerate(notes):
        s = int(round((i * slot + 0.1) * SR))
        out[n] = a[s:s + int(round(hold * SR))].copy()
    return out
