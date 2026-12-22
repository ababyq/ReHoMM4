#!/bin/bash
# Packs a Linux build (platforms/linux/package.sh's dist folder) into a single-file AppImage:
#
#   .cache/outputs/linux-x86_64/dist/HeroesIV-linux-x86_64.AppImage
#   .cache/outputs/linux-arm64/dist/HeroesIV-linux-arm64.AppImage
#
#   platforms/linux/appimage.sh [linux-x86_64|linux-arm64]
#
# The AppImage unpacks to a folder like the .tar.gz one: AppRun starts ReHoMM4 next to its SDL3
# (lib/), the side panels and the translations. appimagetool comes from
# https://github.com/AppImage on first use, cached in .cache/tools/appimage (ARCH picks the
# matching type2 runtime it embeds); the machine building it needs curl and mksquashfs. Running
# the result needs FUSE on the Linux desktop; without it, `--appimage-extract-and-run` unpacks to
# a temporary folder and runs from there.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/platforms/env.sh" "${1:-linux-x86_64}"
ARCH=x86_64; [[ $TARGET == linux-arm64 ]] && ARCH=arm64
APPIMAGE_ARCH=x86_64; [[ $ARCH == arm64 ]] && APPIMAGE_ARCH=aarch64
OUT="$MOBILE_CACHE/dist"
TOOLS="$ROOT/.cache/tools/appimage"
mkdir -p "$TOOLS"
TOOL="$TOOLS/appimagetool-x86_64.AppImage"
fetch() {
  [[ -s "$1" ]] && return 0
  echo "appimage: fetching $(basename "$1")"
  curl -fL --retry 3 --max-time 600 -o "$1" "$2"
}
fetch "$TOOL" "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage"
chmod 755 "$TOOL"
[[ -x "$OUT/ReHoMM4/ReHoMM4" ]] || { echo "no $OUT/ReHoMM4: run platforms/linux/package.sh first" >&2; exit 1; }
D="$OUT/HeroesIV.AppDir"
rm -rf "$D"; mkdir -p "$D"
cp -a "$OUT/ReHoMM4/." "$D/"
cat > "$D/AppRun" <<'SH'
#!/bin/sh
here="$(dirname "$(readlink -f "$0")")"
exec "$here/ReHoMM4" "$@"
SH
chmod 755 "$D/AppRun"
cat > "$D/ReHoMM4.desktop" <<'DESK'
[Desktop Entry]
Type=Application
Name=ReHoMM4
Comment=Heroes of Might and Magic IV
Exec=ReHoMM4
Icon=ReHoMM4
Categories=Game;StrategyGame;
Terminal=false
DESK
cp "$D/ReHoMM4.png" "$D/.DirIcon"
ARCH="$APPIMAGE_ARCH" "$TOOL" --no-appstream --comp zstd "$D" "$OUT/HeroesIV-linux-$ARCH.AppImage"
rm -rf "$D"
echo "$TARGET: $OUT/HeroesIV-linux-$ARCH.AppImage ($(du -sh "$OUT/HeroesIV-linux-$ARCH.AppImage" | cut -f1))"
