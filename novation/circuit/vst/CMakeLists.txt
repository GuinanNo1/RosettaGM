# TraxVST: a Circuit Tracks and Circuit Rhythm player as a plugin (VST3, CLAP; AU on a Mac).
# See README.md for how to build it.
cmake_minimum_required(VERSION 3.15)
if(APPLE)
  set(CMAKE_OSX_DEPLOYMENT_TARGET "10.15" CACHE STRING "")
  set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
endif()
project(TraxVST VERSION 0.5.1 LANGUAGES C CXX)
option(CVST_HEADLESS "No window and no graphics libraries (Maschine+)" OFF)
option(CVST_TESTS "Build the test programs" OFF)
set(CVST_DPF "" CACHE PATH "A copy of DPF (github.com/DISTRHO/DPF, ISC licence); fetched when empty")
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Changes to DPF for the window on a Mac (Logic, 31 Dec 2026; docs/traxvst-handoff.md). The build stops if DPF's code no longer matches.
function(cvst_patch file old new)
  file(READ "${file}" src)
  string(FIND "${src}" "${new}" done)
  if(done EQUAL -1)
    string(FIND "${src}" "${old}" at)
    if(at EQUAL -1)
      message(FATAL_ERROR "${file} has changed: check cvst_fix_dpf")
    endif()
    string(REPLACE "${old}" "${new}" src "${src}")
    file(WRITE "${file}" "${src}")
  endif()
endfunction()
function(cvst_fix_dpf dir)
  if(CVST_HEADLESS)
    # Maschine+ shows parameters in the order they are listed, hidden or not, and DPF lists 2080 MIDI controllers (130 for
    # each channel) first: TraxVST's own were out of reach. Here its own come first, then the four controllers it uses, on
    # channel 1. The parameters' numbers (ids) stay.
    set(f "${dir}/distrho/src/DistrhoPluginVST3.cpp")
    cvst_patch("${f}" [==[        return fVst3ParameterCount;
    }

    v3_result getParameterInfo(const int32_t rindex, v3_param_info* const info) const noexcept
    {
        std::memset(info, 0, sizeof(v3_param_info));
        DISTRHO_SAFE_ASSERT_RETURN(rindex >= 0, V3_INVALID_ARG);
]==] [==[        return fParameterCount + 4;
    }

    v3_result getParameterInfo(const int32_t listed, v3_param_info* const info) const noexcept
    {
        std::memset(info, 0, sizeof(v3_param_info));
        DISTRHO_SAFE_ASSERT_RETURN(listed >= 0 && listed < getParameterCount(), V3_INVALID_ARG);
        static constexpr const int kUsedCCs[4] = { 64, 120, 123, 129 };     // sustain, sound off, notes off, pitch bend
        const int32_t own = static_cast<int32_t>(fParameterCount);
        const int32_t rindex = listed < own ? static_cast<int32_t>(kVst3InternalParameterCount) + listed
                                            : static_cast<int32_t>(kVst3InternalParameterMidiCC_start) + kUsedCCs[listed - own];
]==])
    cvst_patch("${f}" [==[        *id = kVst3InternalParameterMidiCC_start + channel * 130 + cc;]==] [==[        if (channel != 0 || (cc != 64 && cc != 120 && cc != 123 && cc != 129))
            return V3_FALSE;
        *id = kVst3InternalParameterMidiCC_start + cc;]==])
  endif()
  if(NOT APPLE)
    return()
  endif()
  # The scale of the screen the window is on, not of the one it was made for: the host was told twice or half the size.
  cvst_patch("${dir}/dgl/src/Window.cpp" [==[double Window::getScaleFactor() const noexcept
{
    return]==] [==[double Window::getScaleFactor() const noexcept
{
    if (pData->view != nullptr) { const double now = puglGetScaleFactor(pData->view); if (now > 0) return now; }
    return]==])
  # The picture's surface follows that scale too, by a real change of size: else it is drawn twice too big until the first resize.
  cvst_patch("${dir}/dgl/src/pugl-upstream/src/mac_gl.m" [==[- (void)drawRect:(NSRect)rect
{]==] [==[static double viewScaleNow(NSView* const v)      // as puglGetScaleFactor
{
  const double s = [[[v window] screen] backingScaleFactor];
  return s > 0 ? s : [[v window] backingScaleFactor];
}

- (void)renewSurface
{
  if (![self window]) return;
  if ([self layer]) [[self layer] setContentsScale:viewScaleNow(self)];
  const NSSize size = [self frame].size;
  [self setFrameSize:NSMakeSize(size.width, size.height - 1)];
  [self setFrameSize:size];
  [[self openGLContext] update];
  [self reshape];
  [self setNeedsDisplay:YES];
}

- (void)viewDidMoveToWindow
{
  [super viewDidMoveToWindow];
  [self renewSurface];
}

- (void)viewDidChangeBackingProperties
{
  [super viewDidChangeBackingProperties];
  [self renewSurface];
}

- (void)drawRect:(NSRect)rect
{
  if ([self layer] && [self window] && [[self layer] contentsScale] != viewScaleNow(self) && puglview->impl->renewals < 20) {
    ++puglview->impl->renewals;
    [self performSelector:@selector(renewSurface) withObject:nil afterDelay:0];
  }]==])
  cvst_patch("${dir}/dgl/src/pugl-upstream/src/mac.h" [==[struct PuglInternalsImpl {]==] [==[struct PuglInternalsImpl {
  unsigned renewals;]==])
  # The host may resize the Audio Unit's view, and what is in it follows.
  cvst_patch("${dir}/distrho/src/DistrhoUIAU.mm" [==[    [self setHidden:YES];
    return self;]==] [==[    [self setHidden:YES];
    [self setAutoresizingMask:NSViewWidthSizable | NSViewHeightSizable];
    return self;]==])
  cvst_patch("${dir}/distrho/src/DistrhoUIAU.mm" [==[- (BOOL) isFlipped
{]==] [==[- (void) setFrameSize:(NSSize)size
{
    [super setFrameSize:size];
    for (NSView* v in [self subviews])
    {
        [v setFrame:[self bounds]];
        for (NSView* w in [v subviews])
            [w setFrame:[v bounds]];
    }
}

- (BOOL) isFlipped
{]==])
  cvst_patch("${dir}/distrho/src/DistrhoUIAU.mm" [==[        const NSSize size = NSMakeSize(width / scaleFactor, height / scaleFactor);

        [fParentView]==] [==[        const NSSize size = NSMakeSize(width / scaleFactor, height / scaleFactor);
        const NSSize now = [fParentView frame].size;
        if (std::abs(now.width - size.width) < 1 && std::abs(now.height - size.height) < 1) return;    // the host's own size, rounded

        [fParentView]==])
endfunction()

if(CVST_DPF)
  cvst_fix_dpf("${CVST_DPF}")
  add_subdirectory("${CVST_DPF}" dpf EXCLUDE_FROM_ALL)
else()
  include(FetchContent)
  FetchContent_Declare(dpf GIT_REPOSITORY https://github.com/DISTRHO/DPF.git GIT_TAG 4238e1c7f0351bbe488d79f0899c540543ac7583)
  FetchContent_GetProperties(dpf)
  if(NOT dpf_POPULATED)
    FetchContent_Populate(dpf)
    cvst_fix_dpf("${dpf_SOURCE_DIR}")
    add_subdirectory(${dpf_SOURCE_DIR} ${dpf_BINARY_DIR} EXCLUDE_FROM_ALL)
  endif()
endif()

set(CORE core/synth.cpp core/pack.cpp core/mixer.cpp core/rhythmfx.cpp core/engine.cpp core/library.cpp core/builtin.gen.cpp)
if(NOT MSVC)
  set_source_files_properties(core/synth.cpp core/mixer.cpp core/rhythmfx.cpp core/engine.cpp PROPERTIES COMPILE_OPTIONS "-O3;-ffast-math;-fno-finite-math-only")
endif()
if(CVST_HEADLESS)
  dpf_add_plugin(TraxVST TARGETS vst3 clap FILES_DSP plugin/plugin.cpp ${CORE} core/names.cpp core/screen.cpp)
  target_compile_definitions(TraxVST PUBLIC CVST_HEADLESS)
else()
  dpf_add_plugin(TraxVST TARGETS vst3 clap au UI_TYPE opengl USE_FILE_BROWSER FILES_DSP plugin/plugin.cpp ${CORE} FILES_UI plugin/ui.cpp core/names.cpp)
endif()
target_include_directories(TraxVST PUBLIC plugin)
if(MINGW)
  foreach(t vst3 clap)
    target_link_options(TraxVST-${t} PRIVATE -static)
  endforeach()
elseif(UNIX AND NOT APPLE)
  foreach(t vst3 clap)
    target_link_options(TraxVST-${t} PRIVATE -static-libstdc++ -static-libgcc)
  endforeach()
endif()

if(CVST_TESTS)
  foreach(t dump_song render engine_check host_notes phaser_check fx_dump screen_host)
    add_executable(${t} tests/${t}.cpp ${CORE} core/names.cpp core/screen.cpp)
    find_package(Threads REQUIRED)
    target_link_libraries(${t} PRIVATE Threads::Threads)
  endforeach()
endif()
