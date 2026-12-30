// The Audio Unit's window on a Mac, as Logic shows it: its size in points must stay right when the screen it was made for isn't the
// screen it is shown on (Retina or not), and its corner must resize it. Uses the installed TraxVST.component.
// clang++ -std=c++17 -fno-objc-arc au_window_check.mm -framework Cocoa -framework AudioToolbox -framework AudioUnit -o au_window_check
#include <AudioToolbox/AudioToolbox.h>
#include <AudioUnit/AudioUnit.h>
#include <AudioUnit/AUCocoaUIView.h>
#include <Cocoa/Cocoa.h>
#include <objc/runtime.h>
#include <cmath>
#include <cstdio>

static CGFloat gScale = 1;
static CGFloat fakeScale(id, SEL) { return gScale; }
static int bad = 0;
static void wait(double sec) {
  NSDate* end = [NSDate dateWithTimeIntervalSinceNow:sec];
  while ([end timeIntervalSinceNow] > 0) @autoreleasepool {
    if (NSEvent* e = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.01] inMode:NSDefaultRunLoopMode dequeue:YES]) [NSApp sendEvent:e];
  }
}
static void expect(const char* what, NSView* v, double w, double h) {
  const NSSize s = [v frame].size; const bool ok = std::fabs(s.width - w) < 3 && std::fabs(s.height - h) < 3; bad += !ok;
  std::printf("%s  %s: %.0f x %.0f points (should be %.0f x %.0f)\n", ok ? "ok  " : "FAIL", what, s.width, s.height, w, h);
}
static NSView* open(AudioUnit au) {
  AudioUnitCocoaViewInfo info = {}; UInt32 size = sizeof info;
  if (AudioUnitGetProperty(au, kAudioUnitProperty_CocoaUI, kAudioUnitScope_Global, 0, &info, &size) != noErr) return nil;
  NSBundle* b = [NSBundle bundleWithURL:(NSURL*)info.mCocoaAUViewBundleLocation]; Class c = [b classNamed:(NSString*)info.mCocoaAUViewClass[0]];
  return [[[[c alloc] init] uiViewForAudioUnit:au withSize:NSMakeSize(0, 0)] retain];
}
static void mouse(NSWindow* w, NSEventType t, double x, double y) {
  [w sendEvent:[NSEvent mouseEventWithType:t location:NSMakePoint(x, y) modifierFlags:0 timestamp:[[NSProcessInfo processInfo] systemUptime] windowNumber:[w windowNumber] context:nil eventNumber:0 clickCount:1 pressure:1]]; wait(0.1);
}
int main() {
  @autoreleasepool {
    [NSApplication sharedApplication]; [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory]; [NSApp finishLaunching];
    std::printf("this screen's own scale: %g\n", [[NSScreen mainScreen] backingScaleFactor]);
    method_setImplementation(class_getInstanceMethod([NSScreen class], @selector(backingScaleFactor)), (IMP)fakeScale);
    AudioComponentDescription d = {kAudioUnitType_MusicDevice, 'CcVs', 'RoGM', 0, 0}; AudioComponent c = AudioComponentFindNext(nullptr, &d); AudioUnit au = nullptr;
    if (!c || AudioComponentInstanceNew(c, &au) != noErr) { std::puts("FAIL  TraxVST.component isn't installed"); return 1; }
    AudioUnitInitialize(au);
    const double made[] = {1, 2, 1}, shown[] = {1, 1, 2};
    for (int i = 0; i < 3; i++) {
      NSWindow* win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1900, 1300) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO]; [win setReleasedWhenClosed:NO];
      gScale = made[i]; NSView* v = open(au); if (!v) { std::puts("FAIL  no window"); return 1; }
      char what[80]; std::snprintf(what, sizeof what, "made at %gx", made[i]); expect(what, v, 980, 666);
      [[win contentView] addSubview:v]; gScale = shown[i]; [win orderFrontRegardless]; [v setNeedsDisplay:YES]; wait(1.5);
      std::snprintf(what, sizeof what, "made at %gx, shown at %gx", made[i], shown[i]); expect(what, v, 980, 666);
      if (i == 0) {
        mouse(win, NSEventTypeLeftMouseDown, 974, 6); for (int k = 1; k <= 7; k++) mouse(win, NSEventTypeLeftMouseDragged, 974 + 28 * k, 6); mouse(win, NSEventTypeLeftMouseUp, 974 + 196, 6);
        expect("corner dragged 196 points out", v, 1176, 799.2);
        [v removeFromSuperview]; [v release]; v = open(au); [[win contentView] addSubview:v]; wait(1); expect("closed and opened again", v, 1176, 799.2);
        mouse(win, NSEventTypeLeftMouseDown, 1170, 6); for (int k = 1; k <= 7; k++) mouse(win, NSEventTypeLeftMouseDragged, 1170 - 28 * k, 6); mouse(win, NSEventTypeLeftMouseUp, 974, 6);
        expect("and dragged back", v, 980, 666);
      }
      [v removeFromSuperview]; [v release]; [win close]; [win release]; wait(0.2);
    }
    AudioComponentInstanceDispose(au);
  }
  std::puts(bad ? "FAILED" : "all ok"); return bad ? 1 : 0;
}
