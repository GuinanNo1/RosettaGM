// S-1 pattern files from a folder or file picker (or a drop), for s1DECK and s1_2MIDI.
import { isPattern, readPattern } from './s1-pattern.js?v=20261224s1';

// Map slot (0-63) -> { pat, text }. Only files named as the S-1 names them count; when a pick holds
// more than one folder of patterns (BACKUP beside RESTORE, say), the BACKUP one is used.
export async function readFiles(files) {
  const found = [];
  for (const f of files) {
    const path = f.webkitRelativePath || f.name, k = path.match(/(?:^|\/)S1_PTN([1-4])-(\d\d)[^/]*\.PRM$/i);
    if (!k || +k[2] < 1 || +k[2] > 16) continue;
    found.push({ f, dir: path.slice(0, path.lastIndexOf('/') + 1), slot: (+k[1] - 1) * 16 + +k[2] - 1 });
  }
  const dirs = [...new Set(found.map((x) => x.dir))];
  const dir = dirs.find((d) => /(^|\/)BACKUP\/$/i.test(d)) ?? dirs[0];
  const m = new Map();
  for (const x of found.filter((y) => y.dir === dir)) {
    const text = await x.f.text();
    if (isPattern(text)) m.set(x.slot, { pat: readPattern(text, x.slot), text });
  }
  return m;
}
