#!/usr/bin/env python3
"""Record an S-1's settings so s1DECK's preview can use measured curves (analysed offline afterwards).

Before: restore S1_PTN4-14.PRM and S1_PTN4-15.PRM (tools/make_s1_probe.mjs), S-1 on USB straight into the
computer, pattern 4-15 selected and stopped, MIDI channel 1.
  python3 calibrate_s1.py --list      # MIDI and audio devices
  python3 calibrate_s1.py --test      # three takes, to check the level
  python3 calibrate_s1.py             # everything, about TIME minutes; it asks for two button presses first
Output: ~/Documents/Claude/Roland/S-1/calibration/ (WAVs and takes.json). Nothing is saved on the S-1.
"""
import argparse, json, os, sys, time, wave

OUT = os.path.expanduser('~/Documents/Claude/Roland/S-1/calibration')
CC = {'lforate': 3, 'glide': 5, 'lfopitch': 13, 'width': 15, 'square': 19, 'saw': 20, 'sub': 21, 'noise': 23, 'fenv': 24, 'lfofilter': 25,
      'key': 26, 'sustain': 30, 'res': 71, 'release': 72, 'attack': 73, 'cutoff': 74, 'decay': 75, 'reverb': 91, 'delay': 92}
BASE = {'lforate': 64, 'glide': 0, 'lfopitch': 0, 'width': 0, 'square': 0, 'saw': 127, 'sub': 0, 'noise': 0, 'fenv': 0, 'lfofilter': 0,
        'key': 0, 'sustain': 127, 'res': 0, 'release': 0, 'attack': 0, 'cutoff': 127, 'decay': 64, 'reverb': 0, 'delay': 0}
NINE, FIVE = [0, 16, 32, 48, 64, 80, 96, 112, 127], [0, 32, 64, 96, 127]


def takes():
    """(sweep, value, settings, [(note, velocity, start, length)], seconds)"""
    t = []

    def add(sweep, v, over, note=36, hold=1.0, secs=1.4, vel=100):
        t.append((sweep, v, over, [(note, vel, 0.0, hold)], secs))
    for v in [*range(0, 128, 8), 127]: add('cutoff', v, {'cutoff': v})
    for v in FIVE: add('res', v, {'cutoff': 64, 'res': v})
    for v in NINE: add('attack', v, {'attack': v}, 48, 4.5, 4.8)
    for v in NINE: add('decay', v, {'sustain': 0, 'decay': v}, 48, 9.0, 9.2)
    for v in NINE: add('release', v, {'release': v}, 48, 0.3, 8.0)
    for v in NINE: add('sustain', v, {'decay': 24, 'sustain': v}, 48, 1.4, 1.6)
    for v in NINE: add('fenv', v, {'cutoff': 32, 'fenv': v})
    for v in FIVE: add('fdecay', v, {'cutoff': 16, 'fenv': 127, 'sustain': 0, 'decay': v}, 36, 6.0, 6.2)
    for v in NINE: add('lforate', v, {'lfopitch': 64, 'lforate': v}, 60, 4.0 if v < 40 else 2.0, 4.2 if v < 40 else 2.2)
    for v in FIVE: add('lfopitch', v, {'lfopitch': v, 'lforate': 80}, 60, 2.0, 2.2)
    for v in FIVE: add('lfofilter', v, {'cutoff': 64, 'lfofilter': v, 'lforate': 80}, 36, 2.0, 2.2)
    for v in FIVE: add('keyhigh', v, {'cutoff': 48, 'key': v}, 72); add('keylow', v, {'cutoff': 48, 'key': v}, 36)
    for k in ('square', 'saw', 'sub', 'noise'):
        for v in FIVE: add(k, v, {'saw': 0, k: v}, 48)
    for v in FIVE: add('width', v, {'saw': 0, 'square': 127, 'width': v}, 48)
    for v in (1, 32, 64, 100, 127): add('velocity', v, {}, 48, vel=v)
    for v in FIVE: t.append(('glide', v, {'glide': v}, [(36, 100, 0.0, 0.5), (60, 100, 0.55, 3.0)], 3.8))
    return t


def pick(names, want, what):
    hits = [n for n in names if (want or 's-1').lower() in n.lower()]
    if not hits: sys.exit(f'No {what} matching "{want or "S-1"}". Found: {names}. Is the S-1 on and connected by USB?')
    return hits[0]


def main():
    todo = takes()
    minutes = round(sum(x[4] + 0.6 for x in todo) / 60 + 1.5)
    ap = argparse.ArgumentParser(description=__doc__.replace('TIME', str(minutes)), formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true'); ap.add_argument('--test', action='store_true')
    ap.add_argument('--midi'); ap.add_argument('--audio'); ap.add_argument('--inputs', default='1,2')
    ap.add_argument('--channel', type=int, default=1); ap.add_argument('--out', default=OUT)
    ap.add_argument('--plan', action='store_true', help='print the takes and stop')
    args = ap.parse_args()
    if args.plan:
        for x in todo: print(*x)
        print(f'{len(todo)} takes, about {minutes} minutes'); return
    import mido, numpy as np, sounddevice as sd
    if args.list:
        print('MIDI outputs:', mido.get_output_names()); print(sd.query_devices()); return
    port = mido.open_output(pick(mido.get_output_names(), args.midi, 'MIDI output'))
    devs = {d['name']: (i, d) for i, d in enumerate(sd.query_devices()) if d['max_input_channels'] > 0}
    dev, info = devs[pick(list(devs), args.audio, 'audio input')]
    rate, inputs, ch = int(info['default_samplerate']), [int(c) - 1 for c in args.inputs.split(',')], args.channel - 1
    os.makedirs(args.out, exist_ok=True)
    log = []

    def cc(n, v): port.send(mido.Message('control_change', channel=ch, control=n, value=v))

    def record(name, secs, events=()):
        buf = sd.rec(int((secs + 0.2) * rate), samplerate=rate, channels=max(inputs) + 1, device=dev, dtype='float32')
        t0 = time.monotonic()
        for at, msg in sorted(events, key=lambda e: e[0]):
            time.sleep(max(0, at - (time.monotonic() - t0))); port.send(msg)
        sd.wait()
        a = buf[:, inputs].mean(axis=1); peak = float(np.abs(a).max())
        with wave.open(os.path.join(args.out, name), 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes((np.clip(a, -1, 1) * 32767).astype('<i2').tobytes())
        print(f'{name}  peak {peak:.3f}' + ('  SILENT?' if peak < 0.002 else '  TOO LOUD' if peak > 0.99 else ''))
        return peak

    try:
        if args.test: todo = [x for x in todo if x[:2] in (('cutoff', 127), ('res', 64), ('sub', 127))]
        else:
            for name, slot, secs, what in (('substeps.wav', '4-15', 30, 'sub steps'), ('shuffle.wav', '4-14', 10, 'shuffle')):
                input(f'\nSelect pattern {slot} on the S-1 (stopped). Press Enter here, then press PLAY on the S-1 within 3 seconds. ')
                log.append({'file': name, 'sweep': what, 'peak': record(name, secs)})
            input('\nSelect pattern 4-15 again and STOP the S-1. Then press Enter here and leave it alone until the script says it is done. ')
        for i, (sweep, v, over, notes, secs) in enumerate(todo):
            for k, val in {**BASE, **over}.items(): cc(CC[k], val)
            time.sleep(0.15)
            ev = [e for n, vel, at, hold in notes for e in ((0.2 + at, mido.Message('note_on', channel=ch, note=n, velocity=vel)), (0.2 + at + hold, mido.Message('note_off', channel=ch, note=n)))]
            name = f'{sweep}-{v:03d}.wav'
            print(f'{i + 1}/{len(todo)} ', end='')
            log.append({'file': name, 'sweep': sweep, 'value': v, 'settings': {**BASE, **over}, 'notes': notes, 'onset': 0.2, 'peak': record(name, secs, ev)})
    finally:
        cc(120, 0); cc(123, 0)
        json.dump({'rate': rate, 'cc': CC, 'takes': log}, open(os.path.join(args.out, 'takes.json'), 'w'), indent=1)
    print(f'\nDone: {len(log)} takes in {args.out}. Don\'t save the pattern on the S-1; select another one to drop the changes.')


if __name__ == '__main__':
    main()
