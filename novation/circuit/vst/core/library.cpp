#include "library.hpp"
#include <algorithm>
#include <chrono>
#include <filesystem>
#include "data.gen.hpp"

namespace cvst {
namespace fs = std::filesystem;
constexpr size_t KEEP_MAX = 32u << 20;                 // the largest copy of a song kept in a host's project: more than a full pack (Tracks about 19 MB of samples, Rhythm 21)
static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
std::string toBase64(const Bytes& b) {
  std::string o; o.reserve((b.size() + 2) / 3 * 4);
  for (size_t i = 0; i < b.size(); i += 3) { const uint32_t v = b[i] << 16 | (i + 1 < b.size() ? b[i + 1] << 8 : 0) | (i + 2 < b.size() ? b[i + 2] : 0); o += B64[v >> 18]; o += B64[v >> 12 & 63]; o += i + 1 < b.size() ? B64[v >> 6 & 63] : '='; o += i + 2 < b.size() ? B64[v & 63] : '='; }
  return o;
}
Bytes fromBase64(const std::string& s) {
  static const auto T = [] { std::array<int8_t, 256> t; t.fill(-1); for (int i = 0; i < 64; i++) t[(uint8_t)B64[i]] = (int8_t)i; return t; }();
  Bytes o; o.reserve(s.size() / 4 * 3); uint32_t v = 0; int n = 0;
  for (char c : s) { const int x = T[(uint8_t)c]; if (x < 0) continue; v = v << 6 | (uint32_t)x; if (++n == 4) { o.push_back(uint8_t(v >> 16)); o.push_back(uint8_t(v >> 8)); o.push_back((uint8_t)v); n = 0; v = 0; } }
  if (n == 3) { o.push_back(uint8_t(v >> 10)); o.push_back(uint8_t(v >> 2)); } else if (n == 2) o.push_back(uint8_t(v >> 4));
  return o;
}

void Library::start(float sr) { if (thread_.joinable()) return; sr_ = sr; quit_ = false; thread_ = std::thread([this] { run(); }); }
void Library::stop() { quit_ = true; cv_.notify_all(); if (thread_.joinable()) thread_.join(); }
void Library::setSampleRate(float sr) { std::lock_guard<std::mutex> g(m_); if (sr != sr_) { sr_ = sr; remake_ = true; busy_ = true; } }
void Library::open(const std::string& path) { std::lock_guard<std::mutex> g(m_); file_ = path; savedIndex_ = -1; keep_.clear(); again_ = true; busy_ = true; cv_.notify_all(); }
bool Library::settled() { return !busy_.load() && pack_.load() == curIndex_ && project_.load() == curProject_; }
bool Library::wait(int ms) {
  if (!thread_.joinable()) return false;
  std::unique_lock<std::mutex> g(m_); cv_.notify_all();
  return cv_.wait_for(g, std::chrono::milliseconds(ms), [&] { return settled(); });
}
Library::View Library::view() { std::lock_guard<std::mutex> g(m_); return view_; }
void Library::run() {
  while (!quit_) {
    bool more = false;
    try { more = step(); } catch (const std::exception& e) { std::lock_guard<std::mutex> g(m_); view_.message = e.what(); version_++; busy_ = false; }
    while (const Song* s = engine_.retired()) alive_.erase(std::remove_if(alive_.begin(), alive_.end(), [&](auto& a) { return a.get() == s; }), alive_.end());
    if (more) continue;
    std::unique_lock<std::mutex> g(m_); cv_.notify_all(); cv_.wait_for(g, std::chrono::milliseconds(40));
  }
}
void Library::scan() {
  std::vector<std::string> files; std::string where;
  for (const std::string& d : folders_) {
    std::error_code ec; fs::path dir = fs::u8path(d); if (d.empty() || !fs::is_directory(dir, ec)) continue;
    for (auto it = fs::directory_iterator(dir, ec); !ec && it != fs::directory_iterator(); it.increment(ec)) {
      const std::string f = it->path().u8string(), n = it->path().filename().u8string();
      if (!n.empty() && n[0] != '.' && packExtension(f)) files.push_back(f);
    }
    if (where.empty() || !files.empty()) where = d;
    if (!files.empty()) break;
  }
  auto key = [](const std::string& f) { std::string n = fs::u8path(f).filename().u8string(); for (char& c : n) if (c >= 'A' && c <= 'Z') c += 32; return n; };
  std::sort(files.begin(), files.end(), [&](const std::string& a, const std::string& b) { return key(a) < key(b); });
  if (files.size() > 128) files.resize(128);
  std::lock_guard<std::mutex> g(m_); view_.folder = files; view_.folderPath = where; version_++;
}
// A saved pack that has moved (its folder was renamed, say): the one with the same name in the pack folder.
static std::string found(const std::string& path, const std::vector<std::string>& folder) {
  std::error_code ec; const fs::path p = fs::u8path(path); if (path.empty() || fs::exists(p, ec)) return path;
  for (auto& f : folder) if (fs::u8path(f).filename() == p.filename()) return f;
  return path;
}
// One look at what is wanted; true when something was loaded.
bool Library::step() {
  if (rescan_.exchange(false)) scan();
  const int wantIndex = pack_.load(), wantProject = project_.load(); std::string file, keep, savedPath; int savedIndex; bool again, remake; std::vector<std::string> folder;
  { std::lock_guard<std::mutex> g(m_); file = file_; keep = keep_; savedPath = savedPath_; savedIndex = savedIndex_; again = again_; remake = remake_; again_ = remake_ = false; folder = view_.folder; }
  std::string message; std::shared_ptr<const Pack> p = cur_;
  if (again || wantIndex != curIndex_ || !cur_) {
    std::string path; bool missing = false;
    if (savedIndex >= 0 && savedIndex == wantIndex) path = found(savedPath, folder);   // as the host's project had it, whatever the folder holds now
    else if (wantIndex > 0) { if (wantIndex <= (int)folder.size()) path = folder[wantIndex - 1]; else { missing = true; message = folder.empty() ? "No packs in the TraxVST Packs folder yet." : "The folder has " + std::to_string(folder.size()) + " packs."; } }
    else path = file;
    if (missing) { if (!p) p = readPack(BUILTIN_PACK, BUILTIN_PACK_SIZE, ""); }
    else if (again || path != curPath_ || !p) {
      std::shared_ptr<Pack> q; std::string trouble;
      if (path.empty()) q = readPack(BUILTIN_PACK, BUILTIN_PACK_SIZE, "");
      else try { q = readPackFile(path); } catch (const std::exception& e) { trouble = e.what(); }
      if (!q && savedIndex == wantIndex && !keep.empty()) {
        try { const Bytes b = fromBase64(keep); q = readPack(b.data(), b.size(), path); message = "Playing the copy saved in this project."; } catch (const std::exception&) { q = nullptr; }
      }
      if (q) p = q; else { message = trouble; if (!p) p = readPack(BUILTIN_PACK, BUILTIN_PACK_SIZE, ""); }
    }
    { std::lock_guard<std::mutex> g(m_); view_.message = message; }
  }
  const bool newPack = p != cur_;
  if (!newPack && wantProject == curProject_ && !remake && !again) { curIndex_ = wantIndex; if (pack_.load() == wantIndex) busy_ = false; return false; }
  // A project number left over from another pack, with nothing in it here: the first song.
  int slot = wantProject - 1; const bool stale = newPack && cur_ && wantProject == curProject_ && savedIndex != wantIndex;
  if (slot < 0 || slot >= (int)p->projects.size() || (stale && !p->projects[slot].notes)) slot = p->firstProject();
  cur_ = p; curPath_ = p->path;
  load(p, slot, wantIndex);
  curIndex_ = wantIndex; curProject_ = wantProject;   // last: wait() looks at these
  return true;
}
void Library::load(std::shared_ptr<const Pack> p, int slot, int index) {
  float sr; { std::lock_guard<std::mutex> g(m_); sr = sr_; }
  auto s = makeSong(p, slot, sr); alive_.push_back(s);
  if (const Song* old = engine_.offer(s.get())) alive_.erase(std::remove_if(alive_.begin(), alive_.end(), [&](auto& a) { return a.get() == old; }), alive_.end());
  std::lock_guard<std::mutex> g(m_); view_.song = s; view_.file = p->path; view_.index = index; view_.version = ++version_;
}

std::string Library::saveWhich() { std::lock_guard<std::mutex> g(m_); return std::to_string(std::max(0, view_.index)) + "|" + view_.file; }
std::string Library::saveSong() {
  const View v = view(); if (!v.song || v.file.empty()) return "";
  std::vector<int> extra; for (int t = 0; t < 8; t++) if (v.song->p.kind[t] == T_DRUM || v.song->p.kind[t] == T_SAMPLE) if (const int n = (int)std::lround(engine_.param(PR_SOUND + t))) extra.push_back(n - 1);
  const Bytes b = v.song->pack->compact(v.song->slot, extra);
  return b.size() > KEEP_MAX ? "" : toBase64(b);
}
void Library::restoreWhich(const std::string& s) {
  const size_t bar = s.find('|'); std::lock_guard<std::mutex> g(m_);
  if (bar == std::string::npos) { file_ = s; savedIndex_ = -1; }
  else { savedIndex_ = std::atoi(s.substr(0, bar).c_str()); savedPath_ = s.substr(bar + 1); if (savedIndex_ == 0) file_ = savedPath_; }
  again_ = true; busy_ = true; cv_.notify_all();
}
void Library::restoreSong(const std::string& s) { std::lock_guard<std::mutex> g(m_); if (s == keep_) return; keep_ = s; if (!s.empty()) { again_ = true; busy_ = true; cv_.notify_all(); } }
}
