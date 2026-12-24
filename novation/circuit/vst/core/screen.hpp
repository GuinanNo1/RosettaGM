// CircuitVST: what the Maschine+ screens show. A plugin can't draw there: a page of Maschine's own
// scripts does (maschine/CircuitVSTPage.lua), and a script can't ask a plugin for anything but its
// parameters. So the page sets the parameter "Screen link" to a number, and while that isn't 0 this
// keeps a small text file with that number up to date: circuitvst-<number>.txt in memory (/dev/shm,
// else /tmp). First what changes seldom (names, saved knob values), then a line "live" and what moves.
#pragma once
#include <atomic>
#include <string>
#include <thread>
#include "library.hpp"

namespace cvst {
class Screen {
public:
  Screen(Engine& e, Library& l) : engine_(e), library_(l) {}
  ~Screen() { stop(); }
  void start(); void stop();
  static std::string folder();
  static std::string text(const Library::View& v, const Engine& e);   // the whole file
private:
  void run();
  Engine& engine_; Library& library_; std::thread thread_; std::atomic<bool> quit_{false};
};
}
