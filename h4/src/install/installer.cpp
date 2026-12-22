#include "install/installer.h"

#include <SDL3/SDL.h>
#if defined(__EMSCRIPTEN__)
#include <emscripten.h>
#endif
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cctype>
#include <cstring>
#include <filesystem>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <thread>
#include <utility>
#include <vector>
#include <zlib.h>

#include "app_ui/text.h"  // the app's font (with Chinese), for the installer's own words
#include "install/hash.h"
#include "install/manifest.h"
#include "install/platform.h"
#include "install/task.h"
#include "install/zip.h"
#include "install_bg.inc"  // the bestiary backdrop: h4/art/install_bg.h4bg (cmake/install_bg.cmake)
#include "ui_text.h"

namespace h4::install {

namespace {

constexpr uint64_t kMB = 1000 * 1000;

enum class Screen { Menu, Picking, Busy, Error, Done };

struct Button {
  SDL_FRect r{};
  std::string label;
  int id = 0;
  int style = 0;  // 0 a plain button, 1 the main action (gold), 2 a quiet one
};

struct Ui {
  SDL_Window* win = nullptr;
  SDL_Renderer* ren = nullptr;
  float w = 0, h = 0, s = 1;           // output pixels, text scale
  SDL_FRect safe{};                     // usable area (notch, rounded corners)
  std::vector<Button> buttons;
  std::string lang = "en";  // the interface's language when none is chosen (ui_text.h)
  std::map<std::string, SDL_Texture*> tex;  // words drawn, by their scale (Text)
  SDL_Texture* bg = nullptr;  // the bestiary backdrop (kInstallBg), cover-fit behind the page

  float Ch() const { return 8 * s; }    // character cell
  void Measure() {
    int iw = 0, ih = 0;
    SDL_GetRenderOutputSize(ren, &iw, &ih);
    w = float(iw), h = float(ih);
    static bool logged = false;
    if (!logged) fprintf(stderr, "installer: drawing on %dx%d\n", iw, ih), fflush(stderr), logged = true;
    SDL_Rect sa{};
    const float d = SDL_GetWindowPixelDensity(win) > 0 ? SDL_GetWindowPixelDensity(win) : 1.0f;
    if (SDL_GetWindowSafeArea(win, &sa) && sa.w > 0 && sa.h > 0)
      safe = {sa.x * d, sa.y * d, sa.w * d, sa.h * d};
    else
      safe = {0, 0, w, h};
#if defined(__EMSCRIPTEN__)
    {
      // SDL has no safe area in the browser, and the page covers the whole screen
      // (viewport-fit=cover): a phone on its side has the notch over the canvas. The page's
      // env(safe-area-inset-*) past the canvas's own edges, in its pixels.
      float inset[4] = {};  // left, right, top, bottom (web_pre.js)
      for (int side = 0; side < 4; side++)
        inset[side] = float(MAIN_THREAD_EM_ASM_DOUBLE({ return Module.h4SafeInset ? Module.h4SafeInset($0) : 0; }, side));
      const float l = std::max(inset[0], safe.x), t = std::max(inset[2], safe.y);
      const float r = std::min(w - inset[1], safe.x + safe.w), b = std::min(h - inset[3], safe.y + safe.h);
      if (r > l && b > t) safe = {l, t, r - l, b - t};
    }
#endif
    // Text about 10 points high whatever the screen's density, but at least 40 columns across
    // (a phone held upright).
    const float scale = SDL_GetWindowDisplayScale(win) > 0 ? SDL_GetWindowDisplayScale(win) : d;
#if defined(__SWITCH__)
    // A TV or the handheld screen: text by the height (3 at 1080p, 2 at 720p), lines at most
    // 64 columns (the whole width of a TV is too long to read).
    (void)scale;
    s = std::max(2.0f, std::round(h / 360.0f));
    if (safe.w > 64 * Ch()) safe = {safe.x + (safe.w - 64 * Ch()) / 2, safe.y, 64 * Ch(), safe.h};
#else
    // Big words and buttons on a phone: one line of text about 1/16 of the screen's height (5 on a
    // 1080-pixel side, 7 on a tablet's 1904), and a line of text at most ~30 characters across
    // (a narrower screen wraps more; a page taller than the screen scrolls).
    (void)scale;
    s = std::clamp(std::round(std::min(safe.h / 200.0f, safe.w / 260.0f)), 2.0f, 7.0f);
#endif
    const float m = 1.5f * Ch();
    safe = {safe.x + m, safe.y + m, safe.w - 2 * m, safe.h - 2 * m};
  }
  void Color(uint8_t r, uint8_t g, uint8_t b, uint8_t a = 255) { SDL_SetRenderDrawColor(ren, r, g, b, a); }
  // An outline `t` pixels thick inside r.
  void Frame(const SDL_FRect& r, float t) {
    SDL_FRect top{r.x, r.y, r.w, t};
    SDL_FRect bot{r.x, r.y + r.h - t, r.w, t};
    SDL_FRect left{r.x, r.y + t, t, r.h - 2 * t};
    SDL_FRect right{r.x + r.w - t, r.y + t, t, r.h - 2 * t};
    SDL_RenderFillRect(ren, &top);
    SDL_RenderFillRect(ren, &bot);
    SDL_RenderFillRect(ren, &left);
    SDL_RenderFillRect(ren, &right);
  }
  // The background: the bestiary collage (h4/art/install_bg.h4bg: "H4BG", u16 w, u16 h, u16 colours,
  // RGB triples, zlib palette indices), decoded once with zlib into a texture and drawn cover-fit
  // over the window, dimmed so the page's words read over it.
  void MakeBg() {
    if (bg || !ren) return;
    const unsigned char* d = kInstallBg;
    const size_t n = sizeof kInstallBg;
    if (n < 12 || std::memcmp(d, "H4BG", 4) != 0) return;
    const int bw = d[4] | (d[5] << 8), bh = d[6] | (d[7] << 8), nc = d[8] | (d[9] << 8);
    const size_t zoff = 10 + size_t(nc) * 3;
    if (bw < 1 || bh < 1 || nc < 1 || zoff >= n) return;
    std::vector<uint8_t> idx(size_t(bw) * size_t(bh));
    uLongf len = uLongf(idx.size());
    if (uncompress(idx.data(), &len, d + zoff, uLongf(n - zoff)) != Z_OK || len != idx.size()) return;
    std::vector<uint32_t> px(idx.size());
    for (size_t i = 0; i < idx.size(); i++) {
      const unsigned char* c = d + 10 + size_t(idx[i]) * 3;
      px[i] = 0xFF000000u | (uint32_t(c[2]) << 16) | (uint32_t(c[1]) << 8) | uint32_t(c[0]);
    }
    bg = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, bw, bh);
    if (!bg) return;
    SDL_SetTextureBlendMode(bg, SDL_BLENDMODE_NONE);
    SDL_SetTextureScaleMode(bg, SDL_SCALEMODE_LINEAR);
    SDL_UpdateTexture(bg, nullptr, px.data(), bw * 4);
  }
  void DrawBg() {
    MakeBg();
    if (!bg) return;
    float tw = 0, th = 0;
    SDL_GetTextureSize(bg, &tw, &th);
    if (tw < 1 || th < 1) return;
    const float k = std::max(w / tw, h / th);
    const float sw = w / k, sh = h / k;
    const SDL_FRect src{(tw - sw) / 2, (th - sh) / 2, sw, sh};
    const SDL_FRect dst{0, 0, w, h};
    SDL_RenderTexture(ren, bg, &src, &dst);
    SDL_SetRenderDrawBlendMode(ren, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(ren, 9, 8, 14, 120);
    const SDL_FRect all{0, 0, w, h};
    SDL_RenderFillRect(ren, &all);
    SDL_SetRenderDrawBlendMode(ren, SDL_BLENDMODE_NONE);
  }
  // The interface's words (ui_text.h: h4/ui_text/<code>.json) in the language chosen in the
  // settings, else `lang` (English before any is chosen; this fork's default is Chinese).
  std::string T(const char* english) const {
    const std::string c = h4::UiLanguageChoice();
    return h4::TrIn(c.empty() ? lang : c, english);
  }
  std::string T(const char* english, std::initializer_list<std::string> args) const {
    const std::string c = h4::UiLanguageChoice();
    return h4::TrIn(c.empty() ? lang : c, english, args);
  }
  // The app font's size for a line of this scale (drawing it at the same height as the old cell).
  int WriterSize(float k) const { return std::max(1, int(std::lround(Ch() * k / 1.1f))); }
  int TextW(const std::string& t, float k = 1, bool bold = false) const {
    if (t.empty()) return 0;
    return h4::app_ui::Writer(WriterSize(k), lang, bold).Width(t);
  }
  int TextH(float k = 1, bool bold = false) const { return h4::app_ui::Writer(WriterSize(k), lang, bold).Height(); }
  // Text at (x, y) in pixels, scale `k` times the base scale: the app's own font (with Chinese), in
  // the colour Color() set last, drawn once per word into a texture, with a soft shadow under it so
  // it reads over the picture behind the page too.
  void Text(float x, float y, const std::string& t, float k = 1, bool bold = false) {
    if (t.empty()) return;
    const std::string key = std::string(bold ? "b" : "r") + std::to_string(int(std::lround(k * 100))) + ": " + t;
    SDL_Texture* tx = nullptr;
    auto it = tex.find(key);
    if (it != tex.end()) {
      tx = it->second;
    } else {
      h4::app_ui::Writer w(WriterSize(k), lang, bold);
      const int iw = w.Width(t), ih = w.Height();
      if (iw < 1 || ih < 1) return;
      std::vector<uint32_t> px(size_t(iw) * size_t(ih), 0u);
      w.Draw(px, iw, ih, 0, 0, t, 0xFFFFFFFFu);
      tx = SDL_CreateTexture(ren, SDL_PIXELFORMAT_ARGB8888, SDL_TEXTUREACCESS_STATIC, iw, ih);
      if (!tx) return;
      SDL_SetTextureBlendMode(tx, SDL_BLENDMODE_BLEND);
      SDL_UpdateTexture(tx, nullptr, px.data(), iw * 4);
      tex[key] = tx;
    }
    uint8_t r = 255, g = 255, b = 255, a = 255;
    SDL_GetRenderDrawColor(ren, &r, &g, &b, &a);
    float tw = 0, th = 0;
    SDL_GetTextureSize(tx, &tw, &th);
    const float sh = std::max(1.0f, Ch() * 0.05f);
    SDL_SetTextureColorMod(tx, 8, 7, 12);
    SDL_SetTextureAlphaMod(tx, 150);
    const SDL_FRect sdst{x + sh, y + sh * 1.25f, tw, th};
    SDL_RenderTexture(ren, tx, nullptr, &sdst);
    SDL_SetTextureAlphaMod(tx, 255);
    SDL_SetTextureColorMod(tx, r, g, b);
    const SDL_FRect dst{x, y, tw, th};
    SDL_RenderTexture(ren, tx, nullptr, &dst);
  }
  void Centered(float y, const std::string& t, float k = 1, bool bold = false) {
    Text(safe.x + (safe.w - float(TextW(t, k, bold))) / 2, y, t, k, bold);
  }
  int Columns(float k = 1) const { return std::max(10, int(safe.w / (Ch() * k))); }
  // Lines of `t` wrapped to the safe area's width (after a space; a word too long for a line, and
  // Chinese, between characters), with a newline breaking.
  std::vector<std::string> Wrap(const std::string& t, float k = 1) const {
    const float max_w = std::max(1.0f, safe.w);
    h4::app_ui::Writer w(WriterSize(k), lang);
    std::vector<std::string> out;
    std::string line;
    float lw = 0;
    size_t space_pos = std::string::npos;
    for (size_t i = 0; i < t.size();) {
      if (t[i] == '\n') {
        out.push_back(line);
        line.clear();
        lw = 0;
        space_pos = std::string::npos;
        ++i;
        continue;
      }
      size_t j = i + 1;
      while (j < t.size() && (uint8_t(t[j]) & 0xC0) == 0x80) ++j;  // a whole UTF-8 character
      const std::string ch = t.substr(i, j - i);
      const float cw = float(w.Width(ch));
      if (!line.empty() && lw + cw > max_w) {
        if (space_pos != std::string::npos) {  // a Latin line: after its last space
          out.push_back(line.substr(0, space_pos));
          line = line.substr(space_pos + 1);
          lw = float(w.Width(line));
        } else {  // a word of its own, or Chinese: between characters
          out.push_back(line);
          line.clear();
          lw = 0;
        }
        space_pos = std::string::npos;
      }
      line += ch;
      lw += cw;
      if (ch == " ") space_pos = line.size() - 1;
      i = j;
    }
    if (!line.empty()) out.push_back(line);
    return out;
  }
  // Wrapped, centred paragraph from y; returns the y below it.
  float Paragraph(float y, const std::string& t, float k = 1) {
    for (const std::string& l : Wrap(t, k)) {
      Centered(y, l, k);
      y += Ch() * k * 1.45f;
    }
    return y;
  }
  // A button `width_chars` wide at y (centred in the safe area): 0 plain, 1 the main action (gold),
  // 2 a quiet one. Returns the y below it.
  float AddButton(int id, float y, const std::string& label, float width_chars = 0, int style = 0) {
    const std::string l = T(label.c_str());
    const float lw = std::max(Ch(), float(TextW(l, 1, true)));
    const float bw = std::min(safe.w, (width_chars ? width_chars : lw / Ch() + 6) * Ch());
    const float bh = Ch() * 3.3f;
    Button b{{safe.x + (safe.w - bw) / 2, y, bw, bh}, l, id, style};
    buttons.push_back(b);
    return y + bh;
  }
  void DrawButtons() {
    for (const Button& b : buttons) {
      // a shadow below the button lifts it off the picture
      SDL_SetRenderDrawBlendMode(ren, SDL_BLENDMODE_BLEND);
      SDL_SetRenderDrawColor(ren, 0, 0, 0, 120);
      const SDL_FRect sh{b.r.x + 1, b.r.y + std::max(3.0f, Ch() * 0.12f), b.r.w, b.r.h};
      SDL_RenderFillRect(ren, &sh);
      SDL_SetRenderDrawBlendMode(ren, SDL_BLENDMODE_NONE);
      const float ty = b.r.y + (b.r.h - float(TextH(1, true))) / 2;
      const float tx = b.r.x + (b.r.w - float(TextW(b.label, 1, true))) / 2;
      if (b.style == 1) {  // the main action: gold with dark words
        Color(214, 172, 86);
        SDL_RenderFillRect(ren, &b.r);
        Color(255, 233, 166);
        Frame(b.r, std::max(2.0f, Ch() * 0.075f));
        Color(255, 247, 214);
        const SDL_FRect hi{b.r.x + 5, b.r.y + 5, b.r.w - 10, std::max(1.0f, Ch() * 0.08f)};
        SDL_RenderFillRect(ren, &hi);
        Color(46, 31, 12);
        Text(tx, ty, b.label, 1, true);
      } else if (b.style == 2) {  // quiet: dark, dim border
        Color(26, 24, 36);
        SDL_RenderFillRect(ren, &b.r);
        Color(158, 140, 102);
        Frame(b.r, std::max(1.0f, Ch() * 0.05f));
        Color(214, 204, 186);
        Text(tx, ty, b.label, 1, true);
      } else {  // plain: dark brown with a gold border
        Color(52, 39, 21);
        SDL_RenderFillRect(ren, &b.r);
        Color(214, 172, 86);
        Frame(b.r, std::max(2.0f, Ch() * 0.06f));
        Color(120, 94, 46);
        const SDL_FRect hi{b.r.x + 5, b.r.y + 5, b.r.w - 10, std::max(1.0f, Ch() * 0.06f)};
        SDL_RenderFillRect(ren, &hi);
        Color(250, 236, 200);
        Text(tx, ty, b.label, 1, true);
      }
    }
  }
  int Hit(float x, float y) const {
    for (const Button& b : buttons)
      if (x >= b.r.x && x < b.r.x + b.r.w && y >= b.r.y && y < b.r.y + b.r.h) return b.id;
    return 0;
  }
};

// The Switch's SDL loads EGL only for an OpenGL window (its only renderer is OpenGL ES): without
// the flag the window fails ("EGL not initialized").
#if defined(__SWITCH__)
// It also wants the window's size (a fullscreen one of 0x0 gets no drawable area).
constexpr SDL_WindowFlags kGlWindow = SDL_WINDOW_OPENGL;
#else
constexpr SDL_WindowFlags kGlWindow = 0;
#endif

// The window's size: on the Switch the screen's (1920x1080 docked, 1280x720 handheld); elsewhere
// a fullscreen window takes it by itself.
SDL_Window* CreateUiWindow() {
  int w = 0, h = 0;
#if defined(__SWITCH__)
  w = 1280, h = 720;
  if (const SDL_DisplayMode* m = SDL_GetDesktopDisplayMode(SDL_GetPrimaryDisplay())) w = m->w, h = m->h;
#endif
  return SDL_CreateWindow("ReHoMM4", w, h,
                          SDL_WINDOW_FULLSCREEN | SDL_WINDOW_HIGH_PIXEL_DENSITY | SDL_WINDOW_RESIZABLE | kGlWindow);
}

// "sdmc:/switch/..." as the player sees it on the card: "/switch/...".
[[maybe_unused]] std::string SdPath(const std::string& p) {
  return p.rfind("sdmc:", 0) == 0 ? p.substr(5) : p;
}

std::string Megabytes(uint64_t b) { return std::to_string((b + kMB / 2) / kMB) + " MB"; }

enum { kZip = 1, kCancel, kBack, kQuit };

class Installer {
 public:
  Installer(const std::string& files, const std::string& autostart)
      : files_(files), autostart_(autostart) {}

  std::string Run() {
    PlatformInit();
    if (!SDL_InitSubSystem(SDL_INIT_VIDEO)) return "";
    // This screen turns with the device (the game's window is landscape only: main.cpp).
    SDL_SetHint(SDL_HINT_ORIENTATIONS, "LandscapeLeft LandscapeRight Portrait PortraitUpsideDown");
    ui_.win = CreateUiWindow();
    if (!ui_.win) fprintf(stderr, "installer: SDL_CreateWindow: %s\n", SDL_GetError());
    ui_.ren = ui_.win ? SDL_CreateRenderer(ui_.win, nullptr) : nullptr;
    if (!ui_.ren) {
      // What SDL had to draw with (a report from a device: the video driver, its renderers).
      std::string drivers;
      for (int i = 0; i < SDL_GetNumRenderDrivers(); i++) drivers += std::string(" ") + SDL_GetRenderDriver(i);
      const char* video = SDL_GetCurrentVideoDriver();
      fprintf(stderr, "installer: video driver %s, render drivers:%s\n", video ? video : "(none)",
              drivers.empty() ? " (none)" : drivers.c_str());
      fprintf(stderr, "installer: no window: %s\n", SDL_GetError());
      if (ui_.win) SDL_DestroyWindow(ui_.win);
      SDL_QuitSubSystem(SDL_INIT_VIDEO);
      return "";
    }
    SDL_SetRenderVSync(ui_.ren, 1);
    SDL_DisableScreenSaver();  // a download takes minutes
    std::string result;
    if (autostart_.rfind("zip:", 0) == 0) StartZipImport(PickedFile{autostart_.substr(4), ""});  // test: that archive
    while (!quit_ && result.empty()) {
      SDL_Event e;
      while (SDL_PollEvent(&e)) {
        if (e.type == SDL_EVENT_QUIT) quit_ = true;
        if (Scroll(e)) continue;
        if (e.type == SDL_EVENT_MOUSE_BUTTON_UP) {
          SDL_ConvertEventToRenderCoordinates(ui_.ren, &e);
          Press(ui_.Hit(e.button.x, e.button.y), e.button.x, e.button.y);
        }
        if (e.type == SDL_EVENT_KEY_DOWN && e.key.key == SDLK_AC_BACK && screen_ == Screen::Busy)
          OnPress(kCancel);
      }
      if (screen_ == Screen::Picking) PollPicked();
      if (screen_ == Screen::Busy && finished_) Finish();
      if (screen_ == Screen::Done) result = files_ + "/game";
      Draw();
      SDL_Delay(16);
    }
    if (worker_.joinable()) {
      task_->cancel = true;
      worker_.join();
    }
    SDL_EnableScreenSaver();
    SDL_DestroyRenderer(ui_.ren);
    SDL_DestroyWindow(ui_.win);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return result;
  }

 private:
  // A tap on a button. SDL may report one tap as a finger and as the mouse both (and this window
  // is up before the runtime turns the hint for that off): a press within 400 ms and 40 pixels of
  // the last one is the same tap, not a second.
  void Press(int id, float x, float y) {
    if (!id) return;
    const Uint64 now = SDL_GetTicks();
    if (now - press_ms_ < 400 && std::fabs(x - press_x_) < 40 && std::fabs(y - press_y_) < 40) return;
    press_ms_ = now, press_x_ = x, press_y_ = y;
    OnPress(id);
  }

  void OnPress(int id) {
    if (!id) return;
    if (id == kQuit) {  // an unfinished job stops (Run: cancelled, joined); a download continues next time
      fprintf(stderr, "installer: closed (%s)\n",
              screen_ == Screen::Menu ? "at the menu" : screen_ == Screen::Picking ? "waiting for picked files"
              : screen_ == Screen::Busy ? "while busy" : screen_ == Screen::Error ? "at an error" : "elsewhere");
      quit_ = true;
      return;
    }
    if (screen_ == Screen::Menu && id == kZip) StartZip();
    else if (screen_ == Screen::Busy && id == kCancel) task_->cancel = true;
    else if (screen_ == Screen::Error && id == kBack) screen_ = Screen::Menu;
  }

  // A .zip holding the mod's folder (the one with h4mod.exe in it): picked with the system's file
  // picker, unpacked into <files>/game (PollPicked, StartZipImport).
  void StartZip() {
    picking_zip_ = true;
    if (BeginPickFiles()) screen_ = Screen::Picking;
    else ShowError("The file picker could not be opened.");
  }

  // Unpacks `archive` into <files>/game. The archive may hold the mod's folder (the one with
  // h4mod.exe in it): that folder's files are put at the top, so the game is found in <files>/game
  // either way.
  void StartZipImport(const PickedFile& file) {
    const std::string dest = files_ + "/game";
    const std::string archive = file.path;
    const int fd = file.fd;
    fprintf(stderr, "installer: unpacking %s (fd %d) into %s\n", archive.c_str(), fd, dest.c_str());
    RemoveTree(dest);
    Start([this, archive, fd, dest](Task* t, std::string* error) -> bool {
      t->SetPhase("Opening the archive");
      const auto progress = [t](uint64_t done, uint64_t total) {
        t->done = done;
        t->total = total;
        return !t->cancel;
      };
      // Shared storage: the descriptor the picker gave, not its path (see PickedFile::fd).
      const bool unpacked =
          fd >= 0 ? UnzipFd(fd, dest, progress, error) : UnzipFile(archive, dest, progress, error);
      if (!unpacked) {
        RemoveTree(dest);  // no half unpacked game left behind (it would be offered as the game)
        return false;
      }
      auto has_game = [](const std::string& dir) {
        std::error_code ec;
        return std::filesystem::exists(std::filesystem::path(dir) / "h4mod.exe", ec);
      };
      if (has_game(dest)) return true;
      // One level down only (the mod's folder, or one folder around it): exactly one with the exe.
      t->SetPhase("Laying out the game's files");
      std::error_code ec;
      std::filesystem::path found;
      for (std::filesystem::directory_iterator it(dest, ec), end; !ec && it != end; it.increment(ec))
        if (it->is_directory() && has_game(it->path().string())) {
          if (!found.empty()) {
            found.clear();
            break;  // two candidates: no guessing
          }
          found = it->path();
        }
      if (found.empty()) {
        *error = "The archive holds no game: no h4mod.exe in it.";
        RemoveTree(dest);
        return false;
      }
      for (std::filesystem::directory_iterator it(found, ec), end; !ec && it != end; it.increment(ec)) {
        const std::filesystem::path to = std::filesystem::path(dest) / it->path().filename();
        std::filesystem::rename(it->path(), to, ec);
        if (ec) {
          *error = "Could not lay out \"" + it->path().filename().string() + "\".";
          RemoveTree(dest);
          return false;
        }
      }
      std::filesystem::remove(found, ec);
      if (!has_game(dest)) {
        *error = "The archive holds no game: no h4mod.exe in it.";
        RemoveTree(dest);
        return false;
      }
      return true;
    }, dest);
  }

  void PollPicked() {
    std::vector<PickedFile> files;
    if (!PickedFiles(&files)) return;
    if (files.empty()) {  // cancelled
      picking_zip_ = false;
      screen_ = Screen::Menu;
      return;
    }
    if (picking_zip_) {
      picking_zip_ = false;
      picked_ = true;
      StartZipImport(files[0]);
    }
  }

  void Start(std::function<bool(Task*, std::string*)> job, const std::string& out) {
    task_ = std::make_unique<Task>();
    finished_ = false;
    out_ = out;
    screen_ = Screen::Busy;
    worker_ = std::thread([this, job] {
      ok_ = job(task_.get(), &error_);
      finished_ = true;
    });
  }

  void Finish() {
    worker_.join();
    if (picked_) EndPickedFiles(), picked_ = false;
    if (ok_) {
      fprintf(stderr, "installer: game installed into %s/game\n", files_.c_str());
      screen_ = Screen::Done;
#if defined(__EMSCRIPTEN__)
      // The browser: the page takes over from here (index.html: it loads again, at the next
      // step), rather than this process going on from its installer into the game.
      MAIN_THREAD_ASYNC_EM_ASM({ if (Module.h4Status) Module.h4Status('installed'); });
#endif
      return;
    }
    if (task_->cancel) {
      screen_ = Screen::Menu;
      return;
    }
    ShowError(ok_ ? "Could not move the game into place." : error_);
  }

  void ShowError(const std::string& e) {
    fprintf(stderr, "installer: %s\n", e.c_str());
    error_ = ui_.T(e.c_str());  // our sentence, in the interface's language (ui_text.h)
    screen_ = Screen::Error;
  }

  void Draw() {
    ui_.Measure();
    ui_.buttons.clear();
    ui_.Color(12, 10, 16);
    SDL_RenderClear(ui_.ren);
    ui_.DrawBg();  // the bestiary collage, dimmed
    const float ch = ui_.Ch();
    // Centred vertically (the content's height from the frame before; it turns with the device);
    // taller than the screen (a phone on its side): from the top, scrolled.
    if (screen_ != scrolled_screen_) scroll_ = 0, scrolled_screen_ = screen_;  // a new screen: its top
    const float room = content_h_ + 2 * ch - ui_.safe.h;  // what does not fit
    scroll_ = room > 0 ? std::clamp(scroll_, 0.0f, room) : 0.0f;
    const float top = room > 0 ? ui_.safe.y + ch - scroll_ : ui_.safe.y + std::max(ch, (ui_.safe.h - content_h_) / 2);
    float y = top;
    ui_.Color(247, 210, 124);
    ui_.Centered(y, ui_.T("HEROES OF MIGHT AND MAGIC IV"), 1.5f, true);
    y += ch * 2.35f;
    {  // a gold rule under the title
      const float rw = ch * 10, rh = std::max(1.5f, ch * 0.075f);
      SDL_FRect rule{ui_.safe.x + (ui_.safe.w - rw) / 2, y, rw, rh};
      ui_.Color(214, 172, 86);
      SDL_RenderFillRect(ui_.ren, &rule);
      SDL_FRect gem{rule.x + rw / 2 - ch * 0.42f, y - (ch * 0.22f) / 2 + rh / 2, ch * 0.84f, ch * 0.22f};
      ui_.Color(250, 222, 150);
      SDL_RenderFillRect(ui_.ren, &gem);
    }
    y += ch * 0.9f;
    ui_.Color(236, 228, 214);
    if (screen_ == Screen::Menu) {
      y = ui_.Paragraph(y, ui_.T(
          "The game files are needed once ({1}). This app runs the mod version: import its data "
          "archive (.zip: the mod's folder with h4mod.exe in it).",
          {Megabytes(ManifestBytes())}), 0.95f);
      y += ch * 0.9f;
#if !defined(H4_SWITCH_APP)
      y = ui_.AddButton(kZip, y, "Import a data archive (.zip)", 38, 1) + ch * 1.6f;
#else
      y += ch * 0.2f;
#endif
      ui_.Color(182, 172, 154);
      y = ui_.Paragraph(y,
#if defined(__ANDROID__)
          ui_.T("Put the data archive (.zip: the mod's folder with h4mod.exe in it) anywhere the "
                "file picker can see it (e.g. Download), then pick it. Or adb push a ready \"game\" "
                "folder to {1}.",
                {files_})
#elif defined(H4_SWITCH_APP)
          "Copy the mod's folder (with h4mod.exe in it) to the SD card as\n" + SdPath(files_) +
          "/game\nand start the game again."
#elif defined(H4_WEB_APP)
          "Pick the mod's data archive (.zip: the mod's folder with h4mod.exe in it). The game "
          "files are kept in this browser's storage; nothing is uploaded."
#elif defined(H4_DESKTOP_APP)
          ui_.T("Pick the mod's data archive (.zip: the mod's folder with h4mod.exe in it). Or put "
                "a ready \"game\" folder in {1}.",
                {files_})
#else
          ui_.T("Import the mod's data archive (.zip: the mod's folder with h4mod.exe in it). Or "
                "copy a ready \"game\" folder to the app (On My iPhone > Heroes IV).")
#endif
      , 0.85f);
    } else if (screen_ == Screen::Picking) {
      ui_.Color(232, 220, 190);
      y = ui_.Paragraph(y, ui_.T("Pick the mod's data archive (.zip):"));
      y += ch * 0.5f;
      ui_.Color(200, 190, 170);
      y = ui_.Paragraph(y, ui_.T("The archive holds the mod's folder (with h4mod.exe in it)."));
      y += ch;
      y = Indeterminate(y);
    } else if (screen_ == Screen::Busy) {
      const uint64_t total = task_->total, done = task_->done;
      ui_.Color(232, 220, 190);
      y = ui_.Paragraph(y, ui_.T(task_->Phase().c_str()));
      y += ch;
      const float bw = ui_.safe.w * 0.8f, bx = ui_.safe.x + (ui_.safe.w - bw) / 2;
      SDL_FRect bar{bx, y, bw, ch * 2};
      ui_.Color(60, 48, 30);
      SDL_RenderFillRect(ui_.ren, &bar);
      if (total) {
        SDL_FRect fill{bx, y, bw * float(std::min(done, total)) / float(total), ch * 2};
        ui_.Color(214, 172, 86);
        SDL_RenderFillRect(ui_.ren, &fill);
        y += ch * 3.5f;
      } else {
        y = Indeterminate(y);  // no size yet: a block sliding to and fro
      }
      ui_.Color(200, 190, 170);
      if (total) y = ui_.Paragraph(y, ui_.T("{1} of {2}", {Megabytes(done), Megabytes(total)}));
      y += ch;
      ui_.Color(150, 140, 120);
      y = ui_.Paragraph(y, ui_.T("Keep the app open until it finishes."));
      ui_.AddButton(kCancel, y + ch, task_->cancel ? "Stopping..." : "Cancel", 24);
    } else if (screen_ == Screen::Error) {
      ui_.Color(240, 150, 120);
      y = ui_.Paragraph(y, ui_.T(error_.c_str()));
      ui_.AddButton(kBack, y + ch * 2, "Back", 24);
    }
    for (const auto& b : ui_.buttons) y = std::max(y, b.r.y + b.r.h);
    content_h_ = y - top;
#if defined(H4_DESKTOP_APP)
    {  // ✕ at the top right: the fullscreen window has no title bar to close it with
      const float s = ch * 3.2f, m = ch;
      ui_.buttons.push_back({{ui_.safe.x + ui_.safe.w - s - m, ui_.safe.y + m, s, s}, "X", kQuit});
    }
#endif
    ui_.DrawButtons();
    if (room > 0) {  // where the view is: a thin bar at the right edge
      const float track = ui_.h, bar = std::max(ch * 3, track * ui_.safe.h / (content_h_ + 2 * ch));
      SDL_FRect r{ui_.w - ch * 0.6f, (track - bar) * scroll_ / room, ch * 0.4f, bar};
      ui_.Color(120, 96, 52);
      SDL_RenderFillRect(ui_.ren, &r);
    }
    SDL_RenderPresent(ui_.ren);
  }

  // Scrolling a screen taller than the window: a drag (a finger's, the mouse's), the wheel, the
  // arrow and page keys. true: the event was that (a drag's release is no button press).
  bool Scroll(SDL_Event& e) {
    const float ch = ui_.Ch(), page = std::max(ch * 4, ui_.safe.h - ch * 4);
    switch (e.type) {
      case SDL_EVENT_MOUSE_WHEEL:
        scroll_ -= e.wheel.y * ch * 4;
        return true;
      case SDL_EVENT_KEY_DOWN:
        if (e.key.key == SDLK_DOWN) scroll_ += ch * 4;
        else if (e.key.key == SDLK_UP) scroll_ -= ch * 4;
        else if (e.key.key == SDLK_PAGEDOWN || e.key.key == SDLK_SPACE) scroll_ += page;
        else if (e.key.key == SDLK_PAGEUP) scroll_ -= page;
        else return false;
        return true;
      case SDL_EVENT_MOUSE_BUTTON_DOWN:
        SDL_ConvertEventToRenderCoordinates(ui_.ren, &e);
        dragging_ = true;
        drag_y_ = e.button.y;
        dragged_ = 0;
        return true;
      case SDL_EVENT_MOUSE_MOTION:
        if (!dragging_) return false;
        SDL_ConvertEventToRenderCoordinates(ui_.ren, &e);
        scroll_ -= e.motion.y - drag_y_;
        dragged_ += std::fabs(e.motion.y - drag_y_);
        drag_y_ = e.motion.y;
        return true;
      case SDL_EVENT_MOUSE_BUTTON_UP:
        dragging_ = false;
        return dragged_ > ch * 1.5f;  // moved: a scroll; else the press goes on to the buttons
      case SDL_EVENT_FINGER_DOWN:
      case SDL_EVENT_FINGER_MOTION:
      case SDL_EVENT_FINGER_UP: {
        // A finger, when SDL does not make it the mouse. The runtime that owns
        // SDL_HINT_TOUCH_MOUSE_EVENTS turns it off once the game's window is up (it makes the mouse
        // itself from the fingers then), and this window belongs to the same process before that:
        // whether or not the hint is still on, a tap on it has to press. Should SDL also make a
        // mouse event of the tap, the loop drops that one (finger_up_ms_).
        const float fx = e.tfinger.x * ui_.w, fy = e.tfinger.y * ui_.h;
        if (e.type == SDL_EVENT_FINGER_DOWN) {
          dragging_ = true;
          drag_y_ = fy;
          dragged_ = 0;
        } else if (e.type == SDL_EVENT_FINGER_MOTION && dragging_) {
          scroll_ -= fy - drag_y_;
          dragged_ += std::fabs(fy - drag_y_);
          drag_y_ = fy;
        } else if (e.type == SDL_EVENT_FINGER_UP) {
          dragging_ = false;
          if (dragged_ <= ch * 1.5f) Press(ui_.Hit(fx, fy), fx, fy);
        }
        return true;
      }
      default:
        return false;
    }
  }

  // A bar with a block moving to and fro (working, size unknown) at y; returns the y below it.
  float Indeterminate(float y) {
    const float ch = ui_.Ch();
    const float bw = ui_.safe.w * 0.8f, bx = ui_.safe.x + (ui_.safe.w - bw) / 2;
    SDL_FRect bar{bx, y, bw, ch * 2};
    ui_.Color(60, 48, 30);
    SDL_RenderFillRect(ui_.ren, &bar);
    const float k = 0.5f - 0.5f * std::cos(float(SDL_GetTicks() % 2000) / 2000.0f * 6.2831853f);
    SDL_FRect blk{bx + (bw - bw / 4) * k, y, bw / 4, ch * 2};
    ui_.Color(214, 172, 86);
    SDL_RenderFillRect(ui_.ren, &blk);
    return y + ch * 3.5f;
  }

  float content_h_ = 0;
  float scroll_ = 0;  // how far down the screen is scrolled (pixels)
  Screen scrolled_screen_ = Screen::Menu;
  bool dragging_ = false;
  float drag_y_ = 0, dragged_ = 0;
  Uint64 press_ms_ = 0;  // the last tap that pressed (not one as the mouse after a finger's)
  float press_x_ = 0, press_y_ = 0;

  std::string files_, autostart_;
  Ui ui_;
  Screen screen_ = Screen::Menu;
  std::unique_ptr<Task> task_;
  std::thread worker_;
  std::atomic<bool> finished_{false};
  bool ok_ = false, picked_ = false, picking_zip_ = false;
  bool quit_ = false;  // closed (the window, or ✕ on the Mac and Linux)
  std::string error_, out_;
};

}  // namespace

std::string RunInstaller(const std::string& files_dir, const std::string& autostart) {
  // A half unpacked game/ (an import that failed) is not the game: the installer is offered again,
  // and importing removes that folder first (StartZipImport's RemoveTree).
  const std::filesystem::path game = std::filesystem::path(files_dir) / "game";
  std::error_code ec;
  const bool has_exe = std::filesystem::exists(game / "h4mod.exe", ec);
  if (IsDirectory(files_dir + "/game") && has_exe) return files_dir + "/game";
  Installer in(files_dir, autostart);
  return in.Run();
}

namespace {

// The body of DownloadWithProgress (on a worker thread): ranges of 4 MB appended to <dest>.part.
bool Fetch(const std::string& url, uint64_t size, const std::string& sha256, const std::string& dest,
           Task* t, std::string* error) {
  constexpr uint64_t kPiece = 4 * kMB;
  const std::string part = dest + ".part";
  FILE* f = fopen(part.c_str(), "ab");
  if (!f) {
    *error = "cannot write " + part;
    return false;
  }
  fseek(f, 0, SEEK_END);
  uint64_t have = uint64_t(std::max(0L, ftell(f)));
  if (have > size) {  // not this file: start again
    fclose(f);
    f = fopen(part.c_str(), "wb");
    have = 0;
    if (!f) {
      *error = "cannot write " + part;
      return false;
    }
  }
  t->total = size;
  t->done = have;
  t->SetPhase("Downloading");
  while (have < size && !t->cancel) {
    const uint64_t to = std::min(size, have + kPiece) - 1;
    std::string body, err;
    bool ok = false;
    for (int attempt = 0; attempt < 5 && !ok && !t->cancel; attempt++) {
      if (attempt) SDL_Delay(Uint32(attempt) * 2000);
      int status = 0;
      body.clear();
      if (!HttpGet(url, "", &status, &body, &err, std::to_string(have) + "-" + std::to_string(to)))
        continue;
      if (status == 200 && have == 0 && body.size() == size) {
        ok = true;  // the server sent it all (no ranges)
      } else if (status == 206 && body.size() == to - have + 1) {
        ok = true;
      } else {
        err = status == 404 ? "the file is not on the server (404)"
                            : "the server answered " + std::to_string(status);
        if (status == 404) break;
      }
    }
    if (!ok) {
      fclose(f);
      *error = t->cancel ? "cancelled" : err;
      return false;
    }
    if (fwrite(body.data(), 1, body.size(), f) != body.size() || fflush(f) != 0) {
      fclose(f);
      *error = "cannot write the file (is the storage full?)";
      return false;
    }
    have += body.size();
    t->done = have;
  }
  fclose(f);
  if (t->cancel) {
    *error = "cancelled";
    return false;
  }
  t->SetPhase("Checking the download");
  Sha256 h;
  if (FILE* r = fopen(part.c_str(), "rb")) {
    std::vector<char> buf(1 << 20);
    for (size_t n; (n = fread(buf.data(), 1, buf.size(), r)) > 0;) h.Update(buf.data(), n);
    fclose(r);
  }
  if (h.HexDigest() != sha256) {
    remove(part.c_str());
    *error = "the downloaded file was damaged; try again";
    return false;
  }
  if (rename(part.c_str(), dest.c_str()) != 0) {
    *error = "cannot move the file into place";
    return false;
  }
  return true;
}

}  // namespace

std::string DownloadWithProgress(const std::string& title, const std::string& url, uint64_t size,
                                 const std::string& sha256, const std::string& dest) {
  const std::string why = RunWithProgress(title, [&](Task* task, std::string* error) {
    return Fetch(url, size, sha256, dest, task, error);
  });
  fprintf(stderr, "download %s: %s\n", url.c_str(), why.empty() ? "done" : why.c_str());
  return why;
}

std::string RunWithProgress(const std::string& title, const std::function<bool(Task*, std::string*)>& work) {
  PlatformInit();
  if (!SDL_InitSubSystem(SDL_INIT_VIDEO)) return "no video";
  Ui ui;
  ui.win = CreateUiWindow();
  ui.ren = ui.win ? SDL_CreateRenderer(ui.win, nullptr) : nullptr;
  if (!ui.ren) {
    if (ui.win) SDL_DestroyWindow(ui.win);
    SDL_QuitSubSystem(SDL_INIT_VIDEO);
    return "no window";
  }
  SDL_SetRenderVSync(ui.ren, 1);
  SDL_DisableScreenSaver();
  Task task;
  std::atomic<bool> finished{false};
  bool ok = false;
  std::string error;
  std::thread worker([&] {
    ok = work(&task, &error);
    finished = true;
  });
  float content_h = 0;
  while (!finished) {
    SDL_Event e;
    while (SDL_PollEvent(&e)) {
      if (e.type == SDL_EVENT_QUIT) task.cancel = true;
      if (e.type == SDL_EVENT_KEY_DOWN && e.key.key == SDLK_AC_BACK) task.cancel = true;
      if (e.type == SDL_EVENT_MOUSE_BUTTON_UP) {
        SDL_ConvertEventToRenderCoordinates(ui.ren, &e);
        if (ui.Hit(e.button.x, e.button.y) == kCancel) task.cancel = true;
      }
    }
    ui.Measure();
    ui.buttons.clear();
    ui.Color(18, 14, 10);
    SDL_RenderClear(ui.ren);
    const float ch = ui.Ch();
    const float top = ui.safe.y + std::max(ch, (ui.safe.h - content_h) / 2);
    float y = top;
    ui.Color(232, 190, 96);
    ui.Centered(y, ui.T("HEROES OF MIGHT AND MAGIC IV"), 1.5f);
    y += ch * 3.5f;
    ui.Color(232, 220, 190);
    y = ui.Paragraph(y, ui.T(title.c_str()));
    y += ch * 0.5f;
    ui.Color(200, 190, 170);
    y = ui.Paragraph(y, ui.T(task.Phase().c_str()));
    y += ch;
    const float bw = ui.safe.w * 0.8f, bx = ui.safe.x + (ui.safe.w - bw) / 2;
    SDL_FRect bar{bx, y, bw, ch * 2};
    ui.Color(60, 48, 30);
    SDL_RenderFillRect(ui.ren, &bar);
    const uint64_t total = task.total, done = task.done;
    if (total) {
      SDL_FRect fill{bx, y, bw * float(std::min(done, total)) / float(total), ch * 2};
      ui.Color(214, 172, 86);
      SDL_RenderFillRect(ui.ren, &fill);
    }
    y += ch * 3.5f;
    ui.Color(200, 190, 170);
    if (total) y = ui.Paragraph(y, ui.T("{1} of {2}", {Megabytes(done), Megabytes(total)}));
    ui.AddButton(kCancel, y + ch, task.cancel ? "Stopping..." : "Cancel", 24);
    for (const auto& b : ui.buttons) y = std::max(y, b.r.y + b.r.h);
    content_h = y - top;
    ui.DrawButtons();
    SDL_RenderPresent(ui.ren);
    SDL_Delay(16);
  }
  worker.join();
  SDL_EnableScreenSaver();
  SDL_DestroyRenderer(ui.ren);
  SDL_DestroyWindow(ui.win);
  SDL_QuitSubSystem(SDL_INIT_VIDEO);
  return ok ? "" : error.empty() ? "failed" : error;
}

}  // namespace h4::install
