#!/usr/bin/env python3
"""Extract the heroes and creatures of the adventure map for the editor's palette.

    python editor/tools/extract_actors.py [--data <Data dir>] [--out editor/art]

Sources (all from the installed game, reference checkouts in .cache/ only):
  adv_actor.<name>.h4d + actor_sequence.<name>.h4d   the map sprites of heroes and creatures
  layers.portraits.<town>.52.h4d                     the original hero portraits (52x52)
  layers.icons.creatures.52.h4d                      the creatures' icons (52x52)
  text.h4r table.heroes.h4d / table.creatures.h4d    names (GBK), class and sex of the heroes

Writes into the art directory (git-ignored, like the rest of editor/art):
  actors/*.webp            map sprites, with the anchor (feet) position in actors.js
  heroes/*.webp            hero portraits for the palette
  creature_icons/*.webp    creature icons for the palette
  actors.js                window.H4_ACTORS manifest: heroes, specials, creatures, heroList
"""
import argparse
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import extract_art as ea  # noqa: E402

# The game's creature enum, ids 0..73 (see .cache/h4r-src crates/h4-rules/src/creatures.rs).
CREATURES = [
    "air elemental", "archangel", "ballista", "bandit", "behemoth", "beholder", "berserker",
    "black dragon", "bone dragon", "centaur", "cerberus", "champion", "crossbowman", "crusader",
    "cyclops", "venom spawn", "archdevil", "dragon golem", "dwarf", "earth elemental", "efreet",
    "elf", "faerie dragon", "fire elemental", "gargoyle", "genie", "ghost", "gold golem",
    "griffin", "halfling", "harpy", "hydra", "ice demon", "imp", "leprechaun", "mage", "mantis",
    "medusa", "mermaid", "minotaur", "monk", "mummy", "naga", "nightmare", "nomad", "ogre mage",
    "orc", "peasant", "phoenix", "pikeman", "pirate", "satyr", "sea monster", "skeleton",
    "squire", "sprite", "thunderbird", "titan", "troglodyte", "troll", "unicorn", "vampire",
    "waspwort", "water elemental", "white tiger", "wolf", "zombie", "goblin knight",
    "evil sorceress", "gargantuan", "dark champion", "catapult", "frenzied gnasher", "mega dragon",
]
# Some archives spell a few actors differently from the enum; the enum spelling is used when
# both exist (the old one is a second copy of the same creature).
CREATURE_ALIASES = {"crossbowman": ["crossbowman", "crossbow man"], "cerberus": ["cerberus", "cerebus"],
                    "nightmare": ["nightmare", "night mare"], "peasant": ["peasant", "peasants"],
                    "pikeman": ["pikeman", "pikemen"], "mermaid": ["mermaid", "mermaids"]}

TOWNS = ["chaos", "death", "life", "might", "nature", "order"]
# classes: 0 knight, 1 priest, 2 lord, 3 mage, 4 death knight, 5 necromancer, 6 thief,
# 7 sorcerer, 8 archer, 9 druid, 10 barbarian.  The class titles of table.heroes name them.
CLASS_BY_TITLE = {"knight": 0, "priest": 1, "lord": 2, "mage": 3, "death_knight": 4, "death knight": 4,
                  "necromancer": 5, "thief": 6, "sorcerer": 7, "archer": 8, "druid": 9, "barbarian": 10}
# which class a generic hero actor stands for: hero.<town>_<might|magic>_<male|female>
HERO_ACTOR = {"chaos": (6, 7), "death": (4, 5), "life": (0, 1), "might": (10, 11), "nature": (8, 9),
              "order": (2, 3)}
SPECIAL_HEROES = ["archmage", "bard", "baron_tarkin", "dark_priest", "dogwoggle_fighter", "erutan_revol",
                  "graveyard", "mongo", "mysterio_the_magnificent", "spazz_sword", "wizard"]
# the direction a standing sprite faces: toward the viewer (ne,e,se,s,sw,w,nw,n)
SOUTH = 3


# ---------------------------------------------------------------- archive access

class Archives(ea.Resources):
    """extract_art.Resources that also reads gzip streams stored without a compressed size
    (some expansion archives mark those entries with compressed size 0)."""

    def read(self, name):
        name = name.lower()
        for _ in range(8):
            ai, e = self.index[name]
            if e[3] is not None:
                name = e[3]
                continue
            off, csz, sz, _ = e
            a = self.archives[ai]
            if csz:
                return a.blob(e)
            a.f.seek(off)
            import zlib
            d = zlib.decompressobj(16 + zlib.MAX_WBITS)
            return d.decompress(a.f.read())


def read_adv_actor(data):
    r = ea.Reader(data)
    r.u16()
    r.u8()
    r.u16(); r.u16(); r.u16()
    acts = []
    for _ in range(r.u16()):
        name = r.str16()
        fps = r.u8()
        seqs = [r.str16() for _ in range(8)]
        acts.append((name, fps, seqs))
    ox, oy = r.i32(), r.i32()
    r.i32(); r.i32()
    return acts, (ox, oy)


def read_sequence(data):
    r = ea.Reader(data)
    r.u16()
    ver = r.u16()
    if ver == 3:
        r.take(6)
    layers = [ea.read_layer(r) for _ in range(r.u16())]
    ox, oy = r.i32(), r.i32()
    if ver == 1:
        r.str16()
    return layers, (ox, oy)


def compose(layers, frame=0, with_shadow=True):
    """Base layers, the shadow and one frame over each other on the actors' own canvas.
    Returns (image cropped to the opaque bounds, crop_left, crop_top, bounds_left, bounds_top)
    so that an actor-space origin (relative to the sequence bounds' left/top) can be mapped
    into the cropped image."""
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
    if shadow and with_shadow:
        order.append(shadow[min(frame, len(shadow) - 1)])
    if frames:
        order.append(frames[min(frame, len(frames) - 1)])
    for l in order:
        ea.layer_draw(l, canvas, w, h, l["left"] - x0, l["top"] - y0)
    im = Image.frombytes("RGBA", (w, h), bytes(canvas))
    bbox = im.getchannel("A").getbbox()
    if not bbox:
        return None
    return im.crop(bbox), bbox[0], bbox[1], x0, y0


def actor_sprite(res, actor):
    """The standing sprite of one map actor: webp bytes + anchor offsets, or None."""
    key = "adv_actor." + actor + ".h4d"
    if key.lower() not in res.index:
        return None
    acts, (aox, aoy) = read_adv_actor(res.read(key))
    order = []
    for want in ("stand", "wait", "fidget", "base_frame", "hold", "idle"):
        order += [a for a in acts if a[0] == want]
    order += [a for a in acts if a not in order]
    for name, fps, seqs in order:
        for di in (SOUTH, 2, 4, 0, 1, 5, 3, 6, 7):
            seq = seqs[di] if di < len(seqs) else ""
            if not seq:
                continue
            name2 = "actor_sequence." + seq.lower() + ".h4d"
            if name2 not in res.index:
                continue
            try:
                layers, (sox, soy) = read_sequence(res.read(name2))
                res_c = compose(layers)
            except Exception:
                res_c = None
            if res_c is None:
                continue
            im, bl, bt, x0, y0 = res_c
            # feet in the cropped image: origin = bounds.left + seq offset + actor offset
            fx = x0 + sox + aox - bl
            fy = y0 + soy + aoy - bt
            import io
            buf = io.BytesIO()
            im.save(buf, "WEBP", quality=88, method=4)
            return {"webp": buf.getvalue(), "w": im.width, "h": im.height, "x": -fx, "y": -fy,
                    "action": name, "dir": di}
    return None


# ---------------------------------------------------------------- game tables

def decode_gbk(s):
    try:
        return s.encode("latin1").decode("gbk")
    except Exception:
        return s


def read_table_file(path):
    """h4 table: u16 rows, each u16 cols of str16 (latin1 for bytes)."""
    import struct
    d = open(path, "rb").read()
    o = 0
    def u16():
        nonlocal o
        v = struct.unpack_from("<H", d, o)[0]; o += 2; return v
    rows = []
    for _ in range(u16()):
        row = []
        for _ in range(u16()):
            n = u16(); row.append(d[o:o + n].decode("latin1")); o += n
        rows.append(row)
    return rows


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=r"E:\Game\windows\Heroes4 EQmod\Data")
    ap.add_argument("--out", default=os.path.join(here, "..", "art"))
    args = ap.parse_args()
    out = os.path.abspath(args.out)
    res = Archives(args.data)
    os.makedirs(os.path.join(out, "actors"), exist_ok=True)
    os.makedirs(os.path.join(out, "heroes"), exist_ok=True)
    os.makedirs(os.path.join(out, "creature_icons"), exist_ok=True)

    # ---- tables: creature names, hero names/sex/class
    text_arch = os.path.join(args.data, "text.h4r")
    cre_names, hero_rows = {}, {}
    if os.path.exists(text_arch):
        ta = ea.Archive(text_arch)
        if "table.creatures.h4d" in ta.entries:
            for row in read_table_file_bytes(ta.blob(ta.entries["table.creatures.h4d"])):
                if len(row) >= 2 and row[0].lower() not in ("keyword",):
                    cre_names[row[0].lower()] = decode_gbk(row[1])
        if "table.heroes.h4d" in ta.entries:
            for row in read_table_file_bytes(ta.blob(ta.entries["table.heroes.h4d"])):
                if len(row) >= 5 and row[0].lower() != "keyword":
                    hero_rows[row[0].lower()] = row
    rmg = os.path.join(here, "..", "..", ".cache", "rmg-upstream", "data", "portraits.json")
    portrait_id = {}
    if os.path.exists(rmg):
        for i, (kw, _grp) in enumerate(json.load(open(rmg, encoding="utf-8"))):
            portrait_id[kw.lower()] = i

    # ---- hero portraits from layers.portraits.<town>.52.h4d
    import zlib
    def gz_read(name):
        try:
            return res.read(name)
        except KeyError:
            return None

    img = None
    try:
        from PIL import Image as PILImage
    except Exception:
        PILImage = None

    heroes = []          # heroList entries
    specials = {}        # special actor name -> heroList-like meta (palette)
    by_kw = {}
    # icon sheet layers: (name, w, h, rgba)
    def read_sheet(name):
        data = gz_read(name)
        if data is None:
            return {}
        from PIL import Image as PI
        count = int.from_bytes(data[:2], "little"); o = 2
        out = {}
        for _ in range(count):
            nl = int.from_bytes(data[o:o + 2], "little"); o += 2
            nm = data[o:o + nl].decode("latin1"); o += nl
            w = int.from_bytes(data[o:o + 2], "little"); h = int.from_bytes(data[o + 2:o + 4], "little"); o += 4
            # layer header: palette 256*3 bytes, then pixels; see extract_art.read_layer
            raise RuntimeError("unused")
        return out

    # A bitmap group (`layers.*`) = u16 count + layers in the normal h4 layer format; decode
    # with extract_art.read_layer and flatten each layer onto its own rect (offset by -left,-top).
    def sheet_layers(data):
        r = ea.Reader(data)
        out = []
        for _ in range(r.u16()):
            l = ea.read_layer(r)
            w, h = l["right"] - l["left"], l["bottom"] - l["top"]
            if w <= 0 or h <= 0:
                continue
            canvas = bytearray(4 * w * h)
            ea.layer_draw(l, canvas, w, h, 0, 0)
            im = PILImage.frombytes("RGBA", (w, h), bytes(canvas))
            bbox = im.getchannel("A").getbbox()
            if bbox:
                im = im.crop(bbox)
            out.append((l["name"], 0, 0, im))
        return out

    sheet_cache = {}
    for town in TOWNS:
        key = f"layers.portraits.{town}.52.h4d"
        if key not in res.index:
            continue
        data = gz_read(key)
        try:
            layers = sheet_layers(data)
        except Exception as ex:
            print("portrait sheet", town, "failed:", ex)
            continue
        for nm, left, top, im in layers:
            if left != 0 or top != 0:
                pass
            kw = nm.lower()
            row = hero_rows.get(kw)
            cn = decode_gbk(row[1]) if row and len(row) > 1 else nm.title()
            sex_s = (row[2] if row and len(row) > 2 else "male").strip().lower()
            sex = 1 if sex_s == "male" else 0
            title = (row[3] if row and len(row) > 3 else "").strip().lower()
            cls = CLASS_BY_TITLE.get(title, 255)
            file = f"heroes/{town}_{kw.replace(' ', '_')}.webp"
            im.save(os.path.join(out, file), "WEBP", quality=90, method=4)
            h = {"kw": kw, "name": cn, "en": nm, "sex": sex, "cls": cls, "town": town,
                 "portrait": portrait_id.get(kw, 0xFFFF), "file": file}
            by_kw[kw] = h
            heroes.append(h)

    # ---- map actors: hero classes and creatures
    actors = {"heroes": {}, "specials": {}, "creatures": {}}
    preview = []
    for town in TOWNS:
        for kind in ("might", "magic"):
            for sx, sex in (("male", 1), ("female", 0)):
                name = f"hero.{town}_{kind}_{sx}"
                sp = actor_sprite(res, name)
                if sp is None:
                    print("missing actor", name)
                    continue
                cls = HERO_ACTOR[town][0 if kind == "might" else 1]
                fn = f"actors/hero_{cls}_{sex}.webp"
                open(os.path.join(out, fn), "wb").write(sp["webp"])
                actors["heroes"][f"{cls}.{sex}"] = {"f": fn, "x": sp["x"], "y": sp["y"], "w": sp["w"], "h": sp["h"]}
                preview.append((f"{cls}.{sex}", os.path.join(out, fn)))

    specials_meta = []
    for name in SPECIAL_HEROES + ["random hero"]:
        sp = actor_sprite(res, "hero." + name)
        if sp is None:
            sp = actor_sprite(res, name)
        if sp is None:
            print("missing special actor", name)
            continue
        fn = f"actors/special_{name.replace(' ', '_')}.webp"
        open(os.path.join(out, fn), "wb").write(sp["webp"])
        actors["specials"][name] = {"f": fn, "x": sp["x"], "y": sp["y"], "w": sp["w"], "h": sp["h"]}
        preview.append(("s:" + name, os.path.join(out, fn)))
        row = hero_rows.get(name) or hero_rows.get(name.replace("_", " "))
        if row is None and name == "mysterio_the_magnificent":
            row = hero_rows.get("mysterio_the_magnificent")
        info = by_kw.get(name)
        if info is None and row is not None:
            # a special hero with a table row but no portrait layer: no image
            info = None
        specials_meta.append({"actor": name, "name": decode_gbk(row[1]) if row and len(row) > 1 else display_name(name),
                              "kw": info["kw"] if info else name, "portrait": info["portrait"] if info else 0xFFFF,
                              "file": info["file"] if info else None,
                              "cls": info["cls"] if info else 255, "sex": info["sex"] if info else 255,
                              "town": info["town"] if info else None})

    cre_icons = {}
    data = gz_read("layers.icons.creatures.52.h4d")
    if data is not None:
        try:
            for nm, left, top, im in sheet_layers(data):
                cre_icons[nm.lower()] = im
        except Exception as ex:
            print("creature icons failed:", ex)

    for cid, kw in enumerate(CREATURES):
        sp = None
        for alias in CREATURE_ALIASES.get(kw, [kw]):
            sp = actor_sprite(res, alias)
            if sp is not None:
                break
        if sp is None:
            print("missing creature actor", cid, kw)
            continue
        fn = f"actors/c{kw.replace(' ', '_')}.webp"
        open(os.path.join(out, fn), "wb").write(sp["webp"])
        icon = None
        im = cre_icons.get(kw)
        if im is not None:
            icon = f"creature_icons/{cid}.webp"
            im.save(os.path.join(out, icon), "WEBP", quality=92, method=4)
        actors["creatures"][str(cid)] = {"f": fn, "x": sp["x"], "y": sp["y"], "w": sp["w"], "h": sp["h"],
                                         "icon": icon, "name": cre_names.get(kw, display_name(kw)),
                                         "en": display_name(kw)}
        preview.append((str(cid) + ":" + kw, os.path.join(out, fn)))

    # hero actor mapping: class+sex -> generic hero actor; specials by keyword
    for h in heroes:
        h["actor"] = f"{h['cls']}.{h['sex']}" if h["cls"] <= 11 else None
        if h["kw"] in actors["specials"]:
            h["special"] = h["kw"]
    # some table keywords differ from actor names
    for sp in specials_meta:
        row = hero_rows.get(sp["kw"])
        if row is not None and row[0].lower() in actors["specials"]:
            pass
    # link specials to sheet portrait by fuzzy keyword
    for sp in specials_meta:
        if sp["file"] is None:
            alt = {"baron_tarkin": "baron_tarkin", "mongo": "mongo", "erutan_revol": "erutan_revol",
                   "spazz_sword": "spazz_sword", "dark_priest": "dark_priest"}
            pass

    actors["heroList"] = heroes
    actors["specialList"] = specials_meta
    with open(os.path.join(out, "actors.js"), "w", encoding="utf-8") as f:
        f.write("// Generated by editor/tools/extract_actors.py from the game's .h4r archives; do not edit.\n")
        f.write("window.H4_ACTORS = ")
        json.dump(actors, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    # preview sheet for a quick look
    try:
        cols = 12
        cw, ch = 150, 150
        rows_n = (len(preview) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cw, rows_n * ch), (40, 44, 52))
        for i, (label, path) in enumerate(preview):
            im = Image.open(path).convert("RGBA")
            im.thumbnail((cw - 10, ch - 20))
            x = (i % cols) * cw + (cw - im.width) // 2
            y = (i // cols) * ch + (ch - 18 - im.height)
            sheet.paste(im, (x, y), im)
        sheet.save(os.path.join(here, "..", "..", ".cache", "actors_preview.jpg"), quality=82)
    except Exception as ex:
        print("preview failed:", ex)

    print(f"heroes {len(heroes)} (with actor {sum(1 for h in heroes if h.get('actor'))}, special {sum(1 for h in heroes if h.get('special'))}), "
          f"specials {len(specials_meta)}, creatures {len(actors['creatures'])}, preview {len(preview)}")


def read_table_file_bytes(data):
    import struct
    o = 0
    def u16():
        nonlocal o
        v = struct.unpack_from("<H", data, o)[0]; o += 2; return v
    rows = []
    for _ in range(u16()):
        row = []
        for _ in range(u16()):
            n = u16(); row.append(data[o:o + n].decode("latin1")); o += n
        rows.append(row)
    return rows


def display_name(actor):
    return " ".join(w[:1].upper() + w[1:] for w in actor.split(" "))


if __name__ == "__main__":
    main()
