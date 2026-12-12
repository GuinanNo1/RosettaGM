// Circuit2Circuit Rhythm -> Tracks, step 1: the layout-keeping Tracks writer
// (js/c2c/tracks.js buildTracksLayoutProject), checked two ways:
//   - a Circuit Tracks project as its own plan: written and read back, every scene, chain,
//     pattern setting, hit, automation lock, patch, drum sample and mix value must match;
//   - a Circuit Rhythm project with a fixed test routing (tracks 1-4 -> Synth 1, Synth 2,
//     MIDI 1, MIDI 2 as notes; 5-8 -> Drum 1-4 with their samples): layout, hits and mix
//     read back as written. (The real routing is planRhythmToTracks, step 2.)
// Run from novation/circuit/: node tests/c2c_tracks_layout.mjs <pack>[@project]... [--out dir]
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { loadPack } from '../js/pack.js';
import { projectChoices } from '../js/packsong.js';
import { songOf } from '../js/song.js';
import { sourceMix } from '../js/m2r/mix.js';
import { buildTracksLayoutProject } from '../js/c2c/tracks.js';
import { writeZip } from '../js/vendor/zip.js';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const outDir = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const template = ab(readFileSync('data/Empty.ncs'));
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; if (fails < 60) console.log('FAIL', m); } };

// Read a project back by wrapping it in a one-project Tracks pack.
async function readBack(bytes) {
  const index = { name: 'T', color: 'blue', product: 'circuit-tracks', version: '2.0',
    projects: Array.from({ length: 64 }, (_, i) => ({ name: i ? '' : 'T', url: `projects/project_${i}.ncs` })),
    samples: Array.from({ length: 64 }, (_, i) => ({ name: '', url: `samples/sample_${i}.wav` })),
    patches: Array.from({ length: 128 }, (_, i) => ({ name: '', url: `patches/patch_${i}.syx` })) };
  const zip = await writeZip([{ name: 'index.json', data: new TextEncoder().encode(JSON.stringify(index)) }, { name: 'projects/project_0.ncs', data: bytes }]);
  const u8 = new Uint8Array(await zip.arrayBuffer());
  const pack = await loadPack(ab(u8), 'x.circuittrackspack');
  return { pack, entry: pack.projects[0], song: songOf(pack, pack.projects[0]) };
}

const hitKey = (h, drum) => drum ? `${h.micro}/${h.vel}/${h.sample}` : `${h.micro}/${h.note}/${h.vel}/${h.gate}/${h.tie}`;
const sameHits = (a, b, drum) => a.map((h) => hitKey(h, drum)).sort().join() === b.map((h) => hitKey(h, drum)).sort().join();

function checkLayout(label, plan, song) {
  ok(song.tempo === plan.tempo, `${label}: tempo ${song.tempo} vs ${plan.tempo}`);
  ok(song.sceneChain.start === plan.sceneChain.start && song.sceneChain.end === plan.sceneChain.end, `${label}: scene chain`);
  ok((song.muteRecall ? 1 : 0) === (plan.muteRecall ? 1 : 0), `${label}: mute recall`);
  plan.scenes.forEach((sc, s) => {
    if (!sc.used || s === 0) return;   // scene 1's stored flag is the timing spare byte
    ok(song.scenes[s].used, `${label}: scene ${s + 1} used`);
    ok(song.scenes[s].mask === sc.mask, `${label}: scene ${s + 1} mutes ${song.scenes[s].mask} vs ${sc.mask}`);
    sc.chains.forEach((c, t) => ok(song.scenes[s].chains[t].start === c.start && song.scenes[s].chains[t].end === c.end, `${label}: scene ${s + 1} track ${t + 1} chain`));
  });
  plan.tracks.forEach((tr, t) => {
    if (!tr) return;
    tr.patterns.forEach((pat, p) => {
      const b = song.tracks[t].patterns[p];
      ok(b.start === pat.start && b.end === pat.end && b.rate === pat.rate && b.dir === pat.dir, `${label}: track ${t + 1} pattern ${p + 1} settings`);
    });
  });
}

function checkMix(label, back, mix, plan) {
  const m2 = sourceMix(back.entry.project, 'circuit-tracks');
  ok(m2.reverb.preset === mix.reverb.preset && m2.delay.preset === mix.delay.preset, `${label}: FX presets`);
  ok(m2.reverb.values.join() === mix.reverb.values.join() && m2.delay.values.join() === mix.delay.values.join(), `${label}: FX values`);
  ok(m2.fxOff === !!mix.fxOff, `${label}: FX off`);
  plan.tracks.forEach((tr, t) => {
    if (!tr) return;
    const w = mix.tracks[tr.src[0]], g = m2.tracks[t];
    ok(g.level === w.level && g.pan === w.pan, `${label}: track ${t + 1} level/pan ${g.level}/${g.pan} vs ${w.level}/${w.pan}`);
    if (t !== 2 && t !== 3) ok(g.rsend === w.rsend && g.dsend === w.dsend, `${label}: track ${t + 1} sends ${g.rsend}/${g.dsend} vs ${w.rsend}/${w.dsend}`);
    if (t < 2) {
      const lane = w.sc ? plan.tracks.findIndex((x, k) => k >= 4 && x?.src[0] === w.sc.source) : -1;
      if (lane < 0) ok(!g.sc, `${label}: track ${t + 1} sidechain off`);
      else ok(g.sc && g.sc.preset === w.sc.preset && g.sc.source === lane && g.sc.values.join() === w.sc.values.join(), `${label}: track ${t + 1} sidechain ${JSON.stringify(g.sc)} vs ${JSON.stringify(w.sc)} on lane ${lane}`);
    }
  });
}

// ---- 1. A Tracks project as its own plan
async function tracksIdentity(src, entry, label) {
  const song = songOf(src, entry);
  const proj = entry.project;
  const plan = {
    tempo: song.tempo, swing: song.swing, swingRate: song.swingRate, muteRecall: proj.muteRecall,
    scenes: song.scenes.map((s) => ({ used: s.used, mask: s.mask, chains: s.chains })),
    sceneChain: song.sceneChain,
    tracks: song.tracks.map((tr, t) => ({
      kind: tr.kind, src: [t],
      patch: t < 2 ? { slot: proj.patchSlots[t], data: t ? proj.synth2Patch : proj.synth1Patch } : null,
      defaultSample: t >= 4 ? proj.defaultDrums[t - 4] : null,
      pitch: t >= 4 ? proj.drumConfigs[t - 4].pitch : null,
      drum: t >= 4 ? { decay: proj.drumConfigs[t - 4].decay, distortion: proj.drumConfigs[t - 4].distortion, eq: proj.drumConfigs[t - 4].eq } : null,
      patterns: tr.patterns.map((pat, p) => ({ ...pat, paramLocks: proj.patterns[t][p].paramLocks ?? null })),
    })),
  };
  const mix = sourceMix(proj, 'circuit-tracks');
  const out = buildTracksLayoutProject(plan, template, { title: song.name, color: proj.color, mix });
  const back = await readBack(out.bytes);
  const bp = back.entry.project;
  checkLayout(label, plan, back.song);
  checkMix(label, back, mix, plan);
  ok(bp.color === proj.color, `${label}: colour`);
  ok(bp.patchSlots.join() === proj.patchSlots.join(), `${label}: patch slots`);
  ok(Buffer.compare(Buffer.from(bp.synth1Patch), Buffer.from(proj.synth1Patch)) === 0 && Buffer.compare(Buffer.from(bp.synth2Patch), Buffer.from(proj.synth2Patch)) === 0, `${label}: project patches`);
  ok(bp.defaultDrums.join() === proj.defaultDrums.join(), `${label}: default drums ${bp.defaultDrums} vs ${proj.defaultDrums}`);
  const knobs = (c) => [c.pitch, c.decay, c.distortion, c.eq].join('/');
  ok(bp.drumConfigs.map(knobs).join() === proj.drumConfigs.map(knobs).join(), `${label}: drum knobs ${bp.drumConfigs.map(knobs)} vs ${proj.drumConfigs.map(knobs)}`);
  let steps = 0, bad = 0, locks = 0, badLocks = 0;
  for (let t = 0; t < 8; t++) for (let p = 0; p < 8; p++) {
    const a = song.tracks[t].patterns[p], b = back.song.tracks[t].patterns[p];
    for (let i = 0; i < 32; i++) {
      if (!a.steps[i].hits.length && !b.steps[i].hits.length) continue;
      steps++;
      if (!sameHits(a.steps[i].hits, b.steps[i].hits, t >= 4) || a.steps[i].prob !== b.steps[i].prob) {
        if (++bad <= 3) console.log('  diff', label, t + 1, p + 1, i, JSON.stringify(a.steps[i]), JSON.stringify(b.steps[i]));
      }
    }
    const la = JSON.stringify(proj.patterns[t][p].paramLocks ?? {}), lb = JSON.stringify(bp.patterns[t][p].paramLocks ?? {});
    if (la !== '{}') locks++;
    if (la !== lb) badLocks++;
  }
  ok(bad === 0, `${label}: ${bad} of ${steps} steps differ`);
  ok(badLocks === 0, `${label}: automation differs on ${badLocks} patterns`);
  console.log(`${label}: identity, ${steps} steps, ${locks} patterns with automation`);
  return out;
}

// ---- 2. A Rhythm project with a fixed test routing
async function rhythmRouting(src, entry, label) {
  const song = songOf(src, entry);
  const proj = entry.project;
  // Sample slots: the project's samples renumbered from 0 (a Tracks pack has 64 slots).
  const slotMap = new Map();
  const slot = (s) => { if (!slotMap.has(s)) slotMap.set(s, slotMap.size % 64); return slotMap.get(s); };
  const plan = {
    tempo: song.tempo, swing: song.swing, swingRate: song.swingRate, muteRecall: proj.muteRecall,
    scenes: song.scenes.map((s) => ({ used: s.used, mask: s.mask, chains: s.chains })),
    sceneChain: song.sceneChain,
    tracks: song.tracks.map((tr, t) => {
      const drum = t >= 4;
      return {
        kind: drum ? 'drum' : t < 2 ? 'synth' : 'midi', src: [t],
        defaultSample: drum ? slot(tr.defaultSample) : null,
        pitch: drum ? proj.trackTunes[t] : null,
        patterns: tr.patterns.map((pat) => ({
          start: pat.start, end: pat.end, rate: pat.rate, dir: pat.dir,
          steps: pat.steps.map((st) => ({ prob: st.prob, hits: st.hits.map((h) => ({ ...h, sample: drum ? slot(h.sample) : null })) })),
        })),
      };
    }),
  };
  const mix = sourceMix(proj, 'circuit-rhythm');
  const out = buildTracksLayoutProject(plan, template, { title: song.name, color: proj.color, mix });
  const back = await readBack(out.bytes);
  checkLayout(label, plan, back.song);
  checkMix(label, back, mix, plan);
  ok(back.entry.project.drumConfigs.map((c) => c.pitch).join() === proj.trackTunes.slice(4).join(), `${label}: drum pitch from Tune`);
  let steps = 0, bad = 0, tied = 0;
  plan.tracks.forEach((tr, t) => tr.patterns.forEach((pat, p) => {
    const b = back.song.tracks[t].patterns[p];
    // Notes longer than 16 steps come back as a tied note plus its continuation: compare the
    // notes that start on each step, with gates summed over the tie.
    for (let i = 0; i < 32; i++) {
      const want = pat.steps[i].hits;
      if (!want.length) continue;
      steps++;
      let got = b.steps[i].hits;
      if (t < 4) {
        got = got.map((h) => {
          let gate = h.gate, at = i, cur = h;
          while (cur.tie && at + 16 < 32) {
            at += 16;
            cur = b.steps[at].hits.find((x) => x.note === h.note && x.micro === h.micro);
            if (!cur) break;
            gate += cur.gate; tied++;
          }
          return { ...h, gate, tie: false };
        });
        // continuations of earlier ties are not this step's own notes
        if (i >= 16) got = got.filter((h) => !pat.steps[i - 16].hits.some((x) => x.note === h.note && x.micro === h.micro && x.gate > 96));
        const wantCapped = want.map((h) => ({ ...h, gate: Math.min(h.gate, 96 * Math.ceil((32 - i) / 16)), tie: false }));
        if (!sameHits(wantCapped.slice(0, 6), got, false)) { if (++bad <= 3) console.log('  diff', label, t + 1, p + 1, i, JSON.stringify(wantCapped), JSON.stringify(got)); }
      } else {
        const exp = want.map((h) => ({ ...h, vel: want[0].vel, sample: want[0].sample }));
        if (!sameHits(exp, got, true)) { if (++bad <= 3) console.log('  diff', label, t + 1, p + 1, i, JSON.stringify(exp), JSON.stringify(got)); }
      }
    }
  }));
  ok(bad === 0, `${label}: ${bad} of ${steps} steps differ`);
  console.log(`${label}: rhythm routing, ${steps} steps, ${tied} tied continuations, ${slotMap.size} samples`);
  return out;
}

for (const arg of args) {
  const [f, at] = arg.split('@');
  const src = await loadPack(ab(readFileSync(f)), f);
  const entries = at ? [src.projects[Number(at) - 1]] : projectChoices(src);
  for (const entry of entries) {
    const label = `${basename(f).replace(/\.circuit\w+pack$/, '')}@${entry.slot + 1}`;
    const out = src.product === 'circuit-rhythm' ? await rhythmRouting(src, entry, label) : await tracksIdentity(src, entry, label);
    if (outDir) writeFileSync(`${outDir}/${label.replace('@', ' ')}.ncs`, out.bytes);
  }
}
// ---- 3. Long notes: tied 16 steps on while the pattern has room, else cut at 16 steps
{
  const empty = () => ({ start: 0, end: 31, rate: 3, dir: 0, steps: Array.from({ length: 32 }, () => ({ prob: 7, hits: [] })) });
  const pat = empty();
  pat.steps[2].hits = [{ micro: 1, note: 60, vel: 90, gate: 150 }];
  pat.steps[20].hits = [{ micro: 0, note: 64, vel: 80, gate: 200 }];
  const scenes = Array.from({ length: 16 }, (_, s) => ({ used: s === 0, mask: 0, chains: Array.from({ length: 8 }, () => ({ start: 0, end: 0 })) }));
  const plan = { tempo: 120, swing: 50, muteRecall: 0, scenes, sceneChain: { start: 0, end: 0 },
    tracks: [{ kind: 'synth', src: [0], patterns: [pat] }, null, null, null, null, null, null, null] };
  const back = await readBack(buildTracksLayoutProject(plan, template, { title: 'Ties' }).bytes);
  const st = back.song.tracks[0].patterns[0].steps;
  const h = (i) => st[i].hits.map((x) => `${x.note}/${x.micro}/${x.gate}/${x.tie ? 'tie' : ''}`).join();
  ok(h(2) === '60/1/96/tie' && h(18) === '60/1/54/', `ties: step 3 ${h(2)}, step 19 ${h(18)}`);
  ok(h(20) === '64/0/96/', `ties: no room, cut at 16 steps: ${h(20)}`);
}

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
