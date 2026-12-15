// The zip reader behind the installer's "Import a data archive": the central directory names the
// files (sizes and offsets), each one is stored (method 0) or deflated (method 8) and is written out
// as it is inflated, so a 1 GB archive never has to be held in memory.
#include "install/zip.h"

#include <zlib.h>

#include "runtime/hle/ansi.h"

#if defined(_WIN32)
#include <io.h>
#else
#include <unistd.h>
#endif

#include <algorithm>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <vector>

namespace h4::install {

namespace {

namespace fs = std::filesystem;

bool IsUtf8(const std::string& s) {
  for (size_t i = 0; i < s.size();) {
    const unsigned char c = static_cast<unsigned char>(s[i]);
    size_t n = 0;
    unsigned cp = 0;
    if (c < 0x80) {
      ++i;
      continue;
    }
    if ((c & 0xE0) == 0xC0) {
      n = 2;
      cp = c & 0x1Fu;
    } else if ((c & 0xF0) == 0xE0) {
      n = 3;
      cp = c & 0x0Fu;
    } else if ((c & 0xF8) == 0xF0) {
      n = 4;
      cp = c & 0x07u;
    } else {
      return false;
    }
    if (i + n > s.size()) return false;
    for (size_t k = 1; k < n; ++k) {
      const unsigned char cc = static_cast<unsigned char>(s[i + k]);
      if ((cc & 0xC0) != 0x80) return false;
      cp = (cp << 6) | (cc & 0x3Fu);
    }
    if ((n == 2 && cp < 0x80) || (n == 3 && cp < 0x800) || (n == 4 && cp < 0x10000) ||
        cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF))
      return false;
    i += n;
  }
  return true;
}

uint32_t Rd32(const uint8_t* p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}
uint16_t Rd16(const uint8_t* p) { return uint16_t(p[0]) | (uint16_t(p[1]) << 8); }

int64_t Seek(std::FILE* f, uint64_t off) {
#if defined(_WIN32)
  return _fseeki64(f, int64_t(off), SEEK_SET);
#else
  return fseeko(f, off_t(off), SEEK_SET);
#endif
}

struct Entry {
  std::string name;
  uint16_t method = 0;
  uint32_t comp = 0, uncomp = 0;
  uint64_t local = 0;
};

// The entry's name as a path under the destination, or "" when it must be skipped (absolute, "..").
std::string SafeName(std::string name) {
  for (char& c : name)
    if (c == '\\') c = '/';
  while (!name.empty() && name.front() == '/') name.erase(0, 1);
  std::string out;
  size_t at = 0;
  while (at <= name.size()) {
    const size_t slash = name.find('/', at);
    const std::string part = name.substr(at, slash == std::string::npos ? std::string::npos : slash - at);
    if (part == "..") return "";
    if (!part.empty() && part != ".") out += (out.empty() ? "" : "/") + part;
    if (slash == std::string::npos) break;
    at = slash + 1;
  }
  return out;
}

}  // namespace

namespace {

bool UnzipOpened(std::FILE* f, const std::string& dest_dir,
                 const std::function<bool(uint64_t, uint64_t)>& progress, std::string* error) {
  if (Seek(f, 0) != 0) {
    *error = "The archive could not be read.";
    return false;
  }
  const int64_t end = [&] {
#if defined(_WIN32)
    _fseeki64(f, 0, SEEK_END);
    const int64_t at = _ftelli64(f);
    return at;
#else
    fseeko(f, 0, SEEK_END);
    return int64_t(ftello(f));
#endif
  }();
  if (end < 22) {
    *error = "The archive is too short to be a zip file.";
    return false;
  }
  const uint64_t size = uint64_t(end);
  // The end of central directory record: in the last 64 KiB (its comment is at most 64 KiB).
  const size_t tail_len = size_t(std::min<uint64_t>(size, 65536 + 22));
  std::vector<uint8_t> tail(tail_len);
  if (Seek(f, size - tail_len) != 0 || std::fread(tail.data(), 1, tail_len, f) != tail_len) {
    *error = "The archive could not be read.";
    return false;
  }
  int64_t eocd = -1;
  for (int64_t i = int64_t(tail_len) - 22; i >= 0; --i)
    if (Rd32(&tail[size_t(i)]) == 0x06054b50u && i + 22 + Rd16(&tail[size_t(i) + 20]) <= int64_t(tail_len)) {
      eocd = i;
      break;
    }
  if (eocd < 0) {
    *error = "This is not a .zip archive.";
    return false;
  }
  const uint16_t count = Rd16(&tail[size_t(eocd) + 10]);
  const uint32_t cd_size = Rd32(&tail[size_t(eocd) + 12]);
  const uint32_t cd_off = Rd32(&tail[size_t(eocd) + 16]);
  if (count == 0xFFFF || cd_off == 0xFFFFFFFFu) {
    *error = "Archives over 4 GB are not supported; split the data into smaller archives.";
    return false;
  }
  std::vector<uint8_t> cd(cd_size);
  if (cd_size == 0 || Seek(f, cd_off) != 0 || std::fread(cd.data(), 1, cd_size, f) != cd_size) {
    *error = "The archive's table of files could not be read.";
    return false;
  }
  std::vector<Entry> entries;
  uint64_t total = 0;
  size_t p = 0;
  while (p + 46 <= cd.size() && Rd32(&cd[p]) == 0x02014b50u && entries.size() < count) {
    Entry e;
    e.method = Rd16(&cd[p + 10]);
    e.comp = Rd32(&cd[p + 20]);
    e.uncomp = Rd32(&cd[p + 24]);
    const uint16_t nl = Rd16(&cd[p + 28]), el = Rd16(&cd[p + 30]), cl = Rd16(&cd[p + 32]);
    e.local = Rd32(&cd[p + 42]);
    if (p + 46 + nl > cd.size()) break;
    e.name.assign(reinterpret_cast<const char*>(&cd[p + 46]), nl);
    // The game lists the names with its GB2312 dialog font and opens the files with the same
    // bytes, so the names have to be GBK on disk. The data archive carries UTF-8 names (it is
    // made from the UTF-8 data pack): write those as GBK, so the game's dialogs show them. A
    // name that is not UTF-8 (an archive made on Windows keeps its GBK names) is left as it is.
    if (IsUtf8(e.name)) e.name = recomp::hle::ansi::HostToGuest(e.name);
    entries.push_back(std::move(e));
    total += entries.back().uncomp;
    p += 46 + size_t(nl) + el + cl;
  }
  if (entries.empty()) {
    *error = "The archive holds no files.";
    return false;
  }
  std::error_code ec;
  fs::create_directories(dest_dir, ec);
  uint64_t done = 0;
  std::vector<uint8_t> in(1 << 16), out(1 << 16);
  for (const Entry& e : entries) {
    // A directory is marked by the trailing slash of its name, which SafeName drops.
    const bool is_dir = !e.name.empty() && (e.name.back() == '/' || e.name.back() == '\\');
    const std::string name = SafeName(e.name);
    if (name.empty()) continue;
    if (is_dir) {
      fs::create_directories(fs::path(dest_dir) / name, ec);
      continue;
    }
    // The local header: the name and the extra field before the data (the central one's sizes are
    // the ones to trust, so the data's offset is all that is taken from here).
    uint8_t lh[30];
    if (Seek(f, e.local) != 0 || std::fread(lh, 1, sizeof lh, f) != sizeof lh || Rd32(lh) != 0x04034b50u) {
      *error = "The archive entry \"" + name + "\" could not be read.";
      return false;
    }
    const uint64_t data_off = e.local + 30 + Rd16(&lh[26]) + Rd16(&lh[28]);
    const fs::path out_path = fs::path(dest_dir) / name;
    fs::create_directories(out_path.parent_path(), ec);
    std::FILE* o = std::fopen(out_path.string().c_str(), "wb");
    if (!o) {
      *error = "Could not write \"" + name + "\" (the storage is full?).";
      return false;
    }
    bool ok = true;
    if (e.method == 0) {  // stored
      uint32_t left = std::min(e.comp, e.uncomp);
      uint64_t at = data_off;
      while (left > 0) {
        const size_t n = size_t(std::min<uint32_t>(left, in.size()));
        if (Seek(f, at) != 0 || std::fread(in.data(), 1, n, f) != n) {
          ok = false;
          break;
        }
        if (std::fwrite(in.data(), 1, n, o) != n) {
          ok = false;
          break;
        }
        at += n, left -= uint32_t(n), done += n;
        if (progress && !progress(done, total)) {
          std::fclose(o);
          *error = "Cancelled.";
          return false;
        }
      }
    } else if (e.method == 8) {  // deflated
      z_stream z{};
      if (inflateInit2(&z, -MAX_WBITS) != Z_OK) {
        std::fclose(o);
        *error = "Could not start unpacking \"" + name + "\".";
        return false;
      }
      uint32_t left = e.comp;
      uint64_t at = data_off;
      int r = Z_OK;
      while (ok && left > 0 && r != Z_STREAM_END) {
        const size_t n = size_t(std::min<uint32_t>(left, uint32_t(in.size())));
        if (Seek(f, at) != 0 || std::fread(in.data(), 1, n, f) != n) {
          ok = false;
          break;
        }
        at += n, left -= uint32_t(n);
        z.next_in = in.data();
        z.avail_in = uInt(n);
        do {
          z.next_out = out.data();
          z.avail_out = uInt(out.size());
          r = inflate(&z, Z_NO_FLUSH);
          if (r != Z_OK && r != Z_STREAM_END) {
            ok = false;
            break;
          }
          const size_t got = out.size() - z.avail_out;
          if (got && std::fwrite(out.data(), 1, got, o) != got) {
            ok = false;
            break;
          }
          done += got;
          if (progress && !progress(done, total)) {
            inflateEnd(&z);
            std::fclose(o);
            *error = "Cancelled.";
            return false;
          }
        } while (z.avail_in > 0 && r != Z_STREAM_END);
      }
      inflateEnd(&z);
      if (ok && r != Z_STREAM_END) ok = false;
    } else {
      ok = false;
      *error = "\"" + name + "\" is stored with an unsupported method (" + std::to_string(e.method) + ").";
    }
    std::fclose(o);
    if (!ok) {
      if (error->empty()) *error = "The archive entry \"" + name + "\" is damaged.";
      return false;
    }
  }
  return true;
}

}  // namespace

bool UnzipFile(const std::string& zip, const std::string& dest_dir,
               const std::function<bool(uint64_t, uint64_t)>& progress, std::string* error) {
  std::FILE* f = std::fopen(zip.c_str(), "rb");
  if (!f) {
    *error = "The archive could not be opened.";
    return false;
  }
  const bool ok = UnzipOpened(f, dest_dir, progress, error);
  std::fclose(f);
  return ok;
}

bool UnzipFd(int fd, const std::string& dest_dir,
             const std::function<bool(uint64_t, uint64_t)>& progress, std::string* error) {
  if (fd < 0) {
    *error = "The archive could not be opened.";
    return false;
  }
#if defined(_WIN32)
  const int copy = _dup(fd);
  std::FILE* f = copy < 0 ? nullptr : _fdopen(copy, "rb");
#else
  const int copy = dup(fd);
  std::FILE* f = copy < 0 ? nullptr : fdopen(copy, "rb");
#endif
  if (!f) {
    *error = "The archive could not be opened.";
    return false;
  }
  if (Seek(f, 0) == 0) {
    const bool ok = UnzipOpened(f, dest_dir, progress, error);
    std::fclose(f);
    return ok;
  }
  std::fclose(f);
  // A picker whose document is a stream (a cloud drive's copy, a pipe) can only be read once,
  // forward: the central directory is at the end, so copy the stream to a file first, then unpack
  // that. (Shared storage's own picks are seekable and take the path above.)
  const std::string tmp = dest_dir + ".import.tmp";
  std::FILE* out = std::fopen(tmp.c_str(), "wb");
  if (!out) {
    *error = "The archive could not be copied to the device (is there space left?).";
    return false;
  }
#if defined(_WIN32)
  const int again = _dup(fd);
  std::FILE* in = again < 0 ? nullptr : _fdopen(again, "rb");
#else
  const int again = dup(fd);
  std::FILE* in = again < 0 ? nullptr : fdopen(again, "rb");
#endif
  bool copied = in != nullptr;
  uint64_t copied_bytes = 0;
  std::vector<uint8_t> buf(64 * 1024);
  while (copied) {
    const size_t n = std::fread(buf.data(), 1, buf.size(), in);
    if (n == 0) break;
    if (std::fwrite(buf.data(), 1, n, out) != n) {
      copied = false;
      break;
    }
    copied_bytes += n;
    if (progress && !progress(copied_bytes, 0)) {  // 0: its size is not known before the end
      copied = false;
      *error = "Cancelled.";
      break;
    }
  }
  if (in) {
    if (std::ferror(in)) copied = false;
    std::fclose(in);
  }
  std::fclose(out);
  if (!copied) {
    std::remove(tmp.c_str());
    if (error->empty()) *error = "The archive could not be copied to the device (is there space left?).";
    return false;
  }
  fprintf(stderr, "installer: the archive is a stream (%llu bytes); copied it to unpack\n",
          static_cast<unsigned long long>(copied_bytes));
  bool ok = false;
  if (std::FILE* g = std::fopen(tmp.c_str(), "rb")) {
    ok = UnzipOpened(g, dest_dir, progress, error);
    std::fclose(g);
  } else {
    *error = "The archive could not be opened.";
  }
  std::remove(tmp.c_str());
  return ok;
}

namespace {

void Put16(std::string* out, uint32_t v) {
  out->push_back(char(v & 0xFFu));
  out->push_back(char((v >> 8) & 0xFFu));
}

void Put32(std::string* out, uint32_t v) {
  out->push_back(char(v & 0xFFu));
  out->push_back(char((v >> 8) & 0xFFu));
  out->push_back(char((v >> 16) & 0xFFu));
  out->push_back(char((v >> 24) & 0xFFu));
}

bool ReadAllBytes(const std::string& path, std::string* out) {
  std::FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return false;
  char buf[64 * 1024];
  for (size_t n; (n = std::fread(buf, 1, sizeof buf, f)) > 0;) out->append(buf, n);
  const bool ok = !std::ferror(f);
  std::fclose(f);
  return ok;
}

}  // namespace

bool ZipFolder(const std::string& dir, const std::string& zip_path, std::string* error) {
  std::error_code ec;
  std::vector<std::string> names;
  for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
    std::error_code fec;  // this file's (a fresh one: the iterator's ec is another matter)
    if (!it->is_regular_file(fec)) continue;
    const std::string name = it->path().filename().string();  // the bytes the file system holds
    if (name.empty() || name.size() > 0xFFFFu) continue;
    names.push_back(name);
  }
  if (ec) {
    *error = "The saved games' folder could not be read.";
    return false;
  }
  std::sort(names.begin(), names.end());
  if (names.empty()) {
    *error = "no saved games";
    return false;
  }
  std::FILE* out = std::fopen(zip_path.c_str(), "wb");
  if (!out) {
    *error = "The backup file could not be written.";
    return false;
  }
  std::string central;
  uint64_t off = 0;
  bool ok = true;
  for (const std::string& name : names) {
    std::string data;
    if (!ReadAllBytes((fs::path(dir) / name).string(), &data) || data.size() > 0xFFFFFFFEu) {
      ok = false;
      break;
    }
    const uint32_t size = uint32_t(data.size());
    const uint32_t crc = uint32_t(crc32(0, reinterpret_cast<const Bytef*>(data.data()), uInt(size)));
    std::string local;
    Put32(&local, 0x04034b50u);  // the local header
    Put16(&local, 20);           // version needed
    Put16(&local, 0);            // flags: the name keeps the bytes it has (no UTF-8 flag)
    Put16(&local, 0);            // method: stored
    Put16(&local, 0);            // time
    Put16(&local, 0);            // date
    Put32(&local, crc);
    Put32(&local, size);         // compressed
    Put32(&local, size);         // uncompressed
    Put16(&local, uint32_t(name.size()));
    Put16(&local, 0);  // extra
    local += name;
    if (std::fwrite(local.data(), 1, local.size(), out) != local.size() ||
        std::fwrite(data.data(), 1, data.size(), out) != data.size()) {
      ok = false;
      break;
    }
    std::string rec;
    Put32(&rec, 0x02014b50u);  // its central directory record
    Put16(&rec, 20);           // made by
    Put16(&rec, 20);           // needed
    Put16(&rec, 0);            // flags
    Put16(&rec, 0);            // method
    Put16(&rec, 0);            // time
    Put16(&rec, 0);            // date
    Put32(&rec, crc);
    Put32(&rec, size);
    Put32(&rec, size);
    Put16(&rec, uint32_t(name.size()));
    Put16(&rec, 0);  // extra
    Put16(&rec, 0);  // comment
    Put16(&rec, 0);  // disk
    Put16(&rec, 0);  // internal attrs
    Put32(&rec, 0);  // external attrs
    Put32(&rec, uint32_t(off));
    rec += name;
    central += rec;
    off += local.size() + data.size();
  }
  if (ok) {
    const uint32_t cd_size = uint32_t(central.size());
    const uint32_t cd_off = uint32_t(off);
    std::string end;
    Put32(&end, 0x06054b50u);  // the end of central directory
    Put16(&end, 0);            // this disk
    Put16(&end, 0);            // the central directory's disk
    Put16(&end, uint32_t(names.size()));
    Put16(&end, uint32_t(names.size()));
    Put32(&end, cd_size);
    Put32(&end, cd_off);
    Put16(&end, 0);  // comment
    if (std::fwrite(central.data(), 1, central.size(), out) != central.size() ||
        std::fwrite(end.data(), 1, end.size(), out) != end.size())
      ok = false;
  }
  std::fclose(out);
  if (!ok) {
    std::remove(zip_path.c_str());
    if (error->empty()) *error = "The backup file could not be written.";
    return false;
  }
  return true;
}

}  // namespace h4::install
