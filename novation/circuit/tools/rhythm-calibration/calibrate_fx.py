#!/usr/bin/env python3
"""Circuit Rhythm effects calibration by MIDI (24 Dec 2026), for RhythmDECK.

Records what calibrate_rhythm.py left out: the reverb's types, decay and damping, the delay's time,
feedback, width, ratio and slew, Distortion at different levels, and all seven Grid FX. It plays
track 1 over MIDI and changes one setting at a time; the sequencer is not used and nothing is saved
on the Rhythm. It checks the set-up first and stops with a reason if something is wrong. Stopped
half way (Ctrl+C), it carries on where it was when run again. Afterwards it writes a small summary
(fx_rec/rhythm-fx.json.gz, by analyse_fx.py), which is all RhythmDECK's laws are fitted from.

Set-up: as calibrate_rhythm.py. The SWEEPS project (cal9/SWEEPS_Rhythm.circuitrhythmpack: sample 1
= C4 sine, sample 2 = white noise) selected and stopped; MIDI Note Rx and CC Rx on in Setup view; master
compressor off; Rhythm in Flow 8 inputs 5/6 at 0 dB; Components closed.
  .venv/bin/python rhythm_cal/calibrate_fx.py --check     # the set-up check alone, half a minute
  .venv/bin/python rhythm_cal/calibrate_fx.py             # everything
  .venv/bin/python rhythm_cal/calibrate_fx.py --list      # the takes and how long they last
  .venv/bin/python rhythm_cal/calibrate_fx.py --only reverb,delay --redo   # record some groups again
CC and NRPN numbers: Circuit Rhythm Programmer's Reference Guide v5.2.
"""
import argparse, json, os, sys, time, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
RATE, INPUTS = 48000, [5, 6]
TRK, GLOBAL, NOTE = 0, 15, 36           # track 1 on channel 1; notes and project controls on channel 16
SINE, NOISE = 0, 1
FX_ON = 1.0                             # seconds into a Grid FX take where the effect goes on
START = 0.2                             # seconds into a take where the first note plays

TRACK_CC = {'sample': 8, 'mode': 12, 'tune': 21, 'start': 22, 'length': 23, 'slope': 24, 'dist': 25, 'hpf': 26,
            'lpf': 27, 'res': 28, 'level': 29, 'pan': 30, 'rev': 31, 'dly': 32}
TRACK_DEF = {'sample': SINE, 'mode': 0, 'tune': 64, 'start': 0, 'length': 127, 'slope': 64, 'dist': 0, 'hpf': 0,
             'lpf': 127, 'res': 0, 'level': 100, 'pan': 64, 'rev': 0, 'dly': 0}
# Project controls on channel 16: reverb and delay by NRPN 1:n, the rest by CC.
NRPN = {'d_time': 6, 'd_sync': 7, 'd_fb': 8, 'd_width': 9, 'd_ratio': 10, 'd_slew': 11, 'r_type': 18, 'r_decay': 19,
        'r_damp': 20, 'bypass': 21}
NRPN_DEF = {'d_time': 64, 'd_sync': 20, 'd_fb': 64, 'd_width': 127, 'd_ratio': 4, 'd_slew': 5, 'r_type': 2,
            'r_decay': 64, 'r_damp': 64, 'bypass': 0}
GFX = {'mfilt': 79, 'br_on': 39, 'br_rate': 40, 'br_mix': 41, 'rv_on': 42, 'rv_rate': 43, 'gt_on': 44, 'gt_rate': 45,
       'af_on': 46, 'af_type': 47, 'af_freq': 48, 'af_amount': 49, 'af_shape': 50, 'af_rate': 51, 'af_res': 52,
       'dg_on': 53, 'dg_bits': 54, 'dg_rate': 55, 'ph_on': 56, 'ph_rate': 57, 'ph_depth': 58, 'ph_fb': 59,
       'vn_on': 60, 'vn_filter': 61, 'vn_wobble': 62, 'vn_crackle': 63, 'ph_centre': 64, 'vn_hiss': 65}
GFX_DEF = {'mfilt': 64, 'br_on': 0, 'br_rate': 5, 'br_mix': 0, 'rv_on': 0, 'rv_rate': 2, 'gt_on': 0, 'gt_rate': 5,
           'af_on': 0, 'af_type': 0, 'af_freq': 80, 'af_amount': 40, 'af_shape': 0, 'af_rate': 8, 'af_res': 63,
           'dg_on': 0, 'dg_bits': 30, 'dg_rate': 30, 'ph_on': 0, 'ph_rate': 7, 'ph_depth': 64, 'ph_fb': 0,
           'vn_on': 0, 'vn_filter': 64, 'vn_wobble': 64, 'vn_crackle': 64, 'ph_centre': 0, 'vn_hiss': 64}
# As js/fx.js (Ian's saves of every preset).
DELAY_PRESETS = [
    [3, 0, 100, 115, 5, 115], [6, 0, 45, 104, 6, 26], [0, 2, 63, 62, 5, 40], [0, 4, 25, 10, 5, 75], [0, 5, 59, 15, 5, 39],
    [0, 7, 15, 34, 6, 56], [0, 7, 75, 115, 5, 98], [0, 7, 75, 75, 3, 23], [0, 8, 80, 10, 6, 68], [0, 9, 50, 100, 5, 33],
    [0, 10, 82, 23, 5, 56], [0, 10, 78, 88, 6, 47], [0, 10, 33, 127, 3, 33], [0, 11, 50, 60, 6, 86], [0, 12, 24, 90, 3, 106],
    [0, 12, 50, 115, 5, 111]]
REVERB_PRESETS = [[0, 80, 120], [1, 90, 100], [2, 80, 80], [2, 100, 110], [3, 90, 100], [4, 105, 105], [5, 90, 80], [5, 120, 115]]
V5, V9 = (0, 32, 64, 96, 127), (0, 16, 32, 48, 64, 80, 96, 112, 127)


def takes():
    """[{ name, group, play, secs, track, nrpn, gfx, vel, on, later }]. play: 'hit' (one note), 'hold' (the
    sample looped for the whole take), 'stairs' (a new pitch every 60 ms, so a repeat or a reversal can
    be read off the pitches), 'none'. on: the Grid FX switched on at FX_ON and off 1 s before the end.
    later: [seconds, control, value] sent during the take."""
    t = []

    def add(group, name, play, secs, track=None, nrpn=None, gfx=None, vel=127, on=None, later=None):
        t.append({'name': f'{group}-{name}', 'group': group, 'play': play, 'secs': secs, 'track': track or {},
                  'nrpn': nrpn or {}, 'gfx': gfx or {}, 'vel': vel, 'on': on, 'later': later or []})

    # Distortion: its curve (harmonics at every setting), and whether the note's velocity, the
    # level or the filter come before it.
    for v in (0, 8, *V9[1:]):
        add('dist', f'v{v:03d}', 'hit', 1.6, {'dist': v})
    for v in (32, 64, 96, 127):
        for vel in (32, 64):
            add('dist', f'v{v:03d}-vel{vel}', 'hit', 1.6, {'dist': v}, vel=vel)
    add('dist', 'v096-level032', 'hit', 1.6, {'dist': 96, 'level': 32})
    add('dist', 'v096-lpf056', 'hit', 1.6, {'dist': 96, 'lpf': 56})
    for v in (0, 64, 127):
        add('dist', f'noise-v{v:03d}', 'hit', 1.6, {'dist': v, 'sample': NOISE})

    # Reverb: a short noise burst at full send, then the tail.
    burst = {'sample': NOISE, 'length': 8, 'level': 127}
    rev = lambda name, ty, dec, damp, secs=5: add('reverb', name, 'hit', secs, {**burst, 'rev': 127}, {'r_type': ty, 'r_decay': dec, 'r_damp': damp})
    add('reverb', 'dry', 'hit', 5, burst)
    for ty in range(6): rev(f'type{ty}', ty, 64, 64)
    for v in (0, 32, 96, 127): rev(f'decay{v:03d}', 2, v, 64, 8 if v > 90 else 5)
    for v in (0, 32, 96, 127): rev(f'damp{v:03d}', 2, 64, v)
    rev('type5-decay127', 5, 127, 64, 10); rev('type0-decay127', 0, 127, 64, 8); rev('damp008', 2, 64, 8)   # damping 0 is silent
    for i, p in enumerate(REVERB_PRESETS): rev(f'preset{i + 1}', *p, 7)
    add('reverb', 'level032', 'hit', 5, {**burst, 'level': 32, 'rev': 127})
    add('reverb', 'sine', 'hit', 5, {'level': 127, 'rev': 127, 'length': 64}, {'r_damp': 64})

    # Delay: the same burst. The echo times also give the project's tempo.
    keys = ('d_time', 'd_sync', 'd_fb', 'd_width', 'd_ratio', 'd_slew')
    dly = lambda name, vals, secs=4: add('delay', name, 'hit', secs, {**burst, 'dly': 127}, dict(zip(keys, vals)))
    for v in (0, 1, 8, 32, 64, 96, 127): dly(f'time{v:03d}', (v, 0, 64, 127, 0, 5))
    for v in (*range(1, 20), 20, 24, 28, 32, 35): dly(f'sync{v:02d}', (64, v, 64, 127, 0, 5))
    for v in (0, 32, 96, 112, 127): dly(f'fb{v:03d}', (32, 0, v, 127, 0, 5), 6)
    for v in (0, 32, 64, 96): dly(f'width{v:03d}', (32, 0, 64, v, 4, 5))
    for v in range(13): dly(f'ratio{v:02d}', (48, 0, 64, 127, v, 5))
    for v in (0, 5, 64, 127):
        add('delay', f'slew{v:03d}', 'hold', 4, {'sample': SINE, 'dly': 127}, dict(zip(keys, (32, 0, 0, 127, 0, v))), later=[[1.5, 'd_time', 64]])
    for i, p in enumerate(DELAY_PRESETS): dly(f'preset{i + 1:02d}', p)
    add('delay', 'both', 'hit', 5, {**burst, 'rev': 127, 'dly': 127})

    # Grid FX. Every take starts and ends without the effect, for comparison.
    noise, sine = {'sample': NOISE, 'mode': 2}, {'sample': SINE, 'mode': 2}
    beats = [1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 1, 4 / 3, 2, 8 / 3, 4]          # expected, at 60 BPM = seconds
    fx = lambda group, name, on, gfx, play='hold', track=noise, secs=4.0, **k: add(group, name, play, secs, track, None, gfx, on=on, **k)
    for r in range(11): fx('repeat', f'rate{r:02d}', 'br_on', {'br_rate': r}, 'stairs', {}, 2.5 + max(1, 3 * beats[r]))
    for m in (64, 127): fx('repeat', f'mix{m:03d}', 'br_on', {'br_rate': 5, 'br_mix': m}, 'stairs', {})
    for r in range(4): fx('reverser', f'rate{r}', 'rv_on', {'rv_rate': r}, 'stairs', {}, 6)
    for r in range(12): fx('gater', f'rate{r:02d}', 'gt_on', {'gt_rate': r}, secs=2 + max(2, 2.5 * beats[r]))
    # Auto Filter's LFO amount counts from 64 (= no sweep) both ways (first run, 27 Dec 2026).
    af = {'af_amount': 64, 'af_res': 0}
    for ty in range(4): fx('filter', f'type{ty}', 'af_on', {**af, 'af_type': ty, 'af_freq': 64}, secs=3.5)
    for v in V9: fx('filter', f'freq{v:03d}', 'af_on', {**af, 'af_freq': v}, secs=3.5)
    for v in V5[1:]: fx('filter', f'res{v:03d}', 'af_on', {**af, 'af_freq': 64, 'af_res': v}, secs=3.5)
    for v in V5[1:]: fx('filter', f'amount{v:03d}', 'af_on', {'af_amount': v, 'af_freq': 64, 'af_res': 0, 'af_rate': 7}, secs=6)
    for ty in (1, 2, 3): fx('filter', f'type{ty}-res096', 'af_on', {**af, 'af_type': ty, 'af_freq': 64, 'af_res': 96}, secs=3.5)
    for s in range(3): fx('filter', f'shape{s}', 'af_on', {'af_amount': 96, 'af_freq': 64, 'af_res': 0, 'af_rate': 7, 'af_shape': s}, secs=6)
    for r in range(10): fx('filter', f'rate{r:02d}', 'af_on', {'af_amount': 96, 'af_freq': 64, 'af_res': 0, 'af_rate': r}, secs=12 if r > 7 else 6)
    for src, tr in (('sine', sine), ('noise', noise)):
        for v in V9: fx('digitise', f'bits{v:03d}-{src}', 'dg_on', {'dg_bits': v, 'dg_rate': 0}, track=tr, secs=3.2)
        for v in V9[1:]: fx('digitise', f'rate{v:03d}-{src}', 'dg_on', {'dg_bits': 0, 'dg_rate': v}, track=tr, secs=3.2)
    ph = {'ph_depth': 0, 'ph_fb': 0}
    for v in V5: fx('phaser', f'centre{v:03d}', 'ph_on', {**ph, 'ph_centre': v}, secs=3.5)
    for v in V5[1:]: fx('phaser', f'fb{v:03d}', 'ph_on', {**ph, 'ph_centre': 64, 'ph_fb': v}, secs=3.5)
    for v in V5[1:]: fx('phaser', f'depth{v:03d}', 'ph_on', {'ph_depth': v}, secs=6)
    for r in range(10): fx('phaser', f'rate{r:02d}', 'ph_on', {'ph_depth': 127, 'ph_rate': r}, secs=12 if r > 7 else 6)
    for r in range(10, 14): fx('phaser', f'rate{r}', 'ph_on', {'ph_depth': 127, 'ph_rate': r}, secs=14)
    vn = {'vn_filter': 0, 'vn_wobble': 0, 'vn_crackle': 0, 'vn_hiss': 0}
    for v in V9: fx('vinyl', f'filter{v:03d}', 'vn_on', {**vn, 'vn_filter': v}, secs=3.5)
    for v in V5[1:]: fx('vinyl', f'wobble{v:03d}', 'vn_on', {**vn, 'vn_wobble': v}, track=sine, secs=8)
    for v in V5[1:]: fx('vinyl', f'crackle{v:03d}', 'vn_on', {**vn, 'vn_crackle': v}, 'none', {}, secs=6)
    for v in V5[1:]: fx('vinyl', f'hiss{v:03d}', 'vn_on', {**vn, 'vn_hiss': v}, 'none', {}, secs=4)
    # Which comes first: Vinyl's hiss under a closed Master Filter, and a delay tail through the Gater.
    fx('order', 'hiss-masterfilter', 'vn_on', {**vn, 'vn_hiss': 127, 'mfilt': 24}, 'none', {})
    add('order', 'delay-gater', 'hit', 6, {**burst, 'dly': 127}, dict(zip(keys, (16, 0, 120, 127, 0, 5))), {'gt_rate': 5}, on='gt_on')
    fx('order', 'repeat-gater', 'br_on', {'br_rate': 7, 'gt_rate': 5}, 'stairs', {}, 6, later=[[2.5, 'gt_on', 1], [4.5, 'gt_on', 0]])
    # Vinyl's hiss under each of the others, and Digitise under the filter and the phaser: which one comes last?
    hiss = {**vn, 'vn_hiss': 127}
    fx('order', 'hiss-vinylfilter', 'vn_on', {**hiss, 'vn_filter': 96}, 'none', {})
    fx('order', 'hiss-digitise', 'vn_on', {**hiss, 'dg_rate': 127, 'dg_on': 1}, 'none', {})
    fx('order', 'hiss-phaser', 'vn_on', {**hiss, 'ph_depth': 0, 'ph_fb': 64, 'ph_centre': 64, 'ph_on': 1}, 'none', {})
    fx('order', 'hiss-filter', 'vn_on', {**hiss, 'af_amount': 64, 'af_freq': 32, 'af_res': 0, 'af_on': 1}, 'none', {})
    fx('order', 'hiss-gater', 'vn_on', {**hiss, 'gt_rate': 7, 'gt_on': 1}, 'none', {})
    fx('order', 'hiss-repeat', 'vn_on', {**hiss, 'br_rate': 0, 'br_on': 1}, 'none', {})
    fx('order', 'digitise-filter', 'dg_on', {'dg_bits': 0, 'dg_rate': 112, 'af_amount': 64, 'af_freq': 48, 'af_res': 0, 'af_on': 1}, secs=3.5)
    fx('order', 'digitise-phaser', 'dg_on', {'dg_bits': 0, 'dg_rate': 112, 'ph_depth': 0, 'ph_fb': 64, 'ph_centre': 64, 'ph_on': 1}, secs=3.5)
    fx('order', 'crackle-vinylfilter', 'vn_on', {**vn, 'vn_crackle': 127, 'vn_filter': 96}, 'none', {}, secs=6)
    # Does the Gater follow the sequencer? The same take with the sequencer started at two different times.
    for at in (0.4, 0.7): fx('order', f'gater-play{at * 10:.0f}', 'gt_on', {'gt_rate': 8}, secs=6, later=[[at, 'seq_start', 1], [5.6, 'seq_stop', 1]])
    return t


class Rig:
    """The Rhythm's MIDI port and the audio input."""

    def __init__(self):
        import mido, sounddevice as sd
        self.mido, self.sd = mido, sd
        ports = mido.get_output_names()
        name = next((n for n in ports if 'rhythm' in n.lower()), None)
        dev = next((i for i, d in enumerate(sd.query_devices()) if 'flow 8' in d['name'].lower() and d['max_input_channels'] >= max(INPUTS)), None)
        if not name: sys.exit(f'STOP: no Circuit Rhythm found over MIDI. Is it on and connected by USB, with Components closed? Found: {ports}')
        if dev is None: sys.exit('STOP: no Flow 8 audio input found. Is it on and connected by USB?')
        self.dev = dev
        self.port = mido.open_output(name)
        self.set('seq_stop', 1)               # the project has its own hits
        print(f'MIDI: {name} | Audio: {sd.query_devices(dev)["name"]} inputs {INPUTS[0]}/{INPUTS[1]}')

    def cc(self, ch, num, val): self.port.send(self.mido.Message('control_change', channel=ch, control=num, value=int(val)))

    def set(self, key, val):
        # The sequencer. Not 'start': that is the track's Start macro.
        if key in ('seq_start', 'seq_stop'): self.port.send(self.mido.Message(key[4:]))
        elif key in NRPN:
            for num, x in ((99, 1), (98, NRPN[key]), (6, val)): self.cc(GLOBAL, num, x)
        elif key in GFX: self.cc(GLOBAL, GFX[key], val)
        else: self.cc(TRK, TRACK_CC[key], val)

    def note(self, on, vel=127): self.port.send(self.mido.Message('note_on' if on else 'note_off', channel=GLOBAL, note=NOTE, velocity=vel if on else 0))

    def defaults(self):
        for d in (GFX_DEF, NRPN_DEF, TRACK_DEF):
            for k, v in d.items(): self.set(k, v)
            time.sleep(0.02)

    def record(self, t):
        """Play one take; returns its audio (n x 2 floats)."""
        self.defaults()
        for part in ('track', 'nrpn', 'gfx'):
            for k, v in t[part].items(): self.set(k, v)
        time.sleep(0.3)
        ev, end = [], t['secs']                       # (seconds, function)
        if t['play'] == 'hit': ev += [(START, lambda: self.note(True, t['vel'])), (START + 0.1, lambda: self.note(False))]
        elif t['play'] == 'hold': ev += [(START, lambda: self.note(True, t['vel'])), (end - 0.1, lambda: self.note(False))]
        elif t['play'] == 'stairs':
            for i in range(int((end - START - 0.1) / 0.06)):
                def step(v=4 + 3 * (i % 41)): self.set('tune', v); self.note(True, t['vel']); self.note(False)
                ev.append((START + i * 0.06, step))
        if t['on']: ev += [(FX_ON, lambda: self.set(t['on'], 1)), (end - 1.0, lambda: self.set(t['on'], 0))]
        for at, k, v in t['later']: ev.append((at, lambda k=k, v=v: self.set(k, v)))
        ev.sort(key=lambda e: e[0])
        buf = self.sd.rec(int(end * RATE), samplerate=RATE, device=self.dev, mapping=INPUTS, dtype='float32')
        t0 = time.perf_counter()
        for at, fn in ev:
            wait = at - (time.perf_counter() - t0)
            if wait > 0: time.sleep(wait)
            fn()
        self.sd.wait()
        # Echoes that never die, and long tails, must not reach the next take.
        if t['nrpn'].get('d_fb', 64) > 90 or t['track'].get('dly') or t['track'].get('rev'):
            self.set('d_fb', 0); self.set('r_decay', 0); time.sleep(0.8)
        return np.array(buf)

    def close(self):
        self.set('seq_stop', 1); self.note(False); self.defaults(); self.port.close()


db = lambda x: 20 * np.log10(max(float(x), 1e-9))
rms = lambda a: float(np.sqrt(np.mean(np.square(a)))) if len(a) else 0.0
span = lambda a, t0, t1: a[int(t0 * RATE):int(t1 * RATE)]


def check(rig):
    """A few takes that show whether the set-up is right. Returns a list of problems."""
    T = lambda **k: {'play': 'hit', 'secs': 1.5, 'track': {}, 'nrpn': {}, 'gfx': {}, 'vel': 127, 'on': None, 'later': [], **k}
    bad = []

    def say(ok, good, wrong):
        print(('  ok    ' if ok else '  WRONG ') + (good if ok else wrong))
        if not ok: bad.append(wrong)
        return ok
    print('Checking the set-up...')
    a = rig.record(T(track={'level': 127}))
    s, floor = span(a, 0.3, 1.2).mean(axis=1), rms(span(a, 0, 0.15))
    if not say(db(rms(s)) > -60 and rms(s) > 10 * floor, f'track 1 sounds ({db(rms(s)):.0f} dBFS)',
               'no sound from track 1: turn on MIDI Note receive in Setup view (Shift + Save), and check the cables and the Rhythm\'s volume'): return bad
    say(np.abs(a).max() < 0.98, 'the level is safe', 'the recording clips: turn the Rhythm\'s volume down')
    p = np.abs(np.fft.rfft(s * np.hanning(len(s)))); f = np.fft.rfftfreq(len(s), 1 / RATE); hz = f[np.argmax(p * (f > 40))]
    say(abs(hz - 261.6) < 6, f'sample 1 is the test sine ({hz:.0f} Hz)', f'sample 1 is not the test sine ({hz:.0f} Hz): load the SWEEPS pack and its project')
    a = rig.record(T(track={'sample': NOISE, 'level': 127}))
    s = span(a, 0.3, 1.2).mean(axis=1); p = np.abs(np.fft.rfft(s)) ** 2 + 1e-20; f = np.fft.rfftfreq(len(s), 1 / RATE)
    # Flatness over 200 Hz bands: the pack's noise repeats every 0.22 s, so bin by bin it is a comb (0.2), not flat.
    p = np.array([p[(f >= lo) & (f < lo + 200)].mean() for lo in range(200, 10000, 200)])
    say(np.exp(np.mean(np.log(p))) / np.mean(p) > 0.8, 'sample 2 is the test noise', 'sample 2 is not the test noise, or CC receive is off in Setup view: load the SWEEPS pack and its project')
    burst = {'sample': NOISE, 'length': 8, 'level': 127}
    tail = lambda **n: db(rms(span(rig.record(T(secs=2.5, track={**burst, 'rev': 127}, nrpn=n)), 1.2, 2.4)))
    lo, hi = tail(r_decay=0), tail(r_decay=127)
    say(hi - lo > 6, f'the reverb follows NRPN (tail {lo:.0f} to {hi:.0f} dB)', 'the reverb doesn\'t change: turn on MIDI CC receive in Setup view, and check that the SWEEPS project is the one selected')
    a = rig.record(T(play='hold', secs=4, track={'sample': NOISE, 'mode': 2}, gfx={'gt_rate': 7}, on='gt_on'))
    env = np.array([rms(a[i:i + 480]) for i in range(int(1.2 * RATE), int(2.9 * RATE), 480)])
    shut = float(np.mean(env < 0.2 * env.max()))
    say(0.15 < shut < 0.85, f'Grid FX follow CC (Gater shut {shut:.0%} of the time)', 'the Gater doesn\'t react to MIDI: is the Rhythm on firmware 2.0 or later?')
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--check', action='store_true', help='only check the set-up')
    ap.add_argument('--list', action='store_true', help='show the takes and stop')
    ap.add_argument('--only', help='groups, comma separated: dist, reverb, delay, repeat, reverser, gater, filter, digitise, phaser, vinyl, order')
    ap.add_argument('--redo', action='store_true', help='record again what is already there')
    ap.add_argument('--out', default=os.path.join(HERE, 'fx_rec'))
    a = ap.parse_args()
    todo = [t for t in takes() if not a.only or t['group'] in a.only.split(',')]
    length = lambda ts: sum(t['secs'] + 0.7 for t in ts) / 60
    if a.list:
        for t in todo: print(f"{t['name']:28} {t['secs']:5.1f} s  {t['play']}")
        print(f'{len(todo)} takes, about {length(todo):.0f} minutes'); return
    os.makedirs(a.out, exist_ok=True)
    index = os.path.join(a.out, 'takes.json')
    log = json.load(open(index))['takes'] if os.path.exists(index) else []
    # Already recorded with the same settings: a take whose settings changed since is recorded again.
    have = {x['name']: {k: v for k, v in x.items() if k != 'peak'} for x in log if os.path.exists(os.path.join(a.out, x['name'] + '.wav'))}
    rig = Rig()
    done = False
    try:
        bad = check(rig)
        if bad:
            print('\nSTOP, nothing recorded. To put right:\n' + '\n'.join(f'  - {b}' for b in bad)); return
        print('The set-up is fine.')
        if a.check: return
        if not a.redo: todo = [t for t in todo if have.get(t['name']) != json.loads(json.dumps(t))]
        print(f'{len(todo)} takes to record, about {length(todo):.0f} minutes. Leave the Rhythm and the mixer alone.\n')
        for i, t in enumerate(todo):
            buf = rig.record(t)
            with wave.open(os.path.join(a.out, t['name'] + '.wav'), 'wb') as w:
                w.setnchannels(2); w.setsampwidth(3); w.setframerate(RATE)      # 24 bit: the reverb tails are quiet
                x = (np.clip(buf, -1, 1 - 2 ** -23) * 2 ** 23).astype('<i4')
                w.writeframes(x.reshape(-1, 1).view('u1').reshape(-1, 4)[:, :3].tobytes())
            peak = float(np.abs(buf).max())
            log = [x for x in log if x['name'] != t['name']] + [{**t, 'peak': round(peak, 4)}]
            json.dump({'rate': RATE, 'start': START, 'fx_on': FX_ON, 'takes': log}, open(index, 'w'))
            print(f"{i + 1}/{len(todo)} {t['name']} {db(peak):.0f} dBFS{'  CLIPPED' if peak > 0.99 else ''}  ({length(todo[i + 1:]):.0f} min left)")
        done = True
    except KeyboardInterrupt:
        print('\nStopped. Run the same command again to carry on from here.')
    finally:
        rig.close()
    if done:
        print('\nRecorded. Making the summary...')
        sys.path.insert(0, HERE)
        import analyse_fx
        analyse_fx.main(a.out)
        print('All done. The Rhythm is back at default settings: load your project again without saving this one.')


if __name__ == '__main__':
    main()
