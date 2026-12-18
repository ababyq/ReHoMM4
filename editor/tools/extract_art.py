#!/usr/bin/env python3
"""Extract the original game art the editor draws with, from the installed game's .h4r data.

    python editor/tools/extract_art.py [--data <Data dir>] [--out editor/art] [--quality 84]

Writes (git-ignored, like art/ and the wings):
  art/terr/<key>.webp        terrain metatiles (10x10 isometric tiles, 640x352)
  art/obj/<n>.webp           one sprite per editor catalogue model (shadow + frame 0)
  art/manifest.js            window.H4_ART = { terrain: {...}, models: {...} }
  art/preview.html           small page to look at the sprites in a desktop browser

The map itself is never shipped here: the sprites are cut from the user's own game files with
the format notes in .cache/h4r-src (demen1n/h4r, reference only).  Run it once per game data
set; the Android package script copies editor/art into the APK's assets.
"""
import argparse
import json
import os
import re
import struct
import sys
import zlib

from PIL import Image

TILE_W, TILE_H = 64, 32
META = 10

# Archives in the order the game looks resources up (first hit wins), then the mod archives.
ARCHIVES = [
    "x2_override.h4r", "updates.h4r", "storm_override.h4r", "x2.h4r", "storm.h4r",
    "heroes4.h4r", "equi.h4r", "new_mod.h4r", "new.h4r",
]


# ---------------------------------------------------------------- archive

class Archive:
    def __init__(self, path):
        self.path = path
        self.f = open(path, "rb")
        head = self.f.read(8)
        if head[:4] != b"H4R\x05":
            raise ValueError(f"{path}: not an .h4r archive")
        dir_off = struct.unpack_from("<I", head, 4)[0]
        self.f.seek(dir_off)
        d = self.f.read()
        n = struct.unpack_from("<I", d, 0)[0]
        o = 4
        self.entries = {}
        for _ in range(n):
            off, csz, sz, _tm = struct.unpack_from("<IIII", d, o)
            o += 16
            ss = []
            for _ in range(3):
                l = struct.unpack_from("<H", d, o)[0]
                o += 2
                ss.append(d[o:o + l])
                o += l
            o += 4
            name = ss[0].decode("latin1").lower()
            alias = ss[2].decode("latin1").lower()
            if name not in self.entries:
                self.entries[name] = (off, csz, sz, alias or None)

    def blob(self, e):
        off, csz, sz, _alias = e
        self.f.seek(off)
        raw = self.f.read(csz)
        return zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(raw)


class Resources:
    def __init__(self, data_dir):
        self.archives = []
        self.index = {}
        for name in ARCHIVES:
            p = os.path.join(data_dir, name)
            if not os.path.exists(p):
                continue
            a = Archive(p)
            self.archives.append(a)
            for k, e in a.entries.items():
                self.index.setdefault(k, (len(self.archives) - 1, e))

    def names(self, prefix):
        return [k for k in self.index if k.startswith(prefix)]

    def read(self, name):
        name = name.lower()
        for _ in range(8):
            ai, e = self.index[name]
            if e[3] is None:
                return self.archives[ai].blob(e)
            name = e[3]
        raise ValueError(f"alias loop at {name}")


# ---------------------------------------------------------------- paletted layers

class Reader:
    def __init__(self, data, pos=0):
        self.d = data
        self.p = pos

    def take(self, n):
        if n < 0 or self.p + n > len(self.d):
            raise ValueError(f"short read at {self.p:#x} (+{n})")
        b = self.d[self.p:self.p + n]
        self.p += n
        return b

    def u8(self):
        return self.take(1)[0]

    def u16(self):
        return struct.unpack("<H", self.take(2))[0]

    def i32(self):
        return struct.unpack("<i", self.take(4))[0]

    def u32(self):
        return struct.unpack("<I", self.take(4))[0]

    def str16(self):
        return self.take(self.u16()).decode("latin1")


def read_layer(r):
    palette_size = r.u16()
    has_block_alpha = r.u16() != 0
    pal = r.take(3 * palette_size)
    name = r.str16()
    alpha_depth = r.u8()
    left, top, right, bottom = r.i32(), r.i32(), r.i32(), r.i32()
    h = max(0, bottom - top)
    rows = []
    for _ in range(h):
        x0, x1 = r.u16(), r.u16()
        off = r.u32()
        rows.append((x0, x1, off))
    n = (rows[-1][2] + rows[-1][1] - rows[-1][0]) if rows else 0
    pixels = r.take(n)
    alpha = b""
    if alpha_depth >= 4 and n > 0:
        alpha = r.take((n + 1) // 2)
        if has_block_alpha:
            r.take((n + 131) // 128)
    return {
        "name": name, "pal": pal, "left": left, "top": top, "right": right, "bottom": bottom,
        "rows": rows, "pixels": pixels, "alpha": alpha, "key0": alpha_depth == 1,
    }


def layer_draw(l, canvas, cw, ch, ox, oy):
    """Blend layer l over RGBA bytearray canvas, putting the layer's rect at (ox, oy)."""
    pal, pixels, alpha = l["pal"], l["pixels"], l["alpha"]
    key0 = l["key0"]
    for y, (x0, x1, off) in enumerate(l["rows"]):
        cy = oy + y
        if cy < 0 or cy >= ch:
            continue
        for i in range(x1 - x0):
            cx = ox + x0 + i
            if cx < 0 or cx >= cw:
                continue
            k = off + i
            if key0 and pixels[k] == 0:
                continue
            if alpha:
                a = ((alpha[k >> 1] >> (4 * (k & 1))) & 15) * 17
            else:
                a = 255
            if a == 0:
                continue
            p = pixels[k] * 3
            if p + 2 >= len(pal):
                continue
            sr, sg, sb = pal[p + 2], pal[p + 1], pal[p]  # BGR
            o = 4 * (cy * cw + cx)
            da = canvas[o + 3]
            oa = a + da * (255 - a) // 255
            if oa == 0:
                continue
            for c, s in ((0, sr), (1, sg), (2, sb)):
                v = (s * a + canvas[o + c] * da * (255 - a) // 255) // oa
                canvas[o + c] = 255 if v > 255 else v
            canvas[o + 3] = oa


# ---------------------------------------------------------------- terrain metatiles

def column_height(x):
    if x >= TILE_W:
        return 0
    from_edge = min(x, TILE_W - 1 - x)
    return 2 * (from_edge // 2) + 1


def read_metatile(data):
    r = Reader(data)
    tiles = []
    for _ in range(META * META):
        n = r.u32()
        td = r.take(n)
        cols = [r.u32() for _ in range(TILE_W)]
        tiles.append((td, cols))
    psize = r.u32()
    pal = r.take(3 * psize)
    return tiles, pal


def metatile_image(data):
    """The whole 10x10 metatile as an RGBA image: tile (row, col) at (288+(col-row)*32, (row+col)*16)."""
    tiles, pal = read_metatile(data)
    w, h = 2 * META * 32, 2 * META * 16 + 32
    tile = Image.new("RGBA", (TILE_W, TILE_H), (0, 0, 0, 0))
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    for row in range(META):
        for col in range(META):
            td, cols = tiles[row * META + col]
            bx, by = 288 + (col - row) * 32, (row + col) * 16
            tp = tile.load()
            for cx in range(TILE_W):
                dh = column_height(cx)
                top = (TILE_H - dh) // 2
                p = cols[cx]
                cy = 0
                while cy < dh and p < len(td):
                    skip = td[p]
                    p += 1
                    cy += skip
                    if cy >= dh or p >= len(td):
                        break
                    cnt = td[p]
                    p += 1
                    run = td[p:p + cnt]
                    p += cnt
                    for k, idx in enumerate(run):
                        q = idx * 3
                        if q + 2 >= len(pal):
                            continue
                        tp[cx, top + cy + k] = (pal[q + 2], pal[q + 1], pal[q], 255)
                    cy += cnt
            img.alpha_composite(tile, (bx, by))
    return img


# ---------------------------------------------------------------- adventure objects

def read_bits(r, n):
    r.take((n + 7) // 8)


def parse_adv_object(data):
    r = Reader(data)
    version = r.u16()
    fps = r.u8()
    edge = r.u16() if version >= 3 else 0
    width, height = r.u16(), r.u16()
    read_bits(r, width * height)
    if edge == 1:
        read_bits(r, width * (height + 1))
        read_bits(r, (width + 1) * height)
    else:
        read_bits(r, width * height)
    if version >= 6:
        read_bits(r, 2 * width * (height + 1))
        read_bits(r, 2 * (width + 1) * height)
        r.take((width + 1) * (height + 1))
    if version >= 2:
        if r.u16() != 0:
            raise ValueError("type version")
        r.u16()
        r.str16()
        r.u16()
        r.str16()
        r.u16()
        r.str16()
    if version >= 4:
        r.u8()
    if version >= 5 and r.u8():
        r.i32()
        r.i32()
    kind = r.u8()  # 0 overlay, 1 underlay
    r.u16()  # image version
    return parse_actor_sequence(r) + (kind, width, height)


def parse_actor_sequence(r):
    r.u16()  # outer 2 (or 1)
    version = r.u16()
    if version == 3:
        r.take(6)
    elif version > 2:
        raise ValueError(f"sequence version {version}")
    n = r.u16()
    layers = [read_layer(r) for _ in range(n)]
    ox, oy = r.i32(), r.i32()
    if version == 1:
        r.str16()
    base = [l for l in layers if l["name"].lower().startswith("base")]
    shadows = [l for l in layers if l["name"].lower().startswith("shadow")]
    frames = [l for l in layers if not l["name"].lower().startswith("base") and not l["name"].lower().startswith("shadow")]
    return base, shadows, frames, ox, oy


def compose_object(data):
    base, shadows, frames, ox, oy, kind, fw, fh = parse_adv_object(data)
    is_shadow = lambda l: "shadow" in l["name"].lower()
    base_image = [l for l in base if not is_shadow(l)]
    base_shadow = [l for l in base if is_shadow(l)]

    def set_frames(still, anim):
        """Union of every layer in the set; draw `still` plus the first animation frame."""
        all_layers = [l for l in still + anim if l["right"] > l["left"] and l["bottom"] > l["top"]]
        if not all_layers:
            return None
        left = min(l["left"] for l in all_layers)
        top = min(l["top"] for l in all_layers)
        right = max(l["right"] for l in all_layers)
        bottom = max(l["bottom"] for l in all_layers)
        return left, top, right - left, bottom - top

    image_area = set_frames(base_image, frames)
    shadow_area = set_frames(base_shadow, shadows)
    areas = [a for a in (image_area, shadow_area) if a]
    if not areas:
        return None
    # one picture: shadow under the image, the image's first frame over the still base
    left = min(a[0] for a in areas)
    top = min(a[1] for a in areas)
    right = max(a[0] + a[2] for a in areas)
    bottom = max(a[1] + a[3] for a in areas)
    w, h = right - left, bottom - top
    canvas = bytearray(4 * w * h)
    if shadow_area:
        for l in base_shadow + shadows[:1]:
            layer_draw(l, canvas, w, h, l["left"] - left, l["top"] - top)
    for l in base_image + frames[:1]:
        layer_draw(l, canvas, w, h, l["left"] - left, l["top"] - top)
    img = Image.frombuffer("RGBA", (w, h), bytes(canvas), "raw", "RGBA", 0, 1)
    # anchor-relative top-left: area + sequence offset
    return img, left + ox, top + oy, fw, fh


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=r"E:\Game\windows\Heroes4 EQmod\Data")
    ap.add_argument("--repo", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
    ap.add_argument("--out", default=None)
    ap.add_argument("--quality", type=int, default=84)
    args = ap.parse_args()
    repo = os.path.abspath(args.repo)
    out = os.path.abspath(args.out or os.path.join(repo, "editor", "art"))
    os.makedirs(os.path.join(out, "terr"), exist_ok=True)
    os.makedirs(os.path.join(out, "obj"), exist_ok=True)

    cat_src = open(os.path.join(repo, "editor", "data", "catalog.js"), encoding="utf-8").read()
    models = [json.loads('"' + m + '"') for m in re.findall(r'"model":"((?:[^"\\]|\\.)*)"', cat_src)]
    models = list(dict.fromkeys(models))
    print(f"catalog models: {len(models)}")

    res = Resources(args.data)
    print(f"archives: {[os.path.basename(a.path) for a in res.archives]}")

    # terrains
    terrain = {}
    total = 0
    for name in sorted(res.names("terrain.")):
        if not name.endswith(".h4d"):
            continue
        key = name[len("terrain."):-len(".h4d")]
        img = metatile_image(res.read(name))
        fn = "terr/" + re.sub(r"[^a-z0-9.]+", "_", key) + ".webp"
        p = os.path.join(out, fn)
        img.save(p, "WEBP", quality=args.quality, method=4)
        total += os.path.getsize(p)
        terrain[key] = fn
    print(f"terrain: {len(terrain)} metatiles, {total / 1024:.0f} KB")

    # objects
    entries = {}
    total = 0
    fails = []
    for i, model in enumerate(models):
        try:
            data = res.read(f"adv_object.{model}.h4d")
            got = compose_object(data)
        except Exception as e:  # noqa: BLE001
            fails.append((model, str(e)))
            continue
        if got is None:
            fails.append((model, "no layers"))
            continue
        img, ax, ay, fw, fh = got
        fn = f"obj/{i}.webp"
        p = os.path.join(out, fn)
        img.save(p, "WEBP", quality=args.quality, method=4)
        total += os.path.getsize(p)
        entries[model] = {"f": fn, "x": ax, "y": ay, "w": img.width, "h": img.height, "fw": fw, "fh": fh}
        if (i + 1) % 300 == 0:
            print(f"  {i + 1}/{len(models)} objects, {total / 1048576:.1f} MB, {len(fails)} skipped")
    print(f"objects: {len(entries)} sprites, {total / 1048576:.1f} MB, {len(fails)} skipped")
    for m, e in fails[:20]:
        print("  skip", m, "-", e)
    # keep the manifest small: short keys
    manifest = {"terrain": terrain, "models": entries}
    with open(os.path.join(out, "manifest.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by editor/tools/extract_art.py from the game's .h4r archives; do not edit.\n")
        f.write("window.H4_ART = " + json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(f"manifest: {os.path.getsize(os.path.join(out, 'manifest.js')) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
