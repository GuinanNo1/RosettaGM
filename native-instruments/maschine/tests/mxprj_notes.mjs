// Every note written into both Maschine templates must come back from the reader, in its pattern, with its
// position, length, pitch and velocity: node native-instruments/maschine/tests/mxprj_notes.mjs [seed]
// Some positions and lengths are set to the object id that follows them, which once hid those notes.
import { readFileSync } from 'node:fs';
import { fillProject } from '../js/m2ms-core.js';
import { readMxprj, _debug } from '../js/mxprj.js';

const data = (f) => readFileSync(new URL(`../data/${f}`, import.meta.url));
let seed = Number(process.argv[2] ?? 1);
const int = (a, b) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return a + Math.floor((seed / 2 ** 31) * (b - a + 1)); };
const sound = JSON.parse(data('mgm-zones.json'))['1'];
const zones = sound.zones.map((z) => ({ ...z, path: `Sounds/${z.file}` }));
let fail = 0;

for (const t of ['c2m', 'm2m']) {
  const template = new Uint8Array(data(`${t}-template.mxprj`)), plan = JSON.parse(data(`${t}-plan.json`));
  const length = t === 'c2m' ? 30720 : 122880;
  // Object id of the row that introduces NoteEvent. In group A's first list, note n's position is followed
  // by id first + 4n + 1, and its length by first + 4n + 4.
  const { rows } = _debug(template);
  const first = rows.findIndex((r) => Buffer.from(r).includes('DATA::NoteEvent'));
  const firstList = t === 'c2m' ? 1 : 0;       // Pattern 2 owns the file's first list in the c2m template
  for (const grid of [1, 120]) {
    const notes = (cap) => Array.from({ length: int(1, cap) },
      () => [int(0, length / grid - 1) * grid, int(0, 127), int(2, 127), int(1, 3840 / grid) * grid]).sort((a, b) => a[0] - b[0]);
    const groups = plan.groups.map((gp) => {
      const g = { name: sound.name, type: 2, zones, notes: [] };
      if (gp.patterns) g.patterns = gp.patterns.map((_, k) => ({ name: `P${k + 1}`, length, notes: notes(gp.cap) }));
      else g.notes = notes(gp.cap);
      return g;
    });
    const lists = (g) => g.patterns?.map((p) => p.notes) ?? [g.notes];
    if (grid === 1) {
      // first note away from 0, then position = id, length = id and both
      const at = (n) => first + 4 * n + 1;
      lists(groups[0])[firstList].splice(0, Infinity, [37, 36, 110, 120], [at(1), 40, 100, 240], [at(2), 41, 90, first + 12], [at(3), 42, 80, first + 16], [at(3) + 9, 43, 70, 60]);
    }
    const spec = { tempo: 120, length, name: 'Notes', groups };
    if (plan.scenes) spec.scenes = plan.scenes.map((_, i) => groups.map(() => i));
    const p = readMxprj(fillProject(template, plan, spec));
    let n = 0, bad = 0;
    const key = (l) => l.map((x) => x.join()).sort().join(' ');
    groups.forEach((g, gi) => lists(g).forEach((want, k) => {
      const got = (p.groups[gi]?.patterns[k]?.notes ?? []).filter((x) => x.pos < length).map((x) => [x.pos, x.note, x.vel, x.len]);
      n += want.length;
      if (key(got) !== key(want)) { bad++; console.log(`FAIL ${t} grid ${grid} group ${gi + 1} pattern ${k + 1}: ${got.length} of ${want.length} notes, or different ones`); }
    }));
    fail += bad;
    console.log(`${t} template, grid ${grid}: ${n} notes, ${bad ? `${bad} patterns wrong` : 'all read back'}`);
  }
}
process.exit(fail ? 1 : 0);
