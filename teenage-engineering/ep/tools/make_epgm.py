"""Build EP_GM: the General MIDI instrument set for the EP converters, from GeneralUser GS.

0.4 (5 Dec 2026): every key range is now rendered by FluidSynth (fsrender.py) at its root note,
velocity 100, so layers, envelopes, filters and modulators sound as in GeneralUser GS (Ian's
EP-40 test of 0.3 found wrong layers, clicks and decays). Sustaining instruments get a loop found
in the settled part of the render (whole periods, crossfaded), then a faded copy of the loop for
the EP's release; decaying ones play as rendered up to DECAY_CAP s. The key ranges still come from
the SoundFont's own zones (pick). `python3 teenage-engineering/ep/tools/epgm_ab.py GeneralUser-GS.sf2` compares
every range with FluidSynth. Needs the fluidsynth command and mido as well. The notes below on
raw samples describe region_audio, which 0.4 no longer uses.

    python3 teenage-engineering/ep/tools/make_epgm.py /path/to/GeneralUser-GS.sf2      (from the repo root)

Each GM program (bank 0) becomes one EP multisample WAV: the SoundFont's own samples for that
preset, one region per key range, with the SoundFont's loop points as the EP's sustain loops,
so a held note sustains for as long as it is held. The format is the EP-40's (teenage-engineering/ep/docs/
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
- Volume envelopes (0.3, after Ian's EP-40 test of the full backup, 5 Dec 2026: pianos sustained
  forever). The EP stores only attack and release per sound, so the SoundFont's decay is baked
  into the samples: a region whose envelope decays to silence (sustain 40 dB or more: pianos,
  guitars, mallets, plucks) is written out to DECAY_CAP s with the decay applied, then faded, and
  plays without a loop; one that decays to a sustain level within DECAY_TO_SUS s gets the decay
  written out and loops at that level. Such instruments keep at most BAKED_REGIONS key ranges to
  stay within the EP-40's memory. Attack, hold, keynumToVolEnvDecay (at the region's root) count.
- Zones with a degenerate loop (ending in the first 5% of a sample longer than 0.1 s: GeneralUser's
  layered Clavinet) are skipped when another zone covers the key; leading silence (below -50 dB
  of the region's peak) is trimmed; key ranges never overlap.
- The preset's attenuation per region is applied, then the whole instrument is normalised to
  -1 dBFS peak. Filters and modulators are not carried (the EP has none per region).

Outputs: teenage-engineering/ep/pack/EP_GM/inst/NNN Name.wav and teenage-engineering/ep/data/epgm-manifest.json.
Needs numpy and scipy; reads the SoundFont with ableton/move/tools/sf2.py.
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
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))  # repo root
sys.path.insert(0, os.path.join(ROOT, 'ableton', 'move', 'tools'))
from sf2 import SF2, GEN  # noqa: E402

OUT_SR = 44100
MAX_REGIONS = 8
MAX_ONESHOT = 3.0
LOOP_TAIL = 0.05
MIN_LOOP = 0.1            # shortest loop written (s); shorter ones are repeated
ATTEN_FACTOR = 0.4          # EMU/FluidSynth convention for initialAttenuation (cB x 0.4)
RELEASE = 15                # the EP sound's envelope.release (0-255): 15 as TE's looped multisamples (hammond, melodica, opti organ); 40 until 0.3
DECAY_CAP = 2.5             # longest baked decay (s), then DECAY_FADE
DECAY_FADE = 0.3
DECAY_TO_SUS = 1.5          # a decay to a sustain level is baked when it takes at most this long
SILENT_SUS = 400            # sustainVolEnv (cB) from which the envelope counts as decaying to silence
BAKED_REGIONS = 5
RELEASE_TAIL = 0.2          # after a loop: the loop played on, fading out, for the EP's release (s)
GUARD = 0.02                # silence after every region, so playback never runs into the next one
VERSION = '0.5'


def short_names():
    """The short GM names RhythmInstGM uses ("Grand Piano", "Finger Bass" ...)."""
    with open(os.path.join(ROOT, 'novation', 'circuit', 'rhythmgm', 'rhythminstgm_samples.json')) as f:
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


def degenerate(r):
    """A loop that ends in the first 5% of a long sample: a broken layer, not a sustain loop."""
    if r['gens'].get(GEN['sampleModes'], 0) & 3 not in (1, 3):
        return False
    start, end, sl, el = addr(r)
    return end - start > 0.1 * r['sample'].rate and el - start < 0.05 * (end - start)


def tc(v):
    return 2.0 ** (v / 1200.0)


def envelope(r):
    """(attack s, hold s, decay s per 100 dB at the root, sustain cB) of a region's volume envelope."""
    g = r['gens']
    root, _ = root_and_cents(r)
    dec = tc(g.get(GEN['decayVolEnv'], -12000) + g.get(GEN['keynumToVolEnvDecay'], 0) * (60 - root))
    hold = tc(g.get(GEN['holdVolEnv'], -12000) + g.get(GEN['keynumToVolEnvHold'], 0) * (60 - root))
    return tc(g.get(GEN['attackVolEnv'], -12000)), hold, dec, max(0, g.get(GEN['sustainVolEnv'], 0))


def decays(r):
    """'silent' (decays away), 'sustain' (decays quickly to a level) or None."""
    if r['gens'].get(GEN['sampleModes'], 0) & 3 not in (1, 3):
        return None
    att, hold, dec, sus = envelope(r)
    if sus >= SILENT_SUS:
        return 'silent'
    # A noticeable drop (6 dB or more) over a short loop (a long loop would have to be written out
    # several times to reach the level).
    start, end, sl, el = addr(r)
    if sus >= 60 and dec * sus / 1000 <= DECAY_TO_SUS and (el - sl) <= 0.25 * r['sample'].rate:
        return 'sustain'
    return None


def pick(regions, max_regions=MAX_REGIONS):
    """One region per key range, sounding at velocity 100; at most max_regions, covering 0-127."""
    rs = [r for r in regions if r['vel'][0] <= 100 <= r['vel'][1] and not r['sample'].is_rom]
    good = [r for r in rs if not degenerate(r)]
    # A degenerate zone is dropped when the good zones cover its keys.
    covered = set(k for r in good for k in range(r['key'][0], r['key'][1] + 1))
    rs = good + [r for r in rs if degenerate(r) and not set(range(r['key'][0], r['key'][1] + 1)) <= covered]
    best = {}
    for r in rs:
        k = r['key']
        right_only = r['sample'].is_right and any(x['key'] == k and x['sample'].is_left for x in rs)
        if right_only:
            continue
        att = r['gens'].get(GEN['initialAttenuation'], 0)
        if k not in best or att < best[k]['gens'].get(GEN['initialAttenuation'], 0):
            best[k] = r
    # Overlapping ranges (layers split differently): keep the ranges in order of their low key,
    # each running up to the next one's low key; of ranges with the same low key, the widest.
    by_lo = {}
    for k in best:
        if k[0] not in by_lo or k[1] > by_lo[k[0]][1]:
            by_lo[k[0]] = k
    chosen = [best[by_lo[lo]] for lo in sorted(by_lo)]
    if len(chosen) > max_regions:
        step = len(chosen) / max_regions
        chosen = [chosen[int(i * step + step / 2)] for i in range(max_regions)]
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
    # Leading silence (below -50 dB of the region's peak) is trimmed.
    whole = s.data(start, end).astype(np.float64)
    pk = np.max(np.abs(whole)) if len(whole) else 0
    if pk > 0:
        lead = int(np.argmax(np.abs(whole) > pk * 10 ** (-50 / 20)))
        lead = max(0, lead - int(0.001 * s.rate))
        if looped:
            lead = min(lead, sl - start)
        start += lead
    kind = decays(r) if looped else None
    reps = 1
    if kind:
        # Decay baked in: the loop is played out for as long as the envelope needs.
        att, hold, dec, sus = envelope(r)
        if kind == 'silent':
            need = min(DECAY_CAP, att + hold + dec * 0.6) + DECAY_FADE           # to -60 dB at most
        else:
            need = att + hold + dec * sus / 1000 + MIN_LOOP
        cyc = s.data(sl, el)
        n = max(1, math.ceil((need * OUT_SR * step - (sl - start)) / (el - sl)) + 1)
        src = np.concatenate([s.data(start, sl)] + [cyc] * n)
    elif looped:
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
    if kind:
        att, hold, dec, sus = envelope(r)
        t = np.arange(len(y)) / OUT_SR
        db = np.where(t < att + hold, 0.0, -100.0 * (t - att - hold) / max(dec, 1e-3))
        db = np.maximum(db, -sus / 10.0) if kind == 'sustain' else db
        env = 10 ** (db / 20) * np.minimum(1.0, t / att if att > 0.002 else 1.0)
        if kind == 'silent':
            n_out = min(len(y), int((min(DECAY_CAP, att + hold + dec * 0.6) + DECAY_FADE) * OUT_SR))
            y, env = y[:n_out], env[:n_out]
            f = min(len(y), int(DECAY_FADE * OUT_SR))
            env[-f:] *= np.linspace(1, 0, f)
            y = y * env
        else:
            # Loop the last whole cycles at the sustain level.
            cyc_out = (el - sl) / step
            t_sus = att + hold + dec * sus / 1000
            k = math.ceil((t_sus * OUT_SR - (sl - start) / step) / cyc_out)
            ls = int(round(((sl - start) + k * (el - sl)) / step))
            reps2 = max(1, math.ceil(MIN_LOOP * OUT_SR / cyc_out))
            le = int(round(((sl - start) + (k + reps2) * (el - sl)) / step))
            le = min(le, len(y))
            y = (y * env)[:le]
            loop = (ls, le)
    elif looped:
        ls = int(round((sl - start) / step))
        le = int(round((sl - start + reps * (el - sl)) / step))
        loop = (max(0, ls), min(len(y), le))
    elif len(src) < s.end - start:                          # cut short: fade out
        n = min(len(y), int(0.08 * OUT_SR))
        y[-n:] *= np.linspace(1, 0, n)
    if loop:
        # On release the EP plays on past the loop end (Ian, 5 Dec 2026: 017 Drawbar Organ let a
        # snippet of the next key range through). So each looped region ends with its loop played
        # on and faded out, then silence, instead of the sample's own unfaded tail.
        ls, le = loop
        n = int(RELEASE_TAIL * OUT_SR)
        cyc = y[ls:le]
        tail = np.tile(cyc, n // len(cyc) + 1)[:n] * np.linspace(1, 0, n)
        y = np.concatenate([y[:le], tail])
    y = np.concatenate([y, np.zeros(int(GUARD * OUT_SR))])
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


SUSTAIN_REGIONS = 6         # key ranges for sustaining instruments when rendered (memory)
LOOP_MIN, LOOP_MAX = 0.5, 1.0   # rendered sustain loops (s): whole periods of the note...
LOOP_SRC_MAX = 1.6          # ...or whole multiples of the source sample's own loop, up to this
XFADE = 0.1                 # loop crossfade (s)
RENDER_VEL = 127            # GeneralUser opens its filters with velocity; the EP scales level only


def sustains(sf, prog, root):
    """True when a zone sounding at this key (velocity 100) loops without decaying away."""
    for r in sf.regions(0, prog):
        if r['key'][0] <= root <= r['key'][1] and r['vel'][0] <= 100 <= r['vel'][1]:
            g = r['gens']
            if g.get(GEN['sampleModes'], 0) & 3 in (1, 3) and g.get(GEN['sustainVolEnv'], 0) < SILENT_SUS:
                return True
    return False


def settle_time(sf, prog, root):
    """When a held note has settled (s): the sustaining zones' attack, hold and decay to their
    sustain level, and the decaying layers (a percussive organ's click) 24 dB down; 0.1-1.0 s."""
    t = 0.1
    for r in sf.regions(0, prog):
        if not (r['key'][0] <= root <= r['key'][1] and r['vel'][0] <= 100 <= r['vel'][1]):
            continue
        att, hold, dec, sus = envelope(r)
        looped = r['gens'].get(GEN['sampleModes'], 0) & 3 in (1, 3)
        if looped and sus < SILENT_SUS:
            t = max(t, att + hold + min(dec * sus / 1000, 1.0))
        else:
            # A decaying layer, looped or not (a one-shot ends with its sample).
            length = (addr(r)[1] - addr(r)[0]) / r['sample'].rate
            t = max(t, att + hold + min(dec * 0.24, length if not looped else 9))
    return min(0.8, t + 0.05)


def env_db(y, frame):
    k = max(1, len(y) // frame)
    r = np.sqrt(np.mean(y[:k * frame].reshape(k, frame) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(r / (r.max() or 1))


def source_periods(sf, prog, note):
    """Loop lengths (output frames at the note's pitch) of the looped zones sounding at a key."""
    out = []
    for r in sf.regions(0, prog):
        if not (r['key'][0] <= note <= r['key'][1] and r['vel'][0] <= 100 <= r['vel'][1]):
            continue
        if r['gens'].get(GEN['sampleModes'], 0) & 3 not in (1, 3):
            continue
        start, end, sl, el = addr(r)
        zroot, cents = root_and_cents(r)
        tune = r['gens'].get(GEN['scaleTuning'], 100) / 100.0
        ratio = (r['sample'].rate / OUT_SR) * 2 ** (((note - zroot) * 100 * tune + cents) / 1200)
        if el > sl:
            out.append((el - sl) / ratio)
    return out


def find_loop(y, root, settle, periods=()):
    """(start, end) of a seamless loop in the steady part of a rendered held note; y is changed
    in place to crossfade the loop end into the audio before the loop start. Candidates: whole
    periods of the note between LOOP_MIN and LOOP_MAX s, and whole multiples of the source zones'
    own loop lengths up to LOOP_SRC_MAX s (a single-layer sound repeats exactly at its sample's
    loop); the one whose start and end match best (waveform and level) wins."""
    x = int(XFADE * OUT_SR)
    ls = max(x + 1, int(settle * OUT_SR))
    period = OUT_SR / (440.0 * 2 ** ((root - 69) / 12))
    w = 4096
    room = len(y) - ls - w - 1
    cands = set()
    k = max(1, math.ceil(LOOP_MIN * OUT_SR / period))
    while k * period <= LOOP_MAX * OUT_SR:
        cands.add(int(round(k * period)))
        k += 1
    for p in periods:
        m = 1
        while m * p <= LOOP_SRC_MAX * OUT_SR:
            if m * p >= LOOP_MIN * OUT_SR * 0.6:
                cands.add(int(round(m * p)))
            m += 1
    cands = sorted(c for c in cands if c + x < room and c > x)
    if not cands:
        cands = [max(x + 1, min(room - 1, int(LOOP_MIN * OUT_SR)))]
    ref = y[ls - x:ls + w]
    rn = np.linalg.norm(ref) + 1e-12
    best, bl = -2.0, cands[0]
    for L in cands:
        # Fine-tune each candidate by a few frames for the best waveform match.
        for d in range(-3, 4):
            c = y[ls - x + L + d:ls + w + L + d]
            if len(c) < len(ref):
                continue
            v = float(np.dot(ref, c) / (rn * (np.linalg.norm(c) + 1e-12)))
            v -= 0.04 * (L / OUT_SR)            # prefer shorter loops when nearly as good
            if v > best:
                best, bl = v, L + d
    le = ls + bl
    t = np.linspace(0, 1, x)
    fade_in, fade_out = np.sqrt(t), np.sqrt(1 - t)
    y[le - x:le] = y[le - x:le] * fade_out + y[ls - x:ls] * fade_in
    return ls, le


def rendered_part(note_audio, root, sustain, settle=0.1, periods=()):
    """One key range from FluidSynth's render of its root note: (audio, loop or None)."""
    y = note_audio.copy()
    pk = np.max(np.abs(y)) or 1.0
    lead = max(0, int(np.argmax(np.abs(y) > pk * 10 ** (-50 / 20))) - int(0.001 * OUT_SR))
    y = y[lead:]
    if sustain:
        ls, le = find_loop(y, root, settle, periods)
        n = int(RELEASE_TAIL * OUT_SR)
        cyc = y[ls:le]
        tail = np.tile(cyc, n // len(cyc) + 1)[:n] * np.linspace(1, 0, n)
        y = np.concatenate([y[:le], tail, np.zeros(int(GUARD * OUT_SR))])
        return y, (ls, le)
    # Decaying or one-shot: as rendered, until -60 dB or DECAY_CAP, then faded.
    fr = int(0.01 * OUT_SR)
    e = env_db(y, fr)
    quiet = np.nonzero(e < -60)[0]
    peak_i = int(np.argmax(e))
    after = quiet[quiet > peak_i]
    stop = min(len(y), int(DECAY_CAP * OUT_SR), int(after[0] * fr) if len(after) else len(y))
    f = min(stop, int((DECAY_FADE if stop >= int(DECAY_CAP * OUT_SR) else 0.02) * OUT_SR))
    y = y[:stop + (f if stop >= int(DECAY_CAP * OUT_SR) else 0)]
    y[-f:] *= np.linspace(1, 0, f)
    return np.concatenate([y, np.zeros(int(GUARD * OUT_SR))]), None


def render_velocity(sf, prog):
    """The highest velocity that sounds the same zones as velocity 100: as bright as the preset
    gets without switching to a harder-hit layer (only 005 E.Piano 1 has one, above 105)."""
    rs = sf.regions(0, prog)
    zones = lambda v: {(r['key'], r['sample'].name) for r in rs if r['vel'][0] <= v <= r['vel'][1]}
    base = zones(100)
    return max(v for v in range(100, RENDER_VEL + 1) if zones(v) == base)


def build_rendered(sf, sf_path, prog):
    """Every key range rendered by FluidSynth at its root note (0.4). 0.5: ranges split the
    instrument's keys evenly (21-108 at most) with the root in the middle of each, so the EP
    shifts a recording by at most about half a range; one-zone sounds keep their own root."""
    from fsrender import render
    first = pick(sf.regions(0, prog))
    sus_any = any(sustains(sf, prog, root_and_cents(r)[0]) for r, _, _ in first)
    n = min(len(first), SUSTAIN_REGIONS if sus_any else BAKED_REGIONS)
    if n <= 1:
        r = first[0][0]
        root, cents = root_and_cents(r)
        ranges = [(0, 127, max(0, min(127, root - round(cents / 100))))]
    else:
        zs = [r for r in sf.regions(0, prog) if r['vel'][0] <= 100 <= r['vel'][1]]
        lo_k = max(21, min(r['key'][0] for r in zs))
        hi_k = min(108, max(r['key'][1] for r in zs))
        if hi_k - lo_k < n:
            lo_k, hi_k = min(lo_k, 36), max(hi_k, 96)
        edges = [round(lo_k + (hi_k - lo_k + 1) * i / n) for i in range(n + 1)]
        ranges = []
        for i in range(n):
            a_, b_ = edges[i], edges[i + 1] - 1
            ranges.append((0 if i == 0 else a_, 127 if i == n - 1 else b_, (a_ + b_ + 1) // 2))
    hold = (1.0 + LOOP_SRC_MAX + 0.4) if sus_any else DECAY_CAP + DECAY_FADE + 0.05
    audio = render(sf_path, prog, sorted(set(r for _, _, r in ranges)), hold, vel=render_velocity(sf, prog))
    parts = []
    for lo, hi, root in ranges:
        y, loop = rendered_part(audio[root], root, sus_any, settle_time(sf, prog, root), source_periods(sf, prog, root))
        parts.append(((y, root, loop), lo, hi))
    return parts


def main(sf_path):
    sf = SF2(sf_path)
    names = short_names()
    out_dir = os.path.join(ROOT, 'teenage-engineering', 'ep', 'pack', 'EP_GM', 'inst')
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        if f.lower().endswith('.wav'):
            os.remove(os.path.join(out_dir, f))
    instruments, total = [], 0
    for prog in range(128):
        if not pick(sf.regions(0, prog)):
            raise SystemExit(f'program {prog + 1}: no regions')
        parts = build_rendered(sf, sf_path, prog)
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
    with open(os.path.join(ROOT, 'teenage-engineering', 'ep', 'data', 'epgm-manifest.json'), 'w') as f:
        f.write(json.dumps(manifest, indent=1) + '\n')
    print(f'{len(instruments)} instruments, {total / 1e6:.1f} MB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'GeneralUser-GS.sf2')
