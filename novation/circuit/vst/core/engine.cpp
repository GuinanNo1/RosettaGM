#include "engine.hpp"
#include <map>

namespace cvst {
// ------------------------------------------------------------------ songs
std::shared_ptr<const Song> makeSong(std::shared_ptr<const Pack> pack, int slot, float sr) {
  auto s = std::make_shared<Song>(); s->pack = pack; s->slot = slot;
  if (!parseProject(*pack, slot, s->p)) s->p = blankProject(*pack);
  const Project& p = s->p;
  for (const auto& tr : p.pat) for (const auto& k : tr) for (const auto& st : k.step) if (st.n) s->empty = false;
  s->order = songOrder(p); s->song = layOut(p, s->order);
  for (int i = 0; i < 16; i++) s->scene[i] = layOut(p, {i});
  for (int t = 0; t < 8; t++) {
    s->mainSound[t] = p.sound[t];
    if (p.kind[t] != T_DRUM && p.kind[t] != T_SAMPLE) continue;
    std::map<int, int> n; for (const Event& e : s->song.ev) if (e.type == Event::NOTE && e.track == t) n[e.sample >= 0 ? e.sample : p.sound[t]]++;
    int best = 0; for (auto& kv : n) if (kv.second > best) { best = kv.second; s->mainSound[t] = kv.first; }
  }
  if (p.rhythm) s->tail = makeTail(p.reverb[0], p.reverb[1], p.reverb[2], sr); else s->reverb = makeReverb(p.reverb[0], p.reverb[1], p.reverb[2], sr);
  return s;
}

// ------------------------------------------------------------------ set-up
Engine::Engine() {
  for (int i = 0; i < PR_COUNT; i++) par_[i].store(paramInfo(i).def);
  for (int t = 0; t < 8; t++) { peak[t] = 0; hits[t] = 0; lit[t] = -1; }
}
void Engine::prepare(float sr) {
  sr_ = sr; for (Synth& s : synth_) s.prepare(sr);
  for (auto& t : v_) for (Voice& v : t) v.s = nullptr;
  mix_.prepare(sr); comp_.init(sr, -14, 30, 12, 0.0003f, 0.25f); vol_.snap(dbGain(param(PR_VOLUME)));
  if (cur_.load()) { const Song* s = cur_.load(); mix_.load(s->p, s->reverb, s->tail, true); synthSound_[0] = synthSound_[1] = -1; restore(); }
  run_ = false; gridNew_ = true;
}
void Engine::swapSong(const Song* s) {
  for (auto& t : v_) for (Voice& v : t) if (v.s) stopVoice(v, 0.004f);
  for (Synth& y : synth_) y.allNotesOff();
  old_ = cur_.load(); oldLeft_ = int(sr_ * 0.1f); cur_.store(s);
  mix_.load(s->p, s->reverb, s->tail, false); synthSound_[0] = synthSound_[1] = -1; gridNew_ = true; std::memset(keyDown_, 0, sizeof keyDown_);
  origin_ = 0; scene_ = nextScene_ = (int)std::lround(param(PR_SCENE)); moveScene_ = moveWas_ = 0; std::memset(pickDown_, 0, sizeof pickDown_); std::fill(pick_, pick_ + 8, -1); restore();
  if (run_) locate(pos_);
}
void Engine::restore() {
  const Song* s = cur_.load(); if (!s) return;
  sceneMask_ = 0;
  for (int t = 0; t < 8; t++) {
    const TrackMix& m = s->p.mix[t];
    mix_.setKey(t, K_LEVEL, m.level); mix_.setKey(t, K_PAN, m.pan); mix_.setKey(t, K_REVERB, m.reverb); mix_.setKey(t, K_DELAY, m.delay);
    if (s->p.kind[t] == T_SYNTH) setSynthPatch(t);
    else for (int k = 0; k < 8; k++) { base_[t][k] = m.knob[k]; apply(t, k); }
  }
  applyMutes();
}
void Engine::setSynthPatch(int t) {
  const Song* s = cur_.load(); const int want = (int)std::lround(param(PR_SOUND + t));
  const uint8_t* b = s->p.patch[t].data();
  if (want > 0 && want <= (int)s->pack->patches.size() && s->pack->patches[want - 1].present) b = s->pack->patches[want - 1].b.data();
  if (synthSound_[t] != want) { synth_[t].setPatch(b); synthSound_[t] = want; }
  for (int k = 0; k < 8; k++) { base_[t][k] = b[MACRO_BASE + 17 * k]; apply(t, k); }
}
void Engine::apply(int t, int k) {
  const Song* s = cur_.load(); lastOff_[t][k] = knobOffset(t, k);
  const int v = clampv(base_[t][k] + lastOff_[t][k], 0, 127);
  if (s->p.kind[t] == T_SYNTH) synth_[t].setMacro(k, v);
  else if (s->p.kind[t] == T_DRUM && (k == 2 || k == 3)) mix_.setKey(t, k, v);
}
void Engine::applyMutes(bool atOnce) {
  uint8_t m = sceneMask_; for (int t = 0; t < 8; t++) if (param(PR_MUTE + t) > 0.5f) m |= uint8_t(1 << t);
  muted_ = m; mutedNow.store(m); for (int t = 0; t < 8; t++) mix_.setMute(t, m >> t & 1, atOnce);
}
// The Grid FX pads that are on: of two of one type, the one turned on last.
void Engine::setGrid() {
  const Song* s = cur_.load(); bool change = gridNew_;
  for (int i = 0; i < 16; i++) { const bool on = param(PR_GRID + i) > 0.5f; if (on != (gridAt_[i] > 0)) { gridAt_[i] = on ? ++gridCount_ : 0; change = true; } }
  if (!change || !s->p.rhythm) return;
  gridNew_ = false; GridSet want[G_TYPES]; int at[G_TYPES] = {};
  for (int i = 0; i < 16; i++) if (gridAt_[i]) { const int t = s->p.grid[i][0]; if (t < G_TYPES && gridAt_[i] > at[t]) { at[t] = gridAt_[i]; want[t] = gridSettings(s->p.grid[i].data()); want[t].key = i; } }
  mix_.grid().set(want);
}
void Engine::readParams() {
  const Song* s = cur_.load();
  for (int t = 0; t < 8; t++) {
    mix_.setTrim(t, dbGain(param(PR_LEVEL + t)));
    if (s->p.kind[t] == T_SYNTH && (int)std::lround(param(PR_SOUND + t)) != synthSound_[t]) setSynthPatch(t);
    for (int k = 0; k < 8; k++) if (knobOffset(t, k) != lastOff_[t][k]) apply(t, k);
  }
  applyMutes(); setGrid();
  mix_.setFilter((int)std::lround(param(PR_FILTER)), clampv(s->p.filterRes + (int)std::lround(param(PR_RESO)) - 64, 0, 127));
  mix_.setFx(param(PR_REVERB) > 0.5f, param(PR_DELAY) > 0.5f); vol_.target = dbGain(param(PR_VOLUME));
  nextScene_ = clampv((int)std::lround(param(PR_SCENE)), 0, 16);
}

// ------------------------------------------------------------------ sample tracks
// The laws are RhythmDECK's (js/rd/rplayer.js) and TracksDECK's drum channel (js/player.js).
static float slopeFade(int v) { static const Pt T[] = {{0,0.031f},{8,0.092f},{16,0.163f},{24,0.314f},{32,0.643f},{40,1.341f},{48,2.7f}}; return v >= 48 ? 0 : interpLog(T, (float)v); }
static float slopeAttack(int v) { static const Pt T[] = {{96,0.001f},{104,0.08f},{112,0.2f},{120,0.5f},{127,1}}; return v <= 96 ? 0 : interpLog(T, (float)v); }
void Engine::stopVoice(Voice& v, float tau) { v.rel = true; v.relK = std::exp(-1.f / (tau * sr_)); v.gate = -1; }
void Engine::hit(int t, int note, int vel, int slot, const int16_t* locks, double seconds, int held) {
  const Song* s = cur_.load(); if (slot < 0 || slot >= (int)s->pack->samples.size()) return;
  const Sample& smp = s->pack->samples[slot]; const bool drum = s->p.kind[t] == T_DRUM; const TrackMix& m = s->p.mix[t];
  hits[t].fetch_add(1, std::memory_order_relaxed); lit[t].store(note, std::memory_order_relaxed);
  if (!(muted_ >> t & 1)) mix_.trigger(t);
  for (Voice& v : v_[t]) if (v.s && !v.rel) stopVoice(v, drum ? 0.008f : 0.006f);
  if (!drum && m.choke) for (int o = 0; o < 8; o++) if (o != t && s->p.mix[o].choke) for (Voice& v : v_[o]) if (v.s && !v.rel) stopVoice(v, 0.006f);
  if (smp.d.empty()) return;
  Voice* v = &v_[t][0]; for (Voice& x : v_[t]) { if (!x.s) { v = &x; break; } if (x.env < v->env) v = &x; }
  *v = Voice(); v->s = &smp; v->note = note; v->held = held; v->drum = drum; v->peak = vel / 127.f * 0.9f;
  for (int k = 0; k < 8; k++) v->raw[k] = locks && locks[k] >= 0 ? locks[k] : (int16_t)base_[t][k];
  const double len = (double)smp.d.size(); double from = 0, span = len;
  if (!drum) {
    const int st = clampv(v->raw[1] + knobOffset(t, 1), 0, 127), ln = clampv(v->raw[2] + knobOffset(t, 2), 0, 127), sl = clampv(v->raw[3] + knobOffset(t, 3), 0, 127);
    from = len * st / 127; span = std::max(0.005 * smp.rate, std::min(len - from, len * std::max(1, ln) / 127)); v->rev = m.reverse;
    if (const float a = slopeAttack(sl)) { v->atk = 0; v->atkStep = 1 / (a * sr_); } else v->atk = 1;
    if (const float f = slopeFade(sl)) v->fadeK = std::exp(-3.45f / (f * sr_));
    v->loop = m.mode == 2; const float rel = m.mode ? std::max(0.008f, slopeAttack(sl) / 2) : 0.004f; v->relK = std::exp(-3.f / (rel * sr_));
    if (m.mode && seconds > 0) v->gate = std::lround(std::max(0.01, seconds) * sr_);
    if (!m.mode) v->held = -1;                         // One Shot: letting go of the key changes nothing
  } else { v->atk = 1; v->held = -1; v->relK = std::exp(-1.f / (0.008f * sr_));
    if (const float f = drumDecaySeconds((float)clampv(v->raw[1] + knobOffset(t, 1), 0, 127))) v->fadeK = std::exp(-3.45f / (f * sr_)); }
  v->pos = from; v->end = std::min(len, from + span); v->loopFrom = from; v->loopLen = std::max(1.0, v->end - from);
  updateVoice(*v, t, true);
}
void Engine::updateVoice(Voice& v, int t, bool fresh) {
  bool same = !fresh; for (int k = 0; k < 8; k++) { const int e = clampv(v.raw[k] + lastOff_[t][k], 0, 127); if (e != v.eff[k]) { v.eff[k] = e; same = false; } }
  if (same) return;
  const double base = v.s->rate / sr_;
  if (v.drum) { v.inc = base * drumRate((float)v.eff[0]) * std::exp2((v.note - 60) / 12.0); return; }
  v.inc = base * std::exp2(clampv(v.note - 60 + (v.eff[0] - 64) * 0.2, -36.0, 36.0) / 12.0);
  static const Pt RES[] = {{0,-3},{32,2.5f},{64,6},{96,12},{127,24}};
  v.hpOn = v.eff[5] >= 32; if (v.hpOn) v.hpG = svfG(clampv(707 * std::exp2((v.eff[5] - 64) / 10.7f), 20.f, 20000.f), sr_);
  v.lpOn = v.eff[6] < 127 || v.eff[7] > 0; if (v.lpOn) { v.lpG = svfG(v.eff[6] >= 127 ? 20000.f : clampv(420 * std::exp2((v.eff[6] - 64) / 11.f), 20.f, 20000.f), sr_); v.lpK = db2lin(-interp(RES, (float)v.eff[7])); }
  v.drive = rhythmDistortion((float)v.eff[4]);
}
bool Engine::renderVoice(Voice& v, float* out, int n) {
  const int16_t* d = v.s->d.data(); const long N = (long)v.s->d.size(); constexpr float G = 1 / 32768.f; constexpr float HPK = 0.92183f;   // 0.707 dB, as in the browser
  auto at = [&](long i) -> float { if (v.loop) { const long a = (long)v.loopFrom, e = (long)v.end; if (i >= e && e > a) i = a + (i - a) % (e - a); } if (i < 0 || i >= N) return 0.f; return d[v.rev ? N - 1 - i : i] * G; };
  for (int i = 0; i < n; i++) {
    if (v.gate >= 0 && v.gate-- == 0) v.rel = true;
    if (v.pos >= v.end) { if (v.loop) { while (v.pos >= v.end) v.pos -= v.loopLen; } else { v.s = nullptr; return false; } }
    const long p = (long)v.pos; const float f = float(v.pos - p), a = at(p - 1), b = at(p), c = at(p + 1), e = at(p + 2);
    float x = b + 0.5f * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));
    if (!v.loop && v.end < N) { const double left = (v.end - v.pos) / v.inc; if (left < 64) x *= float(left / 64); }   // a cut end: no click
    if (v.drive > 0) { const float k = v.drive; x = v.over.run(x, [k](float y) { return distort(k, clampv(y, -1.f, 1.f)); }); }   // straight after the sample, as measured
    if (v.hpOn) x = v.hp.run(x, v.hpG, HPK, 2);
    if (v.lpOn) x = v.lp.run(x, v.lpG, v.lpK, 0);
    if (v.atk < 1) v.atk = std::min(1.f, v.atk + v.atkStep);
    v.env *= v.fadeK; if (v.rel) v.env *= v.relK;
    out[i] += x * v.peak * v.atk * v.env; v.pos += v.inc;
  }
  if (v.env < 3e-5f) { v.s = nullptr; return false; }
  return true;
}

// ------------------------------------------------------------------ playing the song
void Engine::fire(const Event& e, const Timeline& tl) {
  const Song* s = cur_.load(); const int t = e.track;
  if (e.type == Event::MUTES) { if (s->p.muteRecall) { sceneMask_ = (uint8_t)e.value; applyMutes(true); } return; }
  if (e.type == Event::KNOB) { if (e.key >= 8) mix_.setKey(t, e.key, e.value); else { base_[t][e.key] = e.value; apply(t, e.key); } return; }
  if (s->p.kind[t] == T_MIDI) return;
  if (e.value < 7 && !everyHit) {                       // one throw for all the notes of a step
    if (chanceStep_[t] != e.step) { chanceStep_[t] = e.step; rnd_ = rnd_ * 1664525u + 1013904223u; chanceOk_[t] = (int)(rnd_ >> 29) <= e.value; }
    if (!chanceOk_[t]) return;
  }
  const double sec = e.dur * 60.0 / (bpm_ * PPQ);
  if (s->p.kind[t] == T_SYNTH) { synth_[t].noteOn(e.note, e.vel, std::max(0.01, sec) * sr_); hits[t].fetch_add(1, std::memory_order_relaxed); lit[t].store(e.note, std::memory_order_relaxed); return; }
  int slot = e.sample >= 0 ? e.sample : s->p.sound[t]; const int want = (int)std::lround(param(PR_SOUND + t));
  if (want > 0 && slot == s->mainSound[t]) slot = want - 1;
  hit(t, s->p.kind[t] == T_DRUM ? 60 : e.note, e.vel, slot, e.locks >= 0 ? tl.locks[e.locks].data() : nullptr, sec, -1);
}
// Start from here: saved settings, then what the recorded knobs had reached. A host can start a few
// milliseconds past the beat: notes up to `late` ticks back still play.
void Engine::locate(double pos, double late) {
  const Timeline& tl = timeline(scene_); pos_ = pos; for (int& c : chanceStep_) c = -1;
  restore(); lap_ = 0; cursor_ = 0; if (tl.length <= 0 || hostNotes()) return;
  const double at = pos - origin_; lap_ = at > 0 ? (int)(at / tl.length) : 0; const double in = at - (double)lap_ * tl.length;
  while (cursor_ < tl.ev.size() && tl.ev[cursor_].tick < in - late) cursor_++;
  auto catchUp = [&](size_t a, size_t b) { for (size_t i = a; i < b; i++) if (tl.ev[i].type != Event::NOTE) fire(tl.ev[i], tl); };
  if (lap_ > 0) catchUp(cursor_, tl.ev.size());
  catchUp(0, cursor_);
}
void Engine::keyOn(int t, int note, int vel) {
  const Song* s = cur_.load(); note = clampv(note, 0, 127);
  if (s->p.kind[t] == T_MIDI) return;
  keyDown_[t][note] = 1;
  if (s->p.kind[t] == T_SYNTH) { synth_[t].noteOff(note); synth_[t].noteOn(note, vel, -1); hits[t].fetch_add(1, std::memory_order_relaxed); lit[t].store(note, std::memory_order_relaxed); return; }
  const int want = (int)std::lround(param(PR_SOUND + t)); if (hostNotes() && s->p.kind[t] == T_DRUM) { hit(t, 60, vel, want > 0 && note == s->mainSound[t] ? want - 1 : note, locksNow(t), 0, -1); return; }
  if (hostNotes() && s->p.rhythm) { const int slot = pick_[t] >= 0 ? pick_[t] : s->p.sound[t]; hit(t, note, vel, want > 0 && slot == s->mainSound[t] ? want - 1 : slot, locksNow(t), 0, note); return; }
  hit(t, note, vel, want > 0 ? want - 1 : s->mainSound[t], nullptr, 0, note);
}
void Engine::keyOff(int t, int note) {
  if (note < 0 || note > 127 || !keyDown_[t][note]) return;
  if (sustain_) { keyDown_[t][note] = 2; return; }
  keyDown_[t][note] = 0;
  if (t < 2 && cur_.load()->p.kind[t] == T_SYNTH) synth_[t].noteOff(note);
  else for (Voice& v : v_[t]) if (v.s && v.held == note) v.rel = true;
}
// A Rhythm pack in the host's patterns: a note held on channel 8 + t is the sample slot track t's hits play.
void Engine::pick(int t, int slot, bool down) {
  pickDown_[t][slot] = down; if (down) { pick_[t] = slot; return; }
  if (pick_[t] == slot) { pick_[t] = -1; for (int k = 0; k < 128; k++) if (pickDown_[t][k]) pick_[t] = k; }
}
// The messages of one moment. The slots come first, whatever order the host sent them in: what ends, what starts, then the hits.
void Engine::midiAt(const MidiEvent* me, uint32_t mc, uint32_t& mi, uint32_t frame) {
  uint32_t end = mi; while (end < mc && me[end].frame <= frame) end++;
  const bool picks = hostNotes() && cur_.load()->p.rhythm;
  if (picks) for (int down = 0; down < 2; down++) for (uint32_t i = mi; i < end; i++) { const uint8_t* d = me[i].d; const int st = d[0] & 0xf0; if ((d[0] & 15) > 7 && (st == 0x90 || st == 0x80) && (st == 0x90 && d[2]) == (down == 1)) pick(d[0] & 7, d[1] & 127, down); }
  for (; mi < end; mi++) midi(me[mi]);
}
// The host's patterns with the Scene knob: when it moves to a scene while the host plays, that scene's recorded knob moves
// play from there, round and round, until another scene or Stop. The notes and mutes stay the host's.
void Engine::startMoves(int scene) {
  restore(); moveScene_ = scene; moveLap_ = 0; moveCursor_ = 0;
  const double step = PPQ / 4.0, line = std::round(pos_ / step) * step; moveOrigin_ = std::fabs(line - pos_) < LATE ? line : pos_;   // a pattern starts on a step, a block may not
}
int Engine::moves(int n, double per) {                 // plays what is due, and says how long until the next
  if (!moveScene_) return n;
  const Timeline& tl = timeline(moveScene_); if (tl.length <= 0 || tl.ev.empty()) return n;
  for (;;) {
    if (moveCursor_ >= tl.ev.size()) { moveLap_++; moveCursor_ = 0; }
    const Event& e = tl.ev[moveCursor_]; const double due = moveOrigin_ + (double)moveLap_ * tl.length + e.tick - pos_;
    if (due >= 3) return std::min(n, std::max(1, (int)std::min(1e6, (due - 3) / per + 1)));   // 3 ticks early: before the note it belongs to, which the host rounds to its own ticks
    if (e.type == Event::KNOB) fire(e, tl);
    moveCursor_++;
  }
}
// The recorded knobs of a sample track's hit: those of the last hit the scene has up to here.
const int16_t* Engine::locksNow(int t) const {
  if (!run_ || !moveScene_) return nullptr;
  const Timeline& tl = timeline(moveScene_); if (tl.length <= 0) return nullptr;
  const double in = std::fmod(std::max(0.0, pos_ - moveOrigin_ + 3), (double)tl.length); const Event* last = nullptr;
  for (const Event& e : tl.ev) { if (e.tick > in) break; if (e.type == Event::NOTE && e.track == t) last = &e; }
  return last && last->locks >= 0 ? tl.locks[last->locks].data() : nullptr;
}
void Engine::midi(const MidiEvent& m) {
  const int st = m.d[0] & 0xf0, ch = m.d[0] & 15; const Song* s = cur_.load(); const bool chans = param(PR_KEYS) > 0.5f;
  int t = clampv((int)std::lround(param(PR_TRACK)) - 1, 0, 7), note = m.d[1];
  if (chans) {
    if (s->p.rhythm || hostNotes()) { if (ch > 7) return; t = ch; }   // the host's patterns: a channel for each track, and a drum's note is its sample's slot
    else if (ch < 2) t = ch;
    else if (ch == 9) { if (st == 0x90 || st == 0x80) { switch (note) { case 60: case 36: case 35: t = 4; break; case 62: case 38: case 40: t = 5; break; case 64: case 42: case 44: t = 6; break; case 65: case 46: t = 7; break; default: return; } note = 60; } }
    else return;
  }
  if (st == 0x90 && m.d[2]) keyOn(t, note, m.d[2]);
  else if (st == 0x90 || st == 0x80) { if (chans) keyOff(t, note); else for (int o = 0; o < 8; o++) keyOff(o, note); }   // the track may have been changed with a key down
  else if (st == 0xe0) { const float b = ((m.d[1] | m.d[2] << 7) - 8192) / 8192.f; for (int i = 0; i < 2; i++) if (!chans || t == i) synth_[i].setBend(b); }
  else if (st == 0xb0 && m.d[1] == 64) { sustain_ = m.d[2] >= 64; if (!sustain_) for (int o = 0; o < 8; o++) for (int k = 0; k < 128; k++) if (keyDown_[o][k] == 2) keyOff(o, k); }
  else if (st == 0xb0 && (m.d[1] == 123 || m.d[1] == 120)) { sustain_ = false; for (int o = 0; o < 8; o++) for (int k = 0; k < 128; k++) if (keyDown_[o][k]) keyOff(o, k); }
}

// ------------------------------------------------------------------ the audio
void Engine::render(float* l, float* r, int n) {
  bool live[8] = {}; const Song* s = cur_.load(); std::memset(buf_, 0, sizeof buf_);
  for (int t = 0; t < 8; t++) {
    if (s->p.kind[t] == T_SYNTH) { if (synth_[t].active()) { synth_[t].render(buf_[t][0], buf_[t][1], n); live[t] = true; } }
    for (Voice& v : v_[t]) if (v.s) { if (!v.rel) updateVoice(v, t, false); renderVoice(v, buf_[t][0], n); live[t] = true; }
    if (live[t] && s->p.kind[t] != T_SYNTH) std::memcpy(buf_[t][1], buf_[t][0], sizeof(float) * n);
  }
  mix_.run(buf_, live, l, r, n);
  const float v0 = vol_.v; vol_.step(tauK(0.01f, sr_, n)); float pk = 0;
  for (int i = 0; i < n; i++) { l[i] *= 0.55f; r[i] *= 0.55f; comp_.run(l[i], r[i]); const float g = v0 + (vol_.v - v0) * (i + 1) / n; l[i] *= g; r[i] *= g; pk = std::max(pk, std::max(std::fabs(l[i]), std::fabs(r[i]))); }
  if (!(pk < 1e6f)) { std::fill(l, l + n, 0.f); std::fill(r, r + n, 0.f); mix_.clear(); for (Synth& y : synth_) y.reset(); comp_.env = 1; pk = 0; }   // never send a broken number on
  if (pk > master.load(std::memory_order_relaxed)) master.store(pk, std::memory_order_relaxed);
}
void Engine::process(float* l, float* r, uint32_t frames, const Transport& tp, const MidiEvent* me, uint32_t mc) {
  if (!old_) if (const Song* s = pending_.exchange(nullptr)) swapSong(s);
  const Song* s = cur_.load();
  if (!s) { std::fill(l, l + frames, 0.f); std::fill(r, r + frames, 0.f); return; }
  if (panic_.exchange(false)) { for (auto& t : v_) for (Voice& v : t) if (v.s) stopVoice(v, 0.004f); for (Synth& y : synth_) y.allNotesOff(); std::memset(keyDown_, 0, sizeof keyDown_); std::memset(pickDown_, 0, sizeof pickDown_); std::fill(pick_, pick_ + 8, -1); }
  readParams();
  // Where are we? Play: 0 off, 1 with the host at its tempo, 2 on its own, 3 with the host at the Project's tempo.
  // With the notes in the host's patterns (hosted) its sequencer is off, and the host's tempo counts.
  // At another tempo than the host's, 3 runs on by itself once started: a loop in the host would cut it in odd places.
  const bool hosted = hostNotes(); const int mode = hosted ? 1 : (int)std::lround(param(PR_PLAY)); const double own = s->p.tempo, theirs = tp.valid && tp.bpm > 0 ? tp.bpm : own;
  const bool apart = mode == 3 && std::fabs(theirs - own) > 0.01, follow = mode == 1 || mode == 3; const bool run = mode == 2 || (follow && tp.valid && tp.playing);
  bpm_ = clampv(mode == 1 ? theirs : own, 20.0, 400.0); bar_ = follow && !apart && tp.barBeats > 0 ? tp.barBeats * PPQ : 4.0 * PPQ;
  for (Synth& y : synth_) y.setBpm((float)bpm_);
  mix_.setBpm((float)bpm_); mix_.grid().setBpm(bpm_); bpmNow.store((float)bpm_, std::memory_order_relaxed);
  if (hosted != wasHosted_) { wasHosted_ = hosted; moveScene_ = 0; if (run_) { for (int i = 0; i < 2; i++) synth_[i].allNotesOff(); scene_ = nextScene_; origin_ = 0; locate(pos_); } }
  bool moved = false;
  const double hostPos = tp.ppq * PPQ * (apart ? own / theirs : 1);
  if (run && !run_) { origin_ = 0; scene_ = nextScene_; locate(follow ? hostPos : 0, LATE); run_ = moved = true; moveScene_ = 0; mix_.grid().start(); }
  else if (!run && run_) { run_ = false; for (auto& t : v_) for (Voice& v : t) if (v.s && v.held < 0) stopVoice(v, 0.02f); for (int i = 0; i < 2; i++) synth_[i].allNotesOff(); mix_.releaseDucks(); mix_.grid().stop(); moveScene_ = 0; restore(); }
  else if (run && follow && !apart) { if (std::fabs(hostPos - pos_) > LATE) { origin_ = 0; for (int i = 0; i < 2; i++) synth_[i].allNotesOff(); locate(hostPos, LATE); moved = true; } else pos_ = hostPos; }
  if (hosted) { if (run_ && nextScene_ && (moved || nextScene_ != moveWas_)) startMoves(nextScene_); else if (moved && moveScene_) startMoves(moveScene_); moveWas_ = nextScene_; }
  running.store(run_, std::memory_order_relaxed);
  const double per = bpm_ * PPQ / 60 / sr_; uint32_t mi = 0;
  for (uint32_t i = 0; i < frames;) {
    int n = (int)std::min<uint32_t>(CHUNK, frames - i); if (run_ && hosted) n = moves(n, per);
    midiAt(me, mc, mi, i);
    if (mi < mc) n = (int)std::min<uint32_t>((uint32_t)n, me[mi].frame - i);
    if (run_ && !hosted) {
      if (nextScene_ != scene_) {                       // a scene starts at the next bar line
        const double line = std::ceil((pos_ - per * 0.5) / bar_) * bar_;
        if (line - pos_ < per) { for (int k = 0; k < 2; k++) synth_[k].allNotesOff(); scene_ = nextScene_; origin_ = scene_ ? line : 0; locate(pos_); }
        else n = std::min(n, std::max(1, (int)((line - pos_) / per)));
      }
      const Timeline& tl = timeline(scene_);
      while (tl.length > 0) {
        if (cursor_ >= tl.ev.size()) { lap_++; cursor_ = 0; for (int& c : chanceStep_) c = -1; if (tl.ev.empty()) break; }
        const double due = origin_ + (double)lap_ * tl.length + tl.ev[cursor_].tick - pos_;
        if (due < per * 0.5) { fire(tl.ev[cursor_], tl); cursor_++; continue; }
        n = std::min(n, std::max(1, (int)std::min(1e6, due / per + 0.5))); break;
      }
    }
    if (run_) mix_.grid().setBeat(pos_ / PPQ);          // the song's own beat: from the top a latched Gater starts open, as on the hardware
    render(l + i, r + i, n); i += (uint32_t)n; if (run_) pos_ += n * per;
  }
  midiAt(me, mc, mi, UINT32_MAX);
  if (old_ && (oldLeft_ -= (int)frames) <= 0) { const Song* none = nullptr; for (auto& t : v_) for (Voice& v : t) if (v.s) for (const Sample& q : old_->pack->samples) if (v.s == &q && old_->pack != s->pack) v.s = nullptr; if (garbage_.compare_exchange_strong(none, old_)) old_ = nullptr; }
  for (int t = 0; t < 8; t++) { const float p = mix_.takePeak(t); if (p > peak[t].load(std::memory_order_relaxed)) peak[t].store(p, std::memory_order_relaxed); }
  int now = -1; float where = 0;
  if (run_ && !hosted) { const Timeline& tl = timeline(scene_); if (tl.length > 0) { const double in = std::fmod(std::max(0.0, pos_ - origin_), (double)tl.length); for (auto& a : tl.starts) if (in >= a.tick) { now = a.scene; where = a.len ? float((in - a.tick) / a.len) : 0; } } }
  if (run_ && hosted && moveScene_) { const Timeline& tl = timeline(moveScene_); now = moveScene_ - 1; if (tl.length > 0) where = (float)(std::fmod(std::max(0.0, pos_ - moveOrigin_), (double)tl.length) / tl.length); }
  sceneNow.store(now, std::memory_order_relaxed); sceneAt.store(where, std::memory_order_relaxed);
}
}
