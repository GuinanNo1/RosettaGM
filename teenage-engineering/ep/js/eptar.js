// Minimal tar reader and writer for EP project archives (/projects/Pxx.tar inside a
// .pak or .ppak). The EP sample tool writes old-style (v7) headers: name, mode, zero
// owner and times, an unpadded octal size and checksum, type '0' (file) or '5' (folder),
// and no 'ustar' magic. We write the same, folders first, in the order the device uses.
// Written from our own reading of device backups (teenage-engineering/ep/docs/ep-file-formats.md).

const BLOCK = 512;
const enc = new TextEncoder();
const dec = new TextDecoder('ascii');

// Read a tar into an array of { name, type: 'file' | 'dir', data }.
export function readTar(bytes) {
  const d = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = [];
  let off = 0;
  while (off + BLOCK <= d.length) {
    const h = d.subarray(off, off + BLOCK);
    if (h.every((b) => b === 0)) break;
    const name = dec.decode(h.subarray(0, 100)).replace(/\0.*$/s, '');
    const size = parseInt(dec.decode(h.subarray(124, 136)).replace(/[\0 ].*$/s, '') || '0', 8);
    const type = h[156] === 0x35 ? 'dir' : 'file';
    out.push({ name, type, data: d.slice(off + BLOCK, off + BLOCK + size) });
    off += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}

function header(name, size, dir) {
  const h = new Uint8Array(BLOCK);
  h.set(enc.encode(name).subarray(0, 99), 0);
  h.set(enc.encode(dir ? '0000755' : '0000644'), 100);
  h.set(enc.encode(size.toString(8)), 124);
  h[156] = dir ? 0x35 : 0x30;
  h.fill(0x20, 148, 156);                       // checksum counts its own field as spaces
  let sum = 0;
  for (const b of h) sum += b;
  h.fill(0, 148, 156);
  h.set(enc.encode(sum.toString(8)), 148);
  h[148 + sum.toString(8).length + 1] = 0x20;   // "3722\0 " as the device writes it
  return h;
}

// entries: [{ name, data?: Uint8Array }]; a name without data is a folder.
export function writeTar(entries) {
  const parts = [];
  for (const e of entries) {
    const dir = !e.data;
    parts.push(header(e.name, dir ? 0 : e.data.length, dir));
    if (!dir) {
      const padded = new Uint8Array(Math.ceil(e.data.length / BLOCK) * BLOCK);
      padded.set(e.data);
      parts.push(padded);
    }
  }
  parts.push(new Uint8Array(BLOCK * 2));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
