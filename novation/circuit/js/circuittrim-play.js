// CircuitTrim's project preview: plays one project of a loaded pack at a time, on TracksDECK's
// player (js/pw/project.js) or RhythmDECK's (js/rd/rproject.js). A player is only fetched the first
// time a project is played, so the page itself stays small.

// The same ?v= as js/tracksdeck.js and js/rhythmdeck.js use, so a browser keeps one copy.
const PLAYERS = {
  'circuit-tracks': async (onChange) => {
    const [{ ProjectPlayer }, { initPatch }] = await Promise.all([import('./pw/project.js?v=20261226ph'), import('./pw/params.js?v=20261114s')]);
    // No `original` patch: each synth plays the project's own copy of its patch, as the hardware does.
    const init = initPatch();
    return new ProjectPlayer({ patchBytes: () => init, patchName: () => '', original: () => null, onChange });
  },
  'circuit-rhythm': async (onChange) => {
    const { RhythmProject } = await import('./rd/rproject.js?v=20261224g');
    return new RhythmProject({ onChange });
  },
};

// A pack as the DECK players expect it. pack.sounds comes from readSounds (js/packmerge.js).
function deckPack(pack) {
  const files = new Map();
  for (const [slot, s] of pack.sounds.samples) files.set(pack.samples[slot].url, s.bytes);
  return { index: pack.index, files, patches: pack.patches.map(() => null), projectList: pack.projects.map((p) => ({ ...p })) };
}

/** changed(): called when a project starts loading, plays or stops. failed(message, pack, slot). */
export function setupPreview({ changed, failed }) {
  const players = new Map(), decks = new WeakMap();
  let now = null;                 // { pack, slot, playing }: playing is false while it loads
  let queue = Promise.resolve();  // loads run one after the other: a player holds one project's samples

  // The player stopped by itself (not by stop() here).
  const onChange = () => { if (now?.playing && !players.get(now.pack.product)?.playing) { now = null; changed(); } };

  function stop() {
    if (!now) return;
    now = null;
    for (const p of players.values()) p.stop();
    changed();
  }

  async function start(mine) {
    if (mine !== now) return;
    const { pack, slot } = mine;
    try {
      let player = players.get(pack.product);
      if (!player) players.set(pack.product, player = await PLAYERS[pack.product](onChange));
      if (mine !== now) return;
      if (!decks.has(pack)) decks.set(pack, deckPack(pack));
      if (!await player.load(decks.get(pack), slot)) throw new Error('there is nothing to play in it');
      if (mine !== now) return;
      await player.play();
      if (mine !== now) { player.stop(); return; }
      mine.playing = true;
      changed();
    } catch (err) {
      if (mine !== now) return;
      stop();
      failed(err.message, pack, slot);
    }
  }

  return {
    /** Play this project from the top, or stop it if it is the one playing. */
    toggle(pack, slot) {
      const same = now?.pack === pack && now.slot === slot;
      stop();
      if (same) return;
      now = { pack, slot, playing: false };
      changed();
      // Safari only lets sound start during the click itself.
      players.get(pack.product)?.player.ensure()?.resume();
      const mine = now;
      queue = queue.then(() => start(mine));
    },
    stop,
    /** 'playing', 'loading' or '' */
    state: (pack, slot) => (now?.pack === pack && now.slot === slot ? (now.playing ? 'playing' : 'loading') : ''),
    get pack() { return now?.pack ?? null; },
  };
}
