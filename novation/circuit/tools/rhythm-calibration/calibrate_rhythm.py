#!/usr/bin/env python3
"""Circuit Rhythm calibration by MIDI CC (19 Dec 2026), for RhythmDECK. Analysed offline afterwards.

Plays track 1 from MIDI (note 36 on channel 16) while stepping one track/master setting at a time by
CC: LP/HP filter, resonance, distortion, level, pan, reverb and delay sends, tune, slope, start,
length, velocity, master filter. Every take first puts all swept CCs back to their defaults, so only
one setting differs. Records Flow 8 inputs 5/6 in stereo to one WAV per take plus takes.json.
About 9 minutes, unattended; the sequencer is not used.

Setup: the SWEEPS project from cal9/SWEEPS_Rhythm.circuitrhythmpack (sample slot 0 = sine C4,
slot 1 = white noise) selected on the Rhythm and stopped; master compressor off; Components closed.
  .venv/bin/python rhythm_cal/calibrate_rhythm.py --list
  .venv/bin/python rhythm_cal/calibrate_rhythm.py --test      # 3 takes, to check the level
  .venv/bin/python rhythm_cal/calibrate_rhythm.py             # everything
Output: rhythm_cal/rec/ (WAVs + takes.json).
"""
import argparse, json, os, sys, time, wave
import mido, numpy as np, sounddevice as sd

HERE = os.path.dirname(os.path.abspath(__file__))
RATE, INPUTS = 48000, [5, 6]
TRK, GLOBAL, NOTE = 0, 15, 36           # track 1 CCs on channel 1; notes on channel 16 (C1 = track 1)
SINE, NOISE = 0, 1                      # sample slots in the SWEEPS project
CC = {'sample': 8, 'tune': 21, 'start': 22, 'length': 23, 'slope': 24, 'dist': 25, 'hpf': 26, 'lpf': 27,
      'res': 28, 'level': 29, 'pan': 30, 'rev': 31, 'dly': 32, 'mfilt': 79, 'mres': 71}
DEF = {'tune': 64, 'start': 0, 'length': 127, 'slope': 64, 'dist': 0, 'hpf': 0, 'lpf': 127, 'res': 0,
       'level': 100, 'pan': 64, 'rev': 0, 'dly': 0}
V17 = list(range(0, 128, 8)) + [127]
V9 = list(range(0, 128, 16)) + [127]


def takes():
    """(sweep, value, sample, ccs, velocity, seconds, master ccs)"""
    t = []
    for v in V17: t.append(('lpf', v, NOISE, {'lpf': v}, 100, 2.4, {}))
    for v in V17: t.append(('hpf', v, NOISE, {'hpf': v}, 100, 2.4, {}))
    for v in (0, 32, 64, 96, 127): t.append(('res_lp', v, NOISE, {'lpf': 64, 'res': v}, 100, 2.4, {}))
    for v in (0, 32, 64, 96, 127): t.append(('res_hp', v, NOISE, {'hpf': 64, 'res': v}, 100, 2.4, {}))
    for v in V9: t.append(('dist', v, SINE, {'dist': v}, 100, 2.4, {}))
    for v in V17: t.append(('level', v, SINE, {'level': v}, 100, 2.4, {}))
    for v in V9: t.append(('pan', v, SINE, {'pan': v}, 100, 2.4, {}))
    for v in (1, 16, 32, 48, 64, 80, 96, 112, 127): t.append(('vel', v, SINE, {}, v, 2.4, {}))
    for v in (4, 16, 28, 40, 52, 60, 63, 64, 65, 68, 76, 88, 100, 112, 124): t.append(('tune', v, SINE, {'tune': v}, 100, 2.4, {}))
    for v in V9: t.append(('slope', v, SINE, {'slope': v}, 100, 2.4, {}))
    for v in V9: t.append(('length', v, SINE, {'length': v}, 100, 2.4, {}))
    for v in (0, 32, 64, 96, 120): t.append(('start', v, SINE, {'start': v}, 100, 2.4, {}))
    # FX sends: a short noise burst (length 8), then the tail. Reverb/delay at their project settings.
    for v in V9: t.append(('rev', v, NOISE, {'length': 8, 'rev': v}, 100, 5.0, {}))
    for v in V9: t.append(('dly', v, NOISE, {'length': 8, 'dly': v}, 100, 5.0, {}))
    # Master filter (CC 79 on channel 16: 64 = off, below = LP, above = HP), resonance at its default 30.
    for v in V17: t.append(('mfilt', v, NOISE, {}, 100, 2.4, {'mfilt': v}))
    return t


def pick(names, key):
    hit = [n for n in names if key in n.lower()]
    return hit[0] if hit else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true'); ap.add_argument('--test', action='store_true')
    ap.add_argument('--only', help='sweeps, comma separated, e.g. level,pan')
    ap.add_argument('--out', default=os.path.join(HERE, 'rec'))
    ap.add_argument('--trigger', default='16:36', help='channel:note that plays track 1 (default 16:36)')
    ap.add_argument('--probe', action='store_true', help='try several channel:note triggers and report which one sounds')
    a = ap.parse_args()
    tch, tnote = (int(x) for x in a.trigger.split(':'))
    if a.list:
        print('MIDI outputs:', mido.get_output_names()); print(sd.query_devices()); return
    port_name = pick(mido.get_output_names(), 'rhythm')
    dev = next((i for i, d in enumerate(sd.query_devices()) if 'flow 8' in d['name'].lower() and d['max_input_channels'] > 0), None)
    if not port_name: sys.exit(f'No Circuit Rhythm MIDI port. Found: {mido.get_output_names()}')
    if dev is None: sys.exit('No Flow 8 audio input found.')
    print('MIDI:', port_name, '| Audio:', sd.query_devices(dev)['name'], 'inputs 5/6')
    port = mido.open_output(port_name)
    cc = lambda ch, k, v: port.send(mido.Message('control_change', channel=ch, control=CC[k], value=v))
    os.makedirs(a.out, exist_ok=True)
    if a.probe:
        for k, d in DEF.items(): cc(TRK, k, d)
        cc(TRK, 'sample', SINE); time.sleep(0.3)
        for ch, n in ((16, 36), (1, 60), (1, 36), (10, 36), (1, 48)):
            buf = sd.rec(int(1.5 * RATE), samplerate=RATE, device=dev, mapping=INPUTS, dtype='float32')
            time.sleep(0.2)
            port.send(mido.Message('note_on', channel=ch - 1, note=n, velocity=100)); time.sleep(0.1)
            port.send(mido.Message('note_off', channel=ch - 1, note=n, velocity=0)); sd.wait()
            pk = float(np.abs(buf).max())
            print(f'trigger {ch}:{n}  peak {20 * np.log10(pk + 1e-9):.1f} dBFS' + ('  <- sounds' if pk > 0.002 else ''))
        port.close(); return
    todo = [t for t in takes() if not a.only or t[0] in a.only.split(',')]
    todo = [t for t in todo if (t[0], t[1]) in (('lpf', 127), ('level', 104), ('pan', 64))] if a.test else todo
    log = []
    try:
        for i, (sweep, v, smp, ccs, vel, secs, mccs) in enumerate(todo):
            cc(GLOBAL, 'mfilt', 64)
            for k, d in DEF.items(): cc(TRK, k, d)
            cc(TRK, 'sample', smp)
            for k, x in ccs.items(): cc(TRK, k, x)
            for k, x in mccs.items(): cc(GLOBAL, k, x)
            time.sleep(0.25)
            buf = sd.rec(int(secs * RATE), samplerate=RATE, device=dev, mapping=INPUTS, dtype='float32')
            time.sleep(0.2)
            port.send(mido.Message('note_on', channel=tch - 1, note=tnote, velocity=vel))
            time.sleep(0.1)
            port.send(mido.Message('note_off', channel=tch - 1, note=tnote, velocity=0))
            sd.wait()
            name = f'{sweep}-{v:03d}.wav'
            with wave.open(os.path.join(a.out, name), 'wb') as w:
                w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
                w.writeframes((np.clip(buf, -1, 1) * 32767).astype('<i2').tobytes())
            peak = float(np.abs(buf).max())
            log.append({'file': name, 'sweep': sweep, 'value': v, 'sample': 'noise' if smp else 'sine',
                        'ccs': ccs, 'master': mccs, 'velocity': vel, 'trigger': a.trigger, 'onset': 0.2, 'peak': round(peak, 4)})
            print(f'{i + 1}/{len(todo)} {name} peak {20 * np.log10(peak + 1e-9):.1f} dBFS'
                  + ('  (silent?)' if peak < 0.002 else '  CLIPPED' if peak > 0.99 else ''))
    finally:
        cc(GLOBAL, 'mfilt', 64)
        for k, d in DEF.items(): cc(TRK, k, d)
        port.close()
        old = os.path.join(a.out, 'takes.json')
        if a.only and os.path.exists(old):
            log = [x for x in json.load(open(old))['takes'] if x['sweep'] not in a.only.split(',')] + log
        json.dump({'rate': RATE, 'cc': CC, 'defaults': DEF, 'takes': log}, open(old, 'w'), indent=1)
    print(f'\nDone: {len(log)} takes in {a.out}. Track 1 and the master filter are back at their defaults.')


if __name__ == '__main__':
    main()
