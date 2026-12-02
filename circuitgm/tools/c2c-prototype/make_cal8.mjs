// Calibration set 8: chorus and oscillator mixing (TracksDECK engine fix). One change per patch.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { P, initPatch } from '/home/claude/repo/circuitgm/js/pw/params.js';
import { openPack } from '/home/claude/repo/circuitgm/js/pw/packio.js';
const OUT = '/home/claude/cal8/cal8';
const syx = (b) => Uint8Array.from([0xF0, 0x00, 0x20, 0x29, 0x01, 0x64, 0x00, 0x00, 0x00, ...b, 0xF7]);
const NAME_AT = 0;   // patch name: first 16 bytes
function make(group, name, base, set) {
  const b = base.slice();
  for (const [k, v] of Object.entries(set)) { if (!P[k]) throw new Error('no param ' + k); b[P[k].a] = v; }
  const label = name.slice(0, 16).padEnd(16, ' ');
  for (let i = 0; i < 16; i++) b[NAME_AT + i] = label.charCodeAt(i);
  mkdirSync(`${OUT}/${group}`, { recursive: true });
  writeFileSync(`${OUT}/${group}/${name}.syx`, syx(b));
  list.push(`${group}/${name}: ${Object.entries(set).map(([k, v]) => `${k}=${v}`).join(', ') || '(base)'}`);
}
const list = [];
const init = initPatch();
const base = { ...{} };
const B = init.slice();
// common: one saw oscillator, open filter, full sustain, short release, chorus centred but off
const common = { osc2_level: 0, chorus_level: 0, chorus_type: 1, chorus_rate: 51, chorus_depth: 64, chorus_delay: 64, chorus_feedback: 64 };
for (const [k, v] of Object.entries(common)) B[P[k].a] = v;
// --- ch: chorus on a saw (pitch smearing and comb sweep) and a sine (pure pitch wobble)
make('ch', 'ch_off', B, {});
for (const l of [32, 64, 96, 127]) make('ch', `ch_lvl${l}`, B, { chorus_level: l });
for (const d of [0, 27, 127]) make('ch', `ch_dep${d}`, B, { chorus_level: 127, chorus_depth: d });
for (const r of [10, 51, 100]) make('ch', `ch_rate${r}`, B, { chorus_level: 127, chorus_rate: r });
for (const d of [0, 29, 127]) make('ch', `ch_dly${d}`, B, { chorus_level: 127, chorus_delay: d });
for (const f of [0, 127]) make('ch', `ch_fb${f}`, B, { chorus_level: 127, chorus_feedback: f });
make('ch', 'ch_sine_off', B, { osc1_wave: 0 });
make('ch', 'ch_sine127', B, { osc1_wave: 0, chorus_level: 127 });
// --- osc: two oscillators mixed, chorus off
const two = { osc1_level: 64, osc2_level: 64 };
make('osc', 'osc_saw_0c', B, { ...two });
make('osc', 'osc_saw_1c', B, { ...two, osc1_cents: 65 });
make('osc', 'osc_saw_5c', B, { ...two, osc1_cents: 69 });
make('osc', 'osc_w12', B, { osc1_wave: 12, osc1_interpolate: 127 });
make('osc', 'osc_w2pw63', B, { osc1_wave: 2, osc1_interpolate: 127, osc1_pw: 63 });
make('osc', 'osc_junoosc', B, { osc1_wave: 12, osc1_interpolate: 127, osc1_cents: 65, osc1_level: 65, osc2_wave: 2, osc2_interpolate: 127, osc2_pw: 63, osc2_level: 63 });
// --- juno: the real patch, with its chorus off, and with chorus depth 0
const pk = await openPack((() => { const b = readFileSync('/tmp/Voodoo_DL.circuittrackspack'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); })(), 'x');
const J = pk.patches[33];
make('juno', 'juno', J, {});
make('juno', 'juno_ch0', J, { chorus_level: 0 });
make('juno', 'juno_dep0', J, { chorus_depth: 0 });
writeFileSync('/home/claude/cal8/patches.txt', list.join('\n') + '\n');
console.log(list.length, 'patches'); console.log(list.join('\n'));
