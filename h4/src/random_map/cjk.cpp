#include "cjk.h"

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <utility>

namespace h4::random_map {
namespace {

constexpr int kGlyph = 16, kGlyphBytes = kGlyph * kGlyph;
constexpr int kAreas = 87, kPositions = 94;  // GB2312's: 0xA1A1 to 0xF7FE

}  // namespace

bool CjkFont::Load(const std::string& path) {
  std::FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return false;
  std::fseek(f, 0, SEEK_END);
  const long size = std::ftell(f);
  std::fseek(f, 0, SEEK_SET);
  if (size < long(kGlyphBytes) || size % kGlyphBytes != 0) {
    std::fclose(f);
    return false;
  }
  std::vector<uint8_t> bytes(static_cast<size_t>(size));
  const bool read = std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size();
  std::fclose(f);
  if (!read) return false;
  bytes_ = std::move(bytes);
  glyphs_ = std::min(kAreas * kPositions, int(bytes_.size() / kGlyphBytes));
  return true;
}

uint8_t CjkFont::Alpha(unsigned char lead, unsigned char trail, int x, int y) const {
  if (lead < 0xA1 || trail < 0xA1 || lead > 0xF7 || x < 0 || x >= kGlyph || y < 0 || y >= kGlyph) return 0;
  const int i = (int(lead) - 0xA1) * kPositions + (int(trail) - 0xA1);
  if (i >= glyphs_) return 0;
  return bytes_[size_t(i) * kGlyphBytes + size_t(y) * kGlyph + size_t(x)];
}

}  // namespace h4::random_map
