// EP_GM starter layouts and the custom project as the EP writer's song: shared by the EP_GM pack
// page (custom project builder), the full backup (epgm-backup.js) and the tests.
export const GROUPS = ['A', 'B', 'C', 'D'];
export const PADS = 12;
const num = (p) => String(p).padStart(3, '0');
// A kit's 12 pads, as slots of its 16 sounds: kick, snare, both rim/claps, both closed hats, both
// open hats (Ride on most kits), both toms, cymbal and percussion.
export const KIT_PADS = [0, 1, 2, 10, 3, 11, 4, 12, 5, 13, 6, 7];
export const STARTERS = {
  band: { label: 'Band and synths, two kits', groups: [
    { kind: 'inst', programs: [1, 5, 17, 25, 28, 34, 49, 62, 66, 74, 90, 82] },
    { kind: 'inst', programs: [39, 40, 81, 82, 85, 87, 89, 91, 95, 51, 63, 55] },
    { kind: 'kit', kit: 0 }, { kind: 'kit', kit: 4 }] },
  orchestra: { label: 'Orchestra', groups: [
    { kind: 'inst', programs: [41, 42, 43, 44, 49, 50, 46, 47, 45, 53, 54, 56] },
    { kind: 'inst', programs: [57, 58, 59, 61, 60, 69, 70, 71, 72, 74, 73, 48] },
    { kind: 'inst', programs: [1, 7, 9, 10, 12, 13, 14, 15, 20, 47, 109, 113] },
    { kind: 'kit', kit: 7 }] },
  empty: { label: 'Empty: add your own', groups: GROUPS.map(() => ({ kind: 'inst', programs: [] })) },
};

// The starter project as the EP writer's song: one track per instrument pad (key mode) and one
// per kit; a 16-bar scene in which each group plays its pads in turn, a beat each (A in bars
// 1-4, B in 5-8 and so on), so every pad has a note to start from.
export function starterSong(groups, gm, drums, loadFile) {
  const PPQ = 96, BAR = PPQ * 4;
  const tracks = [], sounds = [], hits = [], groupOf = [];
  groups.forEach((g, gi) => {
    let beat = 0;
    if (g.kind === 'kit') {
      const kit = drums.kits[g.kit];
      const t = tracks.length;
      tracks.push({ name: `${kit.name} kit`, level: 100, pan: 64, reverb: 0, delay: 0, length: 127, mono: false, kind: 'drum' });
      groupOf.push(gi);
      for (const s of KIT_PADS) {
        const snd = kit.sounds[s];
        sounds.push({ name: `${kit.name} ${snd.hit}`, load: () => loadFile(snd.file) });
        hits.push({ track: t, sound: sounds.length - 1, tick: gi * 4 * BAR + beat++ * PPQ, note: null, vel: 100 });
      }
      return;
    }
    for (const p of g.programs.slice(0, PADS)) {
      const inst = gm.instruments.find((i) => i.program === p);
      const t = tracks.length;
      tracks.push({ name: inst.name, level: 100, pan: 64, reverb: 0, delay: 0, length: 127, mono: false, kind: 'midi' });
      groupOf.push(gi);
      sounds.push({ name: `EP_GM ${num(p)} ${inst.name}`, gm: p, load: () => loadFile(inst.file) });
      hits.push({ track: t, sound: sounds.length - 1, tick: gi * 4 * BAR + beat++ * PPQ, note: 60, vel: 100, dur: PPQ * 0.9 });
    }
  });
  return { song: { name: 'EP_GM starter', tempo: 120, ppq: PPQ, tracks, sounds, hits, sections: [{ id: 0, label: 'Scene 1', tick: 0, length: 16 * BAR }], fxOff: true }, groups: groupOf };
}
