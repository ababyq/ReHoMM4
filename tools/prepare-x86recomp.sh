#!/usr/bin/env bash
# Stage the runtime sources shared by local and build-server targets.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
X="$ROOT/third_party/x86recomp"
URL=https://github.com/JTM-rootstorm/x86recomp.git
REVISION=1c90fe3a5dad37d0cca551fc9c8ab66a106ede1e

if [[ -f "$X/src/runtime/dispatch.cpp" ]]; then
  # Existing staging trees predate this hook. Preserve other local runtime edits.
  patch="$ROOT/patches/x86recomp-zzzzzzzzzzzzz-guest-message-pump.patch"
  if ! git -C "$X" apply --reverse --check "$patch" 2>/dev/null; then
    # The staging tree may already carry the patch's changes plus further local
    # edits in the same files (which break the hunks' context). Keep it as it is
    # rather than failing the build.
    git -C "$X" apply "$patch" 2>/dev/null ||
      printf 'note: %s does not apply; keeping the staging tree as it is\n' \
        "$(basename "$patch")" >&2
  fi
  # The guest message pump is what makes the game draw and pump at all: a staging
  # tree without it builds a binary that receives the messages but presents nothing.
  # Check it, so a tree that lost the patch fails the build instead of the game.
  git -C "$X" grep -q SetGuestMessagePumpHook -- src/runtime ||
    { printf 'error: %s has no guest message pump (SetGuestMessagePumpHook); re-stage it\n' "$X" >&2
      exit 1; }
  exit 0
fi
git clone -q "$URL" "$X"
git -C "$X" checkout -q "$REVISION"
git -C "$X" apply "$ROOT/patches/x86recomp-h4.patch"
for patch in "$ROOT"/patches/x86recomp-*.patch; do
  [[ "$patch" == */x86recomp-h4.patch ]] || git -C "$X" apply "$patch"
done
