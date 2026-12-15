#!/bin/bash
# icon.sh <platform> <out>: the app icon for platforms/build.sh, made from
# rehomm4.png. Its outer canvas is transparent; platform launchers apply
# their own required masks/backgrounds where applicable.
#   ios <dir>        <dir>/Assets.xcassets with AppIcon (1024 px, opaque)
#   android <dir>    <dir>: an adaptive launcher icon (extra res folder, platforms/android/package.sh)
#   macos <file>     AppIcon .icns (16..1024 px, the macOS grid)
#   linux <file>     256 px PNG
#   switch <file>    256 px JPEG (the .nro's icon)
#   web <dir>        <dir>/icon-192.png, icon-512.png (the web app's, transparent) and
#                    apple-touch-icon.png (180 px, opaque: iOS's home screen)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
P="$1"; OUT="$2"
T="$(mktemp -d "${TMPDIR:-/tmp}/h4_icon.XXXXXX")"; trap 'rm -rf "$T"' EXIT
SOURCE="$HERE/rehomm4.png"
[[ -f "$SOURCE" ]] || { echo "missing project icon: $SOURCE" >&2; exit 1; }
resize_icon() { sips -z "$2" "$2" "$SOURCE" --out "$1" >/dev/null; }
case "$P" in
  web)
    resize_icon "$OUT/icon-192.png" 192
    resize_icon "$OUT/icon-512.png" 512
    sips -z 180 180 "$HERE/ios/rehomm4-ios.png" --out "$OUT/apple-touch-icon.png" >/dev/null
    echo "$OUT" ;;
  ios)
    A="$OUT/Assets.xcassets"; rm -rf "$A"; mkdir -p "$A/AppIcon.appiconset"
    # A dedicated opaque square keeps the gold rim inside iOS's rounded
    # launcher mask instead of letting the system crop its outer points.
    sips -z 1024 1024 "$HERE/ios/rehomm4-ios.png" --out "$A/AppIcon.appiconset/icon-1024.png" >/dev/null
    echo '{ "info" : { "author" : "xcode", "version" : 1 } }' > "$A/Contents.json"
    cat > "$A/AppIcon.appiconset/Contents.json" <<'J'
{
  "images" : [ { "filename" : "icon-1024.png", "idiom" : "universal", "platform" : "ios", "size" : "1024x1024" } ],
  "info" : { "author" : "xcode", "version" : 1 }
}
J
    echo "$A" ;;
  android)
    # An adaptive icon (API 26+): the launcher masks it itself (a circle, a squircle...), so the
    # square bitmap's black corners are gone. The round emblem is drawn in the mask's 72 dp circle
    # of a 108 dp canvas, on the art's own dark ground; the legacy mipmaps keep the opaque square
    # for the launchers older than that (they draw no mask).
    rm -rf "$OUT"; mkdir -p "$OUT/mipmap-anydpi-v26" "$OUT/values" "$OUT/drawable-xhdpi" "$OUT/drawable-nodpi"
    for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
      n="${d%:*}"; s="${d#*:}"
      mkdir -p "$OUT/mipmap-$n"
      sips -z "$s" "$s" "$HERE/ios/rehomm4-ios.png" --out "$OUT/mipmap-$n/ic_launcher.png" >/dev/null
    done
    # 108 dp at xxxhdpi (432 px); the emblem 280 px (70 dp) in its middle, transparent around it.
    resize_icon "$T/fg.png" 280
    magick -size 432x432 xc:none "$T/fg.png" -gravity center -composite "$OUT/drawable-nodpi/ic_launcher_fg.png"
    cat > "$OUT/values/ic_launcher_bg.xml" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<resources><color name="ic_launcher_bg">#1A1209</color></resources>
X
    cat > "$OUT/mipmap-anydpi-v26/ic_launcher.xml" <<'X'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_bg" />
    <foreground android:drawable="@drawable/ic_launcher_fg" />
</adaptive-icon>
X
    # The Android TV launcher's banner (320x180 dp, at xhdpi): the emblem and the name.
    resize_icon "$T/banner_fg.png" 360
    swift "$HERE/banner.swift" "$T/banner_fg.png" "$OUT/drawable-xhdpi/banner.png"
    echo "$OUT" ;;
  macos)
    resize_icon "$T/mac.png" 1024
    mkdir -p "$T/i.iconset"
    for s in 16 32 128 256 512; do
      sips -z $s $s "$T/mac.png" --out "$T/i.iconset/icon_${s}x${s}.png" >/dev/null
      sips -z $((s * 2)) $((s * 2)) "$T/mac.png" --out "$T/i.iconset/icon_${s}x${s}@2x.png" >/dev/null
    done
    iconutil -c icns -o "$OUT" "$T/i.iconset"
    echo "$OUT" ;;
  linux)
    resize_icon "$OUT" 256
    echo "$OUT" ;;
  switch)
    resize_icon "$T/sw.png" 256
    sips -s format jpeg -s formatOptions 92 "$T/sw.png" --out "$OUT" >/dev/null
    echo "$OUT" ;;
  *) echo "icon.sh: ios|android|macos|linux|switch <out>" >&2; exit 2 ;;
esac
