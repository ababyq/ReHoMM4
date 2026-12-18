#!/usr/bin/env python3
"""The installer's backdrop: a collage of every combat creature (the bestiary) behind the import page.

Built from the sprites extract_bestiary.py leaves in .cache/bestiary/ (run it first). Writes:
  .cache/install_bg/preview.jpg          the picture as it was composed (for looking at)
  h4/art/install_bg.h4bg                 what h4/src/install/installer.cpp embeds:
      "H4BG" u16 width u16 height u16 colours (LE), colours >= 0 RGB triples, zlib(index bytes)
The installer draws it cover-fit, dimmed, behind the page (its own title, words and buttons over it).
"""
import io
import json
import os
import random
import struct
import sys
import zlib

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
BESTIARY = os.path.join(ROOT, ".cache", "bestiary")
OUT = os.path.join(ROOT, "h4", "art", "install_bg.h4bg")
PREVIEW = os.path.join(ROOT, ".cache", "install_bg", "preview.jpg")

W, H = 1600, 1000
COLS, ROWS = 12, 6


def vertical_gradient(w, h, top, bottom):
    grad = Image.new("RGB", (1, h))
    px = grad.load()
    for y in range(h):
        t = y / max(1, h - 1)
        px[0, y] = tuple(int(round(top[i] + (bottom[i] - top[i]) * t)) for i in range(3))
    return grad.resize((w, h), Image.BILINEAR)


def radial_glow(w, h, cx, cy, rx, ry, colour, peak):
    sw, sh = 96, 60
    mask = Image.new("L", (sw, sh), 0)
    px = mask.load()
    for y in range(sh):
        for x in range(sw):
            dx = (x / (sw - 1) - cx / w) * w / rx
            dy = (y / (sh - 1) - cy / h) * h / ry
            d = (dx * dx + dy * dy) ** 0.5
            px[x, y] = int(max(0.0, 1.0 - d) ** 2 * 255 * peak)
    mask = mask.resize((w, h), Image.BICUBIC)
    layer = Image.new("RGB", (w, h), colour)
    return layer, mask


def build():
    with open(os.path.join(BESTIARY, "manifest.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    creatures = manifest["creatures"]

    bg = vertical_gradient(W, H, (29, 27, 44), (10, 9, 16))
    for (cx, cy, rx, ry, col, peak) in [
        (W * 0.50, H * 0.22, W * 0.66, H * 0.62, (98, 78, 140), 0.36),
        (W * 0.18, H * 0.80, W * 0.50, H * 0.55, (70, 60, 130), 0.22),
        (W * 0.82, H * 0.80, W * 0.50, H * 0.55, (150, 96, 40), 0.24),
        (W * 0.50, H * 0.50, W * 0.58, H * 0.58, (8, 7, 12), 0.55),
    ]:
        layer, mask = radial_glow(W, H, cx, cy, rx, ry, col, peak)
        bg = Image.composite(layer, bg, mask)
    img = bg.convert("RGBA")

    rnd = random.Random(20261218)
    dust = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dust)
    for _ in range(460):
        x = rnd.randrange(0, W)
        y = rnd.randrange(0, int(H * 0.7))
        a = rnd.randrange(14, 76)
        r = 1 if rnd.random() < 0.82 else 2
        dd.ellipse((x - r, y - r, x + r, y + r), fill=(214, 204, 242, a))
    img = Image.alpha_composite(img, dust)

    margin_l, margin_r = 30, 30
    top, bottom = 26, 26
    cell_w = (W - margin_l - margin_r) / COLS
    cell_h = (H - top - bottom) / ROWS
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for row in range(ROWS):
        y = int(top + row * cell_h + cell_h * 0.66)
        gd.ellipse((W * 0.02, y - 74, W * 0.98, y + 46), fill=(112, 98, 154, 22))
    glow = glow.filter(ImageFilter.GaussianBlur(40))
    img = Image.alpha_composite(img, glow)

    for i, c in enumerate(creatures[: COLS * ROWS]):
        sp = Image.open(os.path.join(BESTIARY, "creatures", c["file"])).convert("RGBA")
        row, col = divmod(i, COLS)
        cx = margin_l + (col + 0.5) * cell_w
        base_y = top + (row + 1) * cell_h - 15
        scale = min((cell_w - 12) / sp.width, (cell_h - 36) / sp.height, 1.0)
        w, h = max(1, round(sp.width * scale)), max(1, round(sp.height * scale))
        sp = sp.resize((w, h), Image.LANCZOS)
        x, y = round(cx - w / 2), round(base_y - h)
        img.alpha_composite(sp, (x, y))

    out = img.convert("RGB")
    out = ImageEnhance.Brightness(out).enhance(0.74)  # the installer overlays its own scrim too
    os.makedirs(os.path.dirname(PREVIEW), exist_ok=True)
    out.save(PREVIEW, "JPEG", quality=88)

    # Palette + zlib indices: small to embed and quick to draw (no image library in the app).
    pal = out.quantize(colors=160, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    indices = pal.tobytes()
    palette = pal.getpalette()[: 160 * 3]
    ncolors = len(palette) // 3
    z = zlib.compress(indices, 9)
    blob = b"H4BG" + struct.pack("<HHH", W, H, ncolors) + bytes(palette[: ncolors * 3]) + z
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "wb") as f:
        f.write(blob)
    print(f"install backdrop {W}x{H}, {ncolors} colours, raw {len(indices)} B, zlib {len(z)} B, "
          f"file {len(blob)} B -> {os.path.relpath(OUT, ROOT)}")
    # the embedding is only right if it decodes to the same picture
    back = Image.frombytes("P", (W, H), zlib.decompress(z))
    back.putpalette(palette)
    back.convert("RGB").save(os.path.join(os.path.dirname(PREVIEW), "decoded.jpg"), quality=88)


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    build()
