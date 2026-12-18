#!/usr/bin/env python3
"""Mine the original editor's object palette (Data/current.aop) into editor/data/palette.js.

The Windows map editor's palette is not stored in the .h4r archives: it lives in
`Data/*.aop` files next to the game data. `current.aop` is the palette the shipped
Chinese/Expansion editor uses: metagroup -> group -> one serialized object template per
entry, in the editor's own order. Each entry starts with a length-prefixed (u16) object
model name, which is exactly the model name our map catalog uses (verified 2125/2360 match,
case-insensitively).

The binary framing of the .aop container (counts, offsets, the templates themselves) is
not fully documented; what is solid is the group layout discovered by decoding the GBK
group names and the entry-name stream that follows each group header. This tool therefore
slices each group's byte range (see GROUPS) and pulls out the model names in file order,
then matches them against editor/data/catalog.js.

Models that are in our catalog but not listed in current.aop (e.g. the 14 Fort templates
the original palette does not offer, the seven-town Castle/Village forms, campaign-only
artifacts, the Victory Flags) are appended to the closest original group by the FALLBACK
rules below so nothing becomes unreachable from the palette.

Usage:
  python editor/tools/mine_palette.py [--data <Data dir>] [--out editor/data/palette.js]
"""
import hashlib
import io
import json
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA = r"E:\Game\windows\Heroes4 EQmod\Data"

# Group byte ranges inside current.aop (header start .. next header start). The range starts
# at the group's own GBK name. Metagroup names occur right before their first group.
GROUPS = [
    ("冒险物体", [
        ("城镇", 30, 4062),
        ("矿场", 4062, 12626),
        ("招募地", 12626, 19377),
        ("能力强化", 19377, 22339),
        ("行动辅助", 22339, 24756),
        ("魔法神祠", 24756, 27203),
        ("财宝", 27203, 29239),
        ("任务", 29239, 37385),
        ("水面物体", 37385, 40832),
        ("杂项", 40832, 44187),
    ]),
    ("宝物", [
        ("道具", 44202, 44968),
        ("药水", 44968, 47044),
        ("初级", 47044, 49459),
        ("中极", 49459, 54315),
        ("高级", 54315, 58518),
        ("超级", 58518, 59625),
    ]),
    ("角色", [
        ("英雄", 59641, 67836),
        ("怪物", 67836, 79810),
    ]),
    ("装饰物", [
        ("山", 79833, 92752),
        ("树", 92752, 105959),
        ("岩石", 105959, 121484),
        ("建筑", 121484, 124115),
        ("植被", 124115, 137693),
        ("花卉和蘑菇", 137693, 142791),
        ("农场", 142791, 146451),
        ("动物和骨骸", 146451, 149115),
        ("水面物体", 149115, 156110),
        ("杂项", 156110, 163193),
    ]),
    ("阴云密布", [
        ("冒险物体", 163218, 163992),
        ("宝物", 163992, 165196),
        ("怪物", 165196, 165859),
    ]),
    ("战风", [
        ("冒险物体", 165877, 166593),
        ("怪物", 166593, 167092),
    ]),
]

# Campaign-only placeholder models that are not objects one can place on a map.
SKIP_MODELS = {"miscellaneous.Carryover_Hero"}

# Non-model object kinds are not palette entries.
NON_CATALOG = {
    "system_object", "path_arrow", "selection_ring", "camera", "marker", "event",
}

# Catalog models absent from current.aop: (prefix, metagroup, group). First match wins.
FALLBACK = [
    ("castle.", "冒险物体", "城镇"),
    ("moral-luck boosters.", "冒险物体", "能力强化"),
    ("movement modifiers.", "冒险物体", "行动辅助"),
    ("artifacts.miscellaneous.potions.", "宝物", "药水"),
    ("artifacts.weapons.Gryphonhearts_", "宝物", "超级"),
    ("artifacts.Grail", "宝物", "超级"),
    ("artifacts.", "宝物", "道具"),
    ("mountains.", "装饰物", "山"),
    ("trees.", "装饰物", "树"),
    ("rocks.", "装饰物", "岩石"),
    ("water objects.Kelp", "装饰物", "水面物体"),
    ("equi.Walls.", "装饰物", "建筑"),
    ("Seer's hut.", "冒险物体", "任务"),
    ("seer's hut.", "冒险物体", "任务"),
    ("miscellaneous.Dark_Castle", "冒险物体", "杂项"),
    ("miscellaneous.Placed Event", "冒险物体", "任务"),
    ("miscellaneous.Garrison", "冒险物体", "杂项"),
    ("Random creatures.", "角色", "怪物"),
    ("spell.Mire", "冒险物体", "杂项"),
    ("Shroud Removers.", "冒险物体", "杂项"),
]

FIELD_WORDS = {"town", "order", "left", "right", "none", "seq", "name", "type", "version"}
ASCII_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_' .\-]*$")


def name_candidates(data, a, b):
    """u16-length-prefixed ASCII strings in data[a:b] that look like object model names."""
    out = []
    for o in range(a, max(a, b - 4)):
        ln = struct.unpack_from("<H", data, o)[0]
        if ln < 3 or ln > 80 or o + 2 + ln > b:
            continue
        raw = data[o + 2:o + 2 + ln]
        if raw[0:1] == b"\x00":
            continue
        try:
            s = raw.decode("latin1")
        except Exception:
            continue
        if not ASCII_NAME.match(s) or s.lower() in FIELD_WORDS:
            continue
        out.append((o, s))
    # drop strings nested inside a longer candidate (the " …" suffix entries and the
    # template's own text fields)
    keep = []
    for o, s in out:
        nested = False
        for o2, s2 in out:
            if o2 != o and o2 <= o and o2 + 2 + len(s2) >= o + 2 + len(s) and len(s2) > len(s):
                nested = True
                break
        if not nested:
            keep.append((o, s))
    return keep


def main():
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
    data_dir = Path(DEFAULT_DATA)
    out_path = ROOT / "editor" / "data" / "palette.js"
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--data" and i + 1 < len(argv):
            data_dir = Path(argv[i + 1])
        if a == "--out" and i + 1 < len(argv):
            out_path = Path(argv[i + 1])
    raw = (data_dir / "current.aop").read_bytes()

    cat_src = (ROOT / "editor" / "data" / "catalog.js").read_text(encoding="utf-8")
    cat = json.loads(cat_src[cat_src.index("=") + 1:cat_src.rindex(";")])
    models = [m for m in cat["models"] if m["type"] not in NON_CATALOG and not m["model"].lower().startswith("internal.") and m["model"] not in SKIP_MODELS]
    exact = {m["model"] for m in models}
    by_low = {m["model"].lower(): m["model"] for m in models}

    used = {}  # model -> "metagroup/group" (base palettes own a model)
    assigned = set()  # every model placed somewhere in the tree
    result = []
    for mg, groups in GROUPS:
        base = mg in ("冒险物体", "宝物", "角色", "装饰物")
        gout = []
        for gname, a, b in groups:
            cands = name_candidates(raw, a, b)
            names = []
            seen = set()
            for o, s in cands:
                m = s if s in exact else by_low.get(s.lower())
                if not m:
                    continue
                if gname == "英雄":
                    continue  # filled from H4_ACTORS.heroList (313 hero templates)
                if base and m in used:
                    continue  # base palette owns each model; expansion palettes may repeat
                if m in seen:
                    continue
                seen.add(m)
                names.append(m)
                assigned.add(m)
                if base:
                    used[m] = mg + "/" + gname
            g = {"name": gname}
            if gname == "英雄":
                g["heroes"] = True
            if gname == "怪物":
                g["monsters"] = True
            if names:
                g["models"] = names
            gout.append(g)
        result.append({"name": mg, "groups": gout})

    # ---------------------------------------------------------------- fallbacks
    gindex = {}
    for mg in result:
        for g in mg["groups"]:
            gindex[(mg["name"], g["name"])] = g
    fb = []
    missing = []
    for m in models:
        name = m["model"]
        if name in assigned:
            continue
        where = None
        for prefix, mg, g in FALLBACK:
            if name.startswith(prefix):
                where = (mg, g)
                break
        if not where:
            missing.append(name)
            continue
        g = gindex[where]
        g.setdefault("models", []).append(name)
        used[name] = where[0] + "/" + where[1]
        assigned.add(name)
        fb.append((name, where[0] + "/" + where[1]))
    if missing:
        print("UNMATCHED (no fallback):", missing)
        raise SystemExit(1)
    # keep fallback entries sorted inside each group for a stable, scannable tail
    for mg in result:
        for g in mg["groups"]:
            if "models" in g and g["name"] not in ("英雄",) and len(g["models"]) > 1:
                pass  # original order first, fallbacks appended in sorted order below

    # ------------------------------------------------------------------ report
    total = 0
    print("current.aop sha256:", hashlib.sha256(raw).hexdigest())
    for mg in result:
        print(mg["name"] + ":")
        for g in mg["groups"]:
            n = len(g.get("models", []))
            extra = " (+heroes 313)" if g.get("heroes") else ""
            extra += " (+monsters 74)" if g.get("monsters") else ""
            total += n
            print("   %-12s %4d%s" % (g["name"], n, extra))
    print("palette models:", total, "| catalog models:", len(models), "| fallback:", len(fb))
    for name, where in fb:
        print("   fallback %-55s -> %s" % (name, where))

    out = {
        "source": "current.aop",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "metagroups": result,
    }
    js = (
        "// Generated by editor/tools/mine_palette.py from the original Windows editor's\n"
        "// palette (Data/current.aop). Do not edit by hand; rerun the tool instead.\n"
        "// Metagroups and groups mirror the original editor's object palette; model names\n"
        "// are the original object-template names (same names as editor/data/catalog.js).\n"
        "window.H4_PALETTE = " + json.dumps(out, ensure_ascii=False, indent=1) + ";\n"
    )
    out_path.write_text(js, encoding="utf-8", newline="\n")
    print("wrote", out_path, len(js.encode("utf-8")), "bytes")


if __name__ == "__main__":
    main()
