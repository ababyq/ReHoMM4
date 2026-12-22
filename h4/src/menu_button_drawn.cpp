// menu_button.h in every app: the ⚙ button over the main menu (☁️ the save sync and ☕ the author's
// Ko-fi page left of it, where the app has them) and the settings it opens, drawn into the
// presented frame (gfx::SetPresentBadge), their clicks (the mouse, taps, the trackpad, the
// gamepad's pointer) taken before the game's (SetMenuInputHook). One panel for all of them, in the
// game's dialogs' look (app_ui/ui.h): the game's and the interface's languages, the scaling, the
// renderer (the Mac, iOS, Android), the intro movies, the black side panels, the save sync (its
// help on Linux and Windows: save_sync.h; iOS, Android and the Mac keep it themselves:
// app_ui/native.h), the folders, the gamepad's panel (pad_config.h) and the update check. What
// only the system can do (a browser, its files app, its folder picker) is app_ui/native.h's.
#include <SDL3/SDL.h>
#if defined(__APPLE__)
#include <TargetConditionals.h>
#endif
#if defined(_WIN32)
#include <windows.h>
#include <io.h>
#include <shellapi.h>
#ifndef F_OK
#define F_OK 0
#endif
#else
#include <unistd.h>
#endif
#if defined(H4_WEB_APP)
#include <emscripten.h>
#endif
#if defined(H4_LINUX_APP) && !defined(H4_WEB_APP)
#include <spawn.h>
#include <sys/wait.h>
extern char** environ;
#endif

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "app_ui/native.h"
#include "app_ui/ui.h"
#include "filter_notice.h"
#include "intro.h"
#include "language.h"
#include "menu_button.h"
#include "pad_config.h"
#include "random_map_ui.h"
#include "renderer.h"
#include "side_panels.h"
#include "ui_text.h"
#include "runtime/gfx/device.h"
#include "runtime/hle/present.h"
#include "runtime/hle/user32_window.h"
#include "runtime/runtime.h"

// Which app this is, and what it has.
#if defined(__APPLE__) && TARGET_OS_IOS
#define H4_DRAWN_IOS 1
#elif defined(__APPLE__)
#define H4_DRAWN_MAC 1
#endif
#if defined(H4_DRAWN_IOS) || defined(H4_DRAWN_MAC) || defined(__ANDROID__)
#define H4_NATIVE_SYNC 1  // the save sync set here (app_ui/native.h), the ☁️ button; the renderer; the folders
#endif
// (the browser defines H4_LINUX_APP too, web/CMakeLists.txt)
#if (defined(H4_LINUX_APP) && !defined(H4_WEB_APP)) || defined(H4_NATIVE_SYNC) || defined(H4_WINDOWS_APP)
#define H4_UPDATES 1  // the update check
#endif
#if defined(H4_LINUX_APP) || defined(H4_DRAWN_MAC) || defined(__ANDROID__)
#define H4_RESTART 1  // a new game language: the app starts again (RestartApp; the browser: the page)
#endif
#if (defined(H4_LINUX_APP) || defined(H4_WINDOWS_APP)) && !defined(H4_WEB_APP)
#define H4_SYNC_HELP 1  // the save sync is sync.conf's: its help
#endif
#if !defined(H4_SWITCH_APP)
#define H4_KOFI 1
#endif

#include "install/json.h"
#include "install/platform.h"

namespace {

using h4::app_ui::Ui;

std::mutex g_mu;
std::string g_lang, g_saved, g_next;  // the game's language running, its saved file, the one picked
std::string g_game_lang;              // the game's ("en", "uk"...)

h4::app_ui::Picture g_gear;   // ⚙, with ☁️ and ☕ left of it (g_icons)
std::vector<std::string> g_icons;  // what g_gear shows, left to right: "sync", "kofi", "settings"
constexpr int kGearSide = 40, kGearGap = 8;
int g_icons_x = 0;                 // the row's x in g_gear (a tooltip longer than it widens it)
std::string g_tip;                 // the tooltip shown under ("" none): the icon's name
std::vector<h4::app_ui::MenuHit> g_menu_hits;  // kMenu: the banners' buttons in g_gear
bool g_home = false;               // g_gear are the main menu's banners (else the plates)
std::string g_gear_lang;           // the language g_gear's words are in
std::atomic<float> g_point_x{-1}, g_point_y{-1};  // the pointer (window x, y), for the tooltips
uint64_t g_point_ms = 0;               // when it last moved
h4::app_ui::Panel g_panel;    // the settings, or what they opened
bool g_open = false;          // the panel is shown (else ⚙)
bool g_restart_now = false;   // a language picked (H4_RESTART): the app starts again, outside g_mu
// The settings' tabs, left to right: the basics, the saved games, the maps (the map editor, the
// generator, importing maps: "map management"), the cheats, and the about (the credits, the
// project's pages, and the updates: What's new? and the update check).
enum SettingsTab {
  kTabBasics = 0,
  kTabSaved = 1,
  kTabMaps = 2,
  kTabCheats = 3,
  kTabAbout = 4,
  kTabCount = 5,
};
int g_settings_tab = kTabBasics;   // the settings' tab shown
int g_cheat_page = 0;
int g_basics_page = 0, g_saves_page = 0, g_random_page = 0;     // the basics tab's page (the language, the display, the controls), the saved games' page and the generator's
int g_maps_page = 0;                                          // the maps tab's page (the editor, the generator, importing maps)
int g_save_exp = 0, g_save_imp = 0;  // the saved games' states drawn last (Android; the tab redraws on a change)
int g_rm_state = 0;                  // the random map job's state drawn last
int g_map_imp = 0;                   // the maps' import state drawn last (Android)

// The update check: its state, shown on its panel; its threads change it under g_mu.
enum Upd { kChecking, kLatest, kNewer, kDownloading, kDone, kFailed };
Upd g_upd = kChecking;
Upd g_upd_shown = kChecking;       // what the panel was drawn with
std::string g_upd_url, g_upd_tag, g_upd_page;  // the newer release's file, its version, its page
std::string g_upd_file;                        // where it was downloaded to

// Input, from the SDL event watch (any thread) for the guest thread's pass (under g_mu).
bool g_hooked = false;
const h4::app_ui::Picture* g_shown_pic = nullptr;  // in the frame now
// A panel taller than the frame (the settings on a phone's small screen, where they are drawn
// larger) is given to the frame in parts: the view is the panel's drawing from `g_scroll` down,
// with a bar at its foot whose left and right arrows turn a page.
constexpr int kScrollBar = 56;  // its height in the view's pixels
h4::app_ui::Picture g_view;
int g_scroll = 0, g_scroll_max = 0;
bool g_scroll_bar = false;

// The frame's part of the panel's drawing `full` (its `version`): a pointer to it (or to its view).
const h4::app_ui::Picture* PanelView(const h4::app_ui::Picture& full, uint64_t version, int frame_h) {
  static uint64_t made_version = 0;
  static int made_scroll = -1, made_h = 0;
  g_scroll_max = std::max(0, full.h - frame_h);
  g_scroll = std::max(0, std::min(g_scroll, g_scroll_max));
  g_scroll_bar = g_scroll_max > 0;
  if (!g_scroll_bar) return &full;
  if (g_view.w == full.w && g_view.h == frame_h && made_version == version && made_scroll == g_scroll &&
      made_h == frame_h)
    return &g_view;
  made_version = version, made_scroll = g_scroll, made_h = frame_h;
  g_view.w = full.w;
  g_view.h = frame_h;
  g_view.argb.assign(size_t(g_view.w) * size_t(frame_h), 0);
  for (int y = 0; y < frame_h; ++y)
    std::memcpy(&g_view.argb[size_t(y) * size_t(g_view.w)], &full.argb[size_t(g_scroll + y) * size_t(full.w)],
                size_t(full.w) * sizeof(uint32_t));
  // The bar: dark, with a gold arrow at either end (left: up a page, right: down).
  const int y0 = frame_h - kScrollBar;
  for (int y = y0; y < frame_h; ++y)
    for (int x = 0; x < g_view.w; ++x) g_view.argb[size_t(y) * size_t(g_view.w) + size_t(x)] = 0xFF23180C;
  auto arrow = [](std::vector<uint32_t>& px, int w, int y0b, int cx, int cy, bool up) {
    for (int r = 0; r < 12; ++r)
      for (int x = -12 + r; x <= 12 - r; ++x) {
        const int y = up ? cy - 6 + r : cy + 6 - r;
        if (y >= y0b && y < y0b + kScrollBar) px[size_t(y) * size_t(w) + size_t(cx + x)] = 0xFFE8C878;
      }
  };
  const int cy = y0 + kScrollBar / 2;
  arrow(g_view.argb, g_view.w, y0, 40, cy, true);
  arrow(g_view.argb, g_view.w, y0, g_view.w - 40, cy, false);
  return &g_view;
}


bool g_clicked = false;               // a click (the button released)
bool g_click_right = false;
float g_click_x = 0, g_click_y = 0;   // where (window x, y)
bool g_pressed = false;               // the left button went down (a slider held)
float g_press_x = 0, g_press_y = 0;
bool g_released = false;
float g_drag_x = -1;                  // the pointer's x while the left button is down
bool g_down = false;                  // the left button is down (a drag may scroll the panel)
float g_down_x = 0, g_down_y = 0;     // where it went down (window x, y)
bool g_swipe_used = false;            // the drag is a scroll, not a click
float g_swipe_dy = 0;                 // its movement since the last pass (window y)
float g_swipe_last = 0;               // where the last motion was (window y)
float g_wheel = 0;                    // the wheel's movement not yet used (a page of the panel)
bool g_back = false;                  // Esc (a gamepad's)
bool g_taken = false;                 // the last button event was on the settings (not the game's)
float g_hit[4] = {0, 0, 0, 0};        // where the picture is in the window: l, t, r, b

std::string UiLang() {
  const std::string c = h4::UiLanguageChoice();
  return c.empty() ? g_game_lang : c;
}

// Window (x, y) -> the shown picture's pixels.
bool ToPicture(float x, float y, int w, int h, float* px, float* py) {
  if (g_hit[2] <= g_hit[0] || g_hit[3] <= g_hit[1]) return false;
  *px = (x - g_hit[0]) * float(w) / (g_hit[2] - g_hit[0]);
  *py = (y - g_hit[1]) * float(h) / (g_hit[3] - g_hit[1]);
  return true;
}

// Debug: the menu's input, to a file (taken out once the gear's clicks are right). Off unless
// H4_MENU_LOG is set: this is in the input path, and every write is a synchronous one to the
// device's storage while g_mu is held.
bool MenuLogOn() {
  static const bool on = [] {
    const char* v = std::getenv("H4_MENU_LOG");
    return v && *v && *v != '0';
  }();
  return on;
}

void MenuLog(const char* what, const SDL_Event* e) {
  if (!MenuLogOn()) return;
  std::string path = recomp::DataDir() + "/menu_debug.log";
#if defined(__ANDROID__)
  if (const char* ext = SDL_GetAndroidExternalStoragePath()) path = std::string(ext) + "/menu_debug.log";
#endif
  FILE* f = std::fopen(path.c_str(), "a");
  if (!f) return;
  float x = 0, y = 0;
  unsigned type = e ? unsigned(e->type) : 0u;
  if (e && (e->type == SDL_EVENT_MOUSE_BUTTON_DOWN || e->type == SDL_EVENT_MOUSE_BUTTON_UP)) {
    x = e->button.x, y = e->button.y;
  } else if (e && e->type == SDL_EVENT_MOUSE_MOTION) {
    x = e->motion.x, y = e->motion.y;
  } else if (e && (e->type == SDL_EVENT_FINGER_DOWN || e->type == SDL_EVENT_FINGER_UP)) {
    x = e->tfinger.x, y = e->tfinger.y;
  }
  std::fprintf(f, "%s type=%u x=%.1f y=%.1f hit=%.0f,%.0f,%.0f,%.0f open=%d shown=%d\n",
               what, type, x, y, g_hit[0], g_hit[1], g_hit[2], g_hit[3],
               int(g_open), int(g_shown_pic != nullptr));
  std::fclose(f);
}

bool OnEvent(void*, SDL_Event* e) {
  std::lock_guard<std::mutex> l(g_mu);
  MenuLog("onEvent", e);
  if (!g_shown_pic) return true;
  if (e->type == SDL_EVENT_MOUSE_WHEEL) {
    if (g_open) g_wheel += e->wheel.y;
    return true;
  }
  if (e->type == SDL_EVENT_MOUSE_MOTION) {
    if (g_open) g_drag_x = e->motion.x;
    if (g_open && g_down) {  // a drag over the panel scrolls it (a finger: no wheel on a phone)
      if (!g_swipe_used && std::fabs(e->motion.y - g_down_y) > 18) {
        g_swipe_used = true;
        g_swipe_last = e->motion.y;
      } else if (g_swipe_used) {
        g_swipe_dy += e->motion.y - g_swipe_last;
        g_swipe_last = e->motion.y;
      }
    }
    g_point_x = e->motion.x, g_point_y = e->motion.y;
    g_point_ms = SDL_GetTicks();
    return true;
  }
  if (e->type != SDL_EVENT_MOUSE_BUTTON_DOWN && e->type != SDL_EVENT_MOUSE_BUTTON_UP) return true;
  const float x = e->button.x, y = e->button.y;
  const bool in = x >= g_hit[0] && x < g_hit[2] && y >= g_hit[1] && y < g_hit[3];
  g_taken = in || g_open;
  const bool right = e->button.button == SDL_BUTTON_RIGHT;
  if (e->button.button != SDL_BUTTON_LEFT && !(right && g_open)) return true;
  if (e->type == SDL_EVENT_MOUSE_BUTTON_DOWN) {
    if (g_open) {
      g_down = true;  // (a click needs its press: see the release below)
      if (!right) {
        g_pressed = true;
        g_press_x = x, g_press_y = y;
        g_down_x = x, g_down_y = y;
        g_swipe_used = false, g_swipe_dy = 0;
      }
    }
    return true;
  }
  g_released = true;
  const bool pressed = g_down;  // (pressed while the panel is open)
  g_down = false;
  if (g_swipe_used) {  // (it scrolled the panel: not a click)
    g_swipe_used = false, g_swipe_dy = 0;
    g_point_ms = 0;
    return true;
  }
  g_point_ms = 0;  // (no tooltip after a click, until the pointer moves)
  // A click is a press and its release. A pen's or a finger's tap can come as two pairs (the mouse
  // SDL makes of the touch, and the touch itself again): the second release, with the panel just
  // opened by the first click and no press of its own, would close it again at once.
  if ((in || g_open) && (!g_open || pressed)) {  // (a click elsewhere closes the panel)
    g_clicked = true;
    g_click_right = right;
    g_click_x = x;
    g_click_y = y;
  }
  return true;
}

// The gamepad as the mouse (recomp::SetPadEventHook): its events never reach the SDL event watch,
// so here they are given to OnEvent; a click on the settings (or anywhere while they are open) is
// not the game's, nor any key while they are open (Esc: back).
float g_pad_x = -1, g_pad_y = -1;  // its pointer (its button events carry no place)
bool PadEvent(const SDL_Event& e) {
  SDL_Event c = e;
  switch (e.type) {
    case SDL_EVENT_MOUSE_MOTION:
      g_pad_x = e.motion.x;
      g_pad_y = e.motion.y;
      OnEvent(nullptr, &c);
      return false;
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP: {
      if (g_pad_x < 0) return false;
      c.button.x = g_pad_x;
      c.button.y = g_pad_y;
      OnEvent(nullptr, &c);
      std::lock_guard<std::mutex> l(g_mu);
      return g_shown_pic && g_taken;
    }
    case SDL_EVENT_KEY_DOWN:
    case SDL_EVENT_KEY_UP: {
      std::lock_guard<std::mutex> l(g_mu);
      if (!g_shown_pic || !g_open) return false;
      if (e.type == SDL_EVENT_KEY_DOWN && e.key.scancode == SDL_SCANCODE_ESCAPE) g_back = true;
      return true;
    }
    default:
      return false;
  }
}

// The window resized (the browser's full screen, a desktop window dragged): the game, idle in a
// menu, shows nothing new, so the frame stays as it was until the next input. Seen by an SDL event
// watch (any thread): a pointer move where it is has the game run its loop, whose pass
// (ShowLanguageButton) shows the frame again.
std::atomic<bool> g_resized{false};
// The window's size in pixels and the screen's, to the log (a picture drawn for another size than
// the screen's: issue #10's thin band on Android).
void LogWindowSize(const char* why, SDL_Window* w) {
  int pw = 0, ph = 0;
  if (w) SDL_GetWindowSizeInPixels(w, &pw, &ph);
  const SDL_DisplayMode* m = SDL_GetCurrentDisplayMode(SDL_GetPrimaryDisplay());
  std::fprintf(stderr, "h4: window %dx%d, screen %dx%d (%s)\n", pw, ph, m ? m->w : 0, m ? m->h : 0, why);
}
bool OnWindowEvent(void*, SDL_Event* e) {
  if (e->type != SDL_EVENT_WINDOW_RESIZED && e->type != SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED &&
      e->type != SDL_EVENT_WINDOW_ENTER_FULLSCREEN && e->type != SDL_EVENT_WINDOW_LEAVE_FULLSCREEN)
    return true;
  if (e->type == SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED)
    LogWindowSize("changed", SDL_GetWindowFromID(e->window.windowID));
  if (g_resized.exchange(true)) return true;  // (one wake for a burst of them)
  SDL_Event m{};
  m.type = SDL_EVENT_MOUSE_MOTION;
  m.motion.windowID = e->window.windowID;
  float x = 0, y = 0;
  {
    // Where the game's pointer last moved (touches move it with no move of SDL's own mouse,
    // whose state stays at 0, 0), else SDL's. No g_mu here: SDL calls this watch inside
    // SDL_SetWindowFullscreen, and the settings' click that asked for the switch holds g_mu
    // (waiting on it here deadlocked the main thread).
    x = g_point_x.load(), y = g_point_y.load();
  }
  if (x < 0 || y < 0) SDL_GetMouseState(&x, &y);
  m.motion.x = x;
  m.motion.y = y;
  SDL_PushEvent(&m);
  return true;
}

// Every mouse and key event before the game (SetMenuInputHook, the gamepad's too): a click on the
// settings (or anywhere while they are open), and the wheel and keys while they are open, are not
// the game's (Esc: back).
bool OnInput(const SDL_Event& e) {
  MenuLog("onInput", &e);
  // H4_WNDPROC_LOG=1: the game's window proc hands everything above WM_USER off
  // to the handler in this global (0x0097023C), and the menu it draws is this
  // window (0xABACF4's child with the main menu's vtable). Said with each mouse
  // button, so a run without a working menu says whether the game even got the
  // click, where it thinks the menu is, and which handler it forwarded to.
  {
    static const bool on = [] {
      const char* v = std::getenv("H4_WNDPROC_LOG");
      return v && *v && *v != '0';
    }();
    if (on && (e.type == SDL_EVENT_MOUSE_BUTTON_DOWN || e.type == SDL_EVENT_MOUSE_BUTTON_UP)) {
      static uint32_t was_handler = 0xFFFFFFFFu, was_top = 0xFFFFFFFFu;
      const uint32_t handler = recomp::Rd32(0x0097023C);
      const uint32_t top = recomp::Rd32(0xABACF4);
      if (handler != was_handler || top != was_top) {
        was_handler = handler;
        was_top = top;
        std::fprintf(stderr, "h4: wndproc: handler %08X top %08X class %08X\n", handler, top,
                     top ? recomp::Rd32(top) : 0u);
        std::fflush(stderr);
      }
    }
  }
  SDL_Event c = e;
  OnEvent(nullptr, &c);
  std::lock_guard<std::mutex> l(g_mu);
  if (!g_shown_pic) return false;
  switch (e.type) {
    case SDL_EVENT_MOUSE_BUTTON_DOWN:
    case SDL_EVENT_MOUSE_BUTTON_UP:
      return g_taken;
    case SDL_EVENT_FINGER_DOWN:
    case SDL_EVENT_FINGER_UP:
    case SDL_EVENT_FINGER_MOTION:
    case SDL_EVENT_FINGER_CANCELED:
      // A touch is not the game's while the panel is open (the map would act on it).
      return g_open;
    case SDL_EVENT_MOUSE_WHEEL:
    case SDL_EVENT_TEXT_INPUT:
      return g_open;
    case SDL_EVENT_KEY_DOWN:
    case SDL_EVENT_KEY_UP:
      if (g_open && e.type == SDL_EVENT_KEY_DOWN && e.key.scancode == SDL_SCANCODE_ESCAPE) g_back = true;
      return g_open;
    default:
      return false;
  }
}

}  // namespace

// ---- app_ui/native.h on Linux and Windows (a browser, the files app; the sync is sync.conf's),
// the Switch and the browser (none)
#if !defined(H4_NATIVE_SYNC)
namespace h4::native {
bool OpenUrl(const std::string& url) {
#if defined(_WIN32)
  const int n = MultiByteToWideChar(CP_UTF8, 0, url.c_str(), -1, nullptr, 0);
  std::wstring w(size_t(n > 0 ? n : 1), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, url.c_str(), -1, w.data(), n);
  return INT_PTR(ShellExecuteW(nullptr, L"open", w.c_str(), nullptr, nullptr, SW_SHOWNORMAL)) > 32;
#elif defined(H4_LINUX_APP) && !defined(H4_WEB_APP)
  pid_t pid = 0;
  const char* argv[] = {"xdg-open", url.c_str(), nullptr};
  if (posix_spawnp(&pid, "xdg-open", nullptr, nullptr, const_cast<char* const*>(argv), environ) != 0) {
    std::fprintf(stderr, "h4: no xdg-open for %s\n", url.c_str());
    return false;
  }
  std::thread([pid] { waitpid(pid, nullptr, 0); }).detach();
  return true;
#elif defined(H4_OHOS_APP)
  return SDL_OpenURL(url.c_str());  // the browser (OpenHarmony's SDL supports it)
#elif defined(H4_WEB_APP)
  // A new tab (from the page's thread, not waited for: it may be waiting for g_mu); a browser that
  // blocks it (the click was a moment ago, on another thread) gets the address said instead.
  static char at[512];
  std::snprintf(at, sizeof at, "%s", url.c_str());
  MAIN_THREAD_ASYNC_EM_ASM({
    const u = UTF8ToString($0);
    let w = null;
    try { w = window.open(u, '_blank'); } catch (e) { /* blocked */ }
    if (w) w.opener = null;
    else if (typeof toast === 'function') toast(u, 10000);
  }, at);
  return true;
#else
  (void)url;
  return false;
#endif
}
bool RevealFolder(const std::string& path) {
#if defined(H4_WEB_APP)
  (void)path;
  return false;
#else
  return OpenUrl(path);
#endif
}
bool OpenEditor() { return false; }  // (the editor is the Android app's: EditorActivity)
bool HasSyncChoice() { return false; }
bool SyncOn() { return false; }
void SetSync(bool) {}
SyncPanel SyncPanelFor(const std::string&) { return {}; }
std::string SavesFolder() { return ""; }
std::string SyncedFolder() { return ""; }
void DownloadApk(const std::string&, const std::string&) {}
}  // namespace h4::native
#endif

namespace {

void Choose(const std::string& lang) {
  if (FILE* f = std::fopen(g_saved.c_str(), "w")) {
    std::fputs(lang.c_str(), f);
    std::fclose(f);
  }
}

// "0.10" > "0.9" ("v" in front ignored).
bool Newer(std::string a, std::string b) {
  auto nums = [](std::string s) {
    if (!s.empty() && s[0] == 'v') s.erase(0, 1);
    std::vector<long> v;
    size_t i = 0;
    while (i <= s.size()) {
      const size_t j = std::min(s.find('.', i), s.size());
      v.push_back(std::strtol(s.substr(i, j - i).c_str(), nullptr, 10));
      i = j + 1;
    }
    return v;
  };
  std::vector<long> x = nums(a), y = nums(b);
  const size_t n = std::max(x.size(), y.size());
  x.resize(n), y.resize(n);
  return x > y;
}

// Our fork's releases (What's new?, the update check) and the upstream project's. (Also for the
// builds without the update check: the about page and the release notes link to them.)
const char* const kReleasesPage = "https://github.com/ababyq/ReHoMM4/releases";
const char* const kUpstreamPage = "https://github.com/evilHazzarD/ReHoMM4";
const char* const kCoffeePage = "https://ko-fi.com/hazzard";

#if defined(H4_UPDATES)
// This build's file in a release (reHoMM4-v<version><suffix>; 0.2: HeroesIV-<version>…).
#if defined(H4_DRAWN_MAC) && defined(__aarch64__)
const std::string kSuffix = "-macos-arm64.dmg";
#elif defined(H4_DRAWN_MAC)
const std::string kSuffix = "-macos-x86_64.dmg";
#elif defined(H4_DRAWN_IOS)
const std::string kSuffix = "-ios.ipa";
#elif defined(__ANDROID__)
const std::string kSuffix = "-android_arm64.apk";
#elif defined(H4_WINDOWS_APP)
const std::string kSuffix = "-windows-x86_64.zip";
#elif defined(__aarch64__)
const std::string kSuffix = "-linux-arm64.tar.gz";
#else
const std::string kSuffix = "-linux-x86_64.tar.gz";
#endif

void SetUpd(Upd u) {
  std::lock_guard<std::mutex> l(g_mu);
  g_upd = u;
}

// The latest release on GitHub against this app's version (a thread).
void CheckForUpdates() {
  std::thread([] {
    int status = 0;
    std::string body, error;
    h4::install::Json rel;
    if (!h4::install::HttpGet("https://api.github.com/repos/ababyq/ReHoMM4/releases/latest", "", &status,
                              &body, &error) ||
        status != 200 || !h4::install::Json::Parse(body, &rel) || rel["tag_name"].text().empty()) {
      std::fprintf(stderr, "h4: update check failed: %s (HTTP %d)\n", error.c_str(), status);
      SetUpd(kFailed);
      return;
    }
    const std::string tag = rel["tag_name"].text();
    std::string url;
    for (size_t i = 0; i < rel["assets"].size(); i++)
      if (const std::string n = rel["assets"][i]["name"].text();
          (n.rfind("reHoMM4-", 0) == 0 || n.rfind("HeroesIV-", 0) == 0) && n.size() > kSuffix.size() &&
          n.compare(n.size() - kSuffix.size(), kSuffix.size(), kSuffix) == 0)
        url = rel["assets"][i]["browser_download_url"].text();
    std::string page = rel["html_url"].text();
    if (page.empty()) page = kReleasesPage;
    std::fprintf(stderr, "h4: update check: %s on GitHub, this is %s\n", tag.c_str(), H4_VERSION_STRING);
    std::lock_guard<std::mutex> l(g_mu);
    g_upd_tag = tag;
    g_upd_url = url;
    g_upd_page = page;
    g_upd = Newer(tag, H4_VERSION_STRING) ? kNewer : kLatest;
  }).detach();
}

// The newer release's file: into Downloads (never over a file there; a thread; the Mac: its .dmg
// opened, which mounts it), or Android's DownloadManager's (its notification installs it).
void DownloadUpdate() {
  const std::string url = g_upd_url, tag = g_upd_tag;  // (under g_mu)
#if defined(__ANDROID__)
  h4::native::DownloadApk(url, tag);
  g_upd = kDone;
#else
  std::thread([url, tag] {
    int status = 0;
    std::string body, error;
#if defined(_WIN32)
    const char* home = std::getenv("USERPROFILE");
#else
    const char* home = std::getenv("HOME");
#endif
    const std::string dir = std::string(home ? home : ".") + "/Downloads";
    const std::string ext = kSuffix.substr(kSuffix.find('.'));  // ".tar.gz", ".dmg"
    // The release's own name for it ("<name> 2.tar.gz"... when there is one).
    std::string base = url.substr(url.rfind('/') + 1);
    if (base.size() > ext.size() && base.compare(base.size() - ext.size(), ext.size(), ext) == 0)
      base.resize(base.size() - ext.size());
    if (base.empty()) base = "reHoMM4-" + tag + kSuffix.substr(0, kSuffix.size() - ext.size());
    std::string path = dir + "/" + base + ext;
    for (int i = 2; access(path.c_str(), F_OK) == 0; i++) path = dir + "/" + base + " " + std::to_string(i) + ext;
    bool ok = h4::install::HttpGet(url, "", &status, &body, &error) && status == 200 && !body.empty();
    if (ok) {
      FILE* f = std::fopen(path.c_str(), "wb");
      ok = f && std::fwrite(body.data(), 1, body.size(), f) == body.size();
      if (f) ok = std::fclose(f) == 0 && ok;
    }
    std::fprintf(stderr, "h4: update download: %s (%s HTTP %d)\n", ok ? path.c_str() : "failed", error.c_str(), status);
#if defined(H4_DRAWN_MAC)
    if (ok) h4::native::OpenUrl(path);  // mounted: Finder shows the app
#endif
    std::lock_guard<std::mutex> l(g_mu);
    g_upd_file = path;
    g_upd = ok ? kDone : kFailed;
  }).detach();
#endif
}
#endif

// ---- What's new: the last releases on GitHub, newest first, with their dates (their notes as
// plain text); fetched on a thread when the settings first open, which also tells the update
// button that there is one.
enum Wn { kWnNone, kWnLoading, kWnReady, kWnFailed };
Wn g_wn = kWnNone, g_wn_shown = kWnNone;
struct Release {
  std::string tag, text, date;  // date: "2026-11-27" (when it was published)
};
std::vector<Release> g_newer;   // newer than this version, newest first (the update button)
std::vector<Release> g_recent;  // the last 5, newest first (What's new?)
int g_wn_page = 0;
int g_wn_version = 0;  // (bumped when g_recent changes: the wrapped lines are made again)

// The notes' Markdown as text: the downloads' table left out, **bold** and `code` plain, lists
// with bullets, one empty line at most.
std::string PlainNotes(const std::string& md) {
  std::string out;
  size_t i = 0;
  bool blank = true;
  while (i <= md.size()) {
    size_t j = md.find('\n', i);
    if (j == std::string::npos) j = md.size();
    std::string line = md.substr(i, j - i);
    i = j + 1;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (!line.empty() && line[0] == '|') continue;
    for (const char* mark : {"**", "`"})
      for (size_t at; (at = line.find(mark)) != std::string::npos;) line.erase(at, std::strlen(mark));
    size_t indent = line.find_first_not_of(' ');
    if (indent == std::string::npos) {
      if (!blank) out += "\n";
      blank = true;
      continue;
    }
    if (line.compare(indent, 2, "- ") == 0) line = std::string(indent * 2, ' ') + (indent ? "– " : "• ") + line.substr(indent + 2);
    out += line + "\n";
    blank = false;
  }
  while (!out.empty() && out.back() == '\n') out.pop_back();
  return out;
}

void FetchReleases() {
  if (g_wn == kWnLoading || g_wn == kWnReady) return;  // (under g_mu)
#if defined(__SWITCH__)
  // Not on the Switch: its HTTPS takes the emulator (Ryujinx) down, as at the start (language.cpp).
  g_wn = kWnFailed;
  return;
#endif
  g_wn = kWnLoading;
  std::thread([] {
    int status = 0;
    std::string body, error;
    h4::install::Json list;
    const bool ok = h4::install::HttpGet("https://api.github.com/repos/ababyq/ReHoMM4/releases?per_page=5", "",
                                         &status, &body, &error) &&
                    status == 200 && h4::install::Json::Parse(body, &list) && list.type == h4::install::Json::Array;
    std::vector<Release> newer, recent;
    const char* test = std::getenv("H4_TEST_VERSION");  // (testing: as if this were that version)
    const std::string have = test && *test ? test : H4_VERSION_STRING;
    for (size_t i = 0; ok && i < list.size(); i++) {
      const h4::install::Json& r = list[i];
      if (r["draft"].b || r["prerelease"].b) continue;
      const Release one{r["tag_name"].text(), PlainNotes(r["body"].text()), r["published_at"].text().substr(0, 10)};
      if (Newer(one.tag, have)) newer.push_back(one);
      recent.push_back(one);
    }
    const auto newest = [](const Release& a, const Release& b) { return Newer(a.tag, b.tag); };
    std::sort(newer.begin(), newer.end(), newest);
    std::sort(recent.begin(), recent.end(), newest);
    if (recent.size() > 5) recent.resize(5);
    if (!ok) std::fprintf(stderr, "h4: releases: %s (HTTP %d)\n", error.c_str(), status);
    std::lock_guard<std::mutex> l(g_mu);
    g_newer = newer;
    g_recent = recent;
    ++g_wn_version;
    g_wn = ok ? kWnReady : kWnFailed;
  }).detach();
}

// ---- the panels (under g_mu)

constexpr int kSettingsW = 480, kGamepadW = 780;

void ShowSettings();
void ShowSettingsTab(int tab);
void ShowCheats(int page);  // the cheats' tab, on its page (0 the hero and the map, 1 the army, 2 the items)
void BuildBasics(Ui& ui);
void BuildSavedGames(Ui& ui);
void BuildSavedTab(Ui& ui);
void BuildCheats(Ui& ui);
void BuildRandomMap(Ui& ui);
void BuildMaps(Ui& ui);
void BuildImportMap(Ui& ui);
void BuildEditorPage(Ui& ui);
void BuildAbout(Ui& ui);
int SettingsWidth(int tab);

void Close() {
  g_open = false;
  g_scroll = 0;
}

// A message with buttons (none: OK, back to the settings).
void ShowMessage(const std::string& title, const std::string& text,
                 std::vector<std::pair<std::string, std::function<void()>>> buttons = {}) {
  g_panel.Set(kSettingsW, UiLang(), [title, text, buttons](Ui& ui) {
    if (!title.empty()) ui.Title(title);
    ui.Paragraph(text, true);
    ui.Gap(4);
    if (buttons.empty()) ui.Buttons({{"OK", [] { ShowSettings(); }}});
    else ui.Buttons(buttons);
  });
  g_open = true;
}

// The game's language `code` chosen: saved; the app starts again with it (H4_RESTART: its pack, if
// it has to be downloaded, then), else it applies at the next start.
void PickLanguage(const std::string& code) {
  auto apply = [code] {
    g_next = code;
    Choose(code);
#if defined(H4_RESTART)
    g_restart_now = true;  // (after the click, outside g_mu)
#endif
    ShowMessage("", h4::TrIn(UiLang(), "Restart the game to apply the new language."));
  };
  const std::string note = h4::PackDownloadNote(code, UiLang());
  if (note.empty()) return apply();
  // A pack to download first: said, and chosen only with Download.
  const std::string lang = UiLang();
  ShowMessage(h4::TrIn(lang, "Language pack"), note,
              {{h4::TrIn(lang, "Download"), apply}, {h4::TrIn(lang, "Cancel"), [] { ShowSettings(); }}});
}

#if defined(H4_UPDATES)
void ShowUpdate() {
  g_panel.Set(kSettingsW, UiLang(), [](Ui& ui) {
    g_upd_shown = g_upd;
    std::string v = g_upd_tag;
    if (!v.empty() && v[0] == 'v') v.erase(0, 1);
    const std::string have = H4_VERSION_STRING;
    const std::string name = g_upd_file.substr(g_upd_file.rfind('/') + 1);
    switch (g_upd) {
      case kChecking:
        ui.Title(ui.T("Updates"));
        ui.Paragraph(ui.T("Checking GitHub for a new version…"), true);
    ui.Buttons({{ui.T("Cancel"), [] { ShowSettingsTab(kTabAbout); }}});
        break;
      case kLatest:
        ui.Title(ui.T("Up to date"));
        ui.Paragraph(h4::TrIn(ui.lang(), "You have the latest version: {1}.", {have}), true);
    ui.Buttons({{"OK", [] { ShowSettingsTab(kTabAbout); }}});
        break;
      case kNewer: {
        ui.Title(ui.T("A new version"));
        std::vector<std::pair<std::string, std::function<void()>>> buttons;
#if defined(H4_DRAWN_IOS)  // (installed as the first one was: AltStore, Sideloadly)
        ui.Paragraph(h4::TrIn(ui.lang(), "ReHoMM4 {1} (you have {2}). Download reHoMM4-{1}-ios.ipa and install it with "
                                         "AltStore or Sideloadly, as the first one.", {g_upd_tag, have}), true);
        buttons.push_back({ui.T("Open the release"), [] { h4::native::OpenUrl(g_upd_page); }});
#else
        ui.Paragraph(h4::TrIn(ui.lang(), "ReHoMM4 {1} (you have {2})", {g_upd_tag, have}), true);
        if (!g_upd_url.empty())
          buttons.push_back({ui.T("Download"), [] {
                               g_upd = kDownloading;
                               DownloadUpdate();
                             }});
        buttons.push_back({ui.T("What's new"), [] { h4::native::OpenUrl(g_upd_page); }});
#endif
    buttons.push_back({ui.T("Later"), [] { ShowSettingsTab(kTabAbout); }});
        ui.Buttons(buttons);
        break;
      }
      case kDownloading:
        ui.Title(ui.T("Updates"));
        ui.Paragraph(ui.T("Downloading the new version…"), true);
        break;
      case kDone:
        ui.Title(ui.T("Updates"));
#if defined(__ANDROID__)
        ui.Paragraph(ui.T("The APK is downloading into Downloads. When it is done, tap its notification to install "
                          "it (Android asks to allow installing from that source)."), true);
#elif defined(H4_DRAWN_MAC)
        ui.Paragraph(h4::TrIn(ui.lang(), "ReHoMM4 {1} is in Downloads ({2}). Quit the game and drag ReHoMM4 into "
                                         "Applications, replacing the old one (an old Heroes IV, if there, to the Bin).",
                              {v, name}), true);
#else
        {
          std::string done = ui.T("Downloaded into Downloads (reHoMM4-v<version>-linux-x86_64.tar.gz).\nQuit the game and unpack it over the old one.");
          if (const size_t at = done.find("reHoMM4-v<version>-linux-x86_64.tar.gz"); at != std::string::npos)
            done.replace(at, 38, name);
          ui.Paragraph(done, true);
        }
#endif
    ui.Buttons({{"OK", [] { ShowSettingsTab(kTabAbout); }}});
        break;
      case kFailed:
        ui.Title(ui.T("Updates"));
        ui.Paragraph(ui.T("Could not reach GitHub. Try again later."), true);
    ui.Buttons({{"OK", [] { ShowSettingsTab(kTabAbout); }}});
        break;
    }
  });
  g_open = true;
}
#endif

#if defined(H4_SYNC_HELP)
void ShowSyncHelp() {
  g_panel.Set(560, UiLang(), [](Ui& ui) {
    ui.Anywhere([] { ShowSettingsTab(kTabSaved); });
    ui.Paragraph(ui.T(
        "Saved games sync\n\nYour saves are kept in step with the folder ~/ReHOMM4 (made at the first start): file by "
        "file, the newer copy wins, nothing is deleted. Carry that folder to your other devices with a sync tool:\n\n"
        "• Syncthing: share ~/ReHOMM4 with your other devices. On Android or an iPhone, turn the sync on in "
        "ReHoMM4's settings and pick the shared folder; the Mac app syncs iCloud Drive/ReHOMM4.\n\n• A cloud (Google "
        "Drive, Dropbox, OneDrive…) through rclone: set the remote up once with `rclone config`, then put the line  "
        "rclone=<remote>:ReHOMM4  into ~/.local/share/ReHoMM4/sync.conf. The game brings newer saves down and sends "
        "its own up.\n\nIn sync.conf, folder=<path> syncs another folder instead; a line  off  stops the sync.\n\n"
        "Click to close.\n"));
  });
  g_open = true;
}
#endif

#if defined(H4_NATIVE_SYNC)
// The ☁️ button's panel (app_ui/native.h): what the sync is doing, what can be done; a button done,
// the panel shut (`back`: to the settings).
void ShowSyncPanel(bool back) {
  h4::native::SyncPanel p = h4::native::SyncPanelFor(UiLang());
  for (auto& b : p.buttons) {
    auto act = b.second;
    b.second = [act, back] {
      if (act) act();
      if (back) ShowSettingsTab(kTabSaved);
      else g_open = false;
    };
  }
  p.buttons.push_back({h4::TrIn(UiLang(), "Cancel"), [back] {
                         if (back) ShowSettingsTab(kTabSaved);
                         else g_open = false;
                       }});
  ShowMessage(p.title, p.text, p.buttons);
}

#if defined(__ANDROID__)
void ShowAndroidSyncHelp() {
  g_panel.Set(560, UiLang(), [](Ui& ui) {
    ui.Anywhere([] { ShowSettings(); });
    ui.Title(ui.T("Setting the sync up"));
    ui.Paragraph(ui.T(
        "The saves are kept in step with a folder you pick once (the game makes ReHOMM4 in it): file by file, "
        "the newer copy wins, nothing is deleted.\n\nTo have them on your other devices too, sync that folder "
        "with any app:\n\n• Syncthing (Syncthing-Fork from Google Play or F-Droid): add a shared folder, "
        "say Documents/ReHOMM4, and share it with your other devices. ReHoMM4 on Linux and the Steam Deck "
        "syncs ~/ReHOMM4, on the Mac iCloud Drive/ReHOMM4: share it into that folder there.\n\n• A cloud "
        "(Google Drive, Dropbox, OneDrive…): FolderSync, Round Sync (rclone) or Autosync keep the folder "
        "in two-way sync with it. ReHoMM4 on Linux and the Mac takes the same cloud through rclone (the line "
        "rclone=<remote>:ReHOMM4 in its sync.conf).\n\n• Nextcloud: turn the folder's sync on in its app.\n\nThen "
        "tick \"Sync saved games\" and pick that folder. The ☁️ button in the menu shows the state and syncs "
        "at once."));
  });
  g_open = true;
}
#endif

// A path in lines that fit the panel: broken after its slashes (it has no spaces to wrap at).
std::string PathLines(const Ui& ui, const std::string& path) {
  std::string out, line;
  size_t i = 0;
  while (i < path.size()) {
    size_t j = path.find('/', i + 1);
    j = j == std::string::npos ? path.size() : j;
    const std::string part = path.substr(i, j - i);
    if (!line.empty() && ui.TextWidth(line + part) > ui.right() - ui.left()) {
      out += line + "\n";
      line.clear();
    }
    line += part;
    i = j;
  }
  return out + line;
}

// The folders: the saves (the synced one while the sync is on: the one the player keeps) and the
// game's, each with its path and (not on iOS: the Files app shows the app's own) Open.
void ShowFolders() {
  g_panel.Set(kSettingsW, UiLang(), [](Ui& ui) {
    ui.Close([] { ShowSettings(); });
    ui.Title(ui.T("Folders"));
    auto folder = [&ui](const char* title, const std::string& path) {
      if (path.empty()) return;
#if defined(H4_DRAWN_IOS)
      ui.Text(ui.left(), ui.y, ui.T(title), 0xFF3C2410);
      ui.Gap(ui.LineHeight() + 4);
#else
      ui.LabelButton(ui.T(title), ui.T("Open"), [path] { h4::native::RevealFolder(path); });
#endif
      ui.Paragraph(PathLines(ui, path), false, 0xFF6A5434);
      ui.Gap(6);
    };
    const std::string synced = h4::native::SyncedFolder();
    if (!synced.empty()) folder("Saves (synced)", synced);
    else folder("Saves", h4::native::SavesFolder());
    folder("Game folder", h4::GameFolder());
    ui.Buttons({{ui.T("Close"), [] { ShowSettings(); }}});
  });
  g_open = true;
}
#endif

// What's new: our last 5 releases' notes with their dates, newest first (this version's marked), in pages as tall as the frame lets them
// be (← →); Upstream releases (the browser), Go to releases (ours), Close.
void ShowWhatsNew() {
  FetchReleases();
  g_wn_page = 0;
  const recomp::gfx::Presentation fr = recomp::gfx::LastPresentation();
  const int fw = fr.src_w > 0 ? fr.src_w : 800, fh = fr.src_h > 0 ? fr.src_h : 600;
  g_panel.Set(std::min(720, fw - 40), UiLang(), [fh](Ui& ui) {
    g_wn_shown = g_wn;
  ui.Close([] { ShowSettingsTab(kTabAbout); });
    ui.Title(ui.T("What's new?"));
    std::vector<std::pair<std::string, std::function<void()>>> bottom;
#if !defined(H4_SWITCH_APP)  // (no browser there)
    bottom.push_back({ui.T("Upstream releases"), [] { h4::native::OpenUrl(std::string(kUpstreamPage) + "/releases"); }});
    bottom.push_back({ui.T("Go to releases"), [] { h4::native::OpenUrl(kReleasesPage); }});
#endif
    bottom.push_back({ui.T("Close"), [] { ShowSettingsTab(kTabAbout); }});
    // The last 5 releases, newest first.
    const std::vector<Release>& shown = g_recent;
    if (g_wn != kWnReady || shown.empty()) {
      ui.Paragraph(g_wn == kWnFailed   ? ui.T("Could not reach GitHub. Try again later.")
                   : g_wn == kWnReady  ? h4::TrIn(ui.lang(), "You have the latest version: {1}.", {H4_VERSION_STRING})
                                       : std::string(ui.T("Checking GitHub…")),
                   true);
      ui.Buttons(bottom);
      return;
    }
    // The lines: each release's heading (\x01 in front), then its notes wrapped at spaces (a
    // list item's next lines under its text). Wrapped once per width and data: the panel is built
    // twice per change (measured, then drawn), and the notes are tens of KB, so the old
    // prefix-measuring loop took minutes.
    static std::vector<std::string> wrapped;
    static int wrapped_width = -1, wrapped_version = -1;
    const int width = ui.right() - ui.left();
    if (wrapped_width != width || wrapped_version != g_wn_version) {
      wrapped_width = width;
      wrapped_version = g_wn_version;
      wrapped.clear();
      const auto wrap = [&](const std::string& text, const std::string& pad) {
        int w = pad.empty() ? 0 : ui.TextWidth(pad);
        std::string cur = pad;
        bool any = false;
        for (size_t i = 0; i < text.size() && wrapped.size() < 4000;) {
          size_t j = text.find(' ', i);
          if (j == std::string::npos) j = text.size();
          const std::string word = text.substr(i, j - i);
          i = j + 1;
          if (word.empty()) continue;
          const int space = any ? ui.TextWidth(" ") : 0;
          const int ww = ui.TextWidth(word);
          if (any && w + space + ww > width) {
            wrapped.push_back(cur);
            cur = pad;
            w = pad.empty() ? 0 : ui.TextWidth(pad);
            any = false;
          }
          if (any) {
            cur += ' ';
            w += space;
          }
          cur += word;
          w += ww;
          any = true;
        }
        if (any) wrapped.push_back(cur);
      };
      for (const Release& r : shown) {
        if (!wrapped.empty()) wrapped.push_back("");
        wrapped.push_back("\x01ReHoMM4 " + r.tag + (r.date.empty() ? "" : "  (" + r.date + ")") +
                          (Newer(r.tag, H4_VERSION_STRING) || Newer(H4_VERSION_STRING, r.tag)
                               ? ""
                               : "  " + std::string(ui.T("(your version)"))));
        size_t i = 0;
        while (i <= r.text.size()) {
          size_t j = r.text.find('\n', i);
          if (j == std::string::npos) j = r.text.size();
          const std::string rest = r.text.substr(i, j - i);
          i = j + 1;
          const size_t lead = std::min(rest.find_first_not_of(' '), rest.size());
          const size_t mark = rest.find(' ', lead);  // after the bullet
          const bool item = rest.compare(lead, 3, "\u2022") == 0 || rest.compare(lead, 3, "\u2013") == 0;
          const std::string pad(item && mark != std::string::npos ? mark + 1 + lead : 0, ' ');
          if (lead == std::string::npos) wrapped.push_back("");
          else wrap(rest, pad);
        }
      }
    }
    const std::vector<std::string>& lines = wrapped;
    const int lh = ui.LineHeight() + 2;
    const int per = std::max(6, (fh - 40 - ui.y - 70) / lh);
    const int pages = std::max(1, int((lines.size() + size_t(per) - 1) / size_t(per)));
    g_wn_page = std::clamp(g_wn_page, 0, pages - 1);
    for (int k = 0; k < per; ++k) {
      const size_t n = size_t(g_wn_page * per + k);
      if (n < lines.size()) {
        const bool head = !lines[n].empty() && lines[n][0] == '\x01';
        ui.Text(ui.left(), ui.y, head ? lines[n].substr(1) : lines[n], head ? 0xFF7A2E0A : 0xFF3C2410);
      }
      ui.Gap(lh);
    }
    ui.Gap(4);
    std::vector<std::pair<std::string, std::function<void()>>> buttons;
    if (pages > 1) {
      buttons.push_back({"←", [] {
                           if (g_wn_page > 0) --g_wn_page;
                           g_panel.Invalidate();
                         }});
      buttons.push_back({std::to_string(g_wn_page + 1) + " / " + std::to_string(pages), [] {}});
      buttons.push_back({"→", [pages] {
                           if (g_wn_page < pages - 1) ++g_wn_page;
                           g_panel.Invalidate();
                         }});
    }
    buttons.insert(buttons.end(), bottom.begin(), bottom.end());
    ui.Buttons(buttons);
  });
  g_open = true;
}

// The gamepad's panel: the speeds, each button's action (a click: the next one, a right-click the
// previous), the preset (not on the Switch: its own pads only) and Reset.
void ShowGamepad() {
  g_panel.Set(kGamepadW, UiLang(), [](Ui& ui) {
    ui.Close([] { ShowSettings(); });
    ui.Title(std::string(ui.T("Gamepad")) + " — " + h4::PadStyleName(h4::PadStyle()));
    ui.Slider(ui.T("Pointer speed (left stick)"), h4::PadPointerSpeed(), h4::kPointerMin, h4::kPointerMax,
              [](float v) { h4::SetPadPointerSpeed(v); });
    ui.Slider(ui.T("Map scrolling speed (right stick)"), h4::PadScrollSpeed(), h4::kScrollMin, h4::kScrollMax,
              [](float v) { h4::SetPadScrollSpeed(v); });
    ui.Text(ui.left(), ui.y, ui.T("Buttons"), 0xFF7A2E0A, 20);
    ui.Gap(ui.LineHeight(20) + 6);
    // Two columns: the button's name, its action in a box.
    const int lh = ui.LineHeight(), rh = lh + 8, half = (h4::kPadButtons + 1) / 2;
    const int col = (ui.right() - ui.left() - 16) / 2;
    int nw = 40;  // the names' column: as wide as the longest
    for (int b = 0; b < h4::kPadButtons; ++b) nw = std::max(nw, ui.TextWidth(h4::PadButtonName(b, ui.lang())) + 12);
    for (int r = 0; r < half; ++r) {
      for (int c = 0; c < 2; ++c) {
        const int b = r + c * half;
        if (b >= h4::kPadButtons) continue;
        const int x = ui.left() + c * (col + 16);
        ui.Text(x, ui.y + (rh - lh) / 2, h4::PadButtonName(b, ui.lang()), 0xFF3C2410);
        ui.Box(x + nw, ui.y, x + col, ui.y + rh, h4::PadActionName(h4::PadBinding(b), ui.lang()), true, [b](bool right) {
          const int n = h4::PadActionCount();
          h4::SetPadBinding(b, (h4::PadBinding(b) + (right ? -1 : 1) + n) % n);
        });
      }
      ui.Gap(rh + 4);
    }
    ui.Gap(4);
    ui.Paragraph(ui.T("With a gamepad: click presses or takes a list's next item, right-click its previous one, Esc closes."));
#if !defined(__SWITCH__)
    {
      std::vector<std::string> styles;
      for (int s = 0; s < h4::kPadStyles; ++s) styles.push_back(h4::PadStyleName(s));
      ui.Dropdown("preset", ui.T("Preset"), styles, h4::PadStyle(), [](int s) { h4::ApplyPadPreset(s); });
    }
#endif
    ui.Buttons({{ui.T("Reset to the defaults"), [] { h4::ResetPadConfig(); }}});
  });
  g_open = true;
}


// ---- cheats: the game's own chat commands (TAB, the code, Enter), the mod's trainer in the app

constexpr int kCheatW = 580;

// One cheat: its code (typed into the game's chat; the mod's table holds the codes) and its name.
struct Cheat {
  const char* code;
  const char* en;
  const char* zh;
};

// The hero and the map.
const Cheat kCheatHero[] = {
    {"nwcAmbrosia", "Free materials", "免费材料"},
    {"nwcThoth", "Increase level", "提升等级"},
    {"nwcAthena", "Gain skill", "获得技能"},
    {"nwcIsis", "Learn spells", "学习魔法"},
    {"nwcPan", "Max morale", "最大士气"},
    {"nwcCityOfTroy", "Build all buildings", "建造所有建筑"},
    {"nwcGoSolo", "Auto play", "自动游戏"},
    {"nwcAres", "Win combat", "赢得战斗"},
    {"nwcAchilles", "Lose combat", "战斗失败"},
    {"nwcImAGod", "Cheat menu", "金手指菜单"},
};

// The hero's army.
const Cheat kCheatCreatures[] = {
    {"nwcTristram", "Crusaders", "十字军"},
    {"nwcLancelot", "Champions", "冠军骑士"},
    {"nwcStMichael", "Angels", "天使"},
    {"nwcSevenLittleGuys", "Dwarves", "矮人"},
    {"nwcMerlin", "Magi", "法师"},
    {"nwcCronus", "Titans", "泰坦"},
    {"nwcBlahBlah", "Vampires", "吸血鬼"},
    {"nwcHades", "Devils", "恶魔"},
    {"nwcUnderTheBridge", "Trolls", "巨魔"},
    {"nwcKingMinos", "Minotaur", "牛头怪"},
    {"nwcXanthus", "Nightmares", "梦魇"},
    {"nwcFafnir", "Black dragons", "黑龙"},
    {"nwcDoYouSmellBrownies", "Sprites", "妖精"},
    {"nwcFenrir", "Wolves", "恶狼"},
    {"nwcFixMyShoes", "Elves", "精灵"},
    {"nwcTheLast", "Unicorn", "独角兽"},
    {"nwcRa", "Phoenix", "凤凰"},
    {"nwcValkyries", "Ogre magi", "兽人法师"},
    {"nwcGrendel", "Behemoth", "巨兽"},
};

// The hero's things.
const Cheat kCheatItems[] = {
    {"nwcHephaestus", "Elven chainmail", "精灵锁子甲"},
    {"nwcEtTuBrute", "Dagger of despair", "绝望匕首"},
    {"nwcExcalibur", "Ring of greater negation", "大否定之戒"},
    {"nwcNibelungenlied", "Sword of the gods", "神剑"},
    {"nwcAphrodite", "Tatooed white trash", "白色垃圾"},
};

// The chat command typed by the app: TAB (the game's chat line), the code, Enter, as the events
// SDL gives the game (its text input goes to that line, not to a panel: the panel closes first).
// The cheat's keys go into the game one at a time: the game opens its chat on TAB and only then
// reads what is typed, so the letters cannot arrive in the same batch as the TAB (that batch of
// events is drained and translated before the game runs). SDL's timer fires on this thread while
// events are pumped, so each tick just pushes the next key.
std::vector<SDL_Event> g_say;
size_t g_say_at = 0;
SDL_TimerID g_say_timer = 0;

Uint32 SDLCALL SayTick(void* /*data*/, SDL_TimerID /*timer*/, Uint32 /*interval*/) {
  if (g_say_at >= g_say.size()) {
    g_say.clear();
    g_say_at = 0;
    g_say_timer = 0;
    return 0;
  }
  SDL_PushEvent(&g_say[g_say_at++]);
  return 40;
}

void CheatSay(const std::string& code) {
  Close();
  g_shown_pic = nullptr;  // (given to the frame again: the gear or the notice)
  uint32_t win = 0;
  if (SDL_Window** ws = SDL_GetWindows(nullptr)) {
    if (ws[0]) win = SDL_GetWindowID(ws[0]);
    SDL_free(ws);
  }
  g_say.clear();
  auto key = [win](SDL_Scancode sc, SDL_Keycode k, bool down, SDL_Keymod mod) {
    SDL_Event e{};
    e.type = down ? SDL_EVENT_KEY_DOWN : SDL_EVENT_KEY_UP;
    e.key.windowID = win;
    e.key.scancode = sc;
    e.key.key = k;
    e.key.down = down;
    e.key.repeat = false;
    e.key.mod = mod;
    g_say.push_back(e);
  };
  key(SDL_SCANCODE_TAB, SDLK_TAB, true, SDL_KMOD_NONE);
  key(SDL_SCANCODE_TAB, SDLK_TAB, false, SDL_KMOD_NONE);
  for (const char c : code) {
    const bool upper = c >= 'A' && c <= 'Z';
    const char lower = upper ? char(c - 'A' + 'a') : c;
    if (lower < 'a' || lower > 'z') continue;
    const SDL_Keycode k = SDL_Keycode(SDLK_A + (lower - 'a'));
    SDL_Keymod mod = SDL_KMOD_NONE;
    const SDL_Scancode sc = SDL_GetScancodeFromKey(k, &mod);
    if (upper) key(SDL_SCANCODE_LSHIFT, SDLK_LSHIFT, true, SDL_KMOD_LSHIFT);
    key(sc, k, true, mod);
    key(sc, k, false, mod);
    if (upper) key(SDL_SCANCODE_LSHIFT, SDLK_LSHIFT, false, SDL_KMOD_NONE);
  }
  key(SDL_SCANCODE_RETURN, SDLK_RETURN, true, SDL_KMOD_NONE);
  key(SDL_SCANCODE_RETURN, SDLK_RETURN, false, SDL_KMOD_NONE);
  g_say_at = 0;
  if (!g_say_timer) g_say_timer = SDL_AddTimer(40, SayTick, nullptr);
  std::fprintf(stderr, "h4: cheat: %s\n", code.c_str());
}

// ---- the settings' tabs: the basics (the language, the display, the controls), the saved games
// (the sync, and the phone's backup), the maps ("map management": the map editor, the random map
// generator, importing maps), the cheats (the game's own chat commands, the mod's trainer) and
// the about (the credits, the project's pages, the updates: What's new?, the update check).

// One size for all the tabs: the level 1 (the left column) and its level 2 (the right).
int SettingsWidth(int tab) {
  (void)tab;
  return 720;
}

void ShowTabs(Ui& ui) {
  ui.Tabs({ui.T("Basics"), ui.T("Saved games"), ui.T("Maps"), ui.T("Cheats"), ui.T("About")},
          g_settings_tab, ShowSettingsTab);
}

// The tab's content: the title, the tabs, the chosen tab's level 1 and level 2.
void BuildSettingsPanel(Ui& ui) {
  ui.Close(Close);
  ui.Title(std::string(ui.T("Settings")) + " ReHoMM4 v" H4_VERSION_STRING);
  ShowTabs(ui);
  switch (g_settings_tab) {
    case kTabSaved: BuildSavedTab(ui); break;
    case kTabMaps: BuildMaps(ui); break;
    case kTabCheats: BuildCheats(ui); break;
    case kTabAbout: BuildAbout(ui); break;
    default: BuildBasics(ui); break;
  }
}

// The tallest of the tabs: they are all drawn this tall (no jump when one is chosen).
int SettingsHeight() {
  static int height = 0;
  static std::string measured_lang;  // the tabs' height depends on the language's font
  if (height <= 0 || measured_lang != UiLang()) {
    measured_lang = UiLang();
    height = 0;
    const int was = g_settings_tab;
    for (int tab = 0; tab < kTabCount; ++tab) {
      g_settings_tab = tab;
      h4::app_ui::Panel probe;
      probe.Set(SettingsWidth(tab), UiLang(), BuildSettingsPanel);
      probe.Draw();
      height = std::max(height, probe.base_height());
    }
    g_settings_tab = was;
  }
  return height;
}

void ShowSettingsTab(int tab) {
  MenuLog("showTab", nullptr);
  g_settings_tab = tab;
  g_panel.Set(SettingsWidth(tab), UiLang(), BuildSettingsPanel, SettingsHeight());
  g_open = true;
}

void ShowSettings() { ShowSettingsTab(0); }

void ShowCheats(int page) {
  g_cheat_page = std::clamp(page, 0, 2);
  ShowSettingsTab(kTabCheats);
}

// The level 1 at the left (the selected page marked with >), the level 2 at the right.
void BuildNav(Ui& ui, const std::vector<std::string>& pages, int& page) {
  std::vector<std::pair<std::string, std::function<void()>>> nav;
  for (size_t i = 0; i < pages.size(); ++i) {
    const int index = int(i);
    nav.push_back({(index == page ? std::string("> ") : std::string()) + pages[i], [&page, index] {
                     page = index;
                     g_panel.Invalidate();  // drawn again, its level 2
                   }});
  }
  ui.Buttons(nav);
}

void BuildCheats(Ui& ui) {
  const bool zh = ui.lang().rfind("zh", 0) == 0;
  auto name = [zh](const Cheat& c) { return std::string(zh ? c.zh : c.en); };
  auto codes = [&ui, &name](const Cheat* list, size_t n) {
    std::vector<std::pair<std::string, std::function<void()>>> b;
    for (size_t i = 0; i < n; ++i) {
      const std::string code = list[i].code;
      b.push_back({name(list[i]), [code] { CheatSay(code); }});
    }
    ui.Buttons(b);
  };
  ui.Paragraph(ui.T("In an adventure map; the game counts the use of a cheat in the final score."));
  // Two columns: the pages at the left (the one shown marked), its cheats at the right.
  const char* const pages[] = {"Hero and map", "Creatures", "Items"};
  int lw = 0;
  for (const char* p : pages) lw = std::max(lw, ui.TextWidth(std::string("> ") + ui.T(p), 20) + ui.S(48));
  ui.BeginColumns(lw, 24);
  std::vector<std::pair<std::string, std::function<void()>>> nav;
  for (int i = 0; i < 3; ++i) {
    nav.push_back({(i == g_cheat_page ? std::string("> ") : std::string()) + ui.T(pages[i]),
                   [i] { ShowCheats(i); }});
  }
  ui.Buttons(nav);
  ui.NextColumn();
  if (g_cheat_page == 0) codes(kCheatHero, sizeof kCheatHero / sizeof kCheatHero[0]);
  else if (g_cheat_page == 1) codes(kCheatCreatures, sizeof kCheatCreatures / sizeof kCheatCreatures[0]);
  else codes(kCheatItems, sizeof kCheatItems / sizeof kCheatItems[0]);
  ui.EndColumns();
}

// The saved games' backup (Android): the game's saves copied into the phone's Downloads and back.
// The basics' Saved games page: the sync, then these two pages (Export, Import) as its own list.
void BuildSavedGames(Ui& ui) {
#if defined(__ANDROID__)
  std::string ed, idd;
  const int exp = h4::native::SaveExportState(&ed);
  const int imp = h4::native::SaveImportState(&idd);
  g_save_exp = exp, g_save_imp = imp;
  {
    std::vector<std::pair<std::string, std::function<void()>>> pages;
    const char* const names[] = {"Export", "Import"};
    for (int i = 0; i < 2; ++i)
      pages.push_back({(i == g_saves_page ? std::string("> ") : std::string()) + ui.T(names[i]), [i] {
                         g_saves_page = i;
                         g_panel.Invalidate();  // drawn again, the page
                       }});
    ui.Buttons(pages);
  }
  if (g_saves_page == 0) {
    ui.Paragraph(ui.T("The saved games copied into the phone's Downloads folder (ReHOMM4)."));
    const std::string folder = h4::native::SavesFolder();
    if (!folder.empty()) {
      ui.Text(ui.left(), ui.y, ui.T("Saved games"), 0xFF7A2E0A, 20);
      ui.Gap(ui.LineHeight(20) + 4);
      ui.Paragraph(PathLines(ui, folder), false, 0xFF6A5434);
    }
    ui.Buttons({{ui.T("Export (one .zip)"), [] { h4::native::StartSaveExport(true); }},
                {ui.T("Export (as files)"), [] { h4::native::StartSaveExport(false); }}});
    if (exp == 1) ui.Paragraph(ui.T("Exporting the saved games…"), true);
    else if (exp == 2) ui.Paragraph(h4::TrIn(ui.lang(), "Exported to {1}.", {ed}), true);
    else if (exp == 3) ui.Paragraph(h4::TrIn(ui.lang(), "The export failed: {1}", {ed}), true);
  } else {
    ui.Paragraph(ui.T("A backup's saved games imported back into the game's saved games' folder."));
    ui.Buttons({{ui.T("Import"), [] { h4::native::StartSaveImport(); }}});
    if (imp == 1) ui.Paragraph(ui.T("Importing the saved games…"), true);
    else if (imp == 2) ui.Paragraph(h4::TrIn(ui.lang(), "Imported {1} saved games.", {idd}), true);
    else if (imp == 3) ui.Paragraph(h4::TrIn(ui.lang(), "The import failed: {1}", {idd}), true);
  }
#else
  ui.Paragraph(ui.T("Not on this platform."), true);
#endif
}

// The random map: the same generator as New Game > Scenario's Random map button, into the maps'
// RandomMaps folder (the list shows it there).
void BuildRandomMap(Ui& ui) {
  ui.Paragraph(ui.T("The game's own generator, as New game > Scenario's Random map button: the panel "
                    "comes up over the frame, and the map it makes goes into the maps' RandomMaps folder."));
  ui.Buttons({{ui.T("Open the random map generator"), [] {
                 h4::RandomMapRequestOpen();
                 Close();
               }}});
}

// The saved games' tab: the sync (the desktop's folder) or the phone's backup (Android). It was a
// page of the basics, merged into its last section, and is a tab of its own again.
void BuildSavedTab(Ui& ui) {
#if defined(H4_SYNC_HELP)
  ui.LabelButton(ui.T("Saved games sync"), "?", ShowSyncHelp);
#endif
#if defined(H4_NATIVE_SYNC)
  ui.Check(ui.T("Sync saved games (the ☁️ button in the menu)"), h4::native::SyncOn(), [] {
    const bool on = !h4::native::SyncOn();
    h4::native::SetSync(on);  // (on: may open the system's folder picker; on once one is picked)
#if defined(H4_DRAWN_MAC)
    if (on && !h4::native::SyncOn()) ShowSyncPanel(true);  // (no iCloud Drive: said, another folder offered)
#endif
  }
#if defined(__ANDROID__)
  , ShowAndroidSyncHelp  // "?": setting the sync up
#endif
  );
#endif
#if defined(__ANDROID__)
  ui.Gap(ui.S(8));
  BuildSavedGames(ui);
#endif
}

// The maps' tab: the generator, and (Android) importing maps the system's file picker hands over.
// The map editor, in the app: its own window with the HTML Canvas editor (Android only).
void BuildEditorPage(Ui& ui) {
  ui.Paragraph(ui.T("The map editor edits the game's own maps and new scenarios with the game's terrain, "
                    "objects, heroes and monsters. It saves them into My Maps, where the game lists them "
                    "under New game > Scenario."));
#if defined(H4_EDITOR)
  ui.Buttons({{ui.T("Open the map editor"), [] { h4::native::OpenEditor(); }}});
#else
  ui.Paragraph(ui.T("The map editor is available in the Android app."), true);
#endif
}

void BuildMaps(Ui& ui) {
  ui.BeginColumns(176, 24);
  BuildNav(ui, {ui.T("Map editor"), ui.T("Generator"), ui.T("Import map")}, g_maps_page);
  ui.NextColumn();
  if (g_maps_page == 0) BuildEditorPage(ui);
  else if (g_maps_page == 1) BuildRandomMap(ui);
  else BuildImportMap(ui);
  ui.EndColumns();
}

// Importing maps (Android): .h4c files picked with the system's picker, copied into the maps' folder
// (the one the game's own maps are in): New game > Scenario lists them.
void BuildImportMap(Ui& ui) {
#if defined(__ANDROID__)
  std::string id;
  const int imp = h4::native::MapImportState(&id);
  g_map_imp = imp;
  ui.Paragraph(ui.T("Import maps (.h4c files) into the game's maps' folder: New game > Scenario lists them."));
  const std::string folder = h4::native::MapsFolder();
  if (!folder.empty()) {
    ui.Text(ui.left(), ui.y, ui.T("Maps"), 0xFF7A2E0A, 20);
    ui.Gap(ui.LineHeight(20) + 4);
    ui.Paragraph(PathLines(ui, folder), false, 0xFF6A5434);
  }
  ui.Buttons({{ui.T("Import map files…"), [] { h4::native::StartMapImport(); }}});
  if (imp == 1) ui.Paragraph(ui.T("Importing the maps…"), true);
  else if (imp == 2) ui.Paragraph(h4::TrIn(ui.lang(), "Imported {1} maps.", {id}), true);
  else if (imp == 3) ui.Paragraph(h4::TrIn(ui.lang(), "The import failed: {1}", {id}), true);
#else
  ui.Paragraph(ui.T("Not on this platform."), true);
#endif
}

void BuildBasics(Ui& ui) {
  // The language, the display and the controls. The update check and What's new? are under the
  // Updates tab; the credits (the project's pages and the thanks) are under About.
  const std::vector<std::string> pages = {ui.T("Languages"), ui.T("Display"), ui.T("Controls")};
  ui.BeginColumns(176, 24);
  BuildNav(ui, pages, g_basics_page);
  ui.NextColumn();
  switch (g_basics_page) {
    case 0: {  // the game's language and the interface's
    if (!g_saved.empty()) {
      const std::vector<h4::LanguageInfo> all = h4::Languages();
      std::vector<std::string> names;
      int selected = 0;
      for (size_t i = 0; i < all.size(); ++i) {
        names.push_back(all[i].name);
        if (all[i].code == g_next) selected = int(i);
      }
      ui.Dropdown("lang", ui.T("Game language"), names, selected, [all](int i) {
        if (all[size_t(i)].code != g_next) PickLanguage(all[size_t(i)].code);
      });
    } else if (const std::string gog = h4::GogLanguage(); !gog.empty()) {
      ui.Value(ui.T("Game language"), h4::GogLanguageName(gog) + " (GOG)");  // nothing to choose
    }
    {  // the interface's language: as the game's (the default) or another (ui_text.h); at once
      const std::vector<std::string> choices = h4::UiLanguageChoices();
      std::vector<std::string> names;
      int selected = 0;
      for (size_t i = 0; i < choices.size(); ++i) {
        names.push_back(h4::UiLanguageChoiceName(choices[i], g_game_lang));
        if (choices[i] == h4::UiLanguageChoice()) selected = int(i);
      }
      ui.Dropdown("ui", ui.T("ReHoMM4 interface language"), names, selected, [choices](int i) {
        h4::SetUiLanguageChoice(choices[size_t(i)]);
        ShowSettings();  // again, in it
      });
    }
      break;
    }
    case 1: {  // the frame: scaling, side panels, renderer
    {  // the scaling filter (F10): at once
      const std::vector<std::string> ids = h4::FilterIds();
      std::vector<std::string> names;
      int selected = 0;
      for (size_t i = 0; i < ids.size(); ++i) {
        names.push_back(h4::FilterName(ids[i], ui.lang()));
        if (ids[i] == h4::CurrentFilter()) selected = int(i);
      }
      ui.Dropdown("filter", ui.T("Scaling"), names, selected, [ids](int i) { h4::SetFilter(ids[size_t(i)]); });
    }
    {  // the side panels beside a 4:3 frame: the pictures or black (kept, and shown at once)
      const bool black = h4::ReadBlackSidePanels(h4::SidePanelsPath());
      ui.Dropdown("sides", ui.T("Side panels"), {ui.T("Pictures"), ui.T("Black")}, black ? 1 : 0, [](int i) {
        h4::SaveBlackSidePanels(i == 1);
        h4::ApplySidePanels(i == 1);
      });
    }
#if defined(H4_NATIVE_SYNC)
    {  // who draws the frame (Auto, the GPU, the CPU): from the next start
      const std::vector<std::string> choices = h4::RendererChoices();
      std::vector<std::string> names;
      int selected = 0;
      for (size_t i = 0; i < choices.size(); ++i) {
        names.push_back(h4::RendererChoiceName(choices[i], ui.lang()));
        if (choices[i] == h4::RendererChoice()) selected = int(i);
      }
      ui.Dropdown("renderer", ui.T("Renderer"), names, selected, [choices](int i) {
        h4::SetRenderer(choices[size_t(i)]);
        ShowSettings();  // again: "(from the next start)" on it
      });
    }
#endif
      break;
    }
    case 2: {  // the intro, the touch, the gamepad
    ui.Check(ui.T("Skip the intro movies (from the next start)"), h4::SkipIntro(),
             [] { h4::SetSkipIntro(!h4::SkipIntro()); });
    // Touch as a trackpad: a finger moves the game's pointer, a tap clicks where it is (the
    // direct mode points at the screen). Saved in <data>/touchpad (main.cpp's MobileSetup).
    ui.Check(ui.T("Trackpad mode (a finger moves the pointer)"), recomp::TouchpadMode(), [] {
      const bool on = !recomp::TouchpadMode();
      recomp::SetTouchpadMode(on);
      std::string dir = h4::SkipIntroPath();
      const size_t slash = dir.find_last_of("/\\");
      if (slash != std::string::npos) {
        if (FILE* f = std::fopen((dir.substr(0, slash) + "/touchpad").c_str(), "w")) {
          std::fputc(on ? '1' : '0', f);
          std::fclose(f);
        }
      }
      ShowSettings();  // drawn again: the checkbox's state changed (and its wording)
    });
    ui.LabelButton(ui.T("Gamepad"), ui.T("Set up"), ShowGamepad);
#if defined(H4_NATIVE_SYNC)
    ui.LabelButton(ui.T("Folders"), ui.T("Show"), ShowFolders);
#endif
      break;
    }
  }
  ui.EndColumns();
}

// The about: the credits (the port, its localization and data bundle, the game), the project's
// pages (the release notes and the download are ours, the credit and the thanks are the upstream
// author's — a Chinese localization and data bundle of his port), the updates (What's new? and
// the update check; "Update available" in another colour when there is one) and the version in
// hand.
void BuildAbout(Ui& ui) {
  ui.Paragraph(ui.T("ReHoMM4 is a fan port of Heroes of Might and Magic IV, rebuilt with the x86recomp "
                    "recompilation runtime."));
  ui.Paragraph(ui.T("Original port and upstream project: evilHazzarD. Chinese localization and data bundle: "
                    "evilHazzarD."));
  ui.Paragraph(ui.T("Heroes of Might and Magic IV and its data are the work of New World Computing and its "
                    "publishers."));
  std::vector<std::pair<std::string, std::function<void()>>> links = {
      {ui.T("Support the author on Ko-fi"), [] { h4::native::OpenUrl(kCoffeePage); }},
      {ui.T("Upstream project"), [] { h4::native::OpenUrl(kUpstreamPage); }},
      {ui.T("Author's GitHub"), [] { h4::native::OpenUrl("https://github.com/ababyq"); }},
  };
  ui.InfoButtons("", links);
#if !defined(H4_SWITCH_APP)  // (the Switch has no GitHub check: no What's new?, no update)
  FetchReleases();  // (once: tells whether there is a newer version)
  {  // What's new?; the update check
    const bool newer = g_wn == kWnReady && !g_newer.empty();
    std::vector<std::pair<std::string, std::function<void()>>> row = {{ui.T("What's new?"), ShowWhatsNew}};
#if defined(H4_UPDATES)
    row.push_back({ui.T(newer ? "Update available" : "Check for updates"), [] {
                     g_upd = kChecking;
                     ShowUpdate();
                     CheckForUpdates();
                   }});
    ui.InfoButtons("", row, newer ? 1 : -1);
#else
    ui.InfoButtons("", row);
#endif
    g_wn_shown = g_wn;
  }
#endif
  ui.Paragraph(h4::TrIn(ui.lang(), "You have ReHoMM4 {1}.", {H4_VERSION_STRING}), true);
}

}  // namespace

namespace h4 {

void SetLanguageChoice(const std::string& lang, const std::string& saved_path) {
  std::lock_guard<std::mutex> l(g_mu);
  g_lang = lang;
  g_saved = saved_path;
  g_next = lang;
  g_game_lang = lang.empty() ? "en" : lang.substr(0, lang.find('-'));
}

void ShowLanguageButton(bool shown, int x, int y, int /*left: iOS only*/, bool notice,
                        bool anchor_left, OverlayMode mode) {
  // The window's size, before g_mu: SDL's video calls go to the main thread in the browser, which
  // may be waiting in OnInput for g_mu.
  int ww = 0, wh = 0;
  if (SDL_Window** wins = SDL_GetWindows(nullptr)) {
    if (wins[0]) SDL_GetWindowSize(wins[0], &ww, &wh);
    SDL_free(wins);
  }
  std::unique_lock<std::mutex> l(g_mu);
  if (g_lang.empty()) return;
#if defined(H4_SWITCH_APP)
  {  // The art's reading thread is not started before the first main menu: the Switch (Astris)
     // hangs or aborts when it starts during the intro movie (0.5 started it at the first frame).
    static bool menu_seen = false;
    if (shown) menu_seen = true;
    if (!menu_seen) return;
  }
#endif
  if (!DialogArt()) return;  // (the game's dialog art and font: read on a thread, soon after the start)
  if (!g_hooked) {
    g_hooked = true;
    // H4_NO_MENU_HOOK=1: no menu input hook (a dev switch: the settings then get
    // the clicks the game gets, so a menu that does not answer to them can be
    // told apart from one the interface took the clicks from).
    {
      const char* v = std::getenv("H4_NO_MENU_HOOK");
      if (!(v && *v && *v != '0')) h4::SetMenuInputHook(OnInput);
    }  // (before the game: what the settings take, it does not get)
    SDL_AddEventWatch(OnWindowEvent, nullptr);
    {
      int n = 0;
      SDL_Window** ws = SDL_GetWindows(&n);
      LogWindowSize("at the start", ws && n > 0 ? ws[0] : nullptr);
      SDL_free(ws);
    }
    recomp::SetPadEventHook(PadEvent);
  }
  {  // the buttons: kMenu: the map editor and the settings as the game's own menu banners in the
     // title's lower left corner (the original scroll ribbons, the map and wheel icons over them);
     // else the plates in the frame's top right corner: ☁️ while the sync is on, ⚙ (the Ko-fi page
     // and the map editor are in the settings)
    const bool home = mode == OverlayMode::kMenu;
    std::vector<std::string> icons;
#if defined(H4_NATIVE_SYNC)
    if (!home && h4::native::SyncOn()) icons.push_back("sync");
#endif
#if defined(H4_EDITOR)
    if (home) icons.push_back("editor");
#endif
    icons.push_back("settings");
    // The tooltip: the icon the pointer has rested on for 0.4 s (not right after a click).
    std::string tip;
    int under = -1;
    float tx = -1, ty = -1;
    if (!home && !g_home && g_shown_pic == &g_gear && g_point_ms && SDL_GetTicks() - g_point_ms >= 400 &&
        ToPicture(g_point_x, g_point_y, g_gear.w, g_gear.h, &tx, &ty) && ty >= 0 && ty < kGearSide) {
      const int rx = int(tx) - g_icons_x;
      const int i = rx >= 0 ? rx / (kGearSide + kGearGap) : -1;
      if (i >= 0 && size_t(i) < g_icons.size() && rx - i * (kGearSide + kGearGap) < kGearSide) {
        under = i;
        tip = g_icons[size_t(i)];
      }
    }
    const std::string lang = UiLang();
    if (icons != g_icons || g_gear.argb.empty() || tip != g_tip || home != g_home || lang != g_gear_lang) {
      g_icons = icons;
      g_tip = tip;
      g_home = home;
      g_gear_lang = lang;
      if (home) {
        // The main menu's own buttons in the game's title menu's style: the map editor and the
        // settings on the original scroll ribbons, their icons resting on the ribbon's top edge.
        std::vector<app_ui::MenuItem> items;
        for (const std::string& id : icons) {
          const std::string label = id == "sync"     ? h4::TrIn(lang, "Save sync")
                                    : id == "editor" ? h4::TrIn(lang, "Map editor")
                                                     : h4::TrIn(lang, "Settings");
          const std::string glyph = id == "sync" ? "☁" : id == "editor" ? "🗺" : "⚙";
          items.push_back({id, label, glyph});
        }
        g_gear = app_ui::MenuBanners(items, 264, 12, lang, &g_menu_hits);
      } else {
        g_menu_hits.clear();
        std::vector<std::string> glyphs;
        for (const std::string& i : icons)
          glyphs.push_back(i == "sync" ? "☁" : i == "kofi" ? "☕" : i == "editor" ? "🗺" : i == "cheats" ? "★" : "⚙");
        const std::string text = tip.empty()       ? ""
                                 : tip == "sync"   ? h4::TrIn(lang, "Save sync")
                                 : tip == "kofi"   ? h4::TrIn(lang, "Support the author on Ko-fi")
                                 : tip == "editor" ? h4::TrIn(lang, "Map editor")
                                 : tip == "cheats" ? h4::TrIn(lang, "Cheats")
                                                   : std::string(h4::TrIn(lang, "Settings")) + " ReHoMM4";
        g_gear = app_ui::IconRow(glyphs, kGearSide, kGearGap, text, under, lang, &g_icons_x);
      }
      if (g_shown_pic == &g_gear) g_shown_pic = nullptr;  // (given to the frame again)
    }
  }
#if defined(H4_NATIVE_SYNC)
  {  // the sync turned on or off (the system's folder picker answered): the settings show it
    static bool sync_was = h4::native::SyncOn();
    if (h4::native::SyncOn() != sync_was) {
      sync_was = !sync_was;
      if (g_open) g_panel.Invalidate();
    }
  }
#endif
#if defined(H4_DRAWN_IOS)
  if (shown && !g_open && h4::AskSaveSyncFolder()) ShowSyncPanel(false);  // the first menu: where to sync
#endif
  if (!shown) g_open = false, g_scroll = 0;
  if (static bool tested = false; shown && !tested) {  // H4_TEST_SETTINGS=<panel>: open at the first main menu
    tested = true;
    if (const char* t = std::getenv("H4_TEST_SETTINGS")) {
      const std::string p = t;
      if (p == "gamepad") ShowGamepad();
      else if (p == "whatsnew") ShowWhatsNew();
#if defined(H4_NATIVE_SYNC)
      else if (p == "folders") ShowFolders();
      else if (p == "sync") ShowSyncPanel(false);
#endif
#if defined(H4_UPDATES)
      else if (p == "update") {
        g_upd = kChecking;
        ShowUpdate();
        CheckForUpdates();
      }
#endif
      else if (p == "display") {
        g_basics_page = 1;
        ShowSettings();
      }
      else ShowSettings();
    }
  }
  if (g_back) {  // Esc (a gamepad's): an open list closed, else the panel back to the settings or shut
    g_back = false;
    if (g_open && !g_panel.Back()) {
      g_open = false;
    }
  }
  bool busy = false;  // a tab's job is going: the menu, idle, is kept drawing until it stops
#if defined(__ANDROID__)
  if (g_open && g_settings_tab == 1) {  // the saved games' backup went on
    const int e = h4::native::SaveExportState(nullptr), i = h4::native::SaveImportState(nullptr);
    if (e != g_save_exp || i != g_save_imp) g_panel.Invalidate();
    busy = e == 1 || i == 1;
  }
#endif
  if (g_open && g_settings_tab == kTabMaps) {  // the random map got further
    const int st = h4::RandomMapSettingsState();
    if (st != g_rm_state) g_panel.Invalidate();
    busy = st == 1;
#if defined(__ANDROID__)
    const int mi = h4::native::MapImportState(nullptr);  // the maps' import (its page redraws on a change)
    if (mi != g_map_imp) g_panel.Invalidate();
    busy = busy || mi == 1;
#endif
  }

  const recomp::gfx::Presentation pres = recomp::gfx::LastPresentation();
  const h4::app_ui::Picture* pic_now =
      g_open ? PanelView(g_panel.Draw(), g_panel.version(), pres.src_h > 0 ? pres.src_h : g_panel.base_height())
             : &g_gear;
  if (g_scroll_bar && g_scroll_max > 0) {  // a drag or the wheel over a panel taller than the frame
    const float k = g_hit[3] > g_hit[1] ? float(pic_now->h) / (g_hit[3] - g_hit[1]) : 1.0f;
    if (g_swipe_dy != 0) {
      g_scroll = std::max(0, std::min(g_scroll_max, g_scroll - int(g_swipe_dy * k)));
      g_swipe_dy = 0;
      if (g_panel.holding()) g_released = true;  // (a slider under the finger let go)
    }
    if (g_wheel != 0) {
      g_scroll = std::max(0, std::min(g_scroll_max, g_scroll - int(g_wheel * k * 48)));
      g_wheel = 0;
    }
  }
  float px = -1, py = -1;
  if (g_pressed) {
    g_pressed = false;
    if (g_open && ToPicture(g_press_x, g_press_y, pic_now->w, pic_now->h, &px, &py))
      g_panel.Press(int(px), int(py) + g_scroll);
  }
  if (g_drag_x >= 0) {
    if (g_open && g_panel.holding() && ToPicture(g_drag_x, 0, pic_now->w, pic_now->h, &px, &py))
      g_panel.Drag(int(px));
    g_drag_x = -1;
  }
  if (g_released) {
    g_released = false;
    g_panel.Release();
  }
  if (g_clicked) {
    g_clicked = false;
    const bool in = ToPicture(g_click_x, g_click_y, pic_now->w, pic_now->h, &px, &py) && px >= 0 && py >= 0 &&
                    px < pic_now->w && py < pic_now->h;
    if (!g_open) {
      std::string icon;
      if (in) {
        if (!g_menu_hits.empty()) {  // the main menu's banners
          for (const app_ui::MenuHit& h : g_menu_hits)
            if (px >= h.x0 && px < h.x1 && py >= h.y0 && py < h.y1) {
              icon = h.id;
              break;
            }
        } else {
          const int rx = int(px) - g_icons_x;
          const size_t i = rx >= 0 && py < kGearSide && rx % (kGearSide + kGearGap) < kGearSide
                               ? size_t(rx / (kGearSide + kGearGap))
                               : g_icons.size();
          if (i < g_icons.size()) icon = g_icons[i];
        }
      }
      if (icon == "kofi") h4::native::OpenUrl("https://ko-fi.com/hazzard");  // in the browser
#if defined(H4_NATIVE_SYNC)
      else if (icon == "sync") ShowSyncPanel(false);
#endif
#if defined(H4_EDITOR)
      else if (icon == "editor") h4::native::OpenEditor();
#endif
      else if (icon == "settings") ShowSettings();
      else if (icon == "cheats") ShowCheats(0);
    } else if (in && g_scroll_bar && int(py) >= pic_now->h - kScrollBar) {
      // The view's bar: left arrow up a page, right arrow down.
      const int page = std::max(1, pic_now->h * 2 / 3);
      if (int(px) < pic_now->w / 2) g_scroll = std::max(0, g_scroll - page);
      else g_scroll = std::min(g_scroll_max, g_scroll + page);
    } else if (!g_panel.Click(in ? int(px) : -1, in ? int(py) + g_scroll : -1, g_click_right)) {
      g_open = false;  // beside the panel: shut
    }
  }
#if defined(H4_UPDATES)
  if (g_open && g_upd != g_upd_shown) g_panel.Invalidate();  // the update check's thread got further
#endif
  if (g_open && g_wn != g_wn_shown) g_panel.Invalidate();  // the releases came
#if defined(H4_RESTART)
  if (g_restart_now) {
    g_restart_now = false;
    l.unlock();
    h4::RestartApp();  // the app again, with it (back here only when that failed: the note stays)
    l.lock();
  }
#endif
  const h4::app_ui::Picture* pic =
      !shown ? nullptr
             : g_open ? PanelView(g_panel.Draw(), g_panel.version(), pres.src_h > 0 ? pres.src_h : g_panel.base_height())
                      : &g_gear;
  int fx = 0, fy = y;
  if (pic) {
    const recomp::gfx::Presentation p = recomp::gfx::LastPresentation();
    if (pic == &g_gear && mode == OverlayMode::kMenu) {
      // The main menu's banners: their bottom-left corner at (x, y), kept inside the frame.
      fx = std::max(4, x);
      fy = y - pic->h;
      if (p.src_w > 0 && p.src_h > 0) {
        fx = std::min(fx, std::max(0, p.src_w - pic->w));
        fy = std::max(0, fy);
      }
    } else if (pic == &g_gear) {  // its top-right corner at (x, y), kept inside the frame
      fx = anchor_left ? x
                      : std::max(4, std::min(x - pic->w, (p.src_w > 0 ? p.src_w : x + pic->w) - pic->w - 4));
    } else if (p.src_w > 0 && p.src_h > 0) {  // a panel: in the middle
      fx = std::max(0, (p.src_w - pic->w) / 2);
      fy = pic->h >= p.src_h ? 0
                             : std::max(0, std::min((p.src_h - g_panel.base_height()) / 2, p.src_h - pic->h));
    }
    if (ww > 0 && wh > 0) {
      float l0, t0, r0, b0;
      FrameToView(fx, fy, float(ww), float(wh), &l0, &t0);
      FrameToView(fx + pic->w, fy + pic->h, float(ww), float(wh), &r0, &b0);
      g_hit[0] = l0, g_hit[1] = t0, g_hit[2] = r0, g_hit[3] = b0;
    }
  } else {
    // Nothing of ours on the frame: no rectangle to take clicks with (a stale one would).
    g_hit[0] = g_hit[1] = g_hit[2] = g_hit[3] = 0;
  }
  static uint64_t given = 0;  // the panel's drawing last given to the frame
  static bool in_notice = false;  // where what was given last went (false: the badge)
  if (g_shown_pic && in_notice != notice) {
    // Given to the other overlay: the generator took the badge (or gave it back). The badge is
    // left to it; the notice is ours alone, so it is hidden.
    if (in_notice) recomp::gfx::SetPresentNoticePos(0, 0, false);
    g_shown_pic = nullptr;  // (given to the overlay it goes to, in this pass)
  }
  in_notice = notice;
  auto give = [notice](const uint32_t* argb, int w, int h) {
    if (notice) recomp::gfx::SetPresentNotice(argb, w, h);
    else recomp::gfx::SetPresentBadge(argb, w, h);
  };
  auto place = [notice](int x, int y, bool shown) {
    if (notice) recomp::gfx::SetPresentNoticePos(x, y, shown);
    else recomp::gfx::SetPresentBadgePos(x, y, shown);
  };
  const uint64_t now = pic == &g_gear ? 0 : g_panel.version() * 4096 + uint64_t(g_scroll);
  bool wake = pic != g_shown_pic || g_resized.exchange(false) || busy;
  if (pic && (pic != g_shown_pic || now != given)) {
    give(pic->argb.data(), pic->w, pic->h);
    given = now;
    wake = true;
  }
  if (pic || g_shown_pic) place(fx, fy, pic != nullptr);
  {  // The badge moved (the menu's top right and the play's top centre): show it there now, not at
     // the game's next frame (a menu that idles never draws one, so the old one would stay).
    static int shown_fx = -1, shown_fy = -1;
    if (pic && (fx != shown_fx || fy != shown_fy)) {
      if (shown_fx >= 0) wake = true;
      shown_fx = fx, shown_fy = fy;
    } else if (!pic) {
      shown_fx = shown_fy = -1;
    }
  }
  g_shown_pic = pic;
  if (wake) {  // shown now: the menu, idle, draws nothing new
    l.unlock();  // (showing may wait for the main thread, which may be waiting in OnInput for g_mu)
    recomp::hle::PresentAgain();
  }
}

}  // namespace h4
