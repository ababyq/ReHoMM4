#!/bin/bash
# Lifts the game's own exe into h4/generated/ (C++), again whenever anything it depends on changed:
# that exe, symbols/, h4/lifter.manifest or the lifter itself (x86recomp at the pinned commit with
# patches/, rebuilt here first). Their hash is kept in h4/generated/.lift-stamp; a different one
# (or none) means the old output is removed and the exe lifted again. Run by tools/build.sh and
# platforms/build.sh; needs x86recomp set up by tools/build.sh.
#
# The mod builds ship their engine as h4mod.exe beside the retail heroes4.exe (same image layout,
# but its patches keep code in the header page and the raw tail of .text, and rewrite 133 places
# in .text to jump there). main.cpp loads h4mod.exe when it is there, so the lifted code must come
# from the same file: lifting heroes4.exe against a mod install leaves the hooked places with the
# retail bytes, and the first one the game takes (battle start, for one) branches to unlifted code.
#
#   tools/lift.sh            lifts when needed, prints what it did
#   tools/lift.sh --check    exit 1 if h4/generated/ is missing or stale (lifts nothing)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
X="$ROOT/third_party/x86recomp"
LIFT="$X/out/build/release/tools/lifter/recomp_lift"
# Native Windows hosts have an .exe suffix (the Windows desktop target is
# normally cross-built from macOS, where it does not).
[[ -f "$LIFT.exe" ]] && LIFT="$LIFT.exe"
OUT="$ROOT/h4/generated"
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

EXE="heroes4.exe"
[[ -f "$ROOT/game/h4mod.exe" ]] && EXE="h4mod.exe"
[[ -f "$ROOT/game/$EXE" ]] || die "no game/$EXE: run tools/build.sh first"
[[ -d "$X/.git" ]] || die "no third_party/x86recomp: run tools/build.sh first"
# Hash one file with whichever SHA-256 tool the host has. A shell loop, not
# xargs: on Windows hosts xargs is a native .exe and cannot exec the
# extensionless shasum script from device/shims.
hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi
}
hash_stdin() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi
}
stamp() {
  {
    hash_file "$ROOT/game/$EXE"
    hash_file "$ROOT/h4/lifter.manifest"
    hash_file "$LIFT"
    (cd "$ROOT" && find symbols -type f ! -name '*.log' -print0 | LC_ALL=C sort -z |
      while IFS= read -r -d '' f; do hash_file "$f"; done)
  } | hash_stdin | cut -d' ' -f1
}
if [[ "${1:-}" != --check && -x "$LIFT" ]]; then
  want0="$(stamp)"
  if [[ -d "$OUT" && "$(cat "$OUT/.lift-stamp" 2>/dev/null || true)" == "$want0" ]]; then
    echo "lift: h4/generated is up to date"; exit 0
  fi
fi
if [[ "${1:-}" != --check ]]; then
  [[ -x /opt/homebrew/bin/brew ]] && eval "$(/opt/homebrew/bin/brew shellenv)"
  log="$X/out/lift-build.log"; mkdir -p "$X/out"
  (cd "$X" && cmake --preset release && cmake --build --preset release --target recomp_lift) >"$log" 2>&1 ||
    { tail -30 "$log"; die "building recomp_lift failed (log: $log)"; }
fi
[[ -x "$LIFT" ]] || die "no recomp_lift: run tools/build.sh first"

want="$(stamp)"
have="$(cat "$OUT/.lift-stamp" 2>/dev/null || true)"
if [[ -d "$OUT" && "$have" == "$want" ]]; then
  [[ "${1:-}" == --check ]] || echo "lift: h4/generated is up to date"
  exit 0
fi
if [[ "${1:-}" == --check ]]; then
  state="missing or unstamped"; [[ -n "$have" ]] && state="stale (its inputs changed)"
  echo "lift: h4/generated is $state: run tools/lift.sh" >&2
  exit 1
fi
echo "lift: ${have:+inputs changed, }lifting $EXE into h4/generated"
rm -rf "$OUT" "$OUT.tmp"
(cd "$ROOT/h4" && "$LIFT" --exe "../game/$EXE" --symbols ../symbols --out generated.tmp \
  --manifest lifter.manifest >/dev/null) || { rm -rf "$OUT.tmp"; die "recomp_lift failed"; }
mv "$OUT.tmp" "$OUT"
echo "$want" > "$OUT/.lift-stamp"
echo "lift: done ($(ls "$OUT" | wc -l | tr -d ' ') files)"
