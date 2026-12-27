#!/bin/sh
# Builds traxmove-module.tar.gz for the Move. Run on 64-bit ARM Linux with an old C library (Debian 11: the
# Move's own is older than a current desktop Linux has), or set CXX to a cross compiler:
#   sh schwung/build.sh <folder for the result>          (from novation/circuit/vst/)
set -e
cd "$(dirname "$0")/.."; OUT=${1:-build-schwung}; D=$OUT/traxmove; mkdir -p "$D/packs"
${CXX:-g++} -std=c++17 -shared -fPIC -Wall -fvisibility=hidden -O3 -ffast-math -fno-finite-math-only -mcpu=cortex-a72 -pthread \
  schwung/module.cpp core/synth.cpp core/pack.cpp core/mixer.cpp core/rhythmfx.cpp core/engine.cpp core/names.cpp core/builtin.gen.cpp \
  -static-libstdc++ -static-libgcc -Wl,--exclude-libs,ALL -Wl,--no-undefined -s -o "$D/dsp.so"
cp schwung/module.json schwung/help.json "$D/"; cp ../../../LICENSE "$D/LICENSE.txt"
{ cat THIRD-PARTY-LICENSES.txt; printf '\n\nSchwung (plugin interface)\n==========================\n\n'; cat schwung/LICENSE-schwung.txt; } > "$D/THIRD-PARTY-LICENSES.txt"
echo "Put .circuittrackspack and .circuitrhythmpack files here." > "$D/packs/README.txt"
tar -C "$OUT" --owner=0 --group=0 -czf "$OUT/traxmove-module.tar.gz" traxmove; ls -l "$OUT/traxmove-module.tar.gz"
