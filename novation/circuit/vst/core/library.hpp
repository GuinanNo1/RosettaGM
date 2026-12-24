// CircuitVST: finds packs, reads them on a thread of its own and hands their projects to the
// engine; also what the plugin saves with a host's project.
#pragma once
#include <atomic>
#include <condition_variable>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#include "engine.hpp"

namespace cvst {
class Library {
public:
  // What the window shows.
  struct View { std::shared_ptr<const Song> song; std::string file, message; std::vector<std::string> folder; std::string folderPath; int index = 0; unsigned version = 0; };
  Library(Engine& e, std::vector<std::string> folders) : engine_(e), folders_(std::move(folders)) {}
  ~Library() { stop(); }
  void start(float sampleRate); void stop();
  void setSampleRate(float sr);
  // Any thread, the audio thread too: the Pack (0 the opened file, 1.. the folder) and Project (0 the
  // first one with a song, 1-64) parameters.
  void wantPack(int n) { pack_.store(n); } void wantProject(int n) { project_.store(n); }
  void open(const std::string& path);                  // an opened file ("" = the built-in sounds)
  bool wait(int ms);                                   // until everything asked for is ready
  View view(); unsigned version() const { return version_.load(); }
  void rescan() { rescan_.store(true); }
  // The two texts kept in a host's project: which pack, and a copy of the song playing.
  std::string saveWhich(); std::string saveSong();
  void restoreWhich(const std::string& s); void restoreSong(const std::string& s);
private:
  void run(); bool step(); void scan(); void load(std::shared_ptr<const Pack> p, int project, int index); bool settled();
  Engine& engine_; std::vector<std::string> folders_; float sr_ = 48000; std::thread thread_; std::atomic<bool> quit_{false};
  std::atomic<int> pack_{0}, project_{0}; std::atomic<unsigned> version_{0}; std::atomic<bool> rescan_{true}, busy_{true};
  std::mutex m_; std::condition_variable cv_;           // guards what follows
  View view_; std::string file_, savedPath_, keep_; int savedIndex_ = -1; bool again_ = true, remake_ = false;
  // the thread's own
  std::shared_ptr<const Pack> cur_; std::string curPath_; std::atomic<int> curIndex_{-1}, curProject_{-1}; std::vector<std::shared_ptr<const Song>> alive_;
};
std::string toBase64(const Bytes& b); Bytes fromBase64(const std::string& s);
}
