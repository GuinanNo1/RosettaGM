"""Build EP_GM: the General MIDI instrument set for the EP converters, from GeneralUser GS.

    python3 ep_gm/tools/make_epgm.py /path/to/GeneralUser-GS.sf2      (from the repo root)

Each GM program (bank 0) becomes one EP multisample WAV: the SoundFont's own samples for that
preset, one region per key range, with the SoundFont's loop points as the EP's sustain loops,
so a held note sustains for as long as it is held. The format is the EP-40's (ep_gm/docs/
ep-file-formats.md, "Multisamples and loops"): one mono 16-bit WAV, its TNGE JSON with
"sample.mode": "multi" and a "regions" list (sample.start/end in frames, lokey/hikey,
sound.rootnote, sound.loopstart/loopend or -1), as in TE's own multisampled sounds.

Per preset:
- Regions that sound at velocity 100. Of regions sharing a key range (stereo pairs, layers),
  the left or mono one with the least attenuation is kept: EP_GM is mono.
- At most MAX_REGIONS regions (the EP-40's factory multisamples have 5 to 8): when a preset has
  more, every n-th is kept and each covers the keys up to the next one.
- Each region is resampled to 44.1 kHz with its tuning (coarse, fine, the sample's pitch
  correction) baked in, so its root note is a whole note. Looped samples keep their attack and
  one pass of the loop (repeated up to MIN_LOOP s when shorter, plus the rest up to the sample's end, at most LOOP_TAIL s); one-shot
  samples are cut at MAX_ONESHOT s with a fade.
- The preset's attenuation per region is applied, then the whole instrument is normalised to
  -1 dBFS peak. Filters, envelopes and modulators are not carried (the EP has none per region).

Outputs: ep_gm/pack/EP_GM/inst/NNN Name.wav and ep_gm/data/epgm-manifest.json.
Needs numpy and scipy; reads the SoundFont with movegm/tools/sf2.py.
"""
import json
import math
import os
import struct
import sys
from fractions import Fraction

import numpy as np
from scipy.signal import resample_poly

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'movegm', 'tools'))
from sf2 import SF2, GEN  # noqa: E402

OUT_SR = 44100
MAX_REGIONS = 8
MAX_ONESHOT = 3.0
LOOP_TAIL = 0.05
MIN_LOOP = 0.1            # shortest loop written (s); shorter ones are repeated
ATTEN_FACTOR = 0.4          # EMU/FluidSynth convention for initialAttenuation (cB x 0.4)
RELEASE = 40                # the EP sound's envelope.release (0-255; TE's multisamples use 0-128)
VERSION = '0.2'


def short_names():
    """The short GM names RhythmInstGM uses ("Grand Piano", "Finger Bass" ...)."""
    with open(os.path.join(ROOT, 'circuitgm', 'rhythmgm', 'rhythminstgm_samples.json')) as f:
        rows = json.load(f)['samples']
    out = {}
    for r in rows:
        name = r['name'][4:]
        out[r['gm_program']] = name.rsplit(' ', 1)[0]
    return out


def addr(r):
    g, s = r['gens'], r['sample']
    o = lambda f, c: g.get(GEN[f], 0) + 32768 * g.get(GEN[c], 0)
    return (s.start + o('startAddrsOffset', 'startAddrsCoarseOffset'), s.end + o('endAddrsOffset', 'endAddrsCoarseOffset'),
            s.sloop + o('startloopAddrsOffset', 'startloopAddrsCoarseOffset'), s.eloop + o('endloopAddrsOffset', 'endloopAddrsCoarseOffset'))


def root_and_cents(r):
    g, s = r['gens'], r['sample']
    root = g.get(GEN['overridingRootKey'], -1)
    if root < 0:
        root = s.pitch if s.pitch <= 127 else 60
    cents = g.get(GEN['coarseTune'], 0) * 100 + g.get(GEN['fineTune'], 0) + s.corr
    return root, cents


def pick(regions):
    """One region per key range, sounding at velocity 100; at most MAX_REGIONS, covering 0-127."""
    rs = [r for r in regions if r['vel'][0] <= 100 <= r['vel'][1] and not r['sample'].is_rom]
    best = {}
    for r in rs:
        k = r['key']
        right_only = r['sample'].is_right and any(x['key'] == k and x['sample'].is_left for x in rs)
        if right_only:
            continue
        att = r['gens'].get(GEN['initialAttenuation'], 0)
        if k not in best or att < best[k]['gens'].get(GEN['initialAttenuation'], 0):
            best[k] = r
    keys = sorted(best, key=lambda k: (k[0], k[1]))
    # Overlapping ranges (layers split differently): keep the ranges in order of their low key,
    # each running up to the next one's low key.
    chosen = [best[k] for k in keys]
    if len(chosen) > MAX_REGIONS:
        step = len(chosen) / MAX_REGIONS
        chosen = [chosen[int(i * step + step / 2)] for i in range(MAX_REGIONS)]
    out = []
    for i, r in enumerate(chosen):
        lo = 0 if i == 0 else r['key'][0]
        hi = 127 if i == len(chosen) - 1 else max(lo, chosen[i + 1]['key'][0] - 1)
        out.append((r, lo, hi))
    # Drop regions that a later one's range swallowed.
    return [x for x in out if x[1] <= x[2]]


def region_audio(r):
    """(mono float64 at OUT_SR, root, loop (start, end) in output frames or None, peak gain)."""
    s = r['sample']
    start, end, sl, el = addr(r)
    mode = r['gens'].get(GEN['sampleModes'], 0) & 3
    looped = mode in (1, 3) and start <= sl < el <= end and el - sl >= 8
    root, cents = root_and_cents(r)
    # Bake the fine tuning into the rate; whole semitones move the root.
    semis = round(cents / 100)
    root = max(0, min(127, root - semis))
    rest = cents - semis * 100
    step = (s.rate / OUT_SR) * 2.0 ** (rest / 1200.0)      # source frames per output frame
    reps = 1
    if looped:
        # Short loops (single cycles) are unrolled to at least MIN_LOOP s, so that rounding the
        # loop to whole output frames detunes it by a fraction of a cent, not by semitones.
        reps = max(1, math.ceil(MIN_LOOP * s.rate / (el - sl)))
        stop = min(end, el + int(LOOP_TAIL * s.rate))
        cyc = s.data(sl, el)
        src = np.concatenate([s.data(start, sl)] + [cyc] * reps + [s.data(el, stop)]) if reps > 1 else s.data(start, stop)
    else:
        src = s.data(start, min(end, start + int(MAX_ONESHOT * OUT_SR * step)))
    frac = Fraction(1 / step).limit_denominator(4000)
    y = resample_poly(src.astype(np.float64), frac.numerator, frac.denominator, window=('kaiser', 8.0))
    loop = None
    if looped:
        ls = int(round((sl - start) / step))
        le = int(round((sl - start + reps * (el - sl)) / step))
        loop = (max(0, ls), min(len(y), le))
    elif len(src) < s.end - start:                          # cut short: fade out
        n = min(len(y), int(0.08 * OUT_SR))
        y[-n:] *= np.linspace(1, 0, n)
    att = r['gens'].get(GEN['initialAttenuation'], 0)
    y *= 10 ** (-att * ATTEN_FACTOR / 200.0)
    return y, root, loop


def tnge_wav(path, pcm, regions):
    meta = {
        'sound.playmode': 'key', 'sound.rootnote': 60, 'sound.pitch': 0, 'sound.pan': 0, 'sound.amplitude': 100,
        'envelope.attack': 0, 'envelope.release': RELEASE, 'time.mode': 'off', 'sample.mode': 'multi', 'regions': regions,
    }
    jb = json.dumps(meta, separators=(',', ':')).encode()
    jb += b'\0' * (4 - len(jb) % 4)
    info = b'INFO' + b'TNGE' + struct.pack('<I', len(jb)) + jb
    data = pcm.astype('<i2').tobytes()
    fmt = struct.pack('<HHIIHH', 1, 1, OUT_SR, OUT_SR * 2, 2, 16)
    smpl = struct.pack('<9I', 0, 0, 0, 60, 0, 0, 0, 0, 0)
    body = (b'WAVE' + b'fmt ' + struct.pack('<I', 16) + fmt + b'smpl' + struct.pack('<I', 36) + smpl
            + b'LIST' + struct.pack('<I', len(info)) + info + b'data' + struct.pack('<I', len(data)) + data)
    with open(path, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', len(body)) + body)


def main(sf_path):
    sf = SF2(sf_path)
    names = short_names()
    out_dir = os.path.join(ROOT, 'ep_gm', 'pack', 'EP_GM', 'inst')
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        if f.lower().endswith('.wav'):
            os.remove(os.path.join(out_dir, f))
    instruments, total = [], 0
    for prog in range(128):
        picked = pick(sf.regions(0, prog))
        if not picked:
            raise SystemExit(f'program {prog + 1}: no regions')
        parts = [(region_audio(r), lo, hi) for r, lo, hi in picked]
        peak = max(np.max(np.abs(a[0])) for a, _, _ in parts) or 1.0
        gain = 10 ** (-1 / 20) / peak
        chunks, regions, pos = [], [], 0
        for (y, root, loop), lo, hi in parts:
            chunks.append(np.clip(np.round(y * gain * 32767), -32768, 32767))
            regions.append({
                'sample.start': pos, 'sample.end': pos + len(y), 'sample.lokey': lo, 'sample.hikey': hi,
                'sound.rootnote': root,
                'sound.loopstart': pos + loop[0] if loop else -1, 'sound.loopend': pos + loop[1] if loop else -1,
            })
            pos += len(y)
        pcm = np.concatenate(chunks)
        name = names[prog + 1]
        fname = f'{prog + 1:03d} {name}.wav'
        tnge_wav(os.path.join(out_dir, fname), pcm, regions)
        total += len(pcm) * 2
        instruments.append({
            'program': prog + 1, 'name': name, 'root': 60, 'multi': True, 'file': f'inst/{fname}',
            'regions': len(regions), 'looped': sum(1 for r in regions if r['sound.loopstart'] >= 0),
            'seconds': round(len(pcm) / OUT_SR, 2), 'source': sf.presets[(0, prog)]['name'],
        })
        print(f'{prog + 1:3d} {name:<16} {len(regions)} regions, {instruments[-1]["looped"]} looped, {instruments[-1]["seconds"]:5.2f} s')
    manifest = {
        'pack': 'EP_GM', 'version': VERSION, 'source': 'GeneralUser GS by S. Christian Collins',
        'note': 'One EP multisample per GM program (key ranges and sustain loops in each WAV\'s TNGE '
                'JSON). Pads play them in key mode at the real note; no repitching needed.',
        'instruments': instruments,
    }
    with open(os.path.join(ROOT, 'ep_gm', 'data', 'epgm-manifest.json'), 'w') as f:
        f.write(json.dumps(manifest, indent=1) + '\n')
    print(f'{len(instruments)} instruments, {total / 1e6:.1f} MB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'GeneralUser-GS.sf2')
