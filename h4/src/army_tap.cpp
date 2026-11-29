// Army slots by taps (a touch screen, or two clicks of a mouse): a tap on a creature, then a tap
// on an empty slot (of the same army or another one on the screen), moves the stack there as the
// game's own drag does: the second tap is not the game's, a drag from the first slot to it is
// given in its place (a press there, moves, a release over the empty slot). A tap on another
// creature is the game's own (it is picked in the first one's place), on the same one again too
// (a double click: its details); anywhere else the first is forgotten.
//
// The slots: a t_creature_array_window's (the adventure screen's army, a hero's, a town's
// garrison and visitors, the army dialogs), found in the window tree under the point; its army
// (a t_creature_array, 7 stacks) and its 7 slots' windows tell which slot it is and what is in it.
// H4_ARMY_TAP_LOG=1 logs the windows under each press.

#include "army_tap.h"

#include <atomic>
#include <cstdint>
#include <cstdlib>
#include <mutex>
#include <string>
#include <vector>

#include "runtime/log.h"
#include "runtime/runtime.h"

namespace h4 {
namespace {

using recomp::GPtr;
using recomp::GStr;
using recomp::Rd32;
using recomp::WarnF;

constexpr uint32_t kTopWindow = 0xABACF4;
constexpr uint32_t kRect = 0x90, kChildren = 0x34, kVisible = 0xA0;
constexpr uint32_t kCreatureArrayWindowVtable = 0x984CA8;  // t_creature_array_window (RTTI)
// The drag given in the second tap's place: its buttons' SDL_MouseID (not taken again here), and
// its moves as x86recomp's test pointer's (kTestPointer: places in the game's client pixels, the
// frame's, whatever the window's size; a press or release is where the last move left the pointer).
constexpr SDL_MouseID kTapDragMouse = 0xA4A7;
constexpr SDL_MouseID kTestPointer = 0xD51D51;

bool Logging() {
  static const bool on = [] {
    const char* e = std::getenv("H4_ARMY_TAP_LOG");
    return e && *e && *e != '0';
  }();
  return on;
}

std::string ClassName(uint32_t obj) {
  const uint32_t vt = Rd32(obj);
  if (vt < 0x401000 || vt > 0xAD6000) return "?";
  const uint32_t col = Rd32(vt - 4);
  if (col < 0x401000 || col > 0xAD6000) return "?";
  const uint32_t td = Rd32(col + 12);
  return td ? GStr(td + 8) : "?";
}

bool Contains(uint32_t w, int x, int y) {
  const int l = int32_t(Rd32(w + kRect)), t = int32_t(Rd32(w + kRect + 4));
  const int r = int32_t(Rd32(w + kRect + 8)), b = int32_t(Rd32(w + kRect + 12));
  return x >= l && x < r && y >= t && y < b;
}

// The visible windows under (x, y), from the top window down: at each level the last child that
// holds the point (the one drawn over the others).
std::vector<uint32_t> PathAt(int x, int y) {
  std::vector<uint32_t> path;
  uint32_t w = Rd32(kTopWindow);
  for (int depth = 0; w && depth < 16; depth++) {
    path.push_back(w);
    const uint32_t head = Rd32(w + kChildren);
    if (!head) break;
    uint32_t hit = 0;
    int i = 0;
    for (uint32_t node = Rd32(head); node != head && i < 1000; node = Rd32(node), i++) {
      const uint32_t c = Rd32(node + 8);
      if (c && GPtr(c + kVisible)[0] && Contains(c, x, y)) hit = c;
    }
    w = hit;
  }
  return path;
}

constexpr uint32_t kArmy = 0xD0;          // t_creature_array_window -> t_creature_array
constexpr uint32_t kSlots = 0x11C, kSlotSize = 0x3C, kSlotCount = 7;  // its slots: their windows
constexpr uint32_t kArraySlots = 0x10;     // t_creature_array: 7 t_creature_stack*
constexpr uint32_t kCreatureStackVtable = 0x984624;  // t_creature, at +8
constexpr uint32_t kHeroStackVtable = 0x989298;      // t_hero, at +8

bool Mapped(uint32_t p, uint32_t n = 4) {
  return p >= 0x10000 && recomp::g_proc->mem.IsCommitted(p) &&
         recomp::g_proc->mem.IsCommitted(p + n - 1);
}

struct Slot {
  uint32_t window = 0;  // the t_creature_array_window; 0: none under the point
  int index = -1;       // its slot there, -1 if not told
  bool filled = false;  // a creature (or a hero) in it
  bool operator==(const Slot& o) const { return window == o.window && index == o.index; }
};

// Which of the window's slots holds (x, y): the one whose windows (a slot's frame, its
// highlight, its picture) hold it.
int SlotIndex(uint32_t w, int x, int y) {
  for (uint32_t i = 0; i < kSlotCount; i++)
    for (uint32_t off = 0; off < kSlotSize; off += 4) {
      const uint32_t c = Rd32(w + kSlots + i * kSlotSize + off);
      if (!Mapped(c, kVisible + 4) || !Mapped(Rd32(c), 4)) continue;
      const uint32_t vt = Rd32(c);
      if (vt < 0x401000 || vt > 0xAD6000) continue;
      const int l = int32_t(Rd32(c + kRect)), t = int32_t(Rd32(c + kRect + 4));
      const int r = int32_t(Rd32(c + kRect + 8)), b = int32_t(Rd32(c + kRect + 12));
      if (r - l <= 0 || b - t <= 0 || r - l > 400 || b - t > 400) continue;
      if (x >= l && x < r && y >= t && y < b) return int(i);
    }
  return -1;
}

bool Filled(uint32_t w, int index) {
  if (index < 0) return false;
  const uint32_t army = Rd32(w + kArmy);
  if (!Mapped(army + kArraySlots, kSlotCount * 4)) return false;
  const uint32_t stack = Rd32(army + kArraySlots + uint32_t(index) * 4);
  if (!Mapped(stack + 8)) return false;
  const uint32_t vt = Rd32(stack + 8);
  return vt == kCreatureStackVtable || vt == kHeroStackVtable;
}

// The slot under (x, y).
Slot SlotAt(int x, int y) {
  const std::vector<uint32_t> path = PathAt(x, y);
  Slot s;
  for (uint32_t w : path)
    if (Rd32(w) == kCreatureArrayWindowVtable) s.window = w;
  if (s.window) {
    s.index = SlotIndex(s.window, x, y);
    s.filled = Filled(s.window, s.index);
  }
  if (Logging()) {
    std::string p;
    for (uint32_t w : path) p += " > " + ClassName(w);
    WarnF("army tap: at %d,%d%s: slot %d%s\n", x, y, p.c_str(), s.index, s.filled ? " (filled)" : "");
  }
  return s;
}

std::mutex g_mu;
Slot g_selected;                      // the first tap's slot (a creature in it)
int g_sel_x = 0, g_sel_y = 0;         // and where it was (the frame's pixels)
Slot g_down;                          // the slot the button went down on
float g_down_x = 0, g_down_y = 0;     // (the event's own units, for "moved")
int g_down_fx = 0, g_down_fy = 0;
bool g_down_moved = false;
bool g_swallow = false;               // the second tap's own press: its moves and release too
std::atomic<bool> g_dragging{false};  // the given drag under way

struct Step {
  Uint32 delay_ms;
  SDL_Event e;
};

// The drag, one event at a time with a pause between them (the game reads the mouse once a frame).
Uint32 SDLCALL NextStep(void* data, SDL_TimerID, Uint32) {
  auto* steps = static_cast<std::vector<Step>*>(data);
  if (steps->empty()) {
    delete steps;
    g_dragging = false;
    return 0;
  }
  Step s = steps->front();
  steps->erase(steps->begin());
  SDL_PushEvent(&s.e);
  if (steps->empty()) {
    delete steps;
    g_dragging = false;
    return 0;
  }
  return steps->front().delay_ms;
}

void GiveDrag(SDL_WindowID window, int fx0, int fy0, int fx1, int fy1) {
  const float x0 = float(fx0), y0 = float(fy0), x1 = float(fx1), y1 = float(fy1);
  auto* steps = new std::vector<Step>;
  auto motion = [&](float x, float y, bool held) {
    SDL_Event e{};
    e.type = SDL_EVENT_MOUSE_MOTION;
    e.motion.windowID = window;
    e.motion.which = kTestPointer;
    e.motion.state = held ? SDL_BUTTON_LMASK : 0;
    e.motion.x = x;
    e.motion.y = y;
    return e;
  };
  auto button = [&](float x, float y, bool down) {
    SDL_Event e{};
    e.type = down ? SDL_EVENT_MOUSE_BUTTON_DOWN : SDL_EVENT_MOUSE_BUTTON_UP;
    e.button.windowID = window;
    e.button.which = kTapDragMouse;
    e.button.button = SDL_BUTTON_LEFT;
    e.button.down = down;
    e.button.clicks = 1;
    (void)x, (void)y;
    return e;
  };
  constexpr Uint32 kPause = 40;
  steps->push_back({0, motion(x0, y0, false)});
  steps->push_back({kPause, button(x0, y0, true)});
  constexpr int kMoves = 6;
  for (int i = 1; i <= kMoves; i++) {
    const float f = float(i) / kMoves;
    steps->push_back({kPause, motion(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, true)});
  }
  steps->push_back({kPause * 2, button(x1, y1, false)});
  steps->push_back({kPause, motion(x1, y1, false)});
  g_dragging = true;
  if (!SDL_AddTimer(1, NextStep, steps)) {
    delete steps;
    g_dragging = false;
  }
}

}  // namespace

bool ArmyTapInput(const SDL_Event& e, int fx, int fy) {
  const bool button = e.type == SDL_EVENT_MOUSE_BUTTON_DOWN || e.type == SDL_EVENT_MOUSE_BUTTON_UP;
  if (e.type == SDL_EVENT_MOUSE_MOTION) {
    if (e.motion.which == kTestPointer && g_dragging) return false;  // (the drag's own)
    std::lock_guard<std::mutex> l(g_mu);
    if (g_swallow) return true;  // (the finger still down on the second slot)
    if (g_down.window && (std::abs(e.motion.x - g_down_x) > 12 || std::abs(e.motion.y - g_down_y) > 12))
      g_down_moved = true;
    return false;
  }
  if (!button || e.button.which == kTapDragMouse) return false;
  std::lock_guard<std::mutex> l(g_mu);
  if (e.button.button != SDL_BUTTON_LEFT) {
    g_selected = {};  // (a right click: the creature's details)
    return false;
  }
  if (e.type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
    const Slot slot = fx >= 0 && fy >= 0 ? SlotAt(fx, fy) : Slot{};
    if (g_selected.window && slot.window && slot.index >= 0 && !slot.filled && !g_dragging) {
      // The second tap, on an empty slot: the drag from the first one instead.
      WarnF("army tap: a stack moved from %d,%d to %d,%d\n", g_sel_x, g_sel_y, fx, fy);
      GiveDrag(e.button.windowID, g_sel_x, g_sel_y, fx, fy);
      g_selected = {};
      g_down = {};
      g_swallow = true;
      return true;
    }
    const bool same = slot.filled && slot == g_selected;
    if (!slot.filled || same) g_selected = {};  // none, or the same again (details): forgotten
    g_down = slot.filled && !same ? slot : Slot{};
    g_down_x = e.button.x, g_down_y = e.button.y;
    g_down_fx = fx, g_down_fy = fy;
    g_down_moved = false;
    return false;
  }
  // The release.
  if (g_swallow) {
    g_swallow = false;
    return true;
  }
  if (g_down.window && !g_down_moved) {
    g_selected = g_down;  // a tap on a creature (not a drag): the one to move
    g_sel_x = g_down_fx, g_sel_y = g_down_fy;
    WarnF("army tap: slot %d at %d,%d picked\n", g_selected.index, g_sel_x, g_sel_y);
  }
  g_down = {};
  return false;
}

}  // namespace h4
