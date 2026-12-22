#!/bin/bash
# Packs the Linux build (platforms/build.sh linux-x86_64 or linux-arm64) into a folder and a .tar.gz:
#
#   ReHoMM4/ReHoMM4            the game (with the in-app installer)
#   ReHoMM4/lib/libSDL3.so.0   SDL3 (found through the binary's $ORIGIN/lib)
#   ReHoMM4/wings/, <code>.h4p the side panels and the translations built in (platforms/languages.py)
#   ReHoMM4/ReHoMM4.png        the shield icon (assets/icon)
#   ReHoMM4/THIRD_PARTY_NOTICES.txt   the licenses (platforms/notices.py)
#   ReHoMM4/install-desktop-entry.sh   adds it to the desktop's menu (Steam Deck: Desktop Mode)
#
#   platforms/linux/package.sh <build dir> [linux|linux-arm64]
# Also made: the same folder as a single-file AppImage, HeroesIV-linux-<arch>.AppImage
# (platforms/linux/appimage.sh; H4_APPIMAGE=0 skips it).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/platforms/env.sh" "${2:-linux-x86_64}"
B="$1"
ARCH=x86_64; [[ $TARGET == linux-arm64 ]] && ARCH=arm64
OUT="$MOBILE_CACHE/dist"
D="$OUT/ReHoMM4"
rm -rf "$OUT"; mkdir -p "$D/lib"
"$H4_LINUX_LLVM/bin/llvm-strip" --strip-debug -o "$D/ReHoMM4" "$B/heroes4"
chmod 755 "$D/ReHoMM4"
cp -L "$PREFIX/lib/libSDL3.so.0" "$D/lib/libSDL3.so.0"
[[ -d "$MOBILE_CACHE/res/wings" ]] && cp -R "$MOBILE_CACHE/res/wings" "$D/wings"
for p in "$MOBILE_CACHE"/res/*.h4p; do [[ -f "$p" ]] || continue; cp "$p" "$D/"; done  # the translations in the app
cp "$MOBILE_CACHE/res/THIRD_PARTY_NOTICES.txt" "$D/THIRD_PARTY_NOTICES.txt"
bash "$ROOT/assets/icon/icon.sh" linux "$D/ReHoMM4.png" >/dev/null
cat > "$D/install-desktop-entry.sh" <<'SH'
#!/bin/sh
# Adds Heroes IV to the desktop's application menu (from where it is now).
here="$(cd "$(dirname "$0")" && pwd)"
dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$dir"
cat > "$dir/heroes4-rehomm4.desktop" <<EOF2
[Desktop Entry]
Type=Application
Name=ReHoMM4
Comment=Heroes of Might and Magic IV
Exec="$here/ReHoMM4"
Path=$here
Icon=$here/ReHoMM4.png
Categories=Game;StrategyGame;
Terminal=false
EOF2
echo "added: $dir/heroes4-rehomm4.desktop"
SH
chmod 755 "$D/install-desktop-entry.sh"
cat > "$D/README.txt" <<'TXT'
Heroes of Might and Magic IV for Linux and the Steam Deck (ReHoMM4)

Run ./ReHoMM4. The first time it asks for the mod-version game data: put the mod's data
archive (.zip, the version that runs h4mod.exe) anywhere and pick it in the installer; it is
unpacked into ~/.local/share/ReHoMM4/game. An already unpacked mod folder (with h4mod.exe in
it) can also be copied there by hand. Saves and settings go to ~/.local/share/ReHoMM4/player.

Steam Deck: in Desktop Mode, unpack this folder (e.g. to ~/Games), then in Steam: Add a Game >
Add a Non-Steam Game > Browse > ReHoMM4. Back in Game Mode it is in your library. The trackpad
and touch screen move the pointer (Steam's default for non-Steam games), R2/right trackpad click
is the left button.

Language: Steam > the game > Properties > Launch options: --lang=<code> (uk Ukrainian, ...) or --lang=en.
TXT
tar -czf "$OUT/HeroesIV-linux-$ARCH.tar.gz" -C "$OUT" ReHoMM4
echo "$TARGET: $OUT/HeroesIV-linux-$ARCH.tar.gz ($(du -sh "$OUT/HeroesIV-linux-$ARCH.tar.gz" | cut -f1))"
if [[ "${H4_APPIMAGE:-1}" != 0 ]]; then
  bash "$ROOT/platforms/linux/appimage.sh" "$TARGET" ||
    echo "warning: no AppImage (platforms/linux/appimage.sh failed; the .tar.gz is above)"
fi
