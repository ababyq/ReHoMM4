// The Chinese retail exe ("3.0WoW") and the mod's h4mod.exe do not enter the
// CRT startup directly: their entry point is a loader stub at 0x96FFD0, in
// the last raw page of .text, that LoadLibraryA("dll.dll")s, calls that
// DLL's only export "zk", stores the returned pointer in 0xAD5FFC and jumps
// to the CRT startup at 0x8E3981. zk maps "8bpp16.fon" and builds the glyph
// table the mod's text drawing indexes: one 0x2C-byte surface descriptor per
// 256-byte 16x16 8bpp glyph, each pointing into the mapped file.
//
// A recompiled port cannot run the DLL's x86 code, so the stub is not
// lifted: the port starts at the CRT startup and this file builds the same
// table in guest memory from the same file before the guest runs.
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include "mod_loader.h"

#include "runtime/lifted.h"
#include "runtime/runtime.h"

namespace h4 {

using recomp::Prot;
using recomp::Wr32;
using recomp::g_proc;
using recomp::gaddr;

namespace {

// What the stub's assembly does, field for field: the table pointer global,
// entry size, the surface magic, and the 16 pixel square 8bpp glyphs.
constexpr gaddr kTablePointer = 0x00AD5FFC;
constexpr uint32_t kEntrySize = 0x2C;
constexpr uint32_t kGlyphBytes = 0x100;
constexpr uint32_t kSurfaceMagic = 0x00988798;

}  // namespace

// The mod's injected code (the patch cluster at 0x648000-0x64B900) keeps a
// singleton object at 0x69C48090, far above the image and outside every
// section; the retail build has the same object in .data at 0xAAFCD8. In the
// original the address must be mapped by something the port does not run.
// Map the page range so the object exists; done before the guest starts.
void MapModArena() {
  // Reservations are aligned down to 64 KiB, so ask for the aligned page
  // range around 0x69C48090 and commit exactly what was reserved.
  constexpr gaddr kArena = 0x69C40000;
  constexpr uint32_t kArenaSize = 0x20000;
  const gaddr base = g_proc->vm.Reserve(kArena, kArenaSize);
  if (!base) {
    std::fprintf(stderr, "h4: mod arena: %08X not reservable\n", kArena);
    return;
  }
  if (!g_proc->vm.Commit(base, kArenaSize, Prot::RW)) {
    std::fprintf(stderr, "h4: mod arena: %08X not committable\n", base);
    return;
  }
  std::fprintf(stderr, "h4: mod arena at %08X (%u KiB)\n", base,
               kArenaSize >> 10);
}

// Builds zk's table from <game>/8bpp16.fon. True when the table was
// installed; a missing or implausible file leaves 0xAD5FFC alone (the text
// code then reads a null table, exactly as it would without the stub).
bool InstallModFontTable(const std::string& game_dir) {
  const std::string path = game_dir + "/8bpp16.fon";
  std::FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) {
    std::fprintf(stderr, "h4: mod font: %s: %s (text will not draw)\n",
                 path.c_str(), std::strerror(errno));
    return false;
  }
  std::fseek(f, 0, SEEK_END);
  const long size = std::ftell(f);
  std::fseek(f, 0, SEEK_SET);
  if (size < long(kGlyphBytes) || (size % kGlyphBytes) != 0) {
    std::fprintf(stderr, "h4: mod font: %s: implausible size %ld\n",
                 path.c_str(), size);
    std::fclose(f);
    return false;
  }
  std::vector<uint8_t> data;
  data.resize(size_t(size));
  if (std::fread(data.data(), 1, data.size(), f) != data.size()) {
    std::fprintf(stderr, "h4: mod font: %s: short read\n", path.c_str());
    std::fclose(f);
    return false;
  }
  std::fclose(f);

  // zk allocates (size >> 8) entries and fills all but the last one; the
  // glyph bytes follow the table (each entry points into them).
  const uint32_t chunks = uint32_t(size) >> 8;
  const uint64_t table_bytes = uint64_t(chunks) * kEntrySize;
  const uint64_t total = table_bytes + uint64_t(size);
  const gaddr base = g_proc->vm.Reserve(0, total);
  if (!base || !g_proc->vm.Commit(base, total, Prot::RW)) {
    std::fprintf(stderr, "h4: mod font: cannot reserve %llu bytes of guest memory\n",
                 (unsigned long long)total);
    return false;
  }
  const gaddr glyphs = base + table_bytes;
  std::memcpy(g_proc->mem.ptr(glyphs), data.data(), data.size());

  for (uint32_t i = 0; i + 1 < chunks; i++) {
    const gaddr e = base + gaddr(i) * kEntrySize;
    const gaddr bitmap = glyphs + gaddr(i) * kGlyphBytes;
    Wr32(e + 0x00, kSurfaceMagic);
    Wr32(e + 0x04, 0x10);  // width
    Wr32(e + 0x08, 0x10);  // height
    Wr32(e + 0x0C, 0x10);  // pitch
    Wr32(e + 0x10, bitmap);
    Wr32(e + 0x14, 0);
    Wr32(e + 0x18, 0);
    Wr32(e + 0x1C, 2);
    Wr32(e + 0x20, bitmap);
    Wr32(e + 0x24, 0);
    Wr32(e + 0x28, 0);
  }
  Wr32(kTablePointer, base);
  std::fprintf(stderr, "h4: mod font: %u glyphs from %s (table %08X, data %08X)\n",
               chunks - 1, path.c_str(), base, glyphs);
  return true;
}

}  // namespace h4
