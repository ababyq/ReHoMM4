#!/usr/bin/env python3
"""The title menu's two banners (app_ui MenuBanners in ui.cpp): the game's own scroll ribbon
with the app's two big icons standing over it (the map editor's scroll, the settings' wheel).

Sources, both local only:
  the game's Data dir: layers.menu.main.1280.h4d (E:\\Game\\windows\\Heroes4 EQmod\\Data),
    the "Options" button's Release layer: its parchment scroll, with the flames above it
    cleared away (the flames are only above the ribbon; a glow where they touched the top edge
    is repainted from the clean columns either side);
  .cache/menu_icons/map.png and wheel.png: the two icons (their transparent margins cut off).

Writes:
  h4/art/menu_art.h4ma   what h4/src/app_ui/ui.cpp embeds: "H4MA", u8 count, per image
                         u16 w, u16 h, u32 n, zlib(RGBA rows top down), in the order
                         ribbon, map icon, wheel icon
  .cache/menu_art/ribbon.png, map.png, wheel.png   the three images, for looking at
  .cache/menu_art/preview.jpg                      the banners over the title's background
"""
import argparse
import os
import socket
import struct
import sys
import zlib

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
CACHE = os.path.join(ROOT, ".cache", "menu_art")
ICONS = os.path.join(ROOT, ".cache", "menu_icons")
OUT = os.path.join(ROOT, "h4", "art", "menu_art.h4ma")

ICON_H = 256  # stored height of the two icons; the app scales them to its frame
BANNER_W = 264  # the banners' width in design pixels (app_ui::MenuBanners' width)
LABEL_PX = 24   # the labels' font size in design pixels


def warm(r, g, b):
    """A parchment colour (cream, tan, the browns of its edge): red over green over blue,
    and never a flame's orange (which has almost no blue)."""
    return (r >= g - 2 and g >= b - 2 and r - b >= 22 and g <= r * 0.97 + 6
            and b >= r * 0.36 - 2)


def read_layer(res, archive, name):
    d = res.read(archive)
    pos = 0
    n = struct.unpack_from("<H", d, pos)[0]
    pos += 2
    for _ in range(n):
        pal_n, block = struct.unpack_from("<HH", d, pos)
        pos += 4
        pal = []
        for _ in range(pal_n):
            b, g, r = d[pos], d[pos + 1], d[pos + 2]
            pos += 3
            pal.append((r, g, b))
        ln = struct.unpack_from("<H", d, pos)[0]
        pos += 2
        nm = d[pos:pos + ln].decode("latin1")
        pos += ln
        depth = d[pos]
        pos += 1
        left, top, right, bottom = struct.unpack_from("<iiii", d, pos)
        pos += 16
        w, h = right - left, bottom - top
        rows = []
        for _ in range(h):
            x0, x1, off = struct.unpack_from("<HHI", d, pos)
            pos += 8
            rows.append((x0, x1, off))
        pn = rows[-1][2] + (rows[-1][1] - rows[-1][0]) if rows else 0
        pixels = d[pos:pos + pn]
        pos += pn
        alpha = b""
        if depth >= 4 and pn > 0:
            alpha = d[pos:pos + (pn + 1) // 2]
            pos += (pn + 1) // 2
            if block:
                pos += (pn + 131) // 128
        if nm != name:
            continue
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ip = img.load()
        for y, (x0, x1, off) in enumerate(rows):
            for i in range(x1 - x0):
                k = off + i
                idx = pixels[k]
                if depth == 1:
                    if idx == 0:
                        continue
                    a = 255
                else:
                    av = (alpha[k // 2] >> (4 * (k & 1))) & 15
                    if av == 0:
                        continue
                    a = av * 17
                c = pal[idx] if idx < len(pal) else (255, 0, 255)
                ip[x0 + i, y] = (c[0], c[1], c[2], a)
        return img
    raise SystemExit(f"no layer {name!r} in {archive}")


def clean_ribbon(img):
    """The Options button's scroll, flames and their glow removed."""
    W, H = img.size
    px = img.load()

    def top(x):
        # the flames hang above the ribbon's top edge (rows 114-120) over x 90..245: look
        # for the edge below them there; elsewhere from just above the scroll's roll
        start = 114 if 90 <= x <= 245 else 96
        for y in range(start, min(H, 140)):
            r, g, b, a = px[x, y]
            if a >= 240 and warm(r, g, b):
                return y
        return None

    tops = [top(x) for x in range(W)]
    cols = [[list(px[x, y]) for y in range(H)] for x in range(W)]
    for x in range(W):
        t = tops[x]
        if t is None:
            continue
        for y in range(0, t - 6):
            cols[x][y][3] = 0
    # the fireballs' glow crossed the ribbon's top edge at x 96..146: repaint those rows by
    # blending the same rows (relative to the edge) of the clean columns on either side
    tL, tR = tops[95], tops[147]
    for x in range(96, 147):
        t = tops[x]
        tt = (x - 95) / float(147 - 95)
        for d in range(-6, 3):
            y = t + d
            if y < 0 or y >= H:
                continue
            cL, cR = px[95, tL + d], px[147, tR + d]
            aL, aR = cL[3] / 255.0, cR[3] / 255.0
            a = aL + (aR - aL) * tt
            if a <= 0.0:
                cols[x][y] = [0, 0, 0, 0]
                continue
            rgb = [(cL[i] * aL + (cR[i] * aR - cL[i] * aL) * tt) / a for i in range(3)]
            cols[x][y] = [rgb[0], rgb[1], rgb[2], a * 255.0]
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    op = out.load()
    for x in range(W):
        for y in range(H):
            r, g, b, a = cols[x][y]
            op[x, y] = (int(min(255, max(0, round(r)))), int(min(255, max(0, round(g)))),
                        int(min(255, max(0, round(b)))), int(min(255, max(0, round(a)))))
    return out, tops


def trim(img):
    bb = img.getchannel("A").getbbox()
    return img.crop(bb) if bb else img


def icon(path):
    im = Image.open(path).convert("RGBA")
    im = trim(im)
    h = ICON_H
    w = max(1, int(round(im.width * h / float(im.height))))
    return im.resize((w, h), Image.LANCZOS)


def blend(dst, src, x, y):
    """Straight-alpha source-over of RGBA `src` at (x, y)."""
    sp = src.load()
    dp = dst.load()
    W, H = dst.size
    for sy in range(src.height):
        dy = y + sy
        if dy < 0 or dy >= H:
            continue
        for sx in range(src.width):
            dx = x + sx
            if dx < 0 or dx >= W:
                continue
            r, g, b, a = sp[sx, sy]
            if a == 0:
                continue
            dr, dg, db, da = dp[dx, dy]
            sa, da = a / 255.0, da / 255.0
            oa = sa + da * (1.0 - sa)
            if oa <= 0.0:
                continue
            kd, ks = da * (1.0 - sa) / oa, sa / oa
            dp[dx, dy] = (int(round(r * ks + dr * kd)), int(round(g * ks + dg * kd)),
                          int(round(b * ks + db * kd)), int(round(oa * 255)))


def preview(ribbon, map_ic, wheel_ic):
    """The banners as the frame draws them over the title's background (for looking at)."""
    bg_path = os.path.join(CACHE, "menu_art_background.png")
    if os.path.exists(bg_path):
        im = Image.open(bg_path).convert("RGBA")
    else:
        im = Image.new("RGBA", (1280, 1024), (40, 70, 40, 255))
    # the frame is 1280 wide here: MenuBanners at (menu_left+10, 1024-16) in a 1634-wide
    # frame, i.e. x=187 in frame terms; the picture is placed by its bottom-left corner,
    # width = BANNER_W design * 1.16 + 2*6 design * 1.16
    k = 1.16
    RW = int(round(BANNER_W * k + 2 * 6 * k))
    RH = int(round(ribbon.height * RW / float(ribbon.width)))
    ED = int(round(84 * k))
    FOOT = 17 * RH / 75.0
    G = int(round(12 * k))
    cell = int(round(ED + RH - FOOT))
    bottom = 1024 - 16
    n = 2
    top = bottom - (n * cell + (n - 1) * G + int(8 * k))
    x0 = 187 + 10 - 177  # frame x=187 is 1280-wide x=0 in this crop
    labels = []
    for i, (ic, label) in enumerate(((map_ic, "地图编辑器"), (wheel_ic, "设置"))):
        cy0 = top + i * (cell + G)
        ry0 = cy0 + ED - FOOT
        rb = ribbon.resize((RW, RH), Image.LANCZOS)
        blend(im, rb, x0, ry0)
        iw = int(round(ic.width * ED / float(ic.height)))
        icr = ic.resize((iw, ED), Image.LANCZOS)
        blend(im, icr, x0 + (RW - iw) // 2, cy0)
        labels.append((x0 + RW // 2, ry0 + RH * 0.59, label))
    crop = im.crop((0, max(0, top - 20), 520, 1024)).convert("RGB")
    crop = crop.resize((crop.width * 2, crop.height * 2), Image.LANCZOS)
    dr = ImageDraw.Draw(crop)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", int(round(LABEL_PX * k * 2)))
    except Exception:
        font = None
    if font:
        for cx, cy, label in labels:
            tw = dr.textlength(label, font=font)
            ty = (cy - max(0, top - 20)) * 2 - font.size * 0.62
            dr.text((cx * 2 - tw / 2, ty), label, font=font, fill=(42, 22, 6))
    crop.save(os.path.join(CACHE, "preview.jpg"), quality=90)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=r"E:\Game\windows\Heroes4 EQmod\Data")
    ap.add_argument("--icons", default=ICONS)
    args = ap.parse_args()
    os.makedirs(CACHE, exist_ok=True)
    from extract_actors import Archives
    res = Archives(args.data)
    raw = read_layer(res, "layers.menu.main.1280.h4d", "Options_Released")
    print("Options_Released", raw.size)
    ribbon, tops = clean_ribbon(raw)
    ribbon = trim(ribbon)
    map_ic = icon(os.path.join(args.icons, "map.png"))
    wheel_ic = icon(os.path.join(args.icons, "wheel.png"))
    ribbon.save(os.path.join(CACHE, "ribbon.png"))
    map_ic.save(os.path.join(CACHE, "map.png"))
    wheel_ic.save(os.path.join(CACHE, "wheel.png"))
    imgs = [("ribbon", ribbon), ("map", map_ic), ("wheel", wheel_ic)]
    blob = bytearray(b"H4MA")
    blob += struct.pack("<B", len(imgs))
    for name, im in imgs:
        rgba = im.tobytes()
        z = zlib.compress(rgba, 9)
        blob += struct.pack("<HHI", im.width, im.height, len(z)) + z
        print(f"{name:6s} {im.width}x{im.height} raw {len(rgba)} B zlib {len(z)} B")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "wb") as f:
        f.write(blob)
    print(f"menu art {len(blob)} B -> {os.path.relpath(OUT, ROOT)}")
    preview(ribbon, map_ic, wheel_ic)
    print("preview", os.path.join(CACHE, "preview.jpg"))


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    main()
