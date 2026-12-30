// The Audio Unit's window on a Mac, as Logic shows it. Uses the installed TraxVST.component, on a Retina screen it makes for itself.
// - its size in points must stay right when it was made at another screen scale than the one it is shown at (0.4 opened twice too big);
// - its picture must fill it from the start, not only after the first resize (0.4.2 drew it at twice the size);
// - it must follow the host's size, and its own corner must resize it.
// clang++ -std=c++17 -fno-objc-arc au_window_check.mm -framework Cocoa -framework AudioToolbox -framework AudioUnit -framework OpenGL -o au_window_check
#include <AudioToolbox/AudioToolbox.h>
#include <AudioUnit/AudioUnit.h>
#include <AudioUnit/AUCocoaUIView.h>
#include <Cocoa/Cocoa.h>
#include <objc/runtime.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

// ---- a Retina screen (CoreGraphics' own classes, not in its headers)
@interface CGVirtualDisplayMode : NSObject
- (id)initWithWidth:(unsigned)w height:(unsigned)h refreshRate:(double)r;
@end
@interface CGVirtualDisplaySettings : NSObject
@property(retain) NSArray* modes; @property unsigned hiDPI;
@end
@interface CGVirtualDisplayDescriptor : NSObject
@property(retain) dispatch_queue_t queue; @property(retain) NSString* name; @property unsigned maxPixelsWide, maxPixelsHigh, vendorID, productID, serialNum; @property CGSize sizeInMillimeters;
@end
@interface CGVirtualDisplay : NSObject
@property(readonly) unsigned displayID;
- (id)initWithDescriptor:(id)d; - (BOOL)applySettings:(id)s;
@end

static CGFloat gScale = 0; static IMP realScale;                     // 0: the real one
static CGFloat fakeScale(id me, SEL s) { return gScale > 0 ? gScale : ((CGFloat(*)(id, SEL))realScale)(me, s); }
static int bad = 0;
static void result(bool ok, const char* what) { bad += !ok; std::printf("%s  %s\n", ok ? "ok  " : "FAIL", what); std::fflush(stdout); }
static void wait(double sec) {
  NSDate* end = [NSDate dateWithTimeIntervalSinceNow:sec];
  while ([end timeIntervalSinceNow] > 0) @autoreleasepool {
    if (NSEvent* e = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.01] inMode:NSDefaultRunLoopMode dequeue:YES]) [NSApp sendEvent:e];
  }
}
static NSScreen* retina() { for (NSScreen* s in [NSScreen screens]) if ([s backingScaleFactor] > 1) return s; return nil; }
static NSScreen* makeRetina() {
  if (NSScreen* s = retina()) return s;
  Class D = NSClassFromString(@"CGVirtualDisplayDescriptor"), S = NSClassFromString(@"CGVirtualDisplaySettings"), M = NSClassFromString(@"CGVirtualDisplayMode"), V = NSClassFromString(@"CGVirtualDisplay"); if (!D || !S || !M || !V) return nil;
  CGVirtualDisplayDescriptor* d = [[D alloc] init]; d.queue = dispatch_get_global_queue(QOS_CLASS_USER_INTERACTIVE, 0); d.name = @"Retina test"; d.maxPixelsWide = 5120; d.maxPixelsHigh = 2880; d.sizeInMillimeters = CGSizeMake(597, 336); d.vendorID = 0x1234; d.productID = 0x5678; d.serialNum = 1;
  static CGVirtualDisplay* v; v = [[V alloc] initWithDescriptor:d]; CGVirtualDisplaySettings* s = [[S alloc] init]; s.hiDPI = 1; s.modes = @[[[[M alloc] initWithWidth:2560 height:1440 refreshRate:60] autorelease]];
  const BOOL ok = v && [v applySettings:s]; for (int i = 0; i < 20 && !retina(); i++) wait(0.25);
  std::printf("virtual screen: made %d, settings %d\n", v != nil, ok); for (NSScreen* q in [NSScreen screens]) std::printf("  screen %.0f x %.0f at %gx\n", [q frame].size.width, [q frame].size.height, [q backingScaleFactor]);
  return retina();
}
static void expect(const char* what, NSView* v, double w, double h) {
  bool ok = true; std::string all;
  for (NSView* q = v; q; q = [[q subviews] firstObject]) { const NSSize s = [q frame].size; ok &= std::fabs(s.width - w) < 2 && std::fabs(s.height - h) < 2; char b[60]; std::snprintf(b, sizeof b, " %.1f x %.1f", s.width, s.height); all += b; }
  char b[300]; std::snprintf(b, sizeof b, "%s:%s points (should be %.0f x %.0f)", what, all.c_str(), w, h); result(ok, b);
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
constexpr int PW = 245, PH = 166; typedef std::vector<uint8_t> Shot;
static Shot snap(NSWindow* w, NSView* v) {                         // what the screen shows of the view
  Shot p(PW * PH * 4); char cmd[120]; std::snprintf(cmd, sizeof cmd, "/usr/sbin/screencapture -x -o -l%ld /tmp/au_window.png", (long)[w windowNumber]); std::system(cmd);
  NSImage* file = [[[NSImage alloc] initWithContentsOfFile:@"/tmp/au_window.png"] autorelease]; CGImageRef i = [file CGImageForProposedRect:nullptr context:nil hints:nil]; if (!i) { result(false, "no picture of the window"); return p; }
  const double k = CGImageGetWidth(i) / [w frame].size.width; const NSRect r = [v convertRect:[v bounds] toView:nil];
  CGImageRef c = CGImageCreateWithImageInRect(i, CGRectMake(r.origin.x * k, ([w frame].size.height - NSMaxY(r)) * k, r.size.width * k, r.size.height * k));
  CGColorSpaceRef rgb = CGColorSpaceCreateDeviceRGB(); CGContextRef x = CGBitmapContextCreate(p.data(), PW, PH, 8, PW * 4, rgb, kCGImageAlphaPremultipliedLast); CGContextDrawImage(x, CGRectMake(0, 0, PW, PH), c);
  CGContextRelease(x); CGColorSpaceRelease(rgb); CGImageRelease(c);
  double mean = 0, var = 0; for (uint8_t b : p) mean += b; mean /= p.size(); for (uint8_t b : p) var += (b - mean) * (b - mean); std::printf("      picture: %zu wide, mean %.0f, spread %.0f\n", CGImageGetWidth(i), mean, std::sqrt(var / p.size())); return p;
}
static double apart(const Shot& a, const Shot& b) { double d = 0; for (size_t i = 0; i < a.size(); i++) d += std::abs(a[i] - b[i]); return d / a.size(); }
static void surface(NSView* v) { NSView* g = v; while ([[g subviews] count]) g = [[g subviews] firstObject]; std::printf("      drawing view: layer %d at %gx, window %gx, screen %gx\n", [g layer] != nil, [g layer] ? [[g layer] contentsScale] : 0, [[g window] backingScaleFactor], [[[g window] screen] backingScaleFactor]); }

int main() {
  @autoreleasepool {
    [NSApplication sharedApplication]; [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory]; [NSApp finishLaunching];
    NSScreen* screen = makeRetina(); result(screen != nil, "a Retina screen to test on"); if (!screen) screen = [NSScreen mainScreen];
    const double real = [screen backingScaleFactor]; const NSPoint at = [screen frame].origin;
    realScale = method_setImplementation(class_getInstanceMethod([NSScreen class], @selector(backingScaleFactor)), (IMP)fakeScale);
    AudioComponentDescription d = {kAudioUnitType_MusicDevice, 'CcVs', 'RoGM', 0, 0}; AudioComponent c = AudioComponentFindNext(nullptr, &d); AudioUnit au = nullptr;
    if (!c || AudioComponentInstanceNew(c, &au) != noErr) { std::puts("FAIL  TraxVST.component isn't installed"); return 1; }
    AudioUnitInitialize(au);
    for (int i = 0; i < 2; i++) {
      const double made = i & 1 ? 2 : 1; char what[120]; auto say = [&](const char* s) { std::snprintf(what, sizeof what, "made at %gx: %s", made, s); return what; };
      NSWindow* win = [[NSWindow alloc] initWithContentRect:NSMakeRect(at.x, at.y, 1400, 1000) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO]; [win setReleasedWhenClosed:NO];
      gScale = made; NSView* v = open(au); if (!v) { std::puts("FAIL  no window"); return 1; }
      gScale = 0; [[win contentView] addSubview:v]; [win orderFrontRegardless]; wait(1.5);
      expect(say("shown"), v, 980, 666); surface(v); const Shot first = snap(win, v);
      [v setFrame:NSMakeRect(0, 0, 1176, 799)]; wait(0.5); expect(say("the host made it bigger"), v, 1176, 799); surface(v); const Shot big = snap(win, v);
      [v setFrame:NSMakeRect(0, 0, 980, 666)]; wait(0.5); expect(say("and smaller"), v, 980, 666); const Shot back = snap(win, v);
      std::snprintf(what, sizeof what, "      the first picture against the later ones: %.1f, %.1f", apart(first, big), apart(first, back)); std::puts(what); result(apart(first, big) < 8 && apart(first, back) < 3, "the picture filled the window from the start");
      mouse(win, NSEventTypeLeftMouseDown, 974, 6); for (int k = 1; k <= 7; k++) mouse(win, NSEventTypeLeftMouseDragged, 974 + 28 * k, 6); mouse(win, NSEventTypeLeftMouseUp, 974 + 196, 6);
      expect(say("corner dragged 196 points out"), v, 1176, 799);
      if (i == 0) { [v removeFromSuperview]; [v release]; v = open(au); [[win contentView] addSubview:v]; wait(1); expect(say("closed and opened again"), v, 1176, 799); }
      mouse(win, NSEventTypeLeftMouseDown, 1170, 6); for (int k = 1; k <= 7; k++) mouse(win, NSEventTypeLeftMouseDragged, 1170 - 28 * k, 6); mouse(win, NSEventTypeLeftMouseUp, 974, 6);
      expect(say("and dragged back"), v, 980, 666);
      [v removeFromSuperview]; [v release]; [win close]; [win release]; wait(0.2);
    }
    std::printf("tested at %gx\n", real); AudioComponentInstanceDispose(au);
  }
  std::puts(bad ? "FAILED" : "all ok"); return bad ? 1 : 0;
}
