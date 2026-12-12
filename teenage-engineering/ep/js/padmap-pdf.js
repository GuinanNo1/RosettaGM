// Pad maps as a PDF (Save as PDF, no print dialog): one A4 landscape page per map, the four
// groups as the EP's keypad (7 8 9 / 4 5 6 / 1 2 3 / . 0 ENTER), each pad with its sound and a
// second line (track, slot or mode). Plain PDF 1.4 with the standard Helvetica fonts, written
// here so no library is needed.
//
//   padMapPdf([{ title, subtitle, groups: [{ name: 'A', label, keys: { '7': [line1, line2], ... } }] }])
//   -> Uint8Array
export const KEYPAD = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', 'ENT'];

const W = 842, H = 595, M = 36;
// Helvetica widths are close enough at 0.5 em for wrapping; bold digits are about 0.56 em.
const width = (s, size) => s.length * size * 0.5;
// WinAnsi text: Latin-1 as it is, common punctuation mapped, anything else as '?'.
const ascii = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .replace(/…/g, '...').replace(/[^\x20-\xff]/g, '?');
const pdfStr = (s) => `(${ascii(s).replace(/[\\()]/g, (c) => `\\${c}`)})`;
const latin1 = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };

// Up to `max` lines of `s` that fit in `w` points at `size`.
function wrap(s, w, size, max) {
  const words = ascii(s).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (width(next, size) <= w || !cur) cur = next;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  if (lines.length > max) { lines.length = max; lines[max - 1] = `${lines[max - 1].replace(/\s*\S{0,3}$/, '')}...`; }
  return lines.map((l) => { while (width(l, size) > w && l.length > 4) l = `${l.slice(0, -4)}...`; return l; });
}

function page(map) {
  const ops = [];
  const text = (x, y, s, size, bold = false, grey = 0) => ops.push(`BT ${grey} g /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfStr(s)} Tj ET`);
  const rect = (x, y, w, h, fill = null, lw = 0.8) => ops.push(fill != null ? `${fill} g ${x} ${y} ${w} ${h} re f` : `0 G ${lw} w ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S`);
  text(M, H - M - 14, map.title, 16, true);
  if (map.subtitle) text(M, H - M - 30, map.subtitle, 9.5, false, 0.35);
  const top = H - M - 44, gap = 18;
  const gw = (W - 2 * M - gap) / 2, gh = (top - M - gap) / 2;
  (map.groups ?? []).forEach((g, i) => {
    if (!g) return;   // groups keep their keypad position (A B / C D) even when one is empty
    const gx = M + (i % 2) * (gw + gap), gy = top - Math.floor(i / 2) * (gh + gap) - gh;
    rect(gx, gy, gw, gh, null, 1.2);
    // Group heading: the letter in a dark box (no colour needed to tell groups apart).
    rect(gx, gy + gh - 22, 22, 22, 0.15);
    ops.push(`BT 1 g /F2 13 Tf ${(gx + 6.5).toFixed(1)} ${(gy + gh - 16).toFixed(1)} Td ${pdfStr(g.name)} Tj ET`);
    text(gx + 30, gy + gh - 15, g.label ?? `Group ${g.name}`, 11, true);
    const pad = 6, kw = (gw - 2 * pad - 2 * 4) / 3, kh = (gh - 28 - pad - 3 * 4) / 4;
    KEYPAD.forEach((k, n) => {
      const kx = gx + pad + (n % 3) * (kw + 4), ky = gy + gh - 28 - (Math.floor(n / 3) + 1) * (kh + 4) + 4;
      const lines = g.keys?.[k];
      rect(kx, ky, kw, kh, null, lines ? 0.8 : 0.3);
      if (k === '.') ops.push(`${lines ? 0 : 0.6} g ${(kx + 6).toFixed(1)} ${(ky + kh - 10).toFixed(1)} 2.6 2.6 re f`);   // the dot key, drawn so it can't be missed
      else text(kx + 4, ky + kh - 11, k, 9, true, lines ? 0 : 0.6);
      if (!lines) return;
      let y = ky + kh - 22;
      for (const l of wrap(lines[0], kw - 8, 8.5, 2)) { text(kx + 4, y, l, 8.5, false); y -= 10; }
      if (lines[1]) for (const l of wrap(lines[1], kw - 8, 7, 2)) { text(kx + 4, y, l, 7, false, 0.4); y -= 8.5; }
    });
  });
  if (map.footer) text(M, M - 16, map.footer, 7.5, false, 0.45);
  return ops.join('\n');
}

export function padMapPdf(maps) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add(null), pages = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  for (const m of maps) {
    const content = page(m);
    const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`));
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objs[pages - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return latin1(out);
}

// A pad map from an EP writer report (report.pads: { pad: 'A7', sample, track, trackName, mode, slot }).
export function mapFromReport(report, { title, subtitle, footer, second } = {}) {
  const groups = ['A', 'B', 'C', 'D'].map((name) => {
    const mine = report.pads.filter((p) => p.pad[0] === name);
    if (!mine.length) return null;
    const keys = {};
    for (const p of mine) keys[p.pad.slice(1)] = [p.sample, second ? second(p) : `${p.trackName ?? `Track ${p.track}`}${p.mode === 'key' ? ' - key' : ''}`];
    return { name, keys };
  });
  return { title: title ?? report.name, subtitle, footer, groups };
}
