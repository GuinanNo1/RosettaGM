// The Maschine+ VST3's parameter list, as a host reads it: vst3_params_check <TraxVST.so>
// Maschine shows eight to a page in this order, hidden ones too, so Pack must be the first (0.4.5).
#include <cstdio>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <string>
#include "travesty/factory.h"
#include "travesty/component.h"
#include "travesty/edit_controller.h"
#include "../core/params.hpp"

static int bad = 0;
static void ok(bool c, const char* what) { std::printf("%s%s\n", c ? "ok   " : "FAIL ", what); bad += !c; }
static std::string narrow(const int16_t* s) { std::string o; while (*s) o += (char)*s++; return o; }

int main(int argc, char** argv) {
  void* lib = argc > 1 ? dlopen(argv[1], RTLD_NOW) : nullptr; if (!lib) { std::printf("can't load: %s\n", argc > 1 ? dlerror() : "no file given"); return 1; }
  ((bool (*)(void*))dlsym(lib, "ModuleEntry"))(lib);
  auto f = (v3_plugin_factory**)((const void* (*)())dlsym(lib, "GetPluginFactory"))();
  v3_class_info ci; v3_cpp_obj(f)->get_class_info(f, 0, &ci);
  v3_component** c = nullptr; v3_cpp_obj(f)->create_instance(f, ci.class_id, v3_component_iid, (void**)&c); if (!c) { std::printf("no component\n"); return 1; }
  v3_cpp_obj_initialize(c, nullptr);
  v3_edit_controller** e = nullptr; v3_cpp_obj_query_interface(c, v3_edit_controller_iid, &e); if (!e) { std::printf("no controller\n"); return 1; }
  const int n = v3_cpp_obj(e)->get_parameter_count(e); bool names = true, values = true; v3_param_info p;
  ok(n == cvst::PR_COUNT + 4, "its own parameters and four MIDI controllers");
  for (int i = 0; i < cvst::PR_COUNT; i++) {
    v3_cpp_obj(e)->get_parameter_info(e, i, &p); const auto want = cvst::paramInfo(i);
    names &= narrow(p.title) == want.name;
    const double at = v3_cpp_obj(e)->get_parameter_normalised(e, p.param_id); values &= std::abs(at - (want.def - want.min) / (want.max - want.min)) < 1e-5;
  }
  ok(names, "in the order of params.hpp, Pack first"); ok(values, "each number leads to its own value");
  for (int i = 0; i < 4; i++) { const bool is = v3_cpp_obj(e)->get_parameter_info(e, cvst::PR_COUNT + i, &p) == V3_OK && (p.flags & V3_PARAM_IS_HIDDEN); ok(is, narrow(p.title).c_str()); }
  std::fflush(stdout); std::_Exit(bad ? 1 : 0);
}
