#!/usr/bin/env python3
"""Dump the byte layout of the Polyend Tracker's project, pattern and instrument files.

The Tracker saves its files as raw C structs, so their layout is whatever the ARM compiler makes
of the structs in Polyend's Community Edition source (github.com/polyend/tracker-ce, MIT). This
script compiles a small C++ file against that source with arm-none-eabi-g++ (Cortex-M7, as for
Tracker+ and Mini; the original Tracker's Cortex-M4 uses the same AAPCS layout), reads offsets and
sizes out of the generated assembly and writes ../data/tracker-layout.json. It also dumps the bytes
of the firmware's own default instrument, which tests/tracker_format.mjs compares with ours.

Usage: python3 polyend/tracker/tools/dump_layout.py /path/to/tracker-ce
It then builds a host program from the firmware's own cFileManager::getDefaultValues() (copied
into a temporary file at run time, never into the repo) to dump the default project values, which
the tests compare with writeProject(). strMtValues holds no pointers, so its host layout matches
ARM; the script checks that.

Needs: arm-none-eabi-g++ with newlib's libstdc++ (Ubuntu: libstdc++-arm-none-eabi-newlib), and g++.
Part of RosettaGM (MPL-2.0). No Tracker code is copied; the C++ below only includes its headers.
"""
import json, os, re, subprocess, sys, tempfile

CE = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else 'tracker-ce')
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'tracker-layout.json')

# (json key, C++ type, member designator)
I = 'strInstrument'
P = 'Sequencer::strPattern'
V = 'strMtValues'
R = 'strMtProjectRemote'
FIELDS = [('header.' + f, 'strProjectFileHeader', f) for f in
          ['id_file', 'type', 'fwVersion', 'fileStructureVersion', 'size']]
FIELDS += [('instrument.' + f, I, f) for f in [
    'isActive', 'sample', 'sample.type', 'sample.file_name', 'sample.address', 'sample.length',
    'sample.wavetable_window_size', 'sample.wavetableWindowNumber', 'name', 'playMode',
    'startPoint', 'loopPoint1', 'loopPoint2', 'endPoint', 'wavetableCurrentWindow', 'envelope',
    'lfo', 'cutOff', 'resonance', 'filterType', 'filterEnable', 'tune', 'fineTune', 'volume',
    'glide', 'panning', 'delaySend', 'slicePlayThru', 'slices', 'sliceNumber', 'selectedSlice',
    'granular', 'granular.grainLength', 'granular.currentPosition', 'granular.shape',
    'granular.type', 'reverbSend', 'overdrive', 'bitDepth', 'tuneResample']]
FIELDS += [('env.' + f, 'envelopeGenerator::strEnv', f) for f in
           ['amount', 'delay', 'attack', 'hold', 'decay', 'sustain', 'release', 'loop', 'enable']]
FIELDS += [('lfo.' + f, 'strInstrument::strEnvBasedLfo', f) for f in
           ['shape', 'speed', 'wtBend', 'wtSust', 'amount']]
FIELDS += [('instrumentFile.' + f, 'strInstrumentFile', f) for f in
           ['instrumentDataAndHeader.instrHeader', 'instrumentDataAndHeader.instrument', 'crc']]
FIELDS += [('pattern.' + f, P, f) for f in
           ['header', 'tempoRezerwa', 'swingRez', 'track', 'track[1]', 'crc']]
FIELDS += [('track.' + f, 'Sequencer::strPattern::strTrack', f) for f in ['length', 'step', 'step[1]']]
FIELDS += [('step.' + f, 'Sequencer::strPattern::strTrack::strStep', f) for f in
           ['note', 'instrument', 'fx', 'fx[1]', 'volume', 'micromove']]
FIELDS += [('values.' + f, V, f) for f in [
    'lastUsedNote', 'actualPattern', 'padBoardScale', 'padBoardNoteOffset', 'padBoardRootNote',
    'padBoardMaxVoices', 'delayFeedback', 'delayTime', 'delayParams', 'limiterAttack',
    'limiterRelease', 'limiterThreshold', 'bitDepth', 'patternEditStep', 'trackMute',
    'perfTracksPatterns', 'globalTempo', 'patternLength', 'instrumentsToSave', 'patternsToSave',
    'lineInVolume', 'allPatternsBitmask', 'reverb', 'TrackNames', 'trackVolume', 'reverbVolume',
    'delayVolume', 'reverbMute', 'delayMute', 'dryMixMute', 'dryMixVolume', 'eqBandAdjustment',
    'patternDiv', 'antialiasingEnable', 'limiterMode', 'sendsMode', 'midiInstrument',
    'delayFilterFrequency', 'midiTrackNames', 'allPatternsBitmaskMidi', 'midiTrackMute',
    'synthPart', 'recorderGainUsb', 'maxTracksMode', 'radioFreq', 'perfFxPlaces', 'lineInMute',
    'lineInDelaySendMute', 'lineInReverbSendMute', 'isHeadroomEnabled', 'saturationType',
    'isSnapToZeroEnabled', 'lastUsedInstrument']]
FIELDS += [('midiInstr.' + f, 'strMtValues::strMidiInstr', f) for f in
           ['channel', 'velocity', 'ccOut', 'offset', 'reserved']]
FIELDS += [('synthPart.' + f, 'SynthPartSettings', f) for f in
           ['gainDb', 'voiceCount', 'synthType', 'panning', 'patchName', 'reverbSend', 'delaySend',
            'macroValue']]
FIELDS += [('remote.' + f, R, f) for f in ['song', 'song.playlist', 'song.playlistPos', 'values',
                                            'projectName', 'projectPath']]
FIELDS += [('projectFile.' + f, 'strProjectFile', f) for f in
           ['projectDataAndHeader.projectHeader', 'projectDataAndHeader.project', 'crc']]
SIZES = [I, P, V, 'strSong', R, 'strProjectFile', 'strInstrumentFile', 'strProjectFileHeader',
         'envelopeGenerator::strEnv', 'strInstrument::strEnvBasedLfo', 'SynthPartSettings',
         'Sequencer::strPattern::strTrack', 'Sequencer::strPattern::strTrack::strStep',
         'strMtValues::strMidiInstr']
CONSTS = ['PROJECT_FILE_VERSION', 'INSTRUMENT_FILE_VERSION', 'PATTERN_FILE_VERSION',
          'kSampleInstrumentsCount', 'MAX_SLICE_NUMBER', 'Sequencer::MAXSTEP', 'PATTERN_INDEX_MAX',
          'SONG_MAX', 'FIRST_BEAT_SLICE_NOTE', 'k16TracksPatternSize_v5', 'k12TracksPatternSize_v5',
          'k12TracksPatternSize', 'k16TracksPatternSize']

src = ['#include <cstddef>', '#include "mtStructs.h"', '#include "mtSequencer.h"',
       '#include "fileManagerDefs.h"', '#define MS(T, m) sizeof(((T*)0)->m)',
       '#pragma GCC diagnostic ignored "-Winvalid-offsetof"',
       'extern "C" const unsigned LAYOUT[] = {']
src += [f'  offsetof({t}, {m}), MS({t}, {m}),' for _, t, m in FIELDS]
src += [f'  sizeof({t}),' for t in SIZES]
src += [f'  (unsigned)({c}),' for c in CONSTS]
src += ['};', 'extern "C" const strInstrument DEFAULT_INSTRUMENT = defaultInstrumentParams;']

inc = []
for base in ['core', 'util', 'synth/include', 'platforms/imx']:
    for d, _, _ in os.walk(os.path.join(CE, base)):
        if ' ' not in d and not d.endswith('PolyUtil'):
            inc.append('-I' + d)
with tempfile.TemporaryDirectory() as tmp:
    cpp = os.path.join(tmp, 'layout.cpp')
    open(cpp, 'w').write('\n'.join(src) + '\n')
    asm = os.path.join(tmp, 'layout.s')
    subprocess.run(['arm-none-eabi-g++', '-mcpu=cortex-m7', '-mthumb', '-mfloat-abi=hard',
                    '-mfpu=fpv5-d16', '-std=c++20', '-DPLATFORM_IMX', '-DFEATURE_SYNTH', '-O1',
                    '-S', '-o', asm, cpp] + inc, check=True)
    text = open(asm).read()

def default_values():
    """Run the firmware's getDefaultValues() on the host and return the strMtValues bytes (hex)."""
    src_text = open(os.path.join(CE, 'core/FileManager/fileManagerProject.cpp')).read()
    i = src_text.index('void cFileManager::getDefaultValues(struct strMtValues* source)')
    j = src_text.index('{', i)
    depth = 0
    for k in range(j, len(src_text)):
        depth += {'{': 1, '}': -1}.get(src_text[k], 0)
        if depth == 0:
            break
    body = src_text[j:k + 1]
    checks = ' '.join(f'static_assert(offsetof(strMtValues, {f.split(".", 1)[1]}) == {layout["fields"][f][0]});'
                      for f in layout['fields'] if f.startswith('values.'))
    prog = ('#include <cstdio>\n#include <cstring>\n#include <cstddef>\n#include "mtStructs.h"\n'
            '#include "mtAudioEngine.h"\n#include "mtFiveBandsGraphicEqualizer.h"\n'
            '#pragma GCC diagnostic ignored "-Winvalid-offsetof"\n' + checks + '\n'
            'static void getDefaultValues(struct strMtValues* source)' + body + '\n'
            'int main() { static strMtValues v; memset(&v, 0, sizeof v); getDefaultValues(&v);\n'
            '  const unsigned char* p = (const unsigned char*)&v;\n'
            '  for (unsigned i = 0; i < sizeof v; i++) printf("%02x", p[i]); }\n')
    with tempfile.TemporaryDirectory() as tmp:
        shim = os.path.join(tmp, 'shim')
        os.mkdir(shim)
        hdr = open(os.path.join(CE, 'core/source/mtStructs.h')).read()
        # The instrument's sample pointer is the only pointer in these headers; make it 32-bit on
        # the host so the header's own size checks pass. strMtValues is unaffected.
        hdr = hdr.replace('int16_t* address;', 'uint32_t address;').replace(
            '{ 0, {}, nullptr, 0, 2048, 0 }', '{ 0, {}, 0, 0, 2048, 0 }')
        open(os.path.join(shim, 'mtStructs.h'), 'w').write(hdr)
        cpp = os.path.join(tmp, 'defaults.cpp')
        open(cpp, 'w').write(prog)
        exe = os.path.join(tmp, 'defaults')
        subprocess.run(['g++', '-std=c++20', '-DPLATFORM_IMX', '-DFEATURE_SYNTH', '-I' + shim, '-o', exe, cpp]
                       + inc, check=True)
        out = subprocess.run([exe], check=True, capture_output=True, text=True).stdout.strip()
    assert len(out) == 2 * layout['sizes']['strMtValues']
    return out

def block(label):
    m = re.search(r'^' + label + r':\n((?:\s+\.(?:word|short|byte|ascii|space|zero).*\n)+)', text, re.M)
    if not m:
        raise SystemExit(f'{label} not found in assembly')
    return m.group(1)

words = [int(x, 0) for x in re.findall(r'\.word\s+(\S+)', block('LAYOUT'))]
layout = {'source': 'github.com/polyend/tracker-ce', 'fields': {}, 'sizes': {}, 'consts': {}}
k = 0
for key, _, _ in FIELDS:
    layout['fields'][key] = [words[k], words[k + 1]]
    k += 2
for t in SIZES:
    layout['sizes'][t.split('::')[-1]] = words[k]; k += 1
for c in CONSTS:
    layout['consts'][c.split('::')[-1]] = words[k]; k += 1

# Default instrument bytes, from the assembler directives.
data = bytearray()
for kind, arg in re.findall(r'\.(word|short|byte|space|zero|ascii)\s+(.+)', block('DEFAULT_INSTRUMENT')):
    if kind == 'ascii':
        data += arg.strip()[1:-1].encode('latin1').decode('unicode_escape').encode('latin1')
        continue
    v = int(arg, 0)
    if kind == 'word': data += (v & 0xffffffff).to_bytes(4, 'little')
    elif kind == 'short': data += (v & 0xffff).to_bytes(2, 'little')
    elif kind == 'byte': data += (v & 0xff).to_bytes(1, 'little')
    else: data += bytes(v)
assert len(data) == layout['sizes']['strInstrument'], len(data)
layout['defaultInstrumentHex'] = data.hex()
layout['defaultValuesHex'] = default_values()
json.dump(layout, open(OUT, 'w'), indent=1)
print(f'wrote {OUT}: {len(FIELDS)} fields; instrument {layout["sizes"]["strInstrument"]}, '
      f'pattern {layout["sizes"]["strPattern"]}, project file {layout["sizes"]["strProjectFile"]} bytes')
