// A .zip archive unpacked into a folder: the app's own onboarding (the player picks the archive
// with the system's file picker). Regular files only; a reader, not a general zip library.
#pragma once

#include <cstdint>
#include <functional>
#include <string>

namespace h4::install {

// Extracts `zip` into `dest_dir` (created; its existing files are not touched). Entries are kept
// under dest_dir: absolute paths and ".." are dropped. `progress(done, total)` is called as the
// bytes come out and returns false to stop (a cancel); it may be null. On failure returns false and
// sets *error to a line for the player.
bool UnzipFile(const std::string& zip, const std::string& dest_dir,
               const std::function<bool(uint64_t, uint64_t)>& progress, std::string* error);

// The same, from a file descriptor the app already holds open (Android: the picker's document).
// The descriptor is duplicated; the caller's own stays theirs to close.
bool UnzipFd(int fd, const std::string& dest_dir,
             const std::function<bool(uint64_t, uint64_t)>& progress, std::string* error);

}  // namespace h4::install
