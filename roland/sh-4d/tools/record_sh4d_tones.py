#!/usr/bin/env python3
"""Record short audio previews of every preset tone and rhythm kit on a Roland SH-4d.

Runs on a Mac with the SH-4d connected over USB (it is a class-compliant MIDI and
audio interface). For each preset in ../data/sh4d-tones.json it sends Bank Select +
Program Change to Part 1, plays a short note (a triad for pads, poly keys and brass),
records the SH-4d's USB audio, trims and levels it, and saves a small .m4a (AAC).
Kits are recorded on Part R as a one-bar groove and, optionally, one hit per
instrument (notes 36-61).

It can be stopped and restarted at any time: files that already exist are skipped.
At the end (or on Ctrl-C) it sends All Notes Off and puts Part 1 back on the quiet
tone "Brilliant", so no hissing tone (e.g. NothinButTheRain) is left on.

Needs: python3, then  pip install mido python-rtmidi sounddevice numpy
Encodes with macOS's built-in afconvert (or ffmpeg if present; otherwise keeps WAV).

  python3 record_sh4d_tones.py --list            # show MIDI and audio devices
  python3 record_sh4d_tones.py --audio Flow --inputs 5,6 --test   # via a Flow 8, channels 5+6
  python3 record_sh4d_tones.py --test            # record 3 tones + 1 kit, to check levels
  python3 record_sh4d_tones.py                   # everything (about 1 h 45 min)
  python3 record_sh4d_tones.py --only tones      # tones | kits | hits
  python3 record_sh4d_tones.py --group JUNO-106  # one OSC model group
  python3 record_sh4d_tones.py --flagged         # redo takes flagged noisy or clipped
  python3 record_sh4d_tones.py --user            # SH4dGM user tones 001-128, one note each (~6 min)

Output (default ~/Documents/Claude/Roland/SH-4D/previews/):
  tones/t-<LSB>-<PC>.m4a   kits/kit-<PC>.m4a   kits/<PC>/<note>.m4a
  index.json (for the site: copy it with tones/ and kits/ to roland/sh-4d/audio/tones/),
  previews.json (name, group, file, seconds, stereo, noisy, silent) and wav/ masters.
"""
import argparse, json, math, os, shutil, subprocess, sys, time, wave

HERE = os.path.dirname(os.path.abspath(__file__))
TONES_JSON = os.path.join(HERE, '..', 'data', 'sh4d-tones.json')
if not os.path.exists(TONES_JSON):                     # a copy with the list beside it
    TONES_JSON = os.path.join(HERE, 'sh4d-tones.json')
DEFAULT_OUT = os.path.expanduser('~/Documents/Claude/Roland/SH-4D/previews')

TONE_MSB, KIT_MSB, KIT_LSB = 88, 86, 64
QUIET_TONE = (64, 0)                 # "Brilliant": left on Part 1 at the end
CHORD_CATS = {35, 36, 38}            # Synth Brass, Pad/Str, PolyKey: play a triad
BASS_CATS = {21}                     # Synth Bass: play C2
VEL = 100
PRE, HOLD, TAIL = 0.25, 1.6, 2.2     # seconds: pre-roll (noise check), note, release
SETTLE = 0.35                        # after a program change
TARGET_RMS_DB, PEAK_DB = -20.0, -1.0
GROOVE = [  # (8th-note step, notes) at 110 BPM: one bar
    (0, [36, 42]), (1, [42]), (2, [38, 42]), (3, [42]),
    (4, [36, 42]), (5, [36, 42]), (6, [38, 39, 42]), (7, [46])]
GROOVE_BPM = 110
HIT_NOTES = range(35, 63)          # kits use 36-60 plus a few outside; silent ones are left out


def db(x):
    return 20 * math.log10(max(x, 1e-9))


class Rig:
    """MIDI out + audio in. With fake=True, a synthetic stand-in for testing."""

    def __init__(self, args):
        self.fake = args.fake
        self.part_ch = args.part_ch - 1
        self.kit_ch = args.kit_ch - 1
        if self.fake:
            import numpy as np
            self.np, self.rate, self.chans = np, 48000, 2
            self.notes = []
            return
        import mido, numpy as np, sounddevice as sd
        self.np, self.sd, self.mido = np, sd, mido
        name = pick([n for n in mido.get_output_names()], args.midi, 'MIDI output')
        self.out = mido.open_output(name)
        devs = [(i, d) for i, d in enumerate(sd.query_devices()) if d['max_input_channels'] > 0]
        aname = pick([d['name'] for _, d in devs], args.audio, 'audio input')
        self.dev, info = next((i, d) for i, d in devs if d['name'] == aname)
        self.rate = int(args.rate or info['default_samplerate'])
        self.inputs = [int(c) - 1 for c in (args.inputs or '1,2').split(',')]
        if max(self.inputs) >= info['max_input_channels']:
            sys.exit(f'{aname} has {info["max_input_channels"]} inputs; --inputs {args.inputs} is out of range.')
        self.chans = max(self.inputs) + 1
        print(f'MIDI: {name}\nAudio: {aname} inputs {",".join(str(c + 1) for c in self.inputs)} ({self.rate} Hz)')

    def send(self, kind, ch, **kw):
        if self.fake:
            if kind == 'note_on':
                self.notes.append(kw['note'])
            return
        self.out.send(self.mido.Message(kind, channel=ch, **kw))

    def program(self, ch, msb, lsb, pc):
        self.send('control_change', ch, control=0, value=msb)
        self.send('control_change', ch, control=32, value=lsb)
        self.send('program_change', ch, program=pc)

    def silence(self):
        for ch in (self.part_ch, self.kit_ch):
            self.send('control_change', ch, control=123, value=0)   # all notes off
            self.send('control_change', ch, control=120, value=0)   # all sound off

    def record(self, seconds, events):
        """events: list of (time, kind, ch, kwargs) sent while recording."""
        frames = int(seconds * self.rate)
        if self.fake:
            self.notes = []
            for _, kind, ch, kw in events:
                self.send(kind, ch, **kw)
            np = self.np
            t = np.arange(frames) / self.rate
            on = (t > PRE) & (t < PRE + HOLD)
            sig = sum(np.sin(2 * np.pi * 440 * 2 ** ((n - 69) / 12) * t) for n in self.notes or [60])
            sig = 0.2 * sig * np.where(on, 1, np.exp(-np.clip(t - PRE - HOLD, 0, None) * 6) * (t > PRE))
            return np.stack([sig, sig * 0.9], axis=1).astype('float32')
        buf = self.sd.rec(frames, samplerate=self.rate, channels=self.chans,
                          device=self.dev, dtype='float32')
        t0 = time.monotonic()
        for at, kind, ch, kw in sorted(events, key=lambda e: e[0]):
            time.sleep(max(0, at - (time.monotonic() - t0)))
            self.send(kind, ch, **kw)
        self.sd.wait()
        return buf[:, self.inputs]


def pick(names, want, what):
    if not names:
        sys.exit(f'No {what} found. Is the SH-4d connected and switched on?')
    if want:
        hits = [n for n in names if want.lower() in n.lower()]
    else:
        hits = [n for n in names if 'sh-4d' in n.lower() or 'sh4d' in n.lower()]
    if not hits:
        sys.exit(f'No {what} matching "{want or "SH-4d"}". Found: {names}. Use --list.')
    return hits[0]


def process(np, buf, rate, hold):
    """Trim, level, fade. Returns (audio, info)."""
    pre = int(PRE * rate)
    mono = buf.mean(axis=1)
    floor = float(np.sqrt(np.mean(mono[: pre - int(0.03 * rate)] ** 2)) + 1e-12)
    peak = float(np.abs(buf).max())
    info = {'noisy': db(floor) > -50, 'silent': db(peak) < -55, 'clipped': db(peak) > -0.1}
    win = int(0.02 * rate)
    env = np.sqrt(np.convolve(mono ** 2, np.ones(win) / win, mode='same'))
    gate = max(10 ** (-60 / 20), floor * 2.0, peak * 10 ** (-50 / 20))
    loud = np.nonzero(env[pre:] > gate)[0]
    start = max(0, pre - int(0.005 * rate))
    end = pre + (int(loud[-1]) if len(loud) else int(hold * rate)) + int(0.05 * rate)
    end = min(len(buf), max(end, pre + int(min(hold, 0.3) * rate)))
    a = buf[start:end].astype('float64')
    if not info['silent']:
        body = a[: int((hold + 0.2) * rate)]
        rms = float(np.sqrt(np.mean(body ** 2))) + 1e-12
        gain = min(10 ** ((TARGET_RMS_DB - db(rms)) / 20), 10 ** (PEAK_DB / 20) / (np.abs(a).max() + 1e-12))
        a *= gain
    fade = min(len(a), int(0.06 * rate))
    a[len(a) - fade:] *= np.linspace(1, 0, fade)[:, None]
    a[: int(0.003 * rate)] *= np.linspace(0, 1, int(0.003 * rate))[:, None]
    if a.shape[1] == 2:
        l, r = a[:, 0], a[:, 1]
        diff = np.sqrt(np.mean((l - r) ** 2)) / (np.sqrt(np.mean(l ** 2 + r ** 2) / 2) + 1e-12)
        info['stereo'] = bool(diff > 0.1)
        if not info['stereo']:
            a = a.mean(axis=1, keepdims=True)
    else:
        info['stereo'] = False
    info['seconds'] = round(len(a) / rate, 2)
    return a, info


def save(np, a, rate, wav_path, out_path):
    os.makedirs(os.path.dirname(wav_path), exist_ok=True)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2')
    with wave.open(wav_path, 'wb') as w:
        w.setnchannels(a.shape[1]); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    kbps = 80000 if a.shape[1] == 2 else 56000
    if shutil.which('afconvert'):
        cmd = ['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(kbps), wav_path, out_path]
    elif shutil.which('ffmpeg'):
        cmd = ['ffmpeg', '-loglevel', 'error', '-y', '-i', wav_path, '-c:a', 'aac', '-b:a', str(kbps), out_path]
    else:
        shutil.copy(wav_path, out_path[:-4] + '.wav')
        return os.path.basename(out_path[:-4] + '.wav')
    subprocess.run(cmd, check=True)
    return os.path.basename(out_path)


def write_index(manifest, out):
    """index.json for the site (SH4dDECK, MIDI2SH4d): keys MSB.LSB.PC (0-based PC), paths
    relative to index.json. Copy index.json, tones/ and kits/ to roland/sh-4d/audio/tones/."""
    idx = {'base': '', 'tones': {}, 'hits': {}}
    for m in manifest.values():
        if m.get('silent'):
            continue
        sub = os.path.dirname({'tone': 'tones/x', 'kit': 'kits/x', 'hit': f'kits/{m["pc"]:02d}/x'}[m['kind']])
        f = f'{sub}/{m["file"]}'
        if m['kind'] == 'tone':
            idx['tones'][f'{m.get("msb", TONE_MSB)}.{m["lsb"]}.{m["pc"]}'] = f
        elif m['kind'] == 'kit':
            idx['tones'][f'{KIT_MSB}.{KIT_LSB}.{m["pc"]}'] = f
        else:
            idx['hits'][f'{KIT_MSB}.{KIT_LSB}.{m["pc"]}.{m["note"]}'] = f
    json.dump(idx, open(os.path.join(out, 'index.json'), 'w'), indent=0, sort_keys=True)


def jobs(data, args):
    """Yield (key, kind, label, rel_path, meta)."""
    if args.user:   # SH4dGM user tones 001-128 (MSB 87, LSB 0): one plain note each (C2 for basses 33-40)
        for pc in range(128):
            yield (f'u-0-{pc:03d}', 'tone', f'User tone {pc + 1:03d}', f'tones/u-0-{pc:03d}',
                   dict(name=f'{pc + 1:03d}', cat='bass' if 32 <= pc <= 39 else 'user', msb=87, lsb=0, pc=pc, single=True))
        return
    if args.only in (None, 'tones'):
        for g in data['groups']:
            if args.group and g['name'].lower() != args.group.lower():
                continue
            for name, cat, lsb, pc in g['tones']:
                yield (f't-{lsb}-{pc:03d}', 'tone', f'{g["name"]} / {name}',
                       f'tones/t-{lsb}-{pc:03d}', dict(group=g['name'], name=name, cat=cat, lsb=lsb, pc=pc))
    if args.only in (None, 'kits') and not args.group:
        for pc, name in enumerate(data['kits']):
            yield (f'kit-{pc:02d}', 'kit', f'Kit {pc + 1} {name}', f'kits/kit-{pc:02d}', dict(name=name, pc=pc))
    if args.only in (None, 'hits') and not args.group and not args.no_hits:
        for pc, name in enumerate(data['kits']):
            for n in HIT_NOTES:
                yield (f'kit-{pc:02d}-{n}', 'hit', f'Kit {pc + 1} {name} note {n}',
                       f'kits/{pc:02d}/{n}', dict(name=name, pc=pc, note=n))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--list', action='store_true', help='list MIDI outputs and audio inputs, then stop')
    ap.add_argument('--test', action='store_true', help='record 3 tones and 1 kit only')
    ap.add_argument('--only', choices=['tones', 'kits', 'hits'])
    ap.add_argument('--group', help='only this OSC model group, e.g. JUNO-106')
    ap.add_argument('--no-hits', action='store_true', help='skip the per-instrument kit hits')
    ap.add_argument('--redo', action='store_true', help='record again even if the file exists')
    ap.add_argument('--flagged', action='store_true', help='record again only takes flagged noisy or clipped')
    ap.add_argument('--user', action='store_true', help='SH4dGM: record user tones 001-128 (default out: previews-sh4dgm/)')
    ap.add_argument('--out')
    ap.add_argument('--midi', help='MIDI output name (part of it)')
    ap.add_argument('--audio', help='audio input name (part of it), e.g. Flow; default: the SH-4d\'s USB audio')
    ap.add_argument('--inputs', help='input channels to record, 1-based: "5,6" (stereo) or "5" (mono); default 1,2')
    ap.add_argument('--rate', type=int, help='sample rate (default: the device default)')
    ap.add_argument('--part-ch', type=int, default=1, help='SH-4d Part 1 MIDI channel (default 1)')
    ap.add_argument('--kit-ch', type=int, default=10, help='SH-4d Part R MIDI channel (default 10)')
    ap.add_argument('--fake', action='store_true', help=argparse.SUPPRESS)
    args = ap.parse_args()

    if args.list:
        import mido, sounddevice as sd
        print('MIDI outputs:', *mido.get_output_names(), sep='\n  ')
        print('Audio inputs:', *[f'{d["name"]} ({d["max_input_channels"]} ch, {int(d["default_samplerate"])} Hz)'
                                 for d in sd.query_devices() if d['max_input_channels'] > 0], sep='\n  ')
        return

    args.out = args.out or (DEFAULT_OUT + '-sh4dgm' if args.user else DEFAULT_OUT)
    data = json.load(open(TONES_JSON))
    todo = list(jobs(data, args))
    if args.test:
        todo = [j for j in todo if j[1] == 'tone'][:3] + [j for j in todo if j[1] == 'kit'][:1]
    os.makedirs(args.out, exist_ok=True)
    man_path = os.path.join(args.out, 'previews.json')
    manifest = json.load(open(man_path)) if os.path.exists(man_path) else {}
    flagged = lambda k: k in manifest and (manifest[k].get('noisy') or manifest[k].get('clipped'))
    left = [j for j in todo if args.redo or (args.flagged and flagged(j[0])) or j[0] not in manifest
            or not os.path.exists(os.path.join(args.out, os.path.dirname(j[3]), manifest[j[0]]['file']))]
    est = sum({'tone': PRE + HOLD + TAIL + SETTLE + 0.2, 'kit': 4.4, 'hit': 1.5}[j[1]] for j in left)
    print(f'{len(left)} of {len(todo)} to record, about {est / 60:.0f} min. Output: {args.out}')
    if not left:
        return

    rig = Rig(args)
    np, rate = rig.np, rig.rate
    silent_run = 0
    last_kit = None
    try:
        rig.silence()
        for i, (key, kind, label, rel, meta) in enumerate(left, 1):
            if kind == 'tone':
                rig.silence()
                rig.program(rig.part_ch, meta.get('msb', TONE_MSB), meta['lsb'], meta['pc'])
                time.sleep(SETTLE)
                notes = ([36] if meta['cat'] == 'bass' else [60]) if meta.get('single') else \
                    [36] if meta['cat'] in BASS_CATS else [60, 64, 67] if meta['cat'] in CHORD_CATS else [60]
                ev = [(PRE, 'note_on', rig.part_ch, dict(note=n, velocity=VEL)) for n in notes]
                ev += [(PRE + HOLD, 'note_off', rig.part_ch, dict(note=n, velocity=0)) for n in notes]
                buf = rig.record(PRE + HOLD + TAIL, ev)
                hold = HOLD
            else:
                if last_kit != meta['pc']:
                    rig.silence()
                    rig.program(rig.kit_ch, KIT_MSB, KIT_LSB, meta['pc'])
                    time.sleep(SETTLE)
                    last_kit = meta['pc']
                if kind == 'kit':
                    step = 60 / GROOVE_BPM / 2
                    ev = []
                    for s, ns in GROOVE:
                        ev += [(PRE + s * step, 'note_on', rig.kit_ch, dict(note=n, velocity=VEL)) for n in ns]
                        ev += [(PRE + s * step + 0.1, 'note_off', rig.kit_ch, dict(note=n, velocity=0)) for n in ns]
                    hold = 8 * step
                    buf = rig.record(PRE + hold + 1.5, ev)
                else:
                    n = meta['note']
                    rig.silence()                  # cut the last hit's tail (cymbals ring on)
                    time.sleep(0.15)
                    ev = [(PRE, 'note_on', rig.kit_ch, dict(note=n, velocity=VEL)),
                          (PRE + 0.1, 'note_off', rig.kit_ch, dict(note=n, velocity=0))]
                    hold = 0.1
                    buf = rig.record(PRE + 1.0, ev)
            a, info = process(np, buf, rate, hold)
            fname = save(np, a, rate, os.path.join(args.out, 'wav', rel + '.wav'), os.path.join(args.out, rel + '.m4a'))
            manifest[key] = dict(meta, kind=kind, file=fname, **info)
            flags = ' '.join(f for f in ('stereo', 'noisy', 'silent', 'clipped') if info.get(f))
            print(f'[{i}/{len(left)}] {label}: {info["seconds"]} s {flags}')
            silent_run = silent_run + 1 if info['silent'] and kind != 'hit' else 0
            if silent_run >= 3:
                sys.exit('Three silent recordings in a row: check the MIDI channels (Part 1 = 1, Part R = 10), '
                         'Rx PC / Rx Bank ON, and --audio / --inputs (try --list). Nothing is lost; run again.')
            if i % 10 == 0:
                json.dump(manifest, open(man_path, 'w'), indent=0)
    except KeyboardInterrupt:
        print('\nStopped. Run the same command again to carry on.')
    finally:
        json.dump(manifest, open(man_path, 'w'), indent=0)
        write_index(manifest, args.out)
        rig.silence()
        rig.program(rig.part_ch, TONE_MSB, *QUIET_TONE)
        lab = lambda m: m['name'] + (f' note {m["note"]}' if m['kind'] == 'hit' else '')
        noisy = [lab(m) for m in manifest.values() if m.get('noisy')]
        silent = [lab(m) for m in manifest.values() if m.get('silent')]
        if noisy:
            print('Noisy before the note (hiss or drone):', ', '.join(sorted(set(noisy))))
        clipped = [lab(m) for m in manifest.values() if m.get('clipped')]
        if clipped:
            print('Clipped (lower the input gain, then --redo these):', ', '.join(sorted(set(clipped))))
        if silent:
            print(f'Silent: {len(silent)} (normal for kit notes with no instrument; left out of index.json)')
        print('Part 1 is back on "Brilliant". Don\'t save the pattern.')


if __name__ == '__main__':
    main()
