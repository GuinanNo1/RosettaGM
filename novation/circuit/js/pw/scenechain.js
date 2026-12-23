// Scene chains with a mouse, for Mixer view of TracksDECK and RhythmDECK. On the hardware you hold
// the first scene and press the last; one mouse pointer can't, so: double-click the first scene
// (it flashes, waiting), then click or double-click the last. The first click of a double-click
// still plays the scene at once. Clicking the waiting scene again, or Esc, leaves it on its own.
const DOUBLE_MS = 400; // as the double-clicks in roll.js and rgrid.js

export class SceneChainPick {
  constructor() { this.cancel(); }
  cancel() { this.first = null; this.entry = null; this.last = null; }
  // The scene waiting for the chain's last scene, or null. Opening another project drops it.
  waiting(pp) { return this.first != null && this.entry === pp?.entry ? this.first : null; }
  prompt(pp) {
    const i = this.waiting(pp);
    return i == null ? '' : `Chain from scene ${i + 1}: click the last scene. Click scene ${i + 1} again or press Esc to cancel.`;
  }
  // A plain click on scene i of project pp. Returns a message to show, or null.
  press(pp, i, now = performance.now()) {
    const first = this.waiting(pp);
    const again = this.last?.i === i && this.last.entry === pp.entry && now - this.last.at < DOUBLE_MS;
    const ended = again && this.last.ended;
    this.last = { i, entry: pp.entry, at: now, ended };
    if (ended) return null; // the second click of a double-click on the last scene
    if (first == null) {
      if (!again) { pp.selectScene(i); return null; }
      this.first = i; // already playing: don't start it again
      this.entry = pp.entry;
      return null; // the prompt and the panel's display say what to do next
    }
    if (i === first && again) return null; // a third quick click
    this.first = null;
    this.last.ended = true;
    if (i === first) return `Scene ${i + 1} plays on its own.`;
    if (pp.scene !== first || pp.custom) pp.selectScene(first);
    pp.selectScene(i, { chain: true });
    return `Scenes ${pp.sceneChain.start + 1}–${pp.sceneChain.end + 1} chained. Click a scene to play it on its own. Save keeps the chain.`;
  }
}
