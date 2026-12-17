// Android's side of the app: what the settings (drawn into the game's frame, menu_button_drawn.cpp)
// ask of the system (app_ui/native.h: the browser, the Files app, the save sync's folder picker,
// the update's download, the app started again) and what main.cpp asks (a phone's screen, the
// notch), through HeroesActivity's static methods (JNI, from the game's thread); and HeroesActivity.tr.
#include <SDL3/SDL.h>
#include <jni.h>

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <string>
#include <vector>

#if !defined(_WIN32)
#include <unistd.h>
#endif

#include "app_ui/native.h"
#include "install/zip.h"
#include "menu_button.h"
#include "runtime/hle/ansi.h"
#include "ui_text.h"

static jstring JString(JNIEnv* env, const std::string& s);
static std::string Utf8(JNIEnv* env, jstring s);

namespace {

jclass Activity(JNIEnv* env) {
  static jclass cls = [&] {
    jclass c = env->FindClass("games/hazzard/heroes4/HeroesActivity");
    if (!c) {
      env->ExceptionClear();
      return jclass(nullptr);
    }
    auto g = static_cast<jclass>(env->NewGlobalRef(c));
    env->DeleteLocalRef(c);
    return g;
  }();
  return cls;
}

// HeroesActivity.<name>(<sig>) called; false when it is not there (or threw).
template <typename F>
bool Call(const char* name, const char* sig, F&& call) {
  auto* env = static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
  jclass cls = env ? Activity(env) : nullptr;
  jmethodID m = cls ? env->GetStaticMethodID(cls, name, sig) : nullptr;
  if (!m) {
    if (env) env->ExceptionClear();
    std::fprintf(stderr, "h4: no HeroesActivity.%s\n", name);
    return false;
  }
  call(env, cls, m);
  if (env->ExceptionCheck()) {
    env->ExceptionClear();
    return false;
  }
  return true;
}

bool CallBool(const char* name, const std::string& arg) {
  bool r = false;
  Call(name, "(Ljava/lang/String;)Z", [&](JNIEnv* env, jclass cls, jmethodID m) {
    jstring a = JString(env, arg);
    r = env->CallStaticBooleanMethod(cls, m, a);
    env->DeleteLocalRef(a);
  });
  return r;
}

std::string CallString(const char* name) {
  std::string r;
  Call(name, "()Ljava/lang/String;", [&](JNIEnv* env, jclass cls, jmethodID m) {
    auto s = static_cast<jstring>(env->CallStaticObjectMethod(cls, m));
    r = Utf8(env, s);
    if (s) env->DeleteLocalRef(s);
  });
  return r;
}

void CallVoid(const char* name) {
  Call(name, "()V", [](JNIEnv* env, jclass cls, jmethodID m) { env->CallStaticVoidMethod(cls, m); });
}

// A boolean call with one boolean (HeroesActivity.h4SavesExport: false when one is running).
bool CallBoolZ(const char* name, bool arg) {
  bool r = false;
  Call(name, "(Z)Z", [&](JNIEnv* env, jclass cls, jmethodID m) {
    r = env->CallStaticBooleanMethod(cls, m, jboolean(arg));
  });
  return r;
}

// The backup's state (HeroesActivity.h4SavesExportState/h4SavesImportState: "<state>\n<detail>",
// native.h's 0 idle, 1 working, 2 done, 3 failed): the state, the detail (may be empty) in `detail`.
int BackupState(const char* name, std::string* detail) {
  const std::string st = CallString(name);
  const size_t nl = st.find('\n');
  const std::string code = nl == std::string::npos ? st : st.substr(0, nl);
  if (detail) *detail = nl == std::string::npos ? std::string() : st.substr(nl + 1);
  return std::atoi(code.c_str());
}

}  // namespace

namespace h4 {

// HeroesActivity.h4CutoutMargin: the camera notch's side, a fraction of the screen's width.
bool AndroidSafeAreaMargin(float* fraction) {
  auto* env = static_cast<JNIEnv*>(SDL_GetAndroidJNIEnv());
  jclass cls = env ? Activity(env) : nullptr;
  jmethodID m = cls ? env->GetStaticMethodID(cls, "h4CutoutMargin", "()F") : nullptr;
  if (!m) {
    if (env) env->ExceptionClear();
    return false;
  }
  const float f = env->CallStaticFloatMethod(cls, m);
  if (env->ExceptionCheck()) {
    env->ExceptionClear();
    return false;
  }
  *fraction = f;
  return f > 0;
}

void RestartApp() { CallVoid("h4Restart"); }

}  // namespace h4

namespace h4::native {

bool OpenUrl(const std::string& url) { return CallBool("h4OpenUrl", url); }
bool RevealFolder(const std::string& path) { return CallBool("h4OpenFolder", path); }
bool OpenEditor() {
  bool opened = false;
  Call("h4OpenEditor", "()Z", [&](JNIEnv* env, jclass cls, jmethodID m) {
    opened = env->CallStaticBooleanMethod(cls, m);
  });
  return opened;
}
bool HasSyncChoice() { return true; }
bool SyncOn() {
  bool on = false;
  Call("h4SyncOn", "()Z", [&](JNIEnv* env, jclass cls, jmethodID m) { on = env->CallStaticBooleanMethod(cls, m); });
  return on;
}
void SetSync(bool on) {
  Call("h4SetSync", "(Z)V", [on](JNIEnv* env, jclass cls, jmethodID m) { env->CallStaticVoidMethod(cls, m, jboolean(on)); });
}
std::string SavesFolder() { return CallString("h4SavesFolder"); }
std::string SyncedFolder() { return CallString("h4SyncedFolder"); }

// The ☁️ panel (SaveSync.state: "<folder>\n<status>", the folder "" when off).
SyncPanel SyncPanelFor(const std::string& lang) {
  const std::string st = CallString("h4SyncState");
  const size_t nl = st.find('\n');
  const std::string folder = st.substr(0, nl), status = nl == std::string::npos ? "" : st.substr(nl + 1);
  SyncPanel p;
  p.title = h4::TrIn(lang, "Save sync");
  if (folder.empty()) {
    p.text = h4::TrIn(lang, "Pick a folder that Syncthing, Round Sync (rclone), Nextcloud or another app keeps in sync: "
                            "the game makes a ReHOMM4 folder in it and copies saved games there and back.");
    p.buttons.push_back({h4::TrIn(lang, "Choose a folder…"), [] { SetSync(true); }});
  } else {
    p.text = h4::TrIn(lang, "Folder: {1}", {folder}) + "\n" + status;
    p.buttons.push_back({h4::TrIn(lang, "Sync now"), [] { CallVoid("h4SyncNow"); }});
    p.buttons.push_back({h4::TrIn(lang, "Another folder…"), [] { SetSync(true); }});
    p.buttons.push_back({h4::TrIn(lang, "Stop syncing"), [] { SetSync(false); }});
  }
  return p;
}

void DownloadApk(const std::string& url, const std::string& tag) {
  Call("h4DownloadApk", "(Ljava/lang/String;Ljava/lang/String;)Z", [&](JNIEnv* env, jclass cls, jmethodID m) {
    jstring u = JString(env, url), t = JString(env, tag);
    env->CallStaticBooleanMethod(cls, m, u, t);
    env->DeleteLocalRef(u);
    env->DeleteLocalRef(t);
  });
}

// The saved games' backup (native.h): HeroesActivity's side of it, the work on its own thread.
bool HasSaveBackup() { return true; }

bool StartSaveExport(bool zip) { return CallBoolZ("h4SavesExport", zip); }

bool StartSaveImport() {
  bool started = false;
  Call("h4SavesImport", "()Z",
       [&](JNIEnv* env, jclass cls, jmethodID m) { started = env->CallStaticBooleanMethod(cls, m); });
  return started;
}

int SaveExportState(std::string* detail) { return BackupState("h4SavesExportState", detail); }

int SaveImportState(std::string* detail) { return BackupState("h4SavesImportState", detail); }

// Importing maps (native.h): HeroesActivity's side, the same state convention as the backups'.
std::string MapsFolder() { return CallString("h4MapsFolder"); }

bool StartMapImport() {
  bool started = false;
  Call("h4MapsImport", "()Z",
       [&](JNIEnv* env, jclass cls, jmethodID m) { started = env->CallStaticBooleanMethod(cls, m); });
  return started;
}

int MapImportState(std::string* detail) { return BackupState("h4MapsImportState", detail); }

}  // namespace h4::native

// A Java string of UTF-8 `s` (by UTF-16: NewStringUTF takes Java's modified UTF-8, which has no
// 4-byte sequences).
static jstring JString(JNIEnv* env, const std::string& s) {
  std::u16string u;
  for (size_t i = 0; i < s.size();) {
    const unsigned char c = static_cast<unsigned char>(s[i]);
    const int n = c < 0x80 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4;
    uint32_t cp = n == 1 ? c : n == 2 ? c & 0x1F : n == 3 ? c & 0x0F : c & 0x07;
    for (int k = 1; k < n && i + size_t(k) < s.size(); k++) cp = (cp << 6) | (static_cast<unsigned char>(s[i + size_t(k)]) & 0x3F);
    i += size_t(n);
    if (cp >= 0x10000) {
      cp -= 0x10000;
      u += char16_t(0xD800 + (cp >> 10));
      u += char16_t(0xDC00 + (cp & 0x3FF));
    } else {
      u += char16_t(cp);
    }
  }
  return env->NewString(reinterpret_cast<const jchar*>(u.data()), jsize(u.size()));
}

static std::string Utf8(JNIEnv* env, jstring s) {
  if (!s) return "";
  const char* c = env->GetStringUTFChars(s, nullptr);
  std::string out = c ? c : "";
  if (c) env->ReleaseStringUTFChars(s, c);
  return out;
}

// HeroesActivity.tr: `english` in `lang` (ui_text.h), {1}, {2}... from `args`.
extern "C" JNIEXPORT jstring JNICALL Java_games_hazzard_heroes4_HeroesActivity_h4Tr(JNIEnv* env, jclass, jstring lang,
                                                                                   jstring english, jobjectArray args) {
  std::vector<std::string> a;
  for (jsize i = 0, n = args ? env->GetArrayLength(args) : 0; i < n; i++) {
    jstring s = static_cast<jstring>(env->GetObjectArrayElement(args, i));
    a.push_back(Utf8(env, s));
    if (s) env->DeleteLocalRef(s);
  }
  const std::string e = Utf8(env, english);
  return JString(env, h4::TrIn(Utf8(env, lang), e.c_str(), a));
}

// The saved games' backup (HeroesActivity's h4SavesZip/h4SavesFiles/h4SavesImportFd): the saves'
// names on the device are GBK, which Java's zip and file classes would replace, so the backup's
// archive and the import's unpacking are done here, over the paths' and entries' bytes. The saves'
// folder is passed in (not looked up through the game's thread's JNI: this runs on a thread of the
// backup's own).
namespace {

// True: `s` is valid UTF-8 text (a name that came out of the GBK conversion).
bool IsUtf8Text(const std::string& s) {
  for (size_t i = 0; i < s.size();) {
    const unsigned char c = static_cast<unsigned char>(s[i]);
    size_t n = 0;
    if (c < 0x80) {
      ++i;
      continue;
    }
    if ((c & 0xE0) == 0xC0) n = 2;
    else if ((c & 0xF0) == 0xE0) n = 3;
    else if ((c & 0xF8) == 0xF0) n = 4;
    else return false;
    if (i + n > s.size()) return false;
    for (size_t k = 1; k < n; ++k)
      if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) return false;
    i += n;
  }
  return true;
}

bool ReadFdBytes(int fd, std::string* out) {
  if (fd < 0) return false;
#if defined(_WIN32)
  const int copy = _dup(fd);
  std::FILE* f = copy < 0 ? nullptr : _fdopen(copy, "rb");
#else
  std::FILE* f = fdopen(dup(fd), "rb");
#endif
  if (!f) return false;
  char buf[64 * 1024];
  for (size_t n; (n = std::fread(buf, 1, sizeof buf, f)) > 0;) out->append(buf, n);
  const bool ok = !std::ferror(f);
  std::fclose(f);
  return ok;
}

bool EndsWith(const std::string& s, const char* tail) {
  const size_t n = std::char_traits<char>::length(tail);
  return s.size() >= n && s.compare(s.size() - n, n, tail) == 0;
}

bool NameIsH4s(std::string name) {
  for (char& c : name)
    if (c >= 'A' && c <= 'Z') c = char(c - 'A' + 'a');
  return EndsWith(name, ".h4s");
}

// A save's name over the one of its name (a POSIX rename replaces it; elsewhere the old one goes
// first).
bool MoveOver(const std::filesystem::path& from, const std::filesystem::path& to) {
  std::error_code ec;
  std::filesystem::rename(from, to, ec);
  if (!ec) return true;
  std::filesystem::remove(to, ec);
  std::filesystem::rename(from, to, ec);
  return !ec;
}

}  // namespace

// The export as one .zip: `saves_dir` packed into `tmp_path` (the settings then copy it into the
// phone's Downloads); the path when made, "!" and why when not.
extern "C" JNIEXPORT jstring JNICALL Java_games_hazzard_heroes4_HeroesActivity_h4SavesZip(
    JNIEnv* env, jclass, jstring saves_dir, jstring tmp_path) {
  const std::string dir = Utf8(env, saves_dir);
  const std::string out = Utf8(env, tmp_path);
  std::string error;
  if (dir.empty() || out.empty() || !h4::install::ZipFolder(dir, out, &error))
    return JString(env, "!" + (error.empty() ? std::string("no saved games") : error));
  return JString(env, out);
}

// The export as files: each save copied into `tmp_dir` under an ASCII name (the settings publish it
// under the name this returns), one "tmp<TAB>utf8 name" line each; "" when there are none.
extern "C" JNIEXPORT jstring JNICALL Java_games_hazzard_heroes4_HeroesActivity_h4SavesFiles(
    JNIEnv* env, jclass, jstring saves_dir, jstring tmp_dir) {
  namespace fs = std::filesystem;
  const std::string dir = Utf8(env, saves_dir);
  const std::string tmp = Utf8(env, tmp_dir);
  if (dir.empty() || tmp.empty()) return JString(env, "");
  std::error_code ec;
  std::vector<std::string> names;
  for (fs::directory_iterator it(dir, ec), end; !ec && it != end; it.increment(ec)) {
    std::error_code fec;  // this file's (a fresh one: the iterator's ec is another matter)
    if (it->is_regular_file(fec)) names.push_back(it->path().filename().string());
  }
  if (ec) return JString(env, "");
  std::sort(names.begin(), names.end());
  fs::create_directories(tmp, ec);
  std::string listing;
  int n = 0;
  for (const std::string& name : names) {
    const std::string ascii = "save-" + std::to_string(++n) + ".h4s";
    if (!fs::copy_file(fs::path(dir) / name, fs::path(tmp) / ascii, fs::copy_options::overwrite_existing, ec))
      continue;
    const std::string shown = recomp::hle::ansi::GuestToHost(name);
    const std::string display = IsUtf8Text(shown) && !shown.empty() ? shown : ascii;
    listing += ascii + "\t" + display + "\n";
  }
  return JString(env, listing);
}

// The import of one picked file: `name` empty when it is a .zip backup (unpacked aside, its saves
// moved in), else the save's own name (a .h4s the picker handed over, put under that name as GBK).
// "<count>\n<why when it failed>".
extern "C" JNIEXPORT jstring JNICALL Java_games_hazzard_heroes4_HeroesActivity_h4SavesImportFd(
    JNIEnv* env, jclass, jstring saves_dir, jint fd, jstring utf8_name) {
  namespace fs = std::filesystem;
  const std::string dir = Utf8(env, saves_dir);
  const std::string name = Utf8(env, utf8_name);
  if (dir.empty() || fd < 0) return JString(env, "0\nThe saved games' folder is not ready.");
  std::error_code ec;
  if (name.empty()) {
    const std::string aside = dir + ".import";
    fs::remove_all(aside, ec);
    std::string error;
    if (!h4::install::UnzipFd(fd, aside, nullptr, &error)) return JString(env, "0\n" + error);
    int count = 0;
    for (fs::directory_iterator it(aside, ec), end; !ec && it != end; it.increment(ec)) {
      if (!it->is_regular_file(ec)) continue;
      const std::string entry = it->path().filename().string();
      if (!NameIsH4s(entry)) continue;
      if (MoveOver(it->path(), fs::path(dir) / entry)) ++count;
    }
    fs::remove_all(aside, ec);
    if (count == 0) return JString(env, "0\nno saved games in the picked files");
    return JString(env, std::to_string(count) + "\n");
  }
  std::string data;
  if (!ReadFdBytes(fd, &data)) return JString(env, "0\nThe picked file could not be read.");
  // The save's name as the game writes it: GBK on the device.
  std::string raw = recomp::hle::ansi::HostToGuest(name);
  if (raw.empty() || raw == "." || raw == ".." || raw.find('/') != std::string::npos)
    return JString(env, "0\nThe picked file's name is not usable.");
  const fs::path tmp = fs::path(dir) / (".import-" + raw + ".tmp");
  const fs::path target = fs::path(dir) / raw;
  {
    std::FILE* f = std::fopen(tmp.string().c_str(), "wb");
    if (!f) return JString(env, "0\nThe saved games' folder could not be written.");
    const bool ok = std::fwrite(data.data(), 1, data.size(), f) == data.size();
    std::fclose(f);
    if (!ok) {
      fs::remove(tmp, ec);
      return JString(env, "0\nThe saved games' folder could not be written.");
    }
  }
  if (!MoveOver(tmp, target)) {
    fs::remove(tmp, ec);
    return JString(env, "0\ncannot write " + name);
  }
  return JString(env, "1\n");
}
