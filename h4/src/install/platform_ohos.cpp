// install/platform.h on HarmonyOS: the file picker goes through the ArkTS side
// of the app (EntryAbility.ets): BeginPickFiles leaves a request in the app's
// pref folder, the ArkTS poll notices it, shows the system document picker,
// copies what was chosen into <pref>/import/ and writes the list to
// <pref>/pick_result, which PickedFiles reads on the main thread.
// HTTPS and the GOG sign-in are not wired up yet: the in-app installer can be
// fed by the picker (installer .exe + .bin, an installed game's folder, or a
// .zip holding the game). The account token and the scratch folder live in the
// app's private (SDL pref) folder like on the other mobile targets.
#include <SDL3/SDL.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "install/platform.h"

namespace h4::install {

namespace {

std::string Pref() {
  const char* p = SDL_GetPrefPath("games.hazzard", "ReHoMM4");
  std::string out = p ? p : ".";
  while (out.size() > 1 && out.back() == '/') out.pop_back();
  return out;
}

bool Exists(const std::string& path) {
  struct stat st;
  return ::stat(path.c_str(), &st) == 0;
}

bool ReadText(const std::string& path, std::string* out) {
  std::string s;
  FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return false;
  char buf[4096];
  size_t n;
  while ((n = std::fread(buf, 1, sizeof buf, f)) > 0) s.append(buf, n);
  std::fclose(f);
  if (out) *out = s;
  return true;
}

bool WriteText(const std::string& path, const std::string& text) {
  const std::string tmp = path + ".tmp";
  FILE* f = std::fopen(tmp.c_str(), "wb");
  if (!f) return false;
  const bool ok = std::fwrite(text.data(), 1, text.size(), f) == text.size();
  std::fclose(f);
  if (ok && std::rename(tmp.c_str(), path.c_str()) == 0) return true;
  std::remove(tmp.c_str());
  return false;
}

bool g_picking = false;

}  // namespace

bool HttpGet(const std::string&, const std::string&, int* status, std::string* body,
             std::string* error, const std::string&) {
  if (status) *status = 0;
  if (body) body->clear();
  if (error) *error = "downloading is not available in this build yet";
  return false;
}

std::string GogLoginCode(const std::string&) { return ""; }
bool CanSignInToGog() { return false; }

bool BeginPickFiles(bool folder) {
  EndPickedFiles();
  const std::string dir = Pref();
  if (!Exists(dir + "/bridge")) return false;  // the ArkTS side is not running
  std::remove((dir + "/pick_result").c_str());
  if (!WriteText(dir + "/pick_request", folder ? "folder\n" : "files\n")) return false;
  g_picking = true;
  return true;
}

bool PickedFiles(std::vector<PickedFile>* out) {
  if (out) out->clear();
  if (!g_picking) return true;
  const std::string dir = Pref();
  std::string data;
  if (!ReadText(dir + "/pick_result", &data)) return false;  // the picker is still open
  g_picking = false;
  std::remove((dir + "/pick_result").c_str());
  size_t pos = 0;
  bool first = true;
  while (pos <= data.size()) {
    size_t eol = data.find('\n', pos);
    if (eol == std::string::npos) eol = data.size();
    std::string line = data.substr(pos, eol - pos);
    pos = eol + 1;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (first) {
      first = false;
      if (line != "ok") return true;  // cancelled
      if (eol == data.size()) break;
      continue;
    }
    if (line.empty()) continue;
    const size_t tab = line.rfind('\t');
    if (tab != std::string::npos && out) {
      PickedFile f;
      f.path = dir + "/" + line.substr(0, tab);
      f.name = line.substr(tab + 1);
      out->push_back(std::move(f));
    }
    if (eol == data.size()) break;
  }
  return true;
}

void EndPickedFiles() { g_picking = false; }

std::string LoadToken() {
  std::string token;
  ReadText(Pref() + "/gog.token", &token);
  return token;
}

void SaveToken(const std::string& token) {
  const std::string path = Pref() + "/gog.token";
  if (token.empty()) {
    std::remove(path.c_str());
    return;
  }
  WriteText(path, token);
}

std::string ScratchDir() {
  const std::string dir = Pref() + "/scratch";
  mkdir(dir.c_str(), 0755);
  return dir;
}

void PlatformInit() {}

}  // namespace h4::install
