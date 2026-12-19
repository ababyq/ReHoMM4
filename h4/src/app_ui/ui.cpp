// app_ui/ui.h: the app's panels in the game's dialogs' look.
#include "ui.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include <SDL3/SDL.h>
#include <zlib.h>
#if defined(__ANDROID__)
#include <jni.h>
#endif

#include "../random_map/art.h"
#include "../random_map_ui.h"
#include "../ui_text.h"
#include "runtime/gfx/device.h"
#include "menu_art.inc"  // kMenuArt: the main menu banners' art (cmake/menu_art.cmake)

namespace h4::app_ui {
namespace art = random_map::art;

namespace {

const GameDialogArt* Art() { return DialogArt(); }

#if defined(__ANDROID__)
// The screen's density in dots per inch (160 is Android's "mdpi").
float ScreenDpi() {
  JNIEnv* env = static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
  jobject activity = static_cast<jobject>(SDL_GetAndroidActivity());
  if (!env || !activity) return 0;
  jclass act_cls = env->GetObjectClass(activity);
  jmethodID get_res = act_cls ? env->GetMethodID(act_cls, "getResources", "()Landroid/content/res/Resources;") : nullptr;
  jobject res = get_res ? env->CallObjectMethod(activity, get_res) : nullptr;
  jclass res_cls = res ? env->GetObjectClass(res) : nullptr;
  jmethodID get_dm = res_cls ? env->GetMethodID(res_cls, "getDisplayMetrics", "()Landroid/util/DisplayMetrics;") : nullptr;
  jobject dm = get_dm ? env->CallObjectMethod(res, get_dm) : nullptr;
  jclass dm_cls = dm ? env->GetObjectClass(dm) : nullptr;
  jfieldID dpi = dm_cls ? env->GetFieldID(dm_cls, "densityDpi", "I") : nullptr;
  const float dpi_value = dpi ? float(env->GetIntField(dm, dpi)) : 0;
  if (dm_cls) env->DeleteLocalRef(dm_cls);
  if (dm) env->DeleteLocalRef(dm);
  if (res_cls) env->DeleteLocalRef(res_cls);
  if (res) env->DeleteLocalRef(res);
  if (act_cls) env->DeleteLocalRef(act_cls);
  return dpi_value;
}
#endif

// The window the game is shown in (the first one that is not hidden).
SDL_Window* GameWindow() {
  int n = 0;
  SDL_Window** ws = SDL_GetWindows(&n);
  SDL_Window* w = nullptr;
  for (int i = 0; i < n; ++i)
    if (!(SDL_GetWindowFlags(ws[i]) & SDL_WINDOW_HIDDEN)) {
      w = ws[i];
      break;
    }
  if (!w && n > 0) w = ws[0];
  SDL_free(ws);
  return w ? w : SDL_GetKeyboardFocus();
}

// The panels' percent: a line of their text as tall in millimetres as on a tablet. False before
// the game has a frame (the size of the window and of the frame are what it is worked out from).
bool PercentOfScreen(int* percent) {
#if defined(__ANDROID__)
  SDL_Window* w = GameWindow();
  if (!w) return false;
  int pw = 0, ph = 0;
  SDL_GetWindowSizeInPixels(w, &pw, &ph);
  const recomp::gfx::Presentation p = recomp::gfx::LastPresentation();
  const float dpi = ScreenDpi();
  if (pw <= 0 || ph <= 0 || p.src_w <= 0 || dpi <= 0) return false;
  // A design pixel on the screen: the frame's to the window's, then the screen's density.
  const float px_per_frame = float(pw) / float(p.src_w);
  const float mm = 16.0f * px_per_frame * 25.4f / dpi;  // a line of the panels' 16 pixel text
  *percent = int(std::lround(2.4f / mm * 100));          // about 2.4 mm tall: 100 on a tablet
  *percent = std::clamp(*percent, 100, 200);
  std::fprintf(stderr, "h4: panels at %d%% (%dx%d window, %dx%d frame, %.0f dpi)\n", *percent, pw, ph, p.src_w,
               p.src_h, dpi);
  return true;
#else
  (void)percent;
  return false;  // the desktop's windows are large enough
#endif
}

// A line `t` pixels thick from (x0, y0) to (x1, y1), smooth edges.
void Line(std::vector<uint32_t>& px, int w, int h, float x0, float y0, float x1, float y1, float t, uint32_t c) {
  const int bx0 = int(std::floor(std::min(x0, x1) - t)), bx1 = int(std::ceil(std::max(x0, x1) + t));
  const int by0 = int(std::floor(std::min(y0, y1) - t)), by1 = int(std::ceil(std::max(y0, y1) + t));
  const float dx = x1 - x0, dy = y1 - y0, len2 = std::max(dx * dx + dy * dy, 1e-6f);
  for (int y = std::max(0, by0); y <= std::min(h - 1, by1); ++y)
    for (int x = std::max(0, bx0); x <= std::min(w - 1, bx1); ++x) {
      const float px0 = float(x) + 0.5f, py0 = float(y) + 0.5f;
      const float k = std::clamp(((px0 - x0) * dx + (py0 - y0) * dy) / len2, 0.0f, 1.0f);
      const float ex = x0 + k * dx - px0, ey = y0 + k * dy - py0;
      const float cover = std::clamp(t / 2 - std::sqrt(ex * ex + ey * ey) + 0.5f, 0.0f, 1.0f);
      if (cover <= 0) continue;
      const uint32_t a = uint32_t(cover * 255 + 0.5f);
      uint32_t& d = px[size_t(y) * size_t(w) + size_t(x)];
      uint32_t out = 0xFF000000u;
      for (int sh = 0; sh < 24; sh += 8) out |= ((((c >> sh) & 255) * a + ((d >> sh) & 255) * (255 - a)) / 255) << sh;
      d = out;
    }
}

}  // namespace

int UiPercent() {
  static int percent = 100;
  static bool known = false;
  if (!known) known = PercentOfScreen(&percent);
  return percent;
}

Ui::Ui(int w, int h, std::vector<uint32_t>* px, const std::string& lang, std::string* open)
    : percent_(UiPercent()), w_(S(w)), h_(h), px_(px), lang_(lang), open_(open) {}

const char* Ui::T(const char* english) const { return TrIn(lang_, english); }

const Writer& Ui::W(int size) const {
  const int px = S(size);
  for (auto& [s, w] : writers_)
    if (s == px) return *w;
  writers_.emplace_back(px, std::make_unique<Writer>(px, lang_, size >= 20));
  return *writers_.back().second;
}

int Ui::LineHeight(int size) const { return W(size).Height(); }
int Ui::TextWidth(const std::string& t, int size) const { return W(size).Width(t); }
void Ui::Text(int x, int y0, const std::string& t, uint32_t ink, int size) const {
  if (px_) W(size).Draw(*px_, w_, h_, x, y0, t, ink);
}

void Ui::Fill(int x0, int y0, int x1, int y1, uint32_t c) const {
  if (!px_) return;
  for (int yy = std::max(0, y0); yy < std::min(h_, y1); ++yy)
    for (int xx = std::max(0, x0); xx < std::min(w_, x1); ++xx) (*px_)[size_t(yy) * size_t(w_) + size_t(xx)] = c;
}

void Ui::Frame(int x0, int y0, int x1, int y1, uint32_t c) const {
  Fill(x0, y0, x1, y0 + 1, c);
  Fill(x0, y1 - 1, x1, y1, c);
  Fill(x0, y0, x0 + 1, y1, c);
  Fill(x1 - 1, y0, x1, y1, c);
}

void Ui::Plate(int x0, int y0, int x1, int y1, bool lit) const {
  Fill(x0, y0, x1, y1, lit ? art::kLit : art::kPlate);
  Frame(x0, y0, x1, y1, lit ? art::kGold : art::kEdge);
}

void Ui::Arrow(int cx, int cy, uint32_t c) const {
  for (int k = 0; k < 5; ++k) Fill(cx - 5 + k, cy - 2 + k, cx + 6 - k, cy - 1 + k, c);
}

// ---- parts

void Ui::Title(const std::string& t) {
  Text((w_ - TextWidth(t, 24)) / 2, y, t, art::kGold, 24);
  y += LineHeight(24) + S(8);
  bottom_ = std::max(bottom_, y);
}

void Ui::Paragraph(const std::string& t, bool centred, uint32_t ink) {
  const int lh = LineHeight();
  for (const std::string& line : W(16).Wrap(t, right() - left())) {
    Text(centred ? (w_ - TextWidth(line)) / 2 : left(), y, line, ink ? ink : art::kInk);
    y += lh + S(2);
  }
  y += S(4);
  bottom_ = std::max(bottom_, y);
}

void Ui::Box(int x0, int y0, int x1, int y1, const std::string& t, bool arrow, std::function<void(bool)> click) {
  const bool lit = false;
  Plate(x0, y0, x1, y1, lit);
  const int a = arrow ? S(22) : 0;
  if (arrow) Frame(x1 - a, y0, x1, y1, art::kEdge), Arrow(x1 - a / 2, (y0 + y1) / 2, art::kInk);
  std::string v = t;
  while (v.size() > 1 && TextWidth(v) > x1 - x0 - a - S(14)) {  // (cut at a whole UTF-8 character)
    v.pop_back();
    while (!v.empty() && (uint8_t(v.back()) & 0xC0) == 0x80) v.pop_back();
  }
  Text(x0 + S(8), y0 + (y1 - y0 - LineHeight()) / 2, v, art::kInk);
  hits_.push_back({x0, y0, x1, y1, [click](int, bool right) { click(right); }});
}

void Ui::Dropdown(const std::string& id, const std::string& label, const std::vector<std::string>& names, int selected,
                  std::function<void(int)> pick) {
  const int lh = LineHeight(), rh = lh + S(10);
  int bw = S(160);
  for (const std::string& n : names) bw = std::max(bw, TextWidth(n) + S(44));
  bw = std::min(bw, (right() - left()) * 3 / 5);
  const int x1 = right(), x0 = x1 - bw, y0 = y, y1 = y + rh;
  const bool open = open_ && *open_ == id;
  Text(left(), y0 + (rh - lh) / 2, label, art::kInk);
  Plate(x0, y0, x1, y1, open);
  const int a = S(22);
  Frame(x1 - a, y0, x1, y1, open ? art::kGold : art::kEdge);
  Arrow(x1 - a / 2, (y0 + y1) / 2, open ? art::kGold : art::kInk);
  if (selected >= 0 && size_t(selected) < names.size()) {
    std::string v = names[size_t(selected)];
    while (v.size() > 1 && TextWidth(v) > bw - a - S(14)) {
      v.pop_back();
      while (!v.empty() && (uint8_t(v.back()) & 0xC0) == 0x80) v.pop_back();
    }
    Text(x0 + S(8), y0 + (rh - lh) / 2, v, open ? art::kGold : art::kInk);
  }
  std::string* open_id = open_;
  hits_.push_back({x0, y0, x1, y1, [open_id, id](int, bool) {
                     if (open_id) *open_id = *open_id == id ? "" : id;
                   }});
  if (open) {  // its list under it, over what follows
    const int ih = lh + S(6), ly0 = y1, ly1 = y1 + int(names.size()) * ih + S(6);
    bottom_ = std::max(bottom_, ly1);
    for (size_t i = 0; i < names.size(); ++i) {
      const int iy = ly0 + S(3) + int(i) * ih;
      hits_.push_back({x0, iy, x1, iy + ih, [open_id, pick, i](int, bool) {
                         if (open_id) open_id->clear();
                         pick(int(i));
                       },
                       false, true});
    }
    popups_.push_back([this, names, selected, x0, x1, ly0, ly1, ih, lh] {
      Fill(x0, ly0, x1, ly1, art::kList);
      Frame(x0, ly0, x1, ly1, art::kEdge);
      for (size_t i = 0; i < names.size(); ++i) {
        const int iy = ly0 + S(3) + int(i) * ih;
        const bool chosen = int(i) == selected;
        if (chosen)
          Fill(x0 + S(3), iy, x1 - S(3), iy + ih - 1, art::kLit), Frame(x0 + S(3), iy, x1 - S(3), iy + ih - 1, art::kGold);
        Text(x0 + S(10), iy + (ih - lh) / 2, names[i], chosen ? art::kGold : art::kInk);
      }
    });
  }
  y = y1 + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::Value(const std::string& label, const std::string& value) {
  const int lh = LineHeight(), rh = lh + S(10);
  Text(left(), y + (rh - lh) / 2, label, art::kInk);
  Text(right() - TextWidth(value), y + (rh - lh) / 2, value, art::kInk);
  y += rh + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::Check(const std::string& label, bool on, std::function<void()> toggle, std::function<void()> help) {
  const int lh = LineHeight(), qs = lh + S(6), lines_w = right() - left() - S(26) - (help ? qs + S(8) : 0);
  const std::vector<std::string> lines = W(16).Wrap(label, lines_w);
  const int rh = std::max(lh + S(6), int(lines.size()) * (lh + S(2)) + S(4));
  const int bs = S(15), bx = left(), by = y + (lh + S(6) - bs) / 2;
  Fill(bx, by, bx + bs, by + bs, art::kField);
  Frame(bx, by, bx + bs, by + bs, art::kEdge);
  if (on && px_) {
    Line(*px_, w_, h_, float(bx) + Sf(3.5f), float(by) + Sf(7.5f), float(bx) + Sf(6.5f), float(by) + Sf(11.0f),
         Sf(2.2f), art::kInk);
    Line(*px_, w_, h_, float(bx) + Sf(6.5f), float(by) + Sf(11.0f), float(bx) + Sf(12.0f), float(by) + Sf(3.5f),
         Sf(2.2f), art::kInk);
  }
  int ly = y + S(3);
  for (const std::string& l : lines) {
    Text(bx + bs + S(10), ly, l, art::kInk);
    ly += lh + S(2);
  }
  hits_.push_back({left(), y, right(), y + rh, [toggle](int, bool right) {
                     if (!right) toggle();
                   }});
  if (help) {  // after the last line's text (taken before the row: the later hit wins)
    const int qx = bx + bs + S(10) + (lines.empty() ? 0 : TextWidth(lines.back())) + S(8);
    const int qy = ly - (lh + S(2)) - S(3);
    Plate(qx, qy, qx + qs, qy + qs, false);
    Text(qx + (qs - TextWidth("?")) / 2, qy + (qs - lh) / 2, "?", art::kInk);
    hits_.push_back({qx, qy, qx + qs, qy + qs, [help](int, bool right) {
                       if (!right) help();
                     }});
  }
  y += rh + S(4);
  bottom_ = std::max(bottom_, y);
}

void Ui::LabelButton(const std::string& label, const std::string& button, std::function<void()> click) {
  const int lh = LineHeight(), rh = lh + S(10), bw = std::max(S(90), TextWidth(button) + S(28));
  Text(left(), y + (rh - lh) / 2, label, art::kInk);
  const int x1 = right(), x0 = x1 - bw;
  Plate(x0, y, x1, y + rh, false);
  Text(x0 + (bw - TextWidth(button)) / 2, y + (rh - lh) / 2, button, art::kInk);
  hits_.push_back({x0, y, x1, y + rh, [click](int, bool right) {
                     if (!right) click();
                   }});
  y += rh + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::InfoButton(const std::string& info, const std::string& button, std::function<void()> click) {
  InfoButtons(info, {{button, std::move(click)}});
}

void Ui::InfoButtons(const std::string& info, const std::vector<std::pair<std::string, std::function<void()>>>& buttons,
                     int marked) {
  const int lh = LineHeight(), rh = lh + S(10);
  const int gap = S(8);
  std::vector<int> widths;
  int total = 0;
  for (const auto& b : buttons) {
    widths.push_back(std::max(S(90), TextWidth(b.first) + S(28)));
    total += widths.back() + (widths.size() > 1 ? gap : 0);
  }
  if (!info.empty()) Text(left(), y + (rh - lh) / 2, info, art::kDim);
  int x0 = info.empty() ? (left() + right() - total) / 2 : right() - total;
  for (size_t i = 0; i < buttons.size(); ++i) {
    const int bw = widths[i], x1 = x0 + bw;
    const bool mark = int(i) == marked;
    Plate(x0, y, x1, y + rh, mark);
    Text(x0 + (bw - TextWidth(buttons[i].first)) / 2, y + (rh - lh) / 2, buttons[i].first, mark ? art::kWarn : art::kInk);
    auto click = buttons[i].second;
    hits_.push_back({x0, y, x1, y + rh, [click](int, bool right) {
                       if (!right) click();
                     }});
    x0 = x1 + gap;
  }
  y += rh + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::Buttons(const std::vector<std::pair<std::string, std::function<void()>>>& buttons) {
  const GameDialogArt* a = Art();
  const random_map::Image* up = a ? a->button_up : nullptr;
  // The game's button art at the panels' own size; larger panels write the labels on plates their
  // height (the art would be small beside them).
  const bool game = up && up->w > 0 && up->h > 0 && percent_ == 100;
  const int bh = game ? up->h : LineHeight(20) + S(14);
  const int gap = S(10);
  std::vector<int> widths;
  for (const auto& b : buttons) widths.push_back(std::max(game ? up->w : S(110), TextWidth(b.first, 20) + S(44)));
  // In rows as wide as the panel lets them (each row centred).
  const int room = right() - left() + 2 * S(kPad);
  for (size_t first = 0; first < buttons.size();) {
    size_t end = first;
    int total = 0;
    while (end < buttons.size() && (end == first || total + gap + widths[end] <= room))
      total += widths[end] + (end > first ? gap : 0), ++end;
    int x = (left() + right() - total) / 2;
    if (first > 0) y += bh + S(6);
    for (size_t i = first; i < end; ++i) {
      const int bw = widths[i];
      if (px_) {
        if (game) random_map::DrawButtonArt(*px_, w_, x, bw, *up, std::max(1, y));
        else Plate(x, y, x + bw, y + bh, false);
      }
      const std::string& label = buttons[i].first;
      Text(x + (bw - TextWidth(label, 20)) / 2, y + (bh - LineHeight(20)) / 2, label, art::kInk, 20);
      auto fn = buttons[i].second;
      hits_.push_back({x, y, x + bw, y + bh, [fn](int, bool right) {
                         if (!right) fn();
                       }});
      x += bw + gap;
    }
    first = end;
  }
  y += bh + S(8);
  bottom_ = std::max(bottom_, y);
}

void Ui::Slider(const std::string& label, float value, float lo, float hi, std::function<void(float)> set) {
  const int lh = LineHeight(), rh = lh + S(10);
  const int lw = std::min(S(260), (right() - left()) / 2);
  const int x0 = left() + lw + S(10), x1 = right() - S(56);
  Text(left(), y + (rh - lh) / 2, label, art::kInk);
  const float f = std::clamp((value - lo) / (hi - lo), 0.0f, 1.0f);
  const int kx = x0 + int(f * float(x1 - x0)), cy = y + rh / 2;
  Fill(x0, cy - S(2), x1, cy + S(2), art::kPlateDim);
  Frame(x0, cy - S(2), x1, cy + S(2), art::kEdge);
  Fill(x0 + 1, cy - S(1), kx, cy + S(1), art::kLit);
  Plate(kx - S(6), y + S(2), kx + S(6), y + rh - S(2), false);
  const std::string pct = std::to_string(int(std::lround(value * 100))) + "%";
  Text(right() - TextWidth(pct), y + (rh - lh) / 2, pct, art::kInk);
  hits_.push_back({x0 - 10, y, x1 + 10, y + rh, [set, x0, x1, lo, hi](int x, bool right) {
                     if (!right) set(lo + std::clamp(float(x - x0) / float(x1 - x0), 0.0f, 1.0f) * (hi - lo));
                   },
                   true});
  y += rh + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::Tabs(const std::vector<std::string>& names, int selected, std::function<void(int)> pick) {
  const int lh = LineHeight(20), rh = lh + S(12), gap = S(5);
  const int avail = w_ - S(kBorder) - S(kPad) - S(kBorder) - S(kPad);
  std::vector<int> widths;
  // The padding is sized for the settings' tabs: the row fits the 720-wide panel in Chinese
  // and English (longer names still wrap to a second row).
  for (size_t i = 0; i < names.size(); ++i) widths.push_back(std::max(S(84), TextWidth(names[i], 20) + S(28)));
  // A row's worth of tabs at a time (a narrow panel or a language's longer names wraps to a
  // second row), each row centred on the panel.
  size_t first = 0;
  while (first < names.size()) {
    size_t end = first;
    int total = 0;
    while (end < names.size()) {
      const int add = widths[end] + (end > first ? gap : 0);
      if (end > first && total + add > avail) break;
      total += add;
      ++end;
    }
    int x = (w_ - total) / 2;
    for (size_t i = first; i < end; ++i) {
      const int bw = widths[i], x1 = x + bw;
      const bool on = int(i) == selected;
      Plate(x, y, x1, y + rh, on);
      Text(x + (bw - TextWidth(names[i], 20)) / 2, y + (rh - lh) / 2, names[i], on ? art::kGold : art::kInk, 20);
      auto fn = pick;
      hits_.push_back({x, y, x1, y + rh, [fn, i](int, bool right) {
                         if (!right) fn(int(i));
                       }});
      x = x1 + gap;
    }
    y += rh + gap;
    first = end;
  }
  y += S(4);
  bottom_ = std::max(bottom_, y);
}

void Ui::Choice(const std::string& label, const std::string& chosen, std::function<void()> click) {
  const int lh = LineHeight(), rh = lh + S(10), bw = std::max(S(120), TextWidth(chosen) + S(28));
  Text(left(), y + (rh - lh) / 2, label, art::kInk);
  const int x1 = right(), x0 = x1 - bw;
  Plate(x0, y, x1, y + rh, false);
  Text(x0 + (bw - TextWidth(chosen)) / 2, y + (rh - lh) / 2, chosen, art::kInk);
  hits_.push_back({x0, y, x1, y + rh, [click](int, bool right) {
                     if (!right) click();
                   }});
  y += rh + S(6);
  bottom_ = std::max(bottom_, y);
}

void Ui::BeginColumns(int left_width, int gap) {
  const int l = left(), r = right();
  col_ = 0;
  col_l_ = l;
  col_mid_ = l + S(left_width);
  col_r_ = r;
  col_gap_ = S(gap);
  col_top_ = y;
  col_left_bottom_ = y;
}

void Ui::NextColumn() {
  if (col_ != 0) return;
  col_left_bottom_ = y;
  col_ = 1;
  y = col_top_;
}

void Ui::EndColumns() {
  if (col_ < 0) return;
  if (col_ == 0) col_left_bottom_ = y;
  col_ = -1;
  y = std::max(y, col_left_bottom_);
  bottom_ = std::max(bottom_, y);
  y += S(4);
}

void Ui::Anywhere(std::function<void()> click) {
  hits_.insert(hits_.begin(), Hit{0, 0, w_, 1 << 20, [click](int, bool right) {
                                    if (!right) click();
                                  }});
}

void Ui::Close(std::function<void()> close) {
  const int s = S(22);
  const int x0 = w_ - S(kBorder) - s - S(4), y0 = S(kBorder) + S(4);
  Plate(x0, y0, x0 + s, y0 + s, false);
  if (px_) {
    Line(*px_, w_, h_, float(x0) + Sf(6.5f), float(y0) + Sf(6.5f), float(x0 + s) - Sf(6.5f), float(y0 + s) - Sf(6.5f),
         Sf(2.2f), art::kInk);
    Line(*px_, w_, h_, float(x0 + s) - Sf(6.5f), float(y0) + Sf(6.5f), float(x0) + Sf(6.5f), float(y0 + s) - Sf(6.5f),
         Sf(2.2f), art::kInk);
  }
  hits_.push_back({x0 - S(4), y0 - S(4), x0 + s + S(4), y0 + s + S(4), [close](int, bool right) {
                     if (!right) close();
                   }});
}

// ---- the panel

void Panel::Set(int width, const std::string& lang, Build build, int height) {
  w_ = width;
  fixed_h_ = height;
  lang_ = lang;
  build_ = std::move(build);
  open_.clear();
  held_ = -1;
  dirty_ = true;
}

const Picture& Panel::Draw() {
  if (!dirty_ || !build_) return pic_;
  // Measured first (its height), then drawn on the game's parchment in its frame.
  int h;
  {
    Ui m(w_, 0, nullptr, lang_, &open_);
    m.y = m.S(Ui::kBorder) + m.S(10);
    build_(m);
    h = std::max(m.y, m.bottom_) + m.S(Ui::kBorder) + m.S(4);
    base_h_ = m.y + m.S(Ui::kBorder) + m.S(4);
    if (fixed_h_ > 0) {  // one size for all the settings' tabs
      h = std::max(h, fixed_h_);
      base_h_ = h;
    }
  }
  const GameDialogArt* a = Art();
  pic_.w = UiPixels(w_);
  pic_.h = h;
  random_map::DrawParchment(pic_.argb, pic_.w, h, a ? a->parchment : nullptr);
  random_map::DrawDialogFrame(pic_.argb, pic_.w, h, a ? a->dialog : nullptr, UiPixels(Ui::kBorder));
  Ui d(w_, h, &pic_.argb, lang_, &open_);
  d.y = d.S(Ui::kBorder) + d.S(10);
  build_(d);
  for (auto& p : d.popups_) p();
  hits_ = std::move(d.hits_);
  // <ID>_UI_LOG=1: where the parts are, in the picture's pixels (a dev aid: the
  // panels are driven from outside the app too, and the parts have no names).
  if (std::getenv("H4_UI_LOG")) {
    std::fprintf(stderr, "h4: ui: picture %dx%d, %zu parts\n", pic_.w, pic_.h, hits_.size());
    for (size_t i = 0; i < hits_.size(); i++)
      std::fprintf(stderr, "h4: ui: part %zu %d,%d %d,%d\n", i, hits_[i].x0, hits_[i].y0, hits_[i].x1,
                   hits_[i].y1);
    std::fflush(stderr);
  }
  dirty_ = false;
  ++version_;
  return pic_;
}

bool Panel::Click(int x, int y, bool right) {
  const bool popup = std::any_of(hits_.begin(), hits_.end(), [](const Ui::Hit& h) { return h.popup; });
  if (x < 0 || y < 0 || x >= pic_.w || y >= pic_.h) {
    if (!popup) return false;
    open_.clear();  // beside an open list: it closes
    dirty_ = true;
    return true;
  }
  for (size_t i = hits_.size(); i-- > 0;) {
    const Ui::Hit& h = hits_[i];
    if ((popup && !h.popup) || x < h.x0 || x >= h.x1 || y < h.y0 || y >= h.y1) continue;
    if (std::getenv("H4_UI_LOG")) std::fprintf(stderr, "h4: ui: click %d,%d -> part %zu\n", x, y, i);
    dirty_ = true;
    const auto fn = h.fn;  // (it may set another panel up: the hits go)
    fn(x, right);
    return true;
  }
  if (popup) {
    open_.clear();
    dirty_ = true;
  }
  return true;
}

void Panel::Press(int x, int y) {
  held_ = -1;
  for (size_t i = 0; i < hits_.size(); ++i) {
    const Ui::Hit& h = hits_[i];
    if (h.drag && x >= h.x0 && x < h.x1 && y >= h.y0 && y < h.y1) held_ = int(i);
  }
  if (held_ >= 0) Drag(x);
}

void Panel::Drag(int x) {
  if (held_ < 0 || size_t(held_) >= hits_.size()) return;
  const auto fn = hits_[size_t(held_)].fn;
  fn(x, false);
  dirty_ = true;
}

bool Panel::Back() {
  if (open_.empty()) return false;
  open_.clear();
  dirty_ = true;
  return true;
}

Picture IconRow(const std::vector<std::string>& glyphs, int side, int gap, const std::string& tip, int under,
                const std::string& lang, int* row_x) {
  Picture p;
  side = UiPixels(side);
  gap = UiPixels(gap);
  const int n = int(glyphs.size());
  const int row_w = n > 0 ? n * side + (n - 1) * gap : 0;
  // The tooltip: its box, its right edge under icon `under`'s.
  const Writer tw(UiPixels(16), lang);
  const bool has_tip = !tip.empty() && under >= 0 && under < n;
  const int pad = UiPixels(6), box_w = has_tip ? tw.Width(tip) + 2 * pad : 0,
            box_h = has_tip ? tw.Height() + 2 * pad : 0;
  const int tip_r = has_tip ? under * (side + gap) + side : 0;
  const int ox = has_tip ? std::max(0, box_w - tip_r) : 0;  // the row's x in the picture
  if (row_x) *row_x = ox;
  p.w = ox + row_w;
  p.h = side + (has_tip ? 4 + box_h : 0);
  p.argb.assign(size_t(p.w) * size_t(p.h), 0);
  if (has_tip) {
    const int x0 = ox + tip_r - box_w, y0 = side + 4;
    for (int y = 0; y < box_h; ++y)
      for (int x = 0; x < box_w; ++x) {
        const bool edge = x == 0 || y == 0 || x == box_w - 1 || y == box_h - 1;
        p.argb[size_t(y0 + y) * size_t(p.w) + size_t(x0 + x)] = edge ? art::kEdge : 0xF0FFF3D6;
      }
    tw.Draw(p.argb, p.w, p.h, x0 + pad, y0 + pad, tip, art::kInk);
  }
  const GameDialogArt* a = Art();
  const Writer writer(UiPixels(28), "en");
  for (int i = 0; i < n; ++i) {
    std::vector<uint32_t> one;
    random_map::DrawParchment(one, side, side, a ? a->parchment : nullptr);
    for (int r = 0; r < 3; ++r) {  // the game's gold-brown edge between dark lines
      const uint32_t c = r == 1 ? art::kEdge : 0xFF3A2208;
      for (int k = r; k < side - r; ++k) {
        one[size_t(r) * size_t(side) + size_t(k)] = one[size_t(side - 1 - r) * size_t(side) + size_t(k)] = c;
        one[size_t(k) * size_t(side) + size_t(r)] = one[size_t(k) * size_t(side) + size_t(side - 1 - r)] = c;
      }
    }
    const std::string& g = glyphs[size_t(i)];
    writer.Draw(one, side, side, (side - writer.Width(g)) / 2, (side - writer.Height()) / 2, g, art::kInk);
    const int x0 = ox + i * (side + gap);
    for (int y = 0; y < side; ++y)
      for (int x = 0; x < side; ++x) p.argb[size_t(y) * size_t(p.w) + size_t(x0 + x)] = one[size_t(y) * size_t(side) + size_t(x)];
  }
  return p;
}

namespace {

// Straight-alpha source-over of `rgb` at `a` on one pixel.
void OverPx(uint32_t& d, uint32_t rgb, float a) {
  if (a <= 0.0f) return;
  if (a > 1.0f) a = 1.0f;
  const float da = float(d >> 24) / 255.0f;
  const float oa = a + da * (1.0f - a);
  if (oa <= 0.0f) {
    d = 0;
    return;
  }
  const float kd = da * (1.0f - a) / oa, ks = a / oa;
  const auto ch = [&](int sh) {
    return uint32_t(std::min(255.0f, float((rgb >> sh) & 0xFFu) * ks + float((d >> sh) & 0xFFu) * kd + 0.5f));
  };
  const uint32_t r = ch(16), g = ch(8), b = ch(0);
  d = (uint32_t(std::min(255.0f, oa * 255.0f + 0.5f)) << 24) | (r << 16) | (g << 8) | b;
}

// The main menu's banners' art: "H4MA", a byte of image count, then per image: u16 width,
// u16 height, u32 size and the pixels' zlib (RGBA, row major). Made by editor/tools/make_menu_art.py:
// the original title menu's scroll ribbon (its emblem cleaned off) and the two icons over it.
struct ArtImage {
  int w = 0, h = 0;
  std::vector<float> px;  // premultiplied RGBA, four floats a pixel
};

struct MenuArt {
  ArtImage ribbon, map, wheel;
};

const MenuArt& BannerArt() {
  static const MenuArt art = [] {
    MenuArt a;
    const unsigned char* p = kMenuArt;
    const unsigned char* e = kMenuArt + sizeof(kMenuArt);
    if (e - p < 5 || p[0] != 'H' || p[1] != '4' || p[2] != 'M' || p[3] != 'A') return a;
    p += 4;
    const int n = int(*p++);
    ArtImage* const imgs[3] = {&a.ribbon, &a.map, &a.wheel};
    for (int i = 0; i < n && i < 3; ++i) {
      if (e - p < 8) return a;
      const int w = p[0] | (p[1] << 8), h = p[2] | (p[3] << 8);
      const unsigned long sz =
          (unsigned long)p[4] | ((unsigned long)p[5] << 8) | ((unsigned long)p[6] << 16) | ((unsigned long)p[7] << 24);
      p += 8;
      if (w <= 0 || h <= 0 || w > 4096 || h > 4096 || size_t(e - p) < size_t(sz)) return a;
      std::vector<unsigned char> raw(size_t(w) * size_t(h) * 4);
      uLongf got = uLongf(raw.size());
      if (uncompress(raw.data(), &got, p, uLong(sz)) != Z_OK || got != raw.size()) return a;
      p += sz;
      imgs[i]->w = w;
      imgs[i]->h = h;
      imgs[i]->px.resize(raw.size());
      for (size_t j = 0; j < size_t(w) * size_t(h); ++j) {
        const float al = float(raw[j * 4 + 3]) / 255.0f;
        imgs[i]->px[j * 4 + 0] = float(raw[j * 4 + 0]) * al;
        imgs[i]->px[j * 4 + 1] = float(raw[j * 4 + 1]) * al;
        imgs[i]->px[j * 4 + 2] = float(raw[j * 4 + 2]) * al;
        imgs[i]->px[j * 4 + 3] = al;
      }
    }
    return a;
  }();
  return art;
}

// ArtImage scaled to a dw x dh rectangle at (dx, dy) of the picture, bilinear filtered in
// premultiplied alpha (four sub-samples a pixel, so a shrinking emblem stays smooth) and laid
// over what is there.
void DrawArt(Picture& p, const ArtImage& im, int dx, int dy, int dw, int dh) {
  if (im.w <= 0 || im.h <= 0 || dw <= 0 || dh <= 0) return;
  const float sxk = float(im.w) / float(dw), syk = float(im.h) / float(dh);
  for (int y = 0; y < dh; ++y) {
    const int Y = dy + y;
    if (Y < 0 || Y >= p.h) continue;
    for (int x = 0; x < dw; ++x) {
      const int X = dx + x;
      if (X < 0 || X >= p.w) continue;
      float c[4] = {0, 0, 0, 0};
      for (int sj = 0; sj < 2; ++sj)
        for (int si = 0; si < 2; ++si) {
          const float sx = (float(x) + (si ? 0.75f : 0.25f)) * sxk - 0.5f;
          const float sy = (float(y) + (sj ? 0.75f : 0.25f)) * syk - 0.5f;
          const int x0 = int(std::floor(sx)), y0 = int(std::floor(sy));
          const float fx = sx - float(x0), fy = sy - float(y0);
          for (int j = 0; j < 2; ++j) {
            const int yi = std::clamp(y0 + j, 0, im.h - 1);
            for (int i = 0; i < 2; ++i) {
              const int xi = std::clamp(x0 + i, 0, im.w - 1);
              const float wt = (i ? fx : 1.0f - fx) * (j ? fy : 1.0f - fy) * 0.25f;
              const float* s = &im.px[(size_t(yi) * size_t(im.w) + size_t(xi)) * 4];
              for (int q = 0; q < 4; ++q) c[q] += s[q] * wt;
            }
          }
        }
      const float a = std::min(1.0f, c[3]);
      if (a <= 0.002f) continue;
      const auto ch = [&](int q) { return uint32_t(std::min(255.0f, c[q] / a + 0.5f)); };
      OverPx(p.argb[size_t(Y) * size_t(p.w) + size_t(X)], (ch(0) << 16) | (ch(1) << 8) | ch(2), a);
    }
  }
}

}  // namespace

Picture MenuBanners(const std::vector<MenuItem>& items, int width, int gap, const std::string& lang,
                    std::vector<MenuHit>* hits) {
  Picture p;
  const int n = int(items.size());
  if (n <= 0) return p;
  const MenuArt& art = BannerArt();
  if (art.ribbon.w <= 0 || art.map.w <= 0 || art.wheel.w <= 0) return p;
  const float k = float(std::max(1, UiPixels(100))) / 100.0f;  // design -> frame pixels
  const float BW = float(std::max(120, width)) * k;            // a banner
  const float G = float(std::max(0, gap)) * k;
  const float MG = 6.0f * k;    // room at the sides for the scroll's shadow
  const float ED = 84.0f * k;   // an emblem's height
  const int wi = int(std::ceil(BW + 2.0f * MG));
  const float RW = float(wi);  // the ribbon fills the picture's width
  const float RH = std::max(1.0f, std::round(float(art.ribbon.h) * RW / float(art.ribbon.w)));
  const float CROWN = 26.0f * RH / float(art.ribbon.h);  // its top edge (of the ribbon image's top)
  const float FOOT = 17.0f * RH / float(art.ribbon.h);   // where an emblem's foot stands, above the edge
  const float cellH = ED + RH - FOOT;
  const int hi = int(std::ceil(float(n) * cellH + float(n - 1) * G + 4.0f * k));
  p.w = wi;
  p.h = hi;
  p.argb.assign(size_t(wi) * size_t(hi), 0);
  const Writer label_w(UiPixels(24), lang, true);
  if (hits) hits->clear();
  for (int i = 0; i < n; ++i) {
    const float top = float(i) * (cellH + G);
    const int ry0 = int(std::lround(top + ED - FOOT));
    DrawArt(p, art.ribbon, 0, ry0, wi, int(RH));
    const ArtImage* ic = items[size_t(i)].id == "editor"     ? &art.map
                         : items[size_t(i)].id == "settings" ? &art.wheel
                                                             : nullptr;
    if (ic) {
      const int ih = int(std::lround(ED));
      const int iw = std::max(1, int(std::lround(float(ih) * float(ic->w) / float(ic->h))));
      DrawArt(p, *ic, int(std::lround(MG + (BW - float(iw)) * 0.5f)), int(std::lround(top)), iw, ih);
    }
    const std::string& lb = items[size_t(i)].label;
    if (!lb.empty()) {
      const int lw = label_w.Width(lb), lh = label_w.Height();
      const int lx = int(std::lround(MG + (BW - float(lw)) * 0.5f));
      const int ly = int(std::lround(float(ry0) + RH * 0.59f - float(lh) * 0.5f));
      label_w.Draw(p.argb, wi, hi, lx + 1, ly + 1, lb, 0x66FFF2C8);
      label_w.Draw(p.argb, wi, hi, lx, ly, lb, 0xFF2A1606);
    }
    if (hits) hits->push_back({items[size_t(i)].id, int(MG), int(top), int(MG + BW) + 1, int(top + cellH) + 1});
  }
  return p;
}

}  // namespace h4::app_ui
