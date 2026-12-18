#!/usr/bin/env python3
"""Extract the creatures' combat sprites and draw the editor's bestiary backdrop.

    python editor/tools/extract_bestiary.py [--data <Data dir>] [--out editor/art/bestiary.webp]
                                            [--sprites .cache/bestiary/creatures] [--quality 84]

Every creature of the game's combat actors (heroes, war machines, missiles and spells left out):
its "base_frame" (standing) sequence's standing frame, from the installed game's .h4r data
(combat_actor.* + actor_sequence.*, the format notes in .cache/h4r-src, reference only; the game
and its art are the user's own).

Writes:
  editor/art/bestiary.webp          all creatures in one picture: the map editor's start page
                                    background (git-ignored like the rest of editor/art, and put
                                    in the APK's assets by the Android package script)
  .cache/bestiary/creatures/<n>.webp  the single sprites (for reuse; not shipped)
  .cache/bestiary/manifest.json       names, sizes, the order of the backdrop
  .cache/bestiary/preview.jpg         a smaller copy of the backdrop to look at

Run it once per game data set, like extract_art.py.
"""
import argparse
import io
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract_art as ea

# combat actors that are not creatures: the hero models, the war machines and battle scenery
NOT_CREATURES = {"ballista", "catapult", "smoke", "test_hero"}

# the direction a standing sprite faces: the three-quarter view toward the viewer's right
SE = 2

COLS, ROWS = 15, 5
WIDTH, HEIGHT = 2560, 1600
MAX_W, MAX_H = 152, 222
LABEL = "Palatino Linotype Bold"          # rasterised here, not shipped
LABEL_FILES = [r"C:\Windows\Fonts\palab.ttf", r"C:\Windows\Fonts\georgiab.ttf",
               r"C:\Windows\Fonts\timesbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"]


# ---------------------------------------------------------------- combat actors

def read_combat(data):
    """combat_actor.h4d: version 5/6, properties, pre/walk/post lengths, 8 direction points
    (version 6), the actions (name, fps, parameter, 8 sequences in ne,e,se,s,sw,w,nw,n)."""
    r = ea.Reader(data)
    ver = r.u16()
    props = [r.u8(), r.u8()]
    r.u16(); r.u16(); r.u16()
    if ver == 6:
        for _ in range(8):
            r.i32(); r.i32(); r.i32()
    acts = []
    for _ in range(r.u16()):
        name = r.str16(); fps = r.u8(); par = r.u8()
        acts.append((name, fps, par, [r.str16() for _ in range(8)]))
    return ver, props, acts


def read_sequence(data):
    """actor_sequence.h4d: outer u16, then the sequence version (3: 6 bytes skipped), the layers,
    the actor-space position and (version 1) a name."""
    r = ea.Reader(data)
    r.u16()
    ver = r.u16()
    if ver == 3:
        r.take(6)
    layers = [ea.read_layer(r) for _ in range(r.u16())]
    r.i32(); r.i32()
    if ver == 1:
        r.str16()
    return layers


def compose(layers, frame=0):
    """The actors' layers over each other on a transparent canvas, as the game's combat view does:
    base layers, the shadow, then the frame; the shadow of a still sequence is at index 0."""
    live = [l for l in layers if l["right"] > l["left"] and l["bottom"] > l["top"]]
    if not live:
        return None
    x0 = min(l["left"] for l in live); y0 = min(l["top"] for l in live)
    x1 = max(l["right"] for l in live); y1 = max(l["bottom"] for l in live)
    w, h = x1 - x0, y1 - y0
    canvas = bytearray(4 * w * h)
    base = sorted((l for l in live if l["name"].startswith("base")),
                  key=lambda l: (not l["name"].startswith("base shadow"), l["name"]))
    shadow = [l for l in live if l["name"].startswith("shadow")]
    frames = [l for l in live if not l["name"].startswith("base") and not l["name"].startswith("shadow")]
    order = list(base)
    if shadow:
        order.append(shadow[min(frame, len(shadow) - 1)])
    if frames:
        order.append(frames[min(frame, len(frames) - 1)])
    for l in order:
        ea.layer_draw(l, canvas, w, h, l["left"] - x0, l["top"] - y0)
    im = Image.frombytes("RGBA", (w, h), bytes(canvas))
    bbox = im.getchannel("A").getbbox()
    return im.crop(bbox) if bbox else None


def creature_sprite(res, actor):
    """The standing frame of one combat actor, or None."""
    key = "combat_actor." + actor + ".h4d"
    if key not in res.index:
        return None
    _, _, acts = read_combat(res.read(key))
    by = {a[0]: a for a in acts}
    # "base_frame": the standing pose (stand.<dir>, one frame); "fidget": the idle animation
    for action in ("base_frame", "fidget", "wait"):
        a = by.get(action)
        if not a:
            continue
        tries = [a[3][SE], a[3][4], a[3][0], a[3][1]] if action == "base_frame" else [a[3][SE], a[3][4], a[3][0], a[3][1]]
        for seq in tries:
            if not seq:
                continue
            name = "actor_sequence." + seq.lower() + ".h4d"
            if name not in res.index:
                continue
            try:
                im = compose(read_sequence(res.read(name)))
            except Exception:
                im = None
            if im is not None:
                return im
    return None


def display_name(actor):
    return " ".join(w[:1].upper() + w[1:] for w in actor.split(" "))


# ---------------------------------------------------------------- backdrop

def load_label_font(size):
    for p in LABEL_FILES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def tracked_width(font, text, track):
    return sum(font.getlength(ch) for ch in text) + track * max(0, len(text) - 1)


def draw_tracked(dr, x, y, text, font, fill, track):
    for ch in text:
        dr.text((x, y), ch, font=font, fill=fill, anchor="ls")
        x += font.getlength(ch) + track


def vertical_gradient(w, h, top, bottom):
    grad = Image.new("RGB", (1, h))
    px = grad.load()
    for y in range(h):
        t = y / max(1, h - 1)
        px[0, y] = tuple(int(round(top[i] + (bottom[i] - top[i]) * t)) for i in range(3))
    return grad.resize((w, h), Image.BILINEAR)


def radial_glow(w, h, cx, cy, rx, ry, colour, peak):
    """A soft ellipse of colour added over the canvas (RGB float-free: a low-res mask scaled up)."""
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


def build_backdrop(entries, out_path, sprites, quality):
    """entries: [(name, image)] already in backdrop order."""
    bg = vertical_gradient(WIDTH, HEIGHT, (31, 29, 44), (12, 11, 18))
    # a cold dusk sky above, warm embers behind the middle rows, dark corners
    for (cx, cy, rx, ry, col, peak) in [
        (WIDTH * 0.50, HEIGHT * 0.30, WIDTH * 0.62, HEIGHT * 0.62, (92, 72, 132), 0.34),
        (WIDTH * 0.50, HEIGHT * 0.78, WIDTH * 0.70, HEIGHT * 0.50, (150, 96, 38), 0.20),
        (WIDTH * 0.50, HEIGHT * 0.50, WIDTH * 0.56, HEIGHT * 0.56, (8, 7, 12), 0.62),
    ]:
        layer, mask = radial_glow(WIDTH, HEIGHT, cx, cy, rx, ry, col, peak)
        bg = Image.composite(layer, bg, mask)
    img = bg.convert("RGBA")

    # faint star dust in the upper sky
    import random
    rnd = random.Random(20261218)
    dust = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dust)
    for _ in range(420):
        x = rnd.randrange(0, WIDTH); y = rnd.randrange(0, int(HEIGHT * 0.62))
        a = rnd.randrange(12, 70); r = 1 if rnd.random() < 0.82 else 2
        dd.ellipse((x - r, y - r, x + r, y + r), fill=(210, 200, 240, a))
    img = Image.alpha_composite(img, dust)

    margin_l, margin_r = 34, 34
    top, bottom = 48, 52
    cell_w = (WIDTH - margin_l - margin_r) / COLS
    cell_h = (HEIGHT - top - bottom) / ROWS
    # a breath of light behind each row so the sprites read against the dark
    glow = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for row in range(ROWS):
        y = int(top + row * cell_h + cell_h * 0.62)
        gd.ellipse((WIDTH * 0.02, y - 92, WIDTH * 0.98, y + 64), fill=(110, 96, 150, 20))
    glow = glow.filter(__import__("PIL.ImageFilter", fromlist=["GaussianBlur"]).GaussianBlur(46))
    img = Image.alpha_composite(img, glow)

    label_size = 21
    track = 1.6
    names = []
    for i, (name, im) in enumerate(entries):
        row, col = divmod(i, COLS)
        cx = margin_l + (col + 0.5) * cell_w
        base_y = top + (row + 1) * cell_h - 44          # the feet rest here
        scale = min(MAX_W / im.width, MAX_H / im.height, 1.0)
        w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
        sp = im.resize((w, h), Image.LANCZOS)
        x, y = round(cx - w / 2), round(base_y - h)
        img.alpha_composite(sp, (x, y))
        names.append((str(i), cx, base_y, name, font_size_for(name, cell_w)))

    dr = ImageDraw.Draw(img)
    # a thin gold rule and a caption under the last row, a faint one above the first
    for (y, alpha) in [(top - 18, 80), (HEIGHT - 30, 110)]:
        dr.line((margin_l + 8, y, WIDTH - margin_r - 8, y), fill=(214, 178, 98, alpha), width=1)
    cap = f"THE BESTIARY  ·  {len(entries)} CREATURES OF THE REVELATION"
    capfont = load_label_font(19)
    cw = tracked_width(capfont, cap, 3.2)
    draw_tracked(dr, (WIDTH - cw) / 2, HEIGHT - 40, cap, capfont, (214, 186, 122, 190), 3.2)

    for (_, cx, base_y, name, size) in names:
        text = name.upper()
        font = load_label_font(size)
        tw = tracked_width(font, text, track)
        draw_tracked(dr, round(cx - tw / 2), base_y + 30, text, font, (214, 198, 162, 232), track)

    out = img.convert("RGB")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    out.save(out_path, "WEBP", quality=quality, method=6)
    return out


def font_size_for(name, cell_w):
    """The name label's size: 21 px, smaller when the text would run into its neighbours."""
    text = name.upper()
    for size in range(21, 13, -1):
        font = load_label_font(size)
        if tracked_width(font, text, 1.6) <= cell_w - 10:
            return size
    return 13


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(os.path.dirname(here))
    ap.add_argument("--data", default=r"E:\Android\game_data\Heroes4 EQmod\Data")
    ap.add_argument("--out", default=os.path.join(here, "..", "art", "bestiary.webp"))
    ap.add_argument("--sprites", default=os.path.join(root, ".cache", "bestiary", "creatures"))
    ap.add_argument("--quality", type=int, default=84)
    args = ap.parse_args()

    res = ea.Resources(args.data)
    actors = sorted(k[len("combat_actor."):-len(".h4d")] for k in res.names("combat_actor."))
    creatures = [a for a in actors if "." not in a and a not in NOT_CREATURES]
    entries, skipped = [], []
    os.makedirs(args.sprites, exist_ok=True)
    for actor in creatures:
        im = creature_sprite(res, actor)
        if im is None:
            skipped.append(actor); continue
        entries.append((display_name(actor), actor, im))
    entries.sort(key=lambda e: e[0].lower())
    print(f"creatures: {len(creatures)} actors, {len(entries)} sprites, skipped {skipped}")
    manifest = []
    for name, actor, im in entries:
        p = os.path.join(args.sprites, actor.replace(" ", "_") + ".webp")
        im.save(p, "WEBP", quality=92, method=4)
        manifest.append({"name": name, "actor": actor, "w": im.width, "h": im.height, "file": os.path.basename(p)})
    os.makedirs(os.path.dirname(args.sprites), exist_ok=True)
    with open(os.path.join(os.path.dirname(args.sprites), "manifest.json"), "w", encoding="utf-8") as f:
        json.dump({"cols": COLS, "rows": ROWS, "width": WIDTH, "height": HEIGHT, "creatures": manifest}, f, ensure_ascii=False, indent=1)

    backdrop = build_backdrop([(n, im) for n, _, im in entries], args.out, args.sprites, args.quality)
    print("backdrop:", args.out, os.path.getsize(args.out), "bytes", backdrop.size)
    prev = backdrop.copy()
    prev.thumbnail((1600, 1000), Image.LANCZOS)
    prev.save(os.path.join(os.path.dirname(args.sprites), "preview.jpg"), quality=88)


if __name__ == "__main__":
    main()
