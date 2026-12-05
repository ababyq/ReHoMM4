#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace h4::random_map {

// The Chinese data packages' own glyphs: <game>/8bpp16.fon, the file the game's text code reads as
// its glyph table (mod_loader.cpp builds the same table for the guest): one 16 x 16 8-bit glyph per
// GB2312 area and position pair (0xA1A1 the first), a byte the ink's alpha (0, 160 or 240 in the
// packages seen). The app's own panels draw Chinese words and the data's names with it; the game's
// font files (Font) hold a Windows code page's bytes and so cannot.
class CjkFont {
 public:
  // `path`: the file (the game's folder); false when it is missing or is not 16 x 16 glyphs.
  bool Load(const std::string& path);
  bool loaded() const { return glyphs_ > 0; }
  int glyphs() const { return glyphs_; }
  int Height() const { return 16; }
  int Advance() const { return 16; }
  // The alpha of the pixel (x, y) of the character whose GBK bytes are `lead` and `trail`; 0 for a
  // character the file has not.
  uint8_t Alpha(unsigned char lead, unsigned char trail, int x, int y) const;

 private:
  std::vector<uint8_t> bytes_;
  int glyphs_ = 0;
};

}  // namespace h4::random_map
