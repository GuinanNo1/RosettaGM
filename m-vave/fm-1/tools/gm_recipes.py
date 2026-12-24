# SPDX-License-Identifier: MPL-2.0
"""MiniTraxGM: the 128 General MIDI sounds for MiniTraxFM, as recipes in real units (Hz, ms, cents).
tools/make_minitraxgm.py turns them into data/minitraxgm.json, tuned and levelled.

Each S() has one of the firmware's six synths as its source:
  K  knit     wave (0 saw, 64 square, 127 thin pulse), detune, unison 1-7, width; o2 = (semitones, level), sub, noise
  R  rayon    two-operator FM: bright, ratio, edge (feedback), tine; fall, floor, keyscale
  J  jacquard wavetables: table, scan, bend, ripple
  B  bellows  organ: stops 1-8, pedal, rotor, rate
  C  cane     physical models (at most four voices sound at once, in the whole project)
  V  voile    voices
"""
import math

KNIT, RAYON, JACQUARD, BELLOWS, CANE, VOILE = range(6)
SHAPES, NASAL, GRIT, VOCAL, SPIRAL, FOLD, OCTAVES, GLASS, CHIRP = range(9)
TRANSISTOR, COMBO, JAZZ, GOSPEL, ROCK, THEATRE, PIPE, CHURCH = range(1, 9)
PLUCK, BOW, REED, FLUTE, BELL, DRUM = range(6)
VOSIM, VOWEL, CHOIR, WHISPER = range(4)
LP24, LADDER, LP12, HP12, BP12, OPEN = range(6)
POLY, MONO, LEGATO = range(3)
OFF, DRIVE, FOLDER, CRUSH, RING, TILT, TAPE, SAMPLER = range(8)
RATIOS = [0.5, 0.6666667, 0.75, 1.25, 1.3333334, 1.4142135, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0, 7.0, 8.0]


def c7(v):
    return max(0, min(127, int(round(v))))


def ms(t):
    """a time (attack; decay and release to -60 dB) as the knob: 1 ms .. 10 s"""
    return 0 if t <= 1 else c7(127 * math.log2(t) / 13.2877124)


def hz(f):
    return c7(127 * math.log2(f / 50.0) / 8.64385619)


def lfohz(f):
    return max(8, c7(8 + 119 * math.log2(f / 0.1) / 8.22881869))


def ratio(q):
    if isinstance(q, tuple):                      # ("beat", cents): a detuned 1:1
        return c7(q[1] / 0.6 * 1.27)
    return 0 if q == 1 else c7((51.0 + (RATIOS.index(q) + 0.5) * 49.0 / 15.99) * 1.27)


def K(wave=0, det=0, uni=1, width=0, o2=(0, 0), sub=0, noise=0):
    return KNIT, (wave, det, uni, width), (64 + o2[0], o2[1], sub, noise)


def R(bright, q=1, edge=0, tine=0, fall=0, floor=0, ks=40):
    return RAYON, (bright, ratio(q), edge, tine), (fall, floor, ks, 0)


def J(table, scan, bend=0, ripple=0):
    return JACQUARD, (table, scan, bend, ripple), (0, 0, 0, 0)


def B(stops, pedal=1, rotor=1, rate=1):
    return BELLOWS, (stops, pedal, rotor, rate), (0, 0, 0, 0)


def C(model, timbre, color, damp):
    return CANE, (model, timbre, color, damp), (0, 0, 0, 0)


def V(model, timbre, color, breath):
    return VOILE, (model, timbre, color, breath), (0, 0, 0, 0)


GM = {}


def S(n, short, src, amp, cut=20000, res=0, trk=0.5, fe=None, ft=LP12, vib=None, trem=None, sweep=None, rev=16,
      char=None, octave=0, mode=POLY, glide=0, reg=60, db=0.0, tune=True):
    """n: GM program 1..128; amp: (attack ms, decay ms, sustain 0..1, release ms); fe: (octaves, a, d, s, r);
    vib: (cents, Hz, fade-in 0..1); trem: (depth 0..1, Hz); sweep: (Hz, amount -1..1, parameter 0 cutoff .., LFO shape);
    reg: the note it is levelled at; db: its level against the others; tune: may the tuner refine it"""
    eng, e, x = src
    assert n not in GM and len(short) <= 6, (n, short)
    p = dict(ENGINE=eng, VMODE=mode, PORTA=glide, BEND=2, VOLUME=100)
    p.update(zip(("E1", "E2", "E3", "E4"), e))
    p.update(zip(("X1", "X2", "X3", "X4"), x))
    p.update(A=ms(amp[0]), D=ms(amp[1]), S=c7(amp[2] * 127), R=ms(amp[3]))
    f = fe or (0, 1, 100, 0, 100)
    p.update(FA=ms(f[1]), FD=ms(f[2]), FS=c7(f[3] * 127), FR=ms(f[4]), FENV=c7(64 + f[0] * 64 / 6))
    p.update(CUT=hz(cut), RES=res, KTRK=c7(trk * 127), FTYPE=ft, SEND1=0, SEND2=rev, OCT=2 + octave, O2FINE=64)
    p.update(LTYPE=0, LSPEED=3, LAMT=64, LDEST=2, LX=0, LX2=1)
    if vib or trem:
        c, h, fade = vib or (0, trem[1], 1.0)
        p.update(LTYPE=2, LSPEED=lfohz(h), LAMT=c7(64 + c * 0.63), LDEST=c7(64 + (trem[0] if trem else 0) * 63),
                 LX=c7(fade * 63) if fade < 1 else 64, LX2=0)
    elif sweep:
        p.update(LTYPE=1, LSPEED=lfohz(sweep[0]), LAMT=c7(64 + sweep[1] * 63), LDEST=6, LX=sweep[2], LX2=sweep[3])
    ch = char or (OFF, 64, 64, 127)
    p.update(CTYPE=ch[0], CAMT=ch[1], CTONE=ch[2], CMIX=ch[3])
    GM[n] = dict(short=short, par=p, reg=reg, db=db, tune=tune)


VIB = (12, 5.4, 0.75)          # a player's vibrato, coming in over the note
# ---- Piano
S(1, "piano1", K(wave=28, det=8, uni=2, width=40, o2=(12, 20)), (1, 4500, 0, 260), 900, fe=(2.6, 1, 1300, 0, 300), trk=.6, reg=60)
S(2, "piano2", K(wave=34, det=8, uni=2, width=40, o2=(12, 30)), (1, 4200, 0, 260), 1300, fe=(2.8, 1, 1500, 0, 300), trk=.6)
S(3, "egrand", R(58, 1, 20, 24, 78, 26, 50), (1, 5000, 0, 280), 7000, char=(TILT, 60, 78, 90))
S(4, "honky", K(wave=30, det=34, uni=2, width=60, o2=(12, 26)), (1, 3600, 0, 260), 1300, fe=(2.6, 1, 1200, 0, 300), trk=.6)
S(5, "e.pno1", R(48, 1, 0, 40, 80, 28, 50), (1, 5500, 0, 350), 7000, trem=(.18, 4.5), rev=20)
S(6, "e.pno2", R(58, ("beat", 5), 0, 78, 66, 28, 50), (1, 5500, 0, 350), 12000, rev=22)
S(7, "harpsi", K(wave=112, o2=(12, 60)), (1, 2600, 0, 120), 5000, fe=(1, 1, 900, 0, 200), trk=.4)
S(8, "clav", K(wave=100, o2=(0, 0)), (1, 1500, 0, 60), 1500, res=20, fe=(2.4, 1, 420, 0, 80), trk=.6)
# ---- Chromatic percussion
S(9, "celest", R(34, 4.0, 0, 10, 40, 0, 40), (1, 2200, 0, 700), 12000, rev=30, reg=72)
S(10, "glockn", R(38, 3.5, 0, 34, 62, 8, 40), (1, 2600, 0, 900), 16000, rev=34, reg=84)
S(11, "musbox", R(32, 5.0, 0, 30, 46, 6, 40), (1, 2400, 0, 900), 14000, rev=32, reg=76)
S(12, "vibes", R(30, 4.0, 0, 0, 50, 4, 40), (1, 5500, 0, 900), 9000, trem=(.4, 5), rev=30, reg=65)
S(13, "marimb", R(46, 4.0, 0, 0, 24, 0, 40), (1, 800, 0, 300), 7000, rev=22)
S(14, "xylo", R(56, 3.0, 0, 14, 20, 4, 40), (1, 420, 0, 200), 12000, rev=22, reg=76)
S(15, "tubula", C(BELL, 100, 0, 30), (1, 8000, 0, 1800), 12000, octave=1, rev=40, tune=False)
S(16, "dulcim", K(wave=96, det=14, uni=2, width=60, o2=(12, 40)), (1, 2400, 0, 500), 1800, fe=(2.4, 1, 500, 0, 300), rev=26)
# ---- Organ
S(17, "drwbar", B(JAZZ, 6, 3, 6), (4, 100, 1, 60), 9000, rev=16)
S(18, "prcorg", R(40, 2.0, 0, 0, 30, 34, 20), (2, 700, .55, 60), 8000, rev=16)
S(19, "rckorg", B(ROCK, 4, 6, 7), (3, 100, 1, 60), 9000, char=(DRIVE, 46, 90, 110))
S(20, "church", B(CHURCH, 6), (45, 100, 1, 600), 9000, rev=52)
S(21, "redorg", B(THEATRE, 2, 1, 1), (40, 100, 1, 120), 6000, char=(DRIVE, 40, 90, 100), rev=22)
S(22, "accord", K(wave=88, det=22, uni=2, width=50, o2=(12, 50)), (40, 100, 1, 100), 3800, trk=.4, rev=18)
S(23, "harmon", K(wave=98, o2=(12, 34), noise=3), (35, 100, .95, 90), 3200, vib=(14, 5.2, .7), trk=.4, rev=22, reg=70)
S(24, "tango", K(wave=84, det=14, uni=2, width=40, o2=(12, 70)), (35, 100, 1, 90), 3400, trk=.4, rev=18)
# ---- Guitar
S(25, "nylon", C(PLUCK, 72, 64, 92), (1, 3000, 0, 250), 4200, rev=20, reg=55)
S(26, "steel", C(PLUCK, 86, 40, 62), (1, 4000, 0, 260), 7500, rev=20, reg=55)
S(27, "jazzgt", K(wave=40, o2=(0, 0), sub=20), (1, 2600, 0, 160), 600, fe=(2, 1, 450, 0, 160), trk=.6, rev=16, reg=55)
S(28, "clngtr", K(wave=84, det=10, uni=2, width=70, o2=(12, 16)), (1, 3400, 0, 180), 1300, fe=(2.4, 1, 700, 0, 180), trk=.6, rev=22, reg=55)
S(29, "mutgtr", K(wave=70, noise=6), (1, 260, 0, 70), 500, fe=(2.8, 1, 130, 0, 70), trk=.7, rev=12, reg=52)
S(30, "od gtr", K(wave=22, det=10, uni=2, width=30, o2=(12, 18)), (3, 5000, .75, 160), 2600, vib=(8, 5, .6), char=(DRIVE, 78, 66, 127), trk=.3, rev=18, reg=55)
S(31, "dstgtr", K(wave=30, det=14, uni=2, width=40, o2=(7, 40)), (3, 6000, .85, 160), 3400, vib=(8, 5, .6), char=(DRIVE, 106, 62, 127), trk=.3, rev=18, reg=52)
S(32, "gtrhrm", R(26, 2.0, 0, 14, 60, 10, 40), (1, 6000, 0, 500), 9000, octave=2, rev=30, reg=60)
# ---- Bass
S(33, "acbass", K(wave=10, sub=70, noise=2), (3, 1700, 0, 120), 260, fe=(2, 1, 240, 0, 120), trk=.5, rev=6, reg=40, ft=LP24)
S(34, "fngbas", K(wave=24, sub=46), (2, 2600, .2, 90), 330, fe=(2.2, 1, 320, 0, 100), trk=.5, rev=3, reg=38, ft=LP24)
S(35, "pikbas", K(wave=44, sub=30, o2=(12, 16)), (1, 2600, .2, 90), 520, fe=(2.8, 1, 260, 0, 100), trk=.5, rev=3, reg=38, ft=LP24)
S(36, "fretls", K(wave=14, sub=50), (14, 3600, .4, 120), 420, res=22, fe=(1.2, 40, 500, .2, 120), vib=(12, 4.8, .5), trk=.6, rev=8, reg=40, ft=LP24)
S(37, "slap 1", R(100, 1, 22, 44, 30, 40, 40), (1, 1500, 0, 70), 6000, rev=4, reg=38)
S(38, "slap 2", R(112, 1, 34, 60, 24, 34, 40), (1, 1100, 0, 60), 9000, rev=4, reg=38)
S(39, "synbs1", K(wave=0, sub=36), (1, 700, .35, 60), 260, res=46, fe=(3, 1, 260, .1, 70), trk=.4, rev=0, reg=36, ft=LADDER)
S(40, "synbs2", R(82, 0.5, 30, 0, 38, 24, 30), (1, 1200, .45, 70), 5000, rev=0, reg=36, octave=1)
# ---- Strings
S(41, "violin", K(wave=8, det=10, uni=1, noise=3), (60, 100, 1, 140), 4200, vib=(16, 5.6, .7), trk=.3, rev=26, reg=74)
S(42, "viola", K(wave=14, det=10, uni=1, noise=3), (65, 100, 1, 150), 3000, vib=(15, 5.4, .7), trk=.3, rev=26, reg=62)
S(43, "cello", K(wave=6, det=10, uni=1, noise=3), (65, 100, 1, 160), 1900, vib=(13, 5.2, .7), trk=.3, rev=24, reg=50)
S(44, "contra", K(wave=4, det=8, uni=1, sub=24, noise=3), (70, 100, 1, 170), 1100, vib=(9, 4.8, .7), trk=.3, rev=20, reg=38)
S(45, "trmstr", K(wave=0, det=34, uni=3, width=90), (50, 100, 1, 220), 2800, trem=(.55, 9), trk=.3, rev=32, reg=62)
S(46, "pizz", K(wave=26, det=20, uni=2, width=60, noise=4), (1, 380, 0, 220), 800, fe=(2.2, 1, 130, 0, 120), trk=.6, rev=30, reg=60)
S(47, "harp", C(PLUCK, 84, 70, 84), (1, 3500, 0, 900), 5000, rev=34, reg=64)
S(48, "timpan", C(DRUM, 104, 14, 30), (1, 4500, 0, 900), 1400, trk=.5, rev=34, reg=43, tune=False)
# ---- Ensemble
S(49, "string", K(wave=0, det=36, uni=3, width=100), (90, 100, 1, 320), 3200, trk=.3, vib=(5, 5.2, .6), rev=36, reg=62)
S(50, "slostr", K(wave=0, det=32, uni=3, width=100), (320, 100, 1, 600), 2200, trk=.3, rev=40, reg=62)
S(51, "synst1", K(wave=50, det=36, uni=3, width=100), (70, 100, 1, 420), 3600, trk=.3, sweep=(.6, .1, 0, 1), rev=32, reg=62)
S(52, "synst2", K(wave=0, det=44, uni=3, width=110, o2=(-12, 30)), (220, 100, 1, 700), 1900, trk=.3, sweep=(.35, .12, 0, 1), rev=36, reg=62)
S(53, "aahs", V(CHOIR, 0, 80, 14), (110, 100, 1, 350), 3600, vib=(8, 5, .6), rev=42, reg=62)
S(54, "oohs", V(CHOIR, 104, 60, 14), (90, 100, 1, 350), 900, trk=.7, vib=(8, 5, .6), rev=42, reg=62)
S(55, "synvox", J(VOCAL, 44, 0, 8), (40, 100, 1, 300), 2600, vib=(8, 5, .6), rev=34, reg=62)
S(56, "orchit", K(wave=0, det=44, uni=5, width=100, o2=(12, 60), noise=20), (1, 1300, 0, 260), 2600, fe=(2, 1, 500, 0, 200), trk=.3, rev=40, reg=60)
# ---- Brass
S(57, "trumpt", K(wave=6), (22, 100, 1, 90), 1900, fe=(1.5, 45, 300, .7, 100), vib=VIB, trk=.4, rev=22, reg=67, ft=LP12)
S(58, "trombn", K(wave=4), (32, 100, 1, 100), 1000, fe=(1.6, 60, 350, .7, 110), vib=(8, 5, .7), trk=.4, rev=22, reg=53, ft=LP12)
S(59, "tuba", K(wave=6, sub=20), (34, 100, .95, 100), 420, fe=(1.4, 55, 300, .6, 110), trk=.5, rev=18, reg=38, ft=LP12)
S(60, "muttpt", K(wave=108), (20, 100, 1, 80), 1800, res=34, fe=(1, 40, 300, .8, 90), vib=VIB, trk=.2, ft=BP12, rev=22, reg=67)
S(61, "frhorn", K(wave=20), (55, 100, 1, 160), 620, fe=(1.3, 90, 400, .7, 160), vib=(5, 4.8, .8), trk=.5, rev=32, reg=55, ft=LP12)
S(62, "brass", K(wave=0, det=22, uni=3, width=70), (28, 100, 1, 130), 1300, fe=(1.8, 55, 350, .7, 130), trk=.4, rev=26, reg=60)
S(63, "synbr1", K(wave=0, det=30, uni=2, width=70), (12, 100, .9, 160), 700, res=12, fe=(2.8, 40, 500, .45, 200), trk=.4, rev=24, reg=60, ft=LP24)
S(64, "synbr2", K(wave=20, det=36, uni=3, width=90), (45, 100, .95, 300), 650, res=8, fe=(2.3, 160, 800, .5, 320), trk=.4, rev=28, reg=60, ft=LP24)
# ---- Reed
S(65, "sopsax", K(wave=54, noise=5), (30, 100, 1, 90), 2700, res=12, fe=(.7, 50, 200, .6, 90), vib=VIB, trk=.4, rev=22, reg=70)
S(66, "altsax", K(wave=24, noise=7), (28, 100, 1, 90), 2000, res=16, fe=(.8, 45, 200, .6, 90), vib=VIB, trk=.4, rev=22, reg=64)
S(67, "tensax", K(wave=18, noise=9), (28, 100, 1, 90), 1500, res=16, fe=(.9, 45, 200, .6, 90), vib=VIB, trk=.4, rev=22, reg=57)
S(68, "barsax", K(wave=30, noise=8), (28, 100, 1, 90), 1200, res=16, fe=(.9, 45, 200, .6, 90), vib=(9, 5, .75), trk=.4, rev=18, reg=46)
S(69, "oboe", K(wave=104, noise=2), (30, 100, 1, 80), 2600, res=26, vib=VIB, trk=.3, rev=24, reg=70)
S(70, "enghrn", K(wave=98, noise=2), (35, 100, 1, 90), 1700, res=24, vib=VIB, trk=.3, rev=24, reg=62)
S(71, "basoon", K(wave=30, noise=2), (32, 100, 1, 90), 520, res=52, vib=(8, 5, .75), trk=.1, rev=22, reg=48)
S(72, "clarnt", K(wave=64, noise=2), (35, 100, 1, 90), 1700, vib=(5, 5, .8), trk=.4, rev=24, reg=65)
# ---- Pipe
S(73, "picolo", K(wave=64, noise=9), (30, 100, 1, 90), 1400, vib=VIB, trk=1, ft=LP24, rev=28, reg=84)
S(74, "flute", K(wave=60, o2=(12, 26), noise=8), (45, 100, 1, 110), 700, vib=VIB, trk=.9, ft=LP24, rev=28, reg=74)
S(75, "recrdr", K(wave=64, noise=6), (28, 100, 1, 70), 620, vib=(6, 5, .8), trk=.9, ft=LP24, rev=26, reg=74)
S(76, "panflt", C(FLUTE, 62, 60, 70), (25, 500, .75, 160), 3000, vib=(8, 5, .7), rev=34, reg=72)
S(77, "bottle", C(FLUTE, 42, 44, 90), (45, 600, .8, 180), 1800, rev=32, reg=67)
S(78, "shakuh", C(FLUTE, 54, 82, 60), (50, 100, 1, 160), 3600, vib=(22, 5, .5), rev=32, reg=70)
S(79, "whistl", R(6, 1, 0, 0, 0, 0, 40), (40, 100, 1, 90), 9000, vib=(16, 5.6, .7), rev=30, reg=79)
S(80, "ocarin", R(16, 2.0, 0, 0, 0, 0, 60), (40, 100, 1, 100), 6000, vib=(8, 5, .7), rev=30, reg=74)
# ---- Synth lead
L = dict(mode=LEGATO, glide=10)
S(81, "square", K(wave=64, det=8), (3, 100, 1, 80), 5200, trk=.4, vib=(9, 5.6, .6), rev=18, reg=67, **L)
S(82, "sawled", K(wave=0, det=20, uni=2, width=40), (3, 100, 1, 80), 6500, trk=.4, vib=(9, 5.6, .6), rev=18, reg=67, **L)
S(83, "caliop", K(wave=64, o2=(12, 40), noise=12), (25, 100, 1, 90), 1500, trk=.8, vib=(8, 5.4, .6), rev=24, reg=69, **L)
S(84, "chiff", K(wave=58, noise=10), (2, 260, .7, 90), 1500, fe=(2, 1, 90, 0, 90), trk=.7, rev=24, reg=69, **L)
S(85, "charng", K(wave=20, det=18, uni=2, width=30, o2=(12, 30)), (2, 2000, .75, 100), 3400, char=(DRIVE, 92, 80, 127), trk=.3, vib=(8, 5.4, .6), rev=18, reg=64, **L)
S(86, "voicld", V(CHOIR, 10, 110, 12), (35, 100, 1, 160), 3600, vib=(12, 5.4, .6), rev=28, reg=69, **L)
S(87, "fifths", K(wave=0, det=18, uni=2, width=40, o2=(7, 110)), (3, 100, 1, 90), 4200, trk=.4, rev=20, reg=62, **L)
S(88, "bassld", K(wave=0, det=18, uni=2, width=20, o2=(-12, 100)), (2, 1600, .7, 80), 1800, res=18, fe=(1.8, 1, 500, .3, 100), trk=.4, rev=12, reg=55, **L)
# ---- Synth pad
S(89, "newage", R(48, ("beat", 8), 0, 40, 84, 40, 50), (8, 5000, .5, 1500), 7000, char=(TAPE, 30, 100, 110), rev=48)
S(90, "warmpd", K(wave=0, det=34, uni=3, width=100, sub=16), (380, 100, 1, 900), 850, trk=.4, sweep=(.25, .1, 0, 1), rev=40)
S(91, "polysy", K(wave=46, det=36, uni=3, width=100), (30, 1500, .75, 600), 1500, fe=(1.6, 30, 900, .4, 600), trk=.4, rev=34)
S(92, "chorpd", V(CHOIR, 24, 90, 26), (260, 100, 1, 900), 3000, rev=48)
S(93, "bowpad", J(GLASS, 40, 0, 12), (420, 100, 1, 1100), 2400, sweep=(.25, .12, 0, 1), rev=48)
S(94, "metlpd", R(40, 3.0, 20, 0, 100, 40, 50), (120, 6000, .6, 1100), 6000, char=(TAPE, 34, 100, 110), rev=48)
S(95, "halopd", V(CHOIR, 100, 80, 30), (380, 100, 1, 1300), 1400, trk=.6, sweep=(.2, .1, 0, 1), rev=52)
S(96, "sweppd", K(wave=0, det=38, uni=3, width=110), (260, 100, 1, 1100), 600, res=34, fe=(3, 1800, 2600, .35, 1200), trk=.3, rev=42, ft=LP24)
# ---- Synth effects
S(97, "rain", R(50, 7.0, 0, 50, 60, 10, 30), (2, 2600, .12, 1400), 9000, rev=56, reg=64)
S(98, "sndtrk", K(wave=0, det=30, uni=3, width=110, o2=(7, 90)), (350, 100, 1, 1200), 1300, sweep=(.2, .14, 0, 1), rev=48)
S(99, "crystl", R(44, 3.5, 0, 60, 84, 14, 30), (1, 4200, 0, 1600), 14000, rev=52, reg=67)
S(100, "atmosp", J(GLASS, 66, 0, 10), (4, 3600, .35, 1300), 1800, fe=(2, 1, 700, 0, 600), rev=50)
S(101, "bright", J(SPIRAL, 64, 0, 14), (30, 5000, .7, 900), 7000, rev=44)
S(102, "goblin", J(CHIRP, 50, 10, 30), (500, 100, 1, 1600), 1700, res=30, sweep=(.45, .3, 0, 1), rev=56)
S(103, "echoes", R(36, 2.0, 10, 20, 60, 30, 40), (60, 1600, .4, 1600), 5000, trem=(.6, 4), rev=60)
S(104, "sci-fi", J(NASAL, 60, 0, 20), (120, 100, 1, 1300), 2600, res=24, sweep=(.5, .3, 0, 1), rev=52)
# ---- Ethnic
S(105, "sitar", K(wave=112, det=14, uni=2, width=40, o2=(12, 60)), (1, 3600, 0, 400), 1500, res=36, fe=(2.2, 1, 1100, 0, 300), trk=.4, rev=24, reg=57)
S(106, "banjo", C(PLUCK, 62, 20, 40), (1, 900, 0, 160), 7000, rev=16, reg=60)
S(107, "shamis", C(PLUCK, 54, 14, 34), (1, 700, 0, 140), 6000, rev=18, reg=62)
S(108, "koto", C(PLUCK, 78, 30, 54), (1, 2600, 0, 400), 6500, rev=28, reg=62)
S(109, "kalimb", R(36, 5.0, 0, 6, 18, 2, 40), (1, 1100, 0, 350), 7000, rev=26, reg=67)
S(110, "bagpip", K(wave=100, det=12, uni=2, width=30, o2=(12, 40)), (25, 100, 1, 60), 4200, res=10, trk=.3, rev=20, reg=65)
S(111, "fiddle", K(wave=12, noise=5), (30, 100, 1, 100), 4800, vib=(14, 5.8, .75), trk=.3, rev=22, reg=70)
S(112, "shanai", K(wave=110, noise=3), (25, 100, 1, 80), 3400, res=34, vib=(18, 5.8, .6), trk=.2, rev=24, reg=70)
# ---- Percussive
S(113, "tinkle", R(46, 3.5, 0, 70, 66, 10, 20), (1, 1800, 0, 900), 16000, rev=34, reg=84)
S(114, "agogo", R(50, 3.5, 20, 24, 40, 24, 30), (1, 300, 0, 200), 14000, octave=1, rev=22, reg=72)
S(115, "stldrm", J(OCTAVES, 60, 0, 6), (2, 1500, 0, 350), 3000, fe=(1.2, 1, 500, 0, 300), rev=28, reg=65)
S(116, "woodbl", R(60, 1.75, 30, 20, 8, 0, 20), (1, 110, 0, 80), 9000, rev=20, reg=72, db=-1)
S(117, "taiko", C(DRUM, 92, 20, 60), (1, 2400, 0, 700), 1100, octave=-1, trk=.4, rev=34, reg=50, tune=False)
S(118, "meltom", C(DRUM, 80, 20, 50), (1, 1800, 0, 400), 1800, trk=.4, rev=24, reg=50, tune=False)
S(119, "syndrm", R(44, 1, 40, 0, 16, 0, 20), (1, 520, 0, 260), 4000, rev=22, reg=50)
S(120, "revcym", V(WHISPER, 0, 127, 127), (1500, 200, 0, 120), 20000, octave=2, rev=26, reg=72, tune=False, db=-3)
# ---- Sound effects
S(121, "fretns", V(WHISPER, 40, 90, 127), (4, 130, 0, 60), 12000, octave=2, rev=14, reg=69, tune=False, db=-4)
S(122, "breath", V(WHISPER, 16, 80, 127), (90, 400, .3, 200), 9000, octave=1, rev=24, reg=69, tune=False, db=-4)
S(123, "seashr", V(WHISPER, 0, 100, 127), (900, 100, 1, 1800), 3500, octave=1, sweep=(.16, .3, 0, 1), rev=36, tune=False, db=-4)
S(124, "bird", R(14, 1, 0, 0, 0, 0, 0), (6, 300, .4, 120), 12000, vib=(100, 11, 1), octave=2, rev=30, reg=72, tune=False, db=-5)
S(125, "phone", R(40, 2.5, 10, 0, 0, 60, 0), (2, 100, 1, 60), 14000, trem=(1, 20), octave=2, rev=14, reg=72, tune=False, db=-4)
S(126, "helico", V(WHISPER, 10, 40, 127), (120, 100, 1, 500), 900, trem=(1, 11), rev=18, reg=48, tune=False, db=-3)
S(127, "applau", V(WHISPER, 0, 127, 127), (300, 100, 1, 900), 9000, octave=2, trem=(.4, 17), rev=40, reg=60, tune=False, db=-4)
S(128, "gunsht", V(WHISPER, 0, 100, 127), (1, 900, 0, 450), 1200, fe=(4, 1, 260, 0, 200), char=(DRIVE, 80, 100, 127), rev=44, reg=60, tune=False)
assert sorted(GM) == list(range(1, 129))
