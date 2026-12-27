#include "pack.hpp"
#include "synth.hpp"
#include <cstdio>
#include <map>
#include <set>
#include <stdexcept>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#endif
#if defined(__GNUC__)
#pragma GCC diagnostic ignored "-Wmisleading-indentation"
#endif

namespace cvst {
// ------------------------------------------------------------------ zip
namespace {
struct Inflate {                                   // RFC 1951
  const uint8_t* p; const uint8_t* e; Bytes& out; uint32_t bits = 0; int nb = 0; size_t limit;
  struct Huff { uint16_t count[16] = {}, sym[288] = {}; };
  [[noreturn]] static void bad() { throw std::runtime_error("The pack is damaged (a file in it can't be unpacked)."); }
  int bit(int n) { while (nb < n) { if (p >= e) bad(); bits |= (uint32_t)*p++ << nb; nb += 8; } const int v = bits & ((1u << n) - 1); bits >>= n; nb -= n; return v; }
  static void make(Huff& h, const uint8_t* len, int n) {
    std::fill(std::begin(h.count), std::end(h.count), 0); for (int i = 0; i < n; i++) h.count[len[i]]++; h.count[0] = 0;
    uint16_t at[16] = {}; for (int i = 1; i < 15; i++) at[i + 1] = at[i] + h.count[i];
    for (int i = 0; i < n; i++) if (len[i]) h.sym[at[len[i]]++] = (uint16_t)i;
  }
  int decode(const Huff& h) { int code = 0, first = 0, index = 0; for (int l = 1; l < 16; l++) { code |= bit(1); const int c = h.count[l]; if (code - c < first) return h.sym[index + (code - first)]; index += c; first = (first + c) << 1; code <<= 1; } bad(); }
  void codes(const Huff& l, const Huff& d) {
    static const uint16_t LB[] = {3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258}, LX[] = {0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0};
    static const uint16_t DB[] = {1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577}, DX[] = {0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13};
    for (;;) {
      int s = decode(l);
      if (s == 256) return;
      if (s < 256) { if (out.size() >= limit) bad(); out.push_back((uint8_t)s); continue; }
      s -= 257; if (s >= 29) bad();
      const int len = LB[s] + bit(LX[s]); const int ds = decode(d); if (ds >= 30) bad();
      const size_t dist = DB[ds] + bit(DX[ds]); if (dist > out.size() || out.size() + len > limit) bad();
      for (int i = 0; i < len; i++) out.push_back(out[out.size() - dist]);
    }
  }
  void run() {
    for (;;) {
      const int last = bit(1), type = bit(2);
      if (type == 0) {
        bits = 0; nb = 0; if (e - p < 4) bad(); const size_t n = p[0] | p[1] << 8; p += 4;
        if ((size_t)(e - p) < n || out.size() + n > limit) bad(); out.insert(out.end(), p, p + n); p += n;
      } else if (type == 3) bad();
      else {
        Huff l, d; uint8_t len[320] = {};
        if (type == 1) { for (int i = 0; i < 288; i++) len[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8; make(l, len, 288); for (int i = 0; i < 30; i++) len[i] = 5; make(d, len, 30); }
        else {
          const int nl = bit(5) + 257, nd = bit(5) + 1, nc = bit(4) + 4; if (nl > 286 || nd > 30) bad();
          static const uint8_t O[19] = {16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15};
          for (int i = 0; i < nc; i++) len[O[i]] = (uint8_t)bit(3);
          Huff c; make(c, len, 19); std::fill(std::begin(len), std::end(len), 0);
          for (int i = 0; i < nl + nd;) {
            const int s = decode(c); if (s < 16) { len[i++] = (uint8_t)s; continue; }
            int v = 0, r; if (s == 16) { if (!i) bad(); v = len[i - 1]; r = 3 + bit(2); } else r = s == 17 ? 3 + bit(3) : 11 + bit(7);
            if (i + r > nl + nd) bad(); while (r--) len[i++] = (uint8_t)v;
          }
          make(l, len, nl); make(d, len + nl, nd);
        }
        codes(l, d);
      }
      if (last) return;
    }
  }
};
inline uint32_t u16(const uint8_t* p) { return p[0] | p[1] << 8; }
inline uint32_t u32(const uint8_t* p) { return u16(p) | u16(p + 2) << 16; }
struct Zip {
  const uint8_t* d; size_t n; struct E { uint32_t at, comp, size; int method; }; std::map<std::string, E> f;
  Zip(const uint8_t* data, size_t size) : d(data), n(size) {
    size_t eo = 0; bool ok = false;
    if (n >= 22) for (size_t i = n - 22;; i--) { if (u32(d + i) == 0x06054b50) { eo = i; ok = true; break; } if (!i || n - i > 65557) break; }
    if (!ok) throw std::runtime_error("This file isn't a Circuit pack (it is not a zip).");
    size_t at = u32(d + eo + 16); const int c = (int)u16(d + eo + 10);
    for (int i = 0; i < c; i++) {
      if (at + 46 > n || u32(d + at) != 0x02014b50) throw std::runtime_error("The pack is damaged (its file list can't be read).");
      const uint32_t nl = u16(d + at + 28), xl = u16(d + at + 30), cl = u16(d + at + 32);
      if (at + 46 + nl > n) throw std::runtime_error("The pack is damaged (its file list can't be read).");
      f[std::string((const char*)d + at + 46, nl)] = {u32(d + at + 42), u32(d + at + 20), u32(d + at + 24), (int)u16(d + at + 10)};
      at += 46 + nl + xl + cl;
    }
  }
  bool has(const std::string& k) const { return !k.empty() && k.back() != '/' && f.count(k); }
  Bytes get(const std::string& k) const {
    const E e = f.at(k); if ((size_t)e.at + 30 > n || u32(d + e.at) != 0x04034b50) Inflate::bad();
    const size_t s = (size_t)e.at + 30 + u16(d + e.at + 26) + u16(d + e.at + 28); if (s + e.comp > n || e.size > 200u << 20) Inflate::bad();
    if (e.method == 0) return Bytes(d + s, d + s + e.comp);
    if (e.method != 8) Inflate::bad();
    Bytes out; out.reserve(e.size); Inflate i{d + s, d + s + e.comp, out, 0, 0, (size_t)e.size}; i.run(); return out;
  }
};
uint32_t crc32(const Bytes& b) {
  static const std::array<uint32_t, 256> T = [] { std::array<uint32_t, 256> t{}; for (uint32_t i = 0; i < 256; i++) { uint32_t c = i; for (int k = 0; k < 8; k++) c = c & 1 ? 0xedb88320u ^ (c >> 1) : c >> 1; t[i] = c; } return t; }();
  uint32_t c = ~0u; for (uint8_t x : b) c = T[(c ^ x) & 255] ^ (c >> 8); return ~c;
}
void w16(Bytes& b, uint32_t v) { b.push_back(v & 255); b.push_back(v >> 8 & 255); }
void w32(Bytes& b, uint32_t v) { w16(b, v & 0xffff); w16(b, v >> 16); }

// ------------------------------------------------------------------ JSON (index.json)
struct Json {
  enum { NUL, STR, OTHER, ARR, OBJ } t = NUL; std::string s; std::vector<Json> a; std::map<std::string, Json> o;
  const Json& operator[](const char* k) const { static const Json none; const auto i = o.find(k); return i == o.end() ? none : i->second; }
};
struct JsonReader {
  const char* p; const char* e;
  [[noreturn]] static void bad() { throw std::runtime_error("The pack's index.json can't be read."); }
  void ws() { while (p < e && (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t')) p++; }
  std::string str() {
    std::string s; p++;
    while (p < e && *p != '"') {
      if (*p != '\\') { s += *p++; continue; }
      if (++p >= e) bad();
      const char c = *p++;
      if (c == 'n') s += '\n'; else if (c == 't') s += '\t'; else if (c == 'r' || c == 'b' || c == 'f') s += ' ';
      else if (c == 'u') {
        if (e - p < 4) bad(); const unsigned u = (unsigned)std::strtoul(std::string(p, 4).c_str(), nullptr, 16); p += 4;
        if (u < 0x80) s += (char)u; else if (u < 0x800) { s += (char)(0xc0 | u >> 6); s += (char)(0x80 | (u & 63)); } else { s += (char)(0xe0 | u >> 12); s += (char)(0x80 | (u >> 6 & 63)); s += (char)(0x80 | (u & 63)); }
      } else s += c;
    }
    if (p >= e) bad(); p++; return s;
  }
  Json val(int depth = 0) {
    if (depth > 32) bad();
    ws(); if (p >= e) bad(); Json j;
    if (*p == '"') { j.t = Json::STR; j.s = str(); }
    else if (*p == '[') { j.t = Json::ARR; p++; ws(); if (p < e && *p == ']') { p++; return j; } for (;;) { j.a.push_back(val(depth + 1)); ws(); if (p >= e) bad(); if (*p == ',') { p++; continue; } if (*p == ']') { p++; break; } bad(); } }
    else if (*p == '{') { j.t = Json::OBJ; p++; ws(); if (p < e && *p == '}') { p++; return j; } for (;;) { ws(); if (p >= e || *p != '"') bad(); std::string k = str(); ws(); if (p >= e || *p++ != ':') bad(); j.o[k] = val(depth + 1); ws(); if (p >= e) bad(); if (*p == ',') { p++; continue; } if (*p == '}') { p++; break; } bad(); } }
    else { const char* q = p; while (p < e && !std::strchr(",]} \n\r\t", *p)) p++; if (p == q) bad(); j.s.assign(q, p); j.t = j.s == "null" ? Json::NUL : Json::OTHER; }
    return j;
  }
};
std::string quoted(const std::string& s) { std::string o = "\""; for (char c : s) { if (c == '"' || c == '\\') o += '\\'; if ((unsigned char)c < 32) c = ' '; o += c; } return o + "\""; }

void readWav(const Bytes& b, Sample& s) {
  if (b.size() < 12 || std::memcmp(b.data(), "RIFF", 4) || std::memcmp(b.data() + 8, "WAVE", 4)) return;
  int fmt = 0, ch = 0, bits = 0; uint32_t rate = 48000;
  for (size_t at = 12; at + 8 <= b.size();) {
    const uint32_t n = u32(&b[at + 4]); const uint8_t* p = b.data() + at + 8; const size_t left = b.size() - at - 8;
    if (!std::memcmp(&b[at], "fmt ", 4) && left >= 16) { fmt = (int)u16(p); ch = (int)u16(p + 2); rate = u32(p + 4); bits = (int)u16(p + 14); if (fmt == 0xfffe && left >= 26) fmt = (int)u16(p + 24); }
    else if (!std::memcmp(&b[at], "data", 4)) {
      if (!ch || !(fmt == 1 || fmt == 3) || (bits != 16 && bits != 24 && bits != 32) || rate < 1000) return;
      const int bytes = bits / 8 * ch; const size_t frames = std::min<size_t>(n, left) / bytes;
      s.d.resize(frames); s.rate = (float)rate;
      for (size_t i = 0; i < frames; i++) {
        float v = 0;
        for (int c = 0; c < ch; c++) {
          const uint8_t* q = p + i * bytes + c * bits / 8;
          if (fmt == 3) { float f; std::memcpy(&f, q, 4); v += f; }
          else if (bits == 16) v += (int16_t)u16(q) / 32768.f;
          else v += (int32_t)(bits == 24 ? (uint32_t)(q[0] << 8 | q[1] << 16) | (uint32_t)q[2] << 24 : u32(q)) / 2147483648.f;
        }
        s.d[i] = (int16_t)clampv(std::lround(v / ch * 32768), -32768l, 32767l);
      }
      return;
    }
    at += 8 + (size_t)n + (n & 1);
  }
}

// ------------------------------------------------------------------ project layouts
constexpr size_t NCS_SIZE = 160780, RHYTHM_SIZE = 169092;
constexpr int SC_BASE = 0x38, NCS_TAIL = 0x26cfc, RH_BLOCK = 0x2e4, RH_BLOCK_SIZE = 2600, RH_TAIL = RH_BLOCK + 64 * RH_BLOCK_SIZE;
const int META[64] = {0x664,0x130c,0x1fb4,0x2c5c,0x3904,0x45ac,0x5254,0x5efc,0x6ba4,0x784c,0x84f4,0x919c,0x9e44,0xaaec,0xb794,0xc43c,0xcdf4,0xd49c,0xdb44,0xe1ec,0xe894,0xef3c,0xf5e4,0xfc8c,0x10334,0x109dc,0x11084,0x1172c,0x11dd4,0x1247c,0x12b24,0x131cc,0x13874,0x13f1c,0x145c4,0x14c6c,0x15314,0x159bc,0x16064,0x1670c,0x16db4,0x1745c,0x17b04,0x181ac,0x18854,0x18efc,0x195a4,0x19c4c,0x1a5fc,0x1b2a4,0x1bf4c,0x1cbf4,0x1d89c,0x1e544,0x1f1ec,0x1fe94,0x20b3c,0x217e4,0x2248c,0x23134,0x23ddc,0x24a84,0x2572c,0x263d4};
bool drumBlock(int b) { return b >= 16 && b < 48; }
int stepStart(int b) { return META[b] - (drumBlock(b) ? 144 : 896); }
std::string trimName(const uint8_t* p, int n) { std::string s((const char*)p, n); const size_t z = s.find('\0'); if (z != std::string::npos) s.resize(z); while (!s.empty() && s.back() == ' ') s.pop_back(); return s; }
void readScenes(const uint8_t* d, Project& p) {
  for (int s = 0; s < 16; s++) {
    const uint8_t* b = d + SC_BASE + s * 40; Scene& sc = p.scene[s];
    sc.used = s == 0 || b[40]; sc.mask = b[41];
    for (int t = 0; t < 8; t++) { const int a = b[8 + t * 4], e = b[9 + t * 4]; sc.chain[t] = {std::min({a, e, 7}), std::min(std::max(a, e), 7)}; }
  }
  const int a = std::min<int>(d[SC_BASE + 648], 15), e = std::min<int>(d[SC_BASE + 649], 15);
  p.sceneChain = {std::min(a, e), std::max(a, e)};
  Scene& h = p.scene[16]; h.used = true; p.byHand = true;
  for (int t = 0; t < 8; t++) { const int x = d[SC_BASE + 652 + t * 4], y = d[SC_BASE + 653 + t * 4]; h.chain[t] = {std::min({x, y, 7}), std::min(std::max(x, y), 7)}; }
  for (int s = 0; s < 16; s++) { bool same = true; for (int t = 0; t < 8; t++) same &= p.scene[s].chain[t].start == h.chain[t].start && p.scene[s].chain[t].end == h.chain[t].end; if (same) p.byHand = false; }
}
void readSettings(const uint8_t* s, Pattern& p) { const int a = std::min<int>(s[1], 31), b = std::min<int>(s[0], 31); p.start = std::min(a, b); p.end = std::max(a, b); p.rate = s[2] < 8 ? s[2] : 3; p.dir = s[3]; }
void readLocks(const uint8_t* d, int size, const uint8_t* keys, int lanes, Pattern& p) {
  for (int l = 0; l < lanes; l++) if (keys[l] < K_COUNT) for (int i = 0; i < 192 && l * 192 + i < size; i++) { const uint8_t v = d[l * 192 + i]; if (v != 0xff) p.locks.push_back({keys[l], (uint8_t)i, std::min<uint8_t>(v, 127)}); }
  std::stable_sort(p.locks.begin(), p.locks.end(), [](const Lock& a, const Lock& b) { return a.pos < b.pos; });
}

void parseTracks(const uint8_t* d, Project& p) {
  p.name = trimName(d + 16, 32); p.tempo = d[0x34]; p.swing = d[0x35]; p.swingRate = d[0x36];
  readScenes(d, p);
  const uint8_t* t = d + NCS_TAIL;
  p.muteRecall = t[22] != 0;
  const int root = t[16] % 12, scale = t[17];
  for (int i = 0; i < 2; i++) { std::memcpy(p.patch[i].data(), t + 24 + 340 * i, 340); sanitisePatch(p.patch[i].data()); }
  for (int i = 0; i < 8; i++) p.kind[i] = i < 2 ? T_SYNTH : i < 4 ? T_MIDI : T_DRUM;
  p.sound[0] = d[0xcd64]; p.sound[1] = d[0xcd6c];
  for (int i = 0; i < 4; i++) p.sound[4 + i] = d[0x1a278 + i];
  static const int FIRST[8] = {0, 8, 48, 56, 16, 24, 32, 40};
  for (int tr = 0; tr < 8; tr++) for (int k = 0; k < 8; k++) {
    const int b = FIRST[tr] + k; Pattern& pt = p.pat[tr][k];
    readSettings(d + META[b], pt);
    const uint8_t* s = d + stepStart(b);
    if (drumBlock(b)) {
      s += 16;
      for (int i = 0; i < 32; i++) {
        Step& st = pt.step[i]; const int mask = s[96 + i] & 0x3f; st.prob = s[32 + i];
        const int smp = s[64 + i] == 0xff ? -1 : s[64 + i]; const bool multi = mask & (mask - 1);
        for (int m = 0; m < 6; m++) if (mask >> m & 1) st.h[st.n++] = {(int8_t)m, 60, s[i], -1, false, multi, (int16_t)smp};
      }
    } else for (int i = 0; i < 32; i++, s += 28) {
      Step& st = pt.step[i]; st.prob = s[1];
      for (int j = 0; j < 6; j++) if (s[0] >> j & 1) { const uint8_t* n = s + 4 + j * 4; st.h[st.n++] = {(int8_t)(n[2] % 6), (int16_t)(snapToScale(n[0] - 12, scale) + root), n[3], (int16_t)(n[1] & 0x7f), (n[1] & 0x80) != 0, false, -1}; }
    }
    if (b < 63) {
      const int from = META[b] + 40, size = stepStart(b + 1) - from;
      static const uint8_t DK[8] = {0, 1, 2, 3, K_REVERB, K_DELAY, K_LEVEL, K_PAN}, SK[12] = {0, 1, 2, 3, 4, 5, 6, 7, K_REVERB, K_DELAY, K_LEVEL, K_PAN};
      if (drumBlock(b) ? size == 1520 : size == 2304) readLocks(d + from, size, drumBlock(b) ? DK : SK, drumBlock(b) ? 8 : 12, pt);
    }
  }
  for (int i = 0; i < 4; i++) {
    TrackMix& m = p.mix[i]; m.level = t[800 + i]; m.pan = t[804 + i];
    if (i < 2) { m.reverb = t[748 + i]; m.delay = t[764 + i]; const uint8_t* s = t + 780 + 5 * i; m.sc = {s[0] <= 3 && s[4] > 0, s[0] + 4, s[1], s[2], s[3], s[4]}; }
    const uint8_t* c = t + 704 + i * 11; TrackMix& q = p.mix[4 + i];
    q.level = c[1]; q.pan = c[6]; q.knob[0] = c[2]; q.knob[1] = c[3]; q.knob[2] = c[4]; q.knob[3] = c[5]; q.reverb = t[748 + 2 + i]; q.delay = t[764 + 2 + i];
  }
  for (int i = 0; i < 3; i++) p.reverb[i] = t[756 + i];
  for (int i = 0; i < 6; i++) p.delay[i] = t[772 + i];
  p.fxOff = t[779] != 0; p.filterRes = 64;
}
void parseRhythm(const uint8_t* d, Project& p) {
  p.rhythm = true; p.name = trimName(d + 16, 32); p.tempo = d[0x34]; p.swing = d[0x35]; p.swingRate = d[0x36];
  readScenes(d, p);
  const uint8_t* t = d + RH_TAIL;
  p.muteRecall = t[950] != 0;
  for (int tr = 0; tr < 8; tr++) {
    p.kind[tr] = T_SAMPLE; p.sound[tr] = t[8 + tr];
    for (int k = 0; k < 8; k++) {
      const uint8_t* o = d + RH_BLOCK + (tr * 8 + k) * RH_BLOCK_SIZE; Pattern& pt = p.pat[tr][k];
      readSettings(o + 256, pt);
      for (int i = 0; i < 32; i++) {
        const uint8_t* s = o + i * 8; Step& st = pt.step[i]; const int mask = s[2] & 0x3f; st.prob = s[4]; const bool multi = mask & (mask - 1);
        for (int m = 0; m < 6; m++) if (mask >> m & 1) st.h[st.n++] = {(int8_t)m, (int16_t)(s[0] - 12), s[3], (int16_t)s[1], false, multi, (int16_t)(s[5] == 0xff ? -1 : s[5])};
      }
      static const uint8_t RK[12] = {0, 1, 2, 3, 4, 5, 6, 7, K_REVERB, K_DELAY, K_LEVEL, K_PAN};
      readLocks(o + 296, 2304, RK, 12, pt);
    }
    const uint8_t* r = t + 50 + tr * 41; TrackMix& m = p.mix[tr];
    // Row bytes as js/rd/rproject.js ROW.
    m.level = r[26]; m.pan = r[27]; m.reverb = r[28]; m.delay = r[29];
    for (int k = 0; k < 8; k++) m.knob[k] = r[10 + k];
    m.mode = r[1] > 2 ? 0 : r[1]; m.reverse = r[2] != 0; m.choke = r[3] != 0;
    m.sc = {t[42 + tr] != 0 && r[32] <= 7 && r[36] > 0, r[32], r[33], r[34], r[35], r[36]};
  }
  for (int i = 0; i < 3; i++) p.reverb[i] = t[378 + i];
  for (int i = 0; i < 6; i++) p.delay[i] = t[386 + i];
  p.fxOff = t[393] != 0; p.filterRes = 30;
  for (int i = 0; i < 16; i++) std::copy(t + 952 + 7 * i, t + 959 + 7 * i, p.grid[i].begin());
}
}  // namespace

int snapToScale(int semi, int type) {
  static const uint16_t S[16] = {0b010110101101, 0b101010110101, 0b011010101101, 0b010110101011, 0b011010110101, 0b101010101101, 0b100110101101, 0b011010111001, 0b010011101001, 0b010010101001, 0b100111001101, 0b011011001101, 0b101011010011, 0b100111001011, 0b010101010101, 0b111111111111};
  const uint16_t m = S[type < 16 ? type : 15];
  auto in = [&](int s) { return m >> (((s % 12) + 12) % 12) & 1; };
  if (in(semi)) return semi;
  for (int d = 1; d < 12; d++) { if (in(semi - d)) return semi - d; if (in(semi + d)) return semi + d; }
  return semi;
}

bool packExtension(const std::string& path) {
  std::string s = path; for (char& c : s) c = (char)std::tolower((unsigned char)c);
  auto ends = [&](const char* x) { const std::string e = x; return s.size() > e.size() && s.compare(s.size() - e.size(), e.size(), e) == 0; };
  return ends(".circuittrackspack") || ends(".circuitrhythmpack") || ends(".syx") || ends(".ncs");
}

static void addPatches(Pack& p, const Bytes& b, size_t slot) {      // every patch message in a .syx
  for (size_t i = 0; i + 350 <= b.size(); i++) {
    static const uint8_t H[5] = {0xf0, 0x00, 0x20, 0x29, 0x01};
    if (std::memcmp(&b[i], H, 5) || (b[i + 5] != 0x64 && b[i + 5] != 0x60) || b[i + 6] > 1 || b[i + 349] != 0xf7) continue;
    if (slot >= p.patches.size()) return;
    PatchSlot& s = p.patches[slot++]; s.present = true; std::memcpy(s.b.data(), &b[i + 9], 340); sanitisePatch(s.b.data());
    if (s.name.empty()) s.name = trimName(s.b.data(), 16);
    i += 349;
  }
}
static bool hasNotes(const Project& p) { for (auto& t : p.pat) for (auto& k : t) for (auto& s : k.step) if (s.n) return true; return false; }

std::shared_ptr<Pack> readPack(const uint8_t* data, size_t size, const std::string& path) {
  auto pk = std::make_shared<Pack>(); Pack& p = *pk; p.path = path;
  const size_t sl = path.find_last_of("/\\"); std::string base = sl == std::string::npos ? path : path.substr(sl + 1);
  p.patches.resize(128); p.projects.resize(64);
  if (size > 5 && data[0] == 0xf0) {                 // a patch, or a bank of patches
    addPatches(p, Bytes(data, data + size), 0); p.samples.resize(64); p.name = base;
    if (!p.patches[0].present) throw std::runtime_error("This .syx has no Circuit Tracks patches in it.");
    return pk;
  }
  auto project = [&](ProjectSlot& s) {
    s.present = true;
    Project pr; const int i = int(&s - p.projects.data());
    if (parseProject(p, i, pr)) { s.notes = hasNotes(pr); if (s.name.empty()) s.name = pr.name; }
  };
  if (size == NCS_SIZE || size == RHYTHM_SIZE) {     // a project on its own: no sounds of its own
    p.rhythm = size == RHYTHM_SIZE; p.samples.resize(p.rhythm ? 128 : 64); p.name = base; p.projects[0].b.assign(data, data + size); project(p.projects[0]);
    return pk;
  }
  Zip z(data, size);
  if (!z.has("index.json")) throw std::runtime_error("This file has no index.json, so it isn't a Circuit pack.");
  const Bytes ib = z.get("index.json"); JsonReader r{(const char*)ib.data(), (const char*)ib.data() + ib.size()}; const Json j = r.val();
  const std::string prod = j["product"].s; std::string low = base; for (char& c : low) c = (char)std::tolower((unsigned char)c);
  if (prod == "circuit-rhythm" || (prod != "circuit-tracks" && low.find("rhythm") != std::string::npos)) p.rhythm = true;
  else if (!prod.empty() && prod != "circuit-tracks") throw std::runtime_error("This pack is for \"" + prod + "\". Only Circuit Tracks and Circuit Rhythm packs open here.");
  p.name = j["name"].s.empty() ? base : j["name"].s;
  p.samples.resize(p.rhythm ? 128 : 64);
  const auto& js = j["samples"].a; for (size_t i = 0; i < js.size() && i < p.samples.size(); i++) { p.samples[i].name = js[i]["name"].s; if (z.has(js[i]["url"].s)) readWav(z.get(js[i]["url"].s), p.samples[i]); }
  const auto& jp = j["patches"].a; for (size_t i = 0; i < jp.size() && i < 128; i++) { p.patches[i].name = jp[i]["name"].s; if (z.has(jp[i]["url"].s)) { const Bytes b = z.get(jp[i]["url"].s); if (b.size() == 350) addPatches(p, b, i); } }
  const auto& jr = j["projects"].a; for (size_t i = 0; i < jr.size() && i < 64; i++) { p.projects[i].name = jr[i]["name"].s; if (z.has(jr[i]["url"].s)) { p.projects[i].b = z.get(jr[i]["url"].s); project(p.projects[i]); } }
  return pk;
}
std::shared_ptr<Pack> readPackFile(const std::string& path) {
#ifdef _WIN32
  std::wstring w((size_t)std::max(1, MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, nullptr, 0)), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, path.c_str(), -1, &w[0], (int)w.size());
  FILE* f = _wfopen(w.c_str(), L"rb");
#else
  FILE* f = std::fopen(path.c_str(), "rb");
#endif
  if (!f) throw std::runtime_error("The pack file can't be opened.");
  Bytes b; std::fseek(f, 0, SEEK_END); const long n = std::ftell(f); std::rewind(f);
  if (n > 0 && n < 512l << 20) { b.resize((size_t)n); if (std::fread(b.data(), 1, b.size(), f) != b.size()) b.clear(); }
  std::fclose(f);
  if (b.empty()) throw std::runtime_error("The pack file can't be read.");
  return readPack(b.data(), b.size(), path);
}

Bytes Pack::compact(int pr, const std::vector<int>& extra) const {
  std::set<int> keep(extra.begin(), extra.end());
  Project q; const bool have = pr >= 0 && pr < (int)projects.size() && parseProject(*this, pr, q);
  if (!have) q = blankProject(*this);
  for (int t = 0; t < 8; t++) if (q.kind[t] == T_DRUM || q.kind[t] == T_SAMPLE) { keep.insert(q.sound[t]); for (auto& k : q.pat[t]) for (auto& s : k.step) for (int i = 0; i < s.n; i++) if (s.h[i].sample >= 0) keep.insert(s.h[i].sample); }
  std::vector<std::pair<std::string, Bytes>> files; std::string ix = "{\"name\":" + quoted(name) + ",\"product\":\"" + (rhythm ? "circuit-rhythm" : "circuit-tracks") + "\"";
  auto list = [&](const char* key, size_t n, auto&& nameOf, auto&& urlOf) { ix += std::string(",\"") + key + "\":["; for (size_t i = 0; i < n; i++) ix += std::string(i ? "," : "") + "{\"name\":" + quoted(nameOf(i)) + ",\"url\":" + quoted(urlOf(i)) + "}"; ix += "]"; };
  list("samples", samples.size(), [&](size_t i) { return samples[i].name; }, [&](size_t i) { return "samples/sample_" + std::to_string(i) + ".wav"; });
  if (!rhythm) list("patches", patches.size(), [&](size_t i) { return patches[i].name; }, [&](size_t i) { return "patches/patch_" + std::to_string(i) + ".syx"; });
  list("projects", projects.size(), [&](size_t i) { return (int)i == pr ? projects[i].name : std::string(); }, [&](size_t i) { return "projects/project_" + std::to_string(i) + ".ncs"; });
  ix += "}"; files.push_back({"index.json", Bytes(ix.begin(), ix.end())});
  for (int i : keep) if (i >= 0 && i < (int)samples.size() && !samples[i].d.empty()) {
    const Sample& s = samples[i]; Bytes b; const uint32_t n = (uint32_t)s.d.size() * 2, sr = (uint32_t)s.rate; b.reserve(n + 44);
    for (char c : {'R','I','F','F'}) b.push_back((uint8_t)c); w32(b, 36 + n); for (char c : {'W','A','V','E','f','m','t',' '}) b.push_back((uint8_t)c);
    w32(b, 16); w16(b, 1); w16(b, 1); w32(b, sr); w32(b, sr * 2); w16(b, 2); w16(b, 16); for (char c : {'d','a','t','a'}) b.push_back((uint8_t)c); w32(b, n);
    for (int16_t v : s.d) w16(b, (uint16_t)v);
    files.push_back({"samples/sample_" + std::to_string(i) + ".wav", std::move(b)});
  }
  if (!rhythm) for (size_t i = 0; i < patches.size(); i++) if (patches[i].present) {
    Bytes b = {0xf0, 0, 0x20, 0x29, 1, 0x64, 0, 0, 0}; b.insert(b.end(), patches[i].b.begin(), patches[i].b.end()); b.push_back(0xf7);
    files.push_back({"patches/patch_" + std::to_string(i) + ".syx", std::move(b)});
  }
  if (pr >= 0 && pr < (int)projects.size() && projects[pr].present) files.push_back({"projects/project_" + std::to_string(pr) + ".ncs", projects[pr].b});
  Bytes out, dir;
  for (auto& f : files) {
    const uint32_t c = crc32(f.second), n = (uint32_t)f.second.size(), at = (uint32_t)out.size();
    w32(out, 0x04034b50); w16(out, 20); w16(out, 0); w16(out, 0); w32(out, 0); w32(out, c); w32(out, n); w32(out, n); w16(out, (uint32_t)f.first.size()); w16(out, 0);
    out.insert(out.end(), f.first.begin(), f.first.end()); out.insert(out.end(), f.second.begin(), f.second.end());
    w32(dir, 0x02014b50); w16(dir, 20); w16(dir, 20); w16(dir, 0); w16(dir, 0); w32(dir, 0); w32(dir, c); w32(dir, n); w32(dir, n); w16(dir, (uint32_t)f.first.size()); w16(dir, 0); w16(dir, 0); w16(dir, 0); w16(dir, 0); w32(dir, 0); w32(dir, at);
    dir.insert(dir.end(), f.first.begin(), f.first.end());
  }
  const uint32_t at = (uint32_t)out.size(); out.insert(out.end(), dir.begin(), dir.end());
  w32(out, 0x06054b50); w16(out, 0); w16(out, 0); w16(out, (uint32_t)files.size()); w16(out, (uint32_t)files.size()); w32(out, (uint32_t)dir.size()); w32(out, at); w16(out, 0);
  return out;
}

Project blankProject(const Pack& pack) {
  Project p; p.rhythm = pack.rhythm; p.scene[0].used = true;
  for (int t = 0; t < 8; t++) { p.kind[t] = pack.rhythm ? T_SAMPLE : t < 2 ? T_SYNTH : t < 4 ? T_MIDI : T_DRUM; p.sound[t] = pack.rhythm ? t : t < 2 ? t : t >= 4 ? t - 4 : 0; if (pack.rhythm) { p.mix[t].knob[1] = 0; p.mix[t].knob[2] = 127; p.mix[t].knob[3] = 64; } }
  for (int i = 0; i < 2; i++) { if (pack.patches.size() > (size_t)i && pack.patches[i].present) p.patch[i] = pack.patches[i].b; else initPatch(p.patch[i].data()); }
  p.filterRes = pack.rhythm ? 30 : 64;
  return p;
}
bool parseProject(const Pack& pack, int slot, Project& out) {
  if (slot < 0 || slot >= (int)pack.projects.size()) return false;
  const Bytes& b = pack.projects[slot].b; const char* m = (const char*)b.data();
  out = Project();
  if (pack.rhythm) { if (b.size() != RHYTHM_SIZE || std::memcmp(m, "RUSE", 4)) return false; parseRhythm(b.data(), out); }
  else { if (b.size() != NCS_SIZE || std::memcmp(m, "USER", 4)) return false; parseTracks(b.data(), out); }
  out.tempo = clampv(out.tempo, 30, 300);
  return true;
}

// ------------------------------------------------------------------ scenes in time (js/song.js renderSong)
const int STEP_TICKS[8] = {120, 180, 240, 360, 480, 720, 960, 1440};
int stepOrder(const Pattern& p, int* o) {
  int n = 0;
  if (p.dir == 1) for (int i = p.end; i >= p.start; i--) o[n++] = i;
  else { for (int i = p.start; i <= p.end; i++) o[n++] = i; if (p.dir == 2 && n > 2) for (int i = p.end - 1; i > p.start; i--) o[n++] = i; }
  return n;
}
std::vector<int> songOrder(const Project& p) {
  std::vector<int> o;
  if (p.sceneChain.end > p.sceneChain.start) for (int s = p.sceneChain.start; s <= p.sceneChain.end; s++) o.push_back(s);
  else { for (int s = 0; s < 16; s++) if (p.scene[s].used) o.push_back(s); if (o.size() < 2) o = {p.byHand ? 16 : p.sceneChain.start}; }
  return o;
}
Timeline layOut(const Project& p, const std::vector<int>& scenes) {
  Timeline tl; int at = 0; int hold[8][K_COUNT]; for (auto& h : hold) std::fill(std::begin(h), std::end(h), -1);
  struct H { Event e; bool tie, dead; }; std::vector<H> hits;
  int ord[64];
  for (int si : scenes) {
    const Scene& sc = p.scene[si]; int len = 0;
    for (int t = 0; t < 8; t++) { int n = 0; for (int k = sc.chain[t].start; k <= sc.chain[t].end; k++) n += stepOrder(p.pat[t][k], ord) * STEP_TICKS[p.pat[t][k].rate]; len = std::max(len, n); }
    tl.starts.push_back({si, at, len});
    tl.ev.push_back({at, 0, Event::MUTES, -1, 0, 0, -1, sc.mask, 0, -1, at});
    for (int tr = 0; tr < 8; tr++) {
      const TrackKind kind = p.kind[tr]; const int hitKeys = kind == T_DRUM ? 2 : kind == T_SAMPLE ? 8 : 0;   // knobs that belong to each hit
      int t = 0;
      while (t < len) for (int k = sc.chain[tr].start; k <= sc.chain[tr].end && t < len; k++) {
        const Pattern& pt = p.pat[tr][k]; const int st = STEP_TICKS[pt.rate], micro = st / 6, n = stepOrder(pt, ord);
        for (int o = 0; o < n && t < len; o++, t += st) {
          const int i = ord[o]; const Step& s = pt.step[i];
          auto lo = std::lower_bound(pt.locks.begin(), pt.locks.end(), i * 6, [](const Lock& l, int x) { return l.pos < x; });
          auto hi = lo; while (hi != pt.locks.end() && hi->pos < i * 6 + 6) ++hi;
          for (int x = 0; x < s.n; x++) {
            const Hit& h = s.h[x];
            int dur = h.gate < 0 ? (h.multi ? micro : st / 2) : std::max<int>(1, h.gate) * micro; if (h.multi) dur = std::min(dur, micro);
            Event e{at + t + h.micro * micro, dur, Event::NOTE, (int8_t)tr, h.note, (uint8_t)clampv<int>(h.vel, 1, 127), h.sample, (int16_t)s.prob, 0, -1, at + t};
            if (hitKeys) {
              std::array<int16_t, 8> a; a.fill(-1); bool any = false;
              for (int q = 0; q < hitKeys; q++) if (hold[tr][q] >= 0) { a[q] = (int16_t)hold[tr][q]; any = true; }
              for (auto l = lo; l != hi; ++l) if (l->key < hitKeys && l->pos <= i * 6 + h.micro) { a[l->key] = l->value; any = true; }
              if (any) { e.locks = (int)tl.locks.size(); tl.locks.push_back(a); }
            }
            hits.push_back({e, h.tie, false});
          }
          for (auto l = lo; l != hi; ++l) {
            hold[tr][l->key] = l->value;
            if (l->key >= hitKeys && kind != T_MIDI) tl.ev.push_back({at + t + (l->pos - i * 6) * micro, 0, Event::KNOB, (int8_t)tr, 0, 0, -1, l->value, (int8_t)l->key, -1, at + t});
          }
        }
      }
    }
    at += len;
  }
  // A tied note carries on into the same note where it ends.
  std::map<int, std::vector<int>> by; for (size_t i = 0; i < hits.size(); i++) if (p.kind[hits[i].e.track] == T_SYNTH || p.kind[hits[i].e.track] == T_MIDI) by[hits[i].e.track * 256 + hits[i].e.note].push_back((int)i);
  for (auto& kv : by) {
    auto& v = kv.second; std::stable_sort(v.begin(), v.end(), [&](int a, int b) { return hits[a].e.tick < hits[b].e.tick; });
    for (size_t i = 0; i < v.size(); i++) { H& h = hits[v[i]]; if (!h.tie || h.dead) continue;
      for (size_t j = i + 1; j < v.size() && h.tie; j++) { H& n = hits[v[j]]; if (n.e.tick > h.e.tick + h.e.dur) break; if (n.e.tick == h.e.tick + h.e.dur) { h.e.dur += n.e.dur; h.tie = n.tie; n.dead = true; } } }
  }
  if (p.swing != 50 && p.swing >= 20 && p.swing <= 80) {
    const int unit = STEP_TICKS[p.swingRate < 8 ? p.swingRate : 3], shift = (int)std::floor((p.swing - 50) / 50.0 * unit + 0.5);
    for (H& h : hits) if (h.e.tick % (2 * unit) == unit) h.e.tick += shift;
  }
  for (const H& h : hits) if (!h.dead) tl.ev.push_back(h.e);
  std::stable_sort(tl.ev.begin(), tl.ev.end(), [](const Event& a, const Event& b) { return a.tick != b.tick ? a.tick < b.tick : a.type < b.type; });
  tl.length = at;
  return tl;
}
}
