// Draws what tests/maschine_page.lua wrote, with the page's own stylesheet and pictures: maschine_shot.cjs <out folder> <picture.png> <name>...
// A stand-in for Maschine's own drawing: the font is another one, so widths are a guide only.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const [out, png, ...names] = process.argv.slice(2), dir = path.join(__dirname, '../maschine');
const rules = [...fs.readFileSync(dir + '/CircuitVSTPage.txt', 'utf8').matchAll(/^Label\.(\w+)(?:\[(\w+)=(\w+)\])? \{ (.*) \}$/gm)].map(m => ({ cls: m[1], a: m[2], v: m[3], p: Object.fromEntries(m[4].split(/;\s*/).filter(Boolean).map(x => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 2)])) }));
const pic = u => 'data:image/png;base64,' + fs.readFileSync(dir + '/pictures/' + u.match(/([^/]+)"\)/)[1]).toString('base64');
const draw = w => {
  if (!w.visible) return '';
  const p = {}; for (const pass of [0, 1]) for (const r of rules) if (r.cls === w.class && !!r.a == !!pass && (!r.a || w.attr[r.a] === r.v)) Object.assign(p, r.p);
  let s = `left:${w.x}px;top:${w.y}px;width:${p.width}px;height:${p.height}px;line-height:${p.height}px;`;
  if (p['font-size']) s += `font-size:${p['font-size']}px;text-align:${p['horizontal-alignment']};color:${p['foreground-color']};`;
  if (p.image) s += `background:url(${pic(p.image)}) 0 ${-(p['animation-index'] || 0) * p.height}px no-repeat;`;
  return `<div style="${s}">${w.text.replace(/</g, '&lt;')}</div>`;
};
(async () => {
  let h = `<style>body{margin:0;padding:14px;background:#d9dbdf;width:1008px;font-family:"Liberation Sans Narrow",Arial}h3{margin:6px 0;font-size:16px}.s{position:relative;width:480px;height:272px;overflow:hidden;background:#333}.s div{position:absolute;white-space:pre}.r{display:flex;gap:16px;padding:10px;background:#17181a;border-radius:8px;width:976px;margin-bottom:12px}</style>`;
  for (const n of names) { const W = JSON.parse(fs.readFileSync(`${out}/${n}.json`)); h += `<h3>${n}</h3><div class=r>` + [1, 2].map(i => `<div class=s>${W.filter(w => w.side === i).map(draw).join('')}</div>`).join('') + '</div>'; }
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1036, height: 400 }, deviceScaleFactor: +process.env.DPR || 1 }); await pg.setContent(h); await pg.screenshot({ path: png, fullPage: true }); await b.close();
})();
