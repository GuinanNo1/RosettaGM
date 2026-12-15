#!/usr/bin/env python3
"""Record SH-4d calibration takes for SH4dGM synth tones (analysed offline afterwards).

Plays notes on Part 1 from user tone 001 (INIT TONE) while stepping one setting at a time over its CC
range: filter cutoff, resonance, amp attack/decay/release, filter envelope decay and LFO rate.
Each take reloads tone 001 first, so only that one setting differs. Records the SH-4d's USB audio
(same rig as record_sh4d_tones.py) to WAVs plus takes.json. About 8 minutes, unattended.

Setup: SH-4d on USB, USB Out Lev 100, an empty pattern (stopped), user tone 001 = INIT TONE.
  python3 calibrate_sh4d.py --list        # MIDI/audio devices
  python3 calibrate_sh4d.py --test        # 3 takes, to check the level
  python3 calibrate_sh4d.py               # everything
At the end Part 1 is left with cutoff CC 64 and amp release CC 32: save that tone to user tone 070
([SHIFT]+[PAGE/TIE], PART1 TONE, 070) and include it in the next backup, to tie CC values to stored values.
Output: ~/Documents/Claude/Roland/SH-4D/calibration/ (zip it to send).
"""
import argparse, json, os, sys, time, wave
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from record_sh4d_tones import Rig   # noqa: E402

OUT = os.path.expanduser('~/Documents/Claude/Roland/SH-4D/calibration')
CC = {'cutoff': 74, 'res': 71, 'kybd': 78, 'fenv': 81, 'fatk': 82, 'fdec': 83, 'fsus': 28, 'frel': 29,
      'aatk': 73, 'adec': 75, 'asus': 31, 'arel': 72, 'lforate': 16, 'lfopitch': 18, 'osc1': 85, 'osc2': 86, 'osc3': 87, 'level': 7}
STEPS = list(range(0, 128, 16)) + [127]          # 0, 16 ... 112, 127


def takes():
    """(name, sweep, value, ccs, note, hold, seconds)"""
    t = []
    for v in range(0, 128, 8):
        t.append(('cutoff', v, {'cutoff': v}, 48, 1.0, 1.6))
    t.append(('cutoff', 127, {'cutoff': 127}, 48, 1.0, 1.6))
    for v in (0, 32, 64, 96, 127):
        t.append(('res', v, {'cutoff': 64, 'res': v}, 48, 1.0, 1.6))
    for v in STEPS:
        t.append(('aatk', v, {'aatk': v}, 48, 4.0, 4.6))
    for v in STEPS:
        t.append(('adec', v, {'asus': 0, 'adec': v}, 48, 8.0, 8.6))
    for v in STEPS:
        t.append(('arel', v, {'arel': v}, 48, 0.4, 8.6))
    for v in STEPS:
        t.append(('fdec', v, {'cutoff': 20, 'fenv': 127, 'fsus': 0, 'fdec': v}, 48, 6.0, 6.6))
    for v in STEPS:
        t.append(('lforate', v, {'lfopitch': 127, 'lforate': v}, 60, 3.0, 3.6))
    for v in (0, 16, 32, 48, 64, 80, 96, 112, 127):
        t.append(('osc1', v, {'osc1': v}, 48, 1.0, 1.6))
    # Second run (14 Dec): amp sustain level, filter envelope depth (envelope held at its
    # peak by sustain 127, over a dark cutoff), filter KYBD (same cutoff, a high and a low note) and part
    # level (CC 7 is a part setting that a tone change doesn't reset, so it runs last).
    for v in STEPS:
        t.append(('asus', v, {'adec': 16, 'asus': v}, 48, 1.5, 2.1))
    for v in STEPS:
        t.append(('fdepth', v, {'cutoff': 40, 'fenv': v, 'fatk': 0, 'fsus': 127}, 48, 1.0, 1.6))
    for v in (0, 32, 64, 96, 127):
        t.append(('kybdhi', v, {'cutoff': 64, 'kybd': v}, 72, 1.0, 1.6))
        t.append(('kybdlo', v, {'cutoff': 64, 'kybd': v}, 36, 1.0, 1.6))
    for v in STEPS:
        t.append(('level', v, {'level': v}, 48, 1.0, 1.6))
    # Loudness check (14 Dec): stock SH4dGM preset picks next to user tones 001 (INIT) and 058-066 (test 9),
    # each a plain C3, so the GM tones' Level can be set to match the presets. (MSB, LSB, PC 0-based.)
    for gm, (lsb, pc) in {1: (77, 0), 5: (72, 22), 33: (65, 37), 39: (71, 23), 49: (71, 10), 57: (64, 70),
                          62: (64, 12), 74: (74, 94), 81: (64, 111), 89: (74, 1)}.items():
        t.append(('preset', gm, {}, 48, 1.0, 1.6, (88, lsb, pc)))
    for n in [1] + list(range(58, 67)):
        t.append(('user', n, {}, 48, 1.0, 1.6, (87, 0, n - 1)))
    # Is the noise oscillator filtered? (15 Dec) User tone 122 (SH4dGM Breath Noise: NOISE on OSC 3),
    # OSC 1-2 off, cutoff swept.
    for v in (0, 32, 64, 96, 127):
        t.append(('noisecut', v, {'osc1': 0, 'osc2': 0, 'osc3': 127, 'res': 0, 'cutoff': v}, 60, 1.0, 1.6, (87, 0, 121)))
    # Level balance (15 Dec): every SH4dGM tone (user tones 001-128) plays one note as it stands.
    for n in range(1, 129):
        t.append(('bank', n, {}, 36 if 33 <= n <= 40 else 60 if n >= 41 else 48, 1.0, 1.6, (87, 0, n - 1)))
    # Quiet-tone variants (15 Dec): quiet.json beside this script (tools/build_sh4dgm_quiet_test.mjs) lists
    # user tones to play as they stand: the quiet GM tones and their variants in 129+.
    q = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'quiet.json')
    if os.path.exists(q):
        for x in json.load(open(q))['takes']:
            t.append(('quiet', x['slot'], {}, x['note'], x['hold'], x['hold'] + 1.4, (87, (x['slot'] - 1) // 128, (x['slot'] - 1) % 128)))   # user tones 129-256: LSB 1
    return t


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--test', action='store_true')
    ap.add_argument('--only', help='sweeps, comma separated, e.g. asus,level')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--midi'); ap.add_argument('--audio'); ap.add_argument('--inputs'); ap.add_argument('--rate', type=int)
    ap.add_argument('--part-ch', type=int, default=1)
    ap.add_argument('--fake', action='store_true', help=argparse.SUPPRESS)
    args = ap.parse_args()
    args.kit_ch = 10
    if args.list:
        import mido, sounddevice as sd
        print('MIDI outputs:', mido.get_output_names()); print(sd.query_devices()); return
    rig = Rig(args)
    np, ch = rig.np, rig.part_ch
    os.makedirs(args.out, exist_ok=True)
    todo = [t for t in takes() if not args.only or t[0] in args.only.split(',')]
    todo = todo[:3] if args.test else todo
    log = []
    try:
        for i, (sweep, v, ccs, note, hold, secs, *prog) in enumerate(todo):
            name = f'{sweep}-{v:03d}.wav'
            rig.program(ch, *(prog[0] if prog else (87, 0, 0)))   # user tone 001 (INIT) resets the tone
            time.sleep(0.35)
            for k, val in ccs.items():
                rig.send('control_change', ch, control=CC[k], value=val)
            time.sleep(0.1)
            ev = [(0.2, 'note_on', ch, {'note': note, 'velocity': 100}), (0.2 + hold, 'note_off', ch, {'note': note, 'velocity': 0})]
            buf = rig.record(secs + 0.4, ev)
            a = buf.mean(axis=1) if buf.ndim > 1 else buf
            peak = float(np.max(np.abs(a)) or 0)
            with wave.open(os.path.join(args.out, name), 'wb') as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(rig.rate)
                w.writeframes((np.clip(a, -1, 1) * 32767).astype('<i2').tobytes())
            log.append({'file': name, 'sweep': sweep, 'value': v, 'ccs': ccs, 'note': note, 'hold': hold, 'onset': 0.2, 'peak': round(peak, 4)})
            print(f'{i + 1}/{len(todo)} {name} peak {peak:.3f}' + ('  (silent?)' if peak < 0.002 else ''))
    finally:
        rig.silence()
        old = os.path.join(args.out, 'takes.json')
        if args.only and os.path.exists(old):
            prev = json.load(open(old))['takes']; log = [x for x in prev if x['sweep'] not in args.only.split(',')] + log
        rig.program(ch, 87, 0, 0); time.sleep(0.35)
        rig.send('control_change', ch, control=CC['cutoff'], value=64)
        rig.send('control_change', ch, control=CC['arel'], value=32)
        rig.send('control_change', ch, control=CC['level'], value=100)
        json.dump({'rate': rig.rate, 'cc': CC, 'takes': log}, open(os.path.join(args.out, 'takes.json'), 'w'), indent=1)
    print(f'\nDone: {len(log)} takes in {args.out}.\nPart 1 now has cutoff CC 64 and amp release CC 32: '
          'save it to user tone 070 and back up when convenient.')


if __name__ == '__main__':
    main()
