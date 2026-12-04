#pragma once
// What the retail engine's loader stub would have prepared (see mod_loader.cpp).
#include <string>

namespace h4 {

// Installs the 8bpp16.fon glyph table that the mod's text code indexes at
// 0xAD5FFC. Call from GameConfig::pre_start, once guest memory is mapped.
bool InstallModFontTable(const std::string& game_dir);

// Maps the fixed-address singleton arena the mod's injected code uses
// (0x69C48000). See mod_loader.cpp.
void MapModArena();

}  // namespace h4
