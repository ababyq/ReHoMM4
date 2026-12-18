// Terrain and road transitions of a Heroes IV map, ported from the random map generator's
// tools/transitions.py (tishonator/homm4-random-map-generator, GPL-3.0-or-later; the data it
// uses is described in its research/format.md and h4r's decomp/terrain_draw.md).
//
// A tile's `transitions` list the terrains drawn over its edges: [terrain, subtype, maskId,
// maskSet].  maskId indexes TRANSITION_CODES (one shared 93-entry library: 4-digit corner codes,
// thousands = east, hundreds = south, tens = west, ones = north; 3 = both edges at the corner
// covered, 1 / 2 = the edge before / after it, 4 = diagonal neighbour only).  terrains have a
// fixed priority; a tile gets, for every higher-priority terrain T among its 8 neighbours, the
// mask for "neighbours whose priority >= T" split into masks that exist in the library.
// Mask sets: 0-4 water_to_land, 5-9 land_to_water, 10-14 road, 15-19 land (one of five at random).
//
// Road transitions: a road tile draws road 0 ("no road") over edges next to tiles without road;
// a tile without road draws the dominant neighbouring road over corners where both edges have
// it.  Cells outside the map count as road / as the tile's own terrain.
//
// The functions here are pure over (doc.tiles, geometry); app.js calls them after every brush
// stroke on the changed cells plus their 8-neighbours (regionOf).

export const TRANSITION_CODES = [33, 201, 30, 3333, 1233, 300, 3000, 1010, 212, 103, 1203, 1030, 3300, 3102, 3023, 2310, 3, 312, 1003, 2, 2000, 21, 330, 3003, 20, 200, 121, 3103, 3123, 2020, 31, 210, 2101, 2121, 1000, 2010, 2021, 230, 1002, 1, 310, 302, 1200, 120, 12, 2301, 3330, 233, 1210, 3020, 23, 1012, 10, 3303, 3310, 1202, 1230, 2031, 1212, 3120, 3012, 3033, 2001, 1033, 102, 333, 3030, 2100, 100, 3302, 2300, 2030, 202, 3100, 3002, 123, 301, 203, 2120, 1020, 101, 2331, 331, 303, 1023, 2330, 231, 3010, 3312, 400, 4000, 40, 4];
export const TRANSITION_INDEX = new Map(TRANSITION_CODES.map((c, i) => [c, i]));

// screen direction -> [dRow, dCol]; rows run to the screen's lower left, columns lower right
export const TR_DIRS = {
  n: [-1, -1], ne: [-1, 0], e: [-1, 1], se: [0, 1],
  s: [1, 1], sw: [1, 0], w: [1, -1], nw: [0, -1],
};
const WATER = 0;
const RIVERS = [9, 10, 11];
// Low to high.  Water lowest so land blends over shorelines; subtype 0 above subtype 1.
const PRIORITY_ORDER = [
  [0, 1], [0, 0], [11, 0], [9, 0], [10, 0],
  [8, 1], [8, 0], [3, 1], [3, 0], [2, 1], [2, 0], [7, 1], [7, 0], [6, 1], [6, 0],
  [1, 1], [1, 0], [5, 1], [5, 0], [4, 1], [4, 0],
  [12, 0], [13, 0], [14, 0], [15, 0], [16, 0], [17, 0], [18, 0],
];
const PRIORITY = new Map(PRIORITY_ORDER.map((k, i) => [k[0] * 10 + k[1], i]));
const prioOf = (terrain, subtype) => {
  const k = terrain * 10 + (subtype | 0);
  return PRIORITY.has(k) ? PRIORITY.get(k) : (PRIORITY.has(terrain * 10) ? PRIORITY.get(terrain * 10) : 0);
};

function cornerCode(has) {
  const digit = (before, after, diag) => (before && after ? 3 : before ? 1 : after ? 2 : diag ? 4 : 0);
  return digit(has.ne, has.se, has.e) * 1000
    + digit(has.se, has.sw, has.s) * 100
    + digit(has.sw, has.nw, has.w) * 10
    + digit(has.nw, has.ne, has.n);
}
function digits(code) { return [Math.floor(code / 1000) % 10, Math.floor(code / 100) % 10, Math.floor(code / 10) % 10, code % 10]; }
function compose(ds) { return ds[0] * 1000 + ds[1] * 100 + ds[2] * 10 + ds[3]; }

// Split a corner code into the fewest masks that exist in the library.
export function splitCode(code) {
  if (code === 0) return [];
  if (TRANSITION_INDEX.has(code)) return [code];
  const ds = digits(code);
  const corners = [0, 1, 2, 3].filter((i) => ds[i]);
  let best = null;
  const labels = new Array(corners.length).fill(0);
  const rec = (k) => {
    if (k === corners.length) {
      const groups = new Map();
      corners.forEach((corner, j) => {
        const lab = labels[j];
        if (!groups.has(lab)) groups.set(lab, []);
        groups.get(lab).push(corner);
      });
      const parts = [];
      for (const g of groups.values()) {
        const d = [0, 0, 0, 0];
        for (const i of g) d[i] = ds[i];
        const c = compose(d);
        if (!TRANSITION_INDEX.has(c)) return;
        parts.push(c);
      }
      if (!best || parts.length < best.length) best = parts;
      return;
    }
    for (let lab = 0; lab <= k; lab++) { labels[k] = lab; rec(k + 1); }
  };
  rec(0);
  if (!best) throw new Error('cannot split transition code ' + code);
  return best.sort((a, b) => a - b);
}

function family(tileTerrain, overTerrain) {
  const tileWater = tileTerrain === WATER || RIVERS.includes(tileTerrain);
  const overWater = overTerrain === WATER;
  if (tileWater && !overWater) return 5;
  if (!tileWater && (overWater || RIVERS.includes(overTerrain))) return 0;
  if (tileWater) return 0;
  return 15;
}

function tileGetter(doc, G, level) {
  const base = (level | 0) * G.per;
  return (r, c) => {
    if (r < 0 || r >= G.N || c < G.first[r] || c >= G.end[r]) return null;
    return doc.tiles[base + G.off[r] + (c - G.first[r])];
  };
}

// Recompute the terrain transitions of the tiles in `region` (an iterable of [row, col]).
export function recomputeTerrain(doc, G, level, region, rng = Math.random) {
  const at = tileGetter(doc, G, level);
  for (const [r, c] of region) {
    const t = at(r, c);
    if (!t) continue;
    const own = prioOf(t.terrain, t.subtype);
    const nb = {};
    for (const d in TR_DIRS) {
      const [dr, dc] = TR_DIRS[d];
      const n = at(r + dr, c + dc);
      nb[d] = n ? prioOf(n.terrain, n.subtype) : own;
    }
    const trans = [];
    const seen = new Set(Object.values(nb));
    const levels = [...seen].filter((v) => v > own).sort((a, b) => a - b);
    for (const p of levels) {
      const has = {};
      for (const d in nb) has[d] = nb[d] >= p;
      const [terrain, subtype] = PRIORITY_ORDER[p];
      const fam = family(t.terrain, terrain);
      const ms = fam + Math.floor(rng() * 5);
      for (const code of splitCode(cornerCode(has))) {
        if (trans.length >= 12) break;
        trans.push([terrain, subtype, TRANSITION_INDEX.get(code), ms]);
      }
    }
    t.transitions = trans;
  }
}

const ROAD_CORNERS = [['ne', 'se', 'e'], ['se', 'sw', 's'], ['sw', 'nw', 'w'], ['nw', 'ne', 'n']];

function roadDigitOnRoad(before, after, diag) {
  if (!diag) return 0;
  if (before && after) return 3;
  if (before) return 1;
  if (after) return 2;
  return 0;
}

// The [road, code] a tile needs, or null.
function roadCode(at, r, c) {
  const t = at(r, c);
  const road = {};
  for (const d in TR_DIRS) {
    const [dr, dc] = TR_DIRS[d];
    const n = at(r + dr, c + dc);
    road[d] = n ? n.road : -1;
  }
  if (t.road) {
    const none = {};
    for (const d in road) none[d] = road[d] === 0;
    const ds = ROAD_CORNERS.map(([a, b, g]) => roadDigitOnRoad(none[a], none[b], none[g]));
    const code = compose(ds);
    return code ? [0, code] : null;
  }
  const kinds = Object.values(road).filter((v) => v > 0);
  if (!kinds.length) return null;
  const counts = new Map();
  for (const v of kinds) counts.set(v, (counts.get(v) || 0) + 1);
  let kind = kinds[0], best = -1;
  for (const [v, n] of counts) if (n > best) { best = n; kind = v; }
  const has = {};
  for (const d in road) has[d] = road[d] === kind || road[d] === -1;
  const ds = ROAD_CORNERS.map(([a, b]) => (has[a] && has[b] ? 3 : 0));
  const code = compose(ds);
  return code ? [kind, code] : null;
}

// Recompute the road transitions of the tiles in `region`.
export function recomputeRoads(doc, G, level, region, rng = Math.random) {
  const at = tileGetter(doc, G, level);
  for (const [r, c] of region) {
    const t = at(r, c);
    if (!t) continue;
    const rc = roadCode(at, r, c);
    const out = [];
    if (rc) {
      const [kind, code] = rc;
      for (const part of splitCode(code)) {
        if (out.length >= 12) break;
        out.push([kind, TRANSITION_INDEX.get(part), 10 + Math.floor(rng() * 5)]);
      }
    }
    t.roadTransitions = out;
  }
}

// A rock tile (rock 1 = cave / 2 = stone wall) standing next to any different rock value (open
// ground, the other wall style, or the map edge) uses its rock transition edge.
export function rockTransitionAt(at, r, c) {
  const t = at(r, c);
  if (!t || !t.rock) return 0;
  for (const d in TR_DIRS) {
    const [dr, dc] = TR_DIRS[d];
    const n = at(r + dr, c + dc);
    if (!n || n.rock !== t.rock) return 1;
  }
  return 0;
}

// Recompute rock transitions in `region` (call with the region plus its neighbours).
export function recomputeRocks(doc, G, level, region) {
  const at = tileGetter(doc, G, level);
  for (const [r, c] of region) {
    const t = at(r, c);
    if (t) t.rockTransition = rockTransitionAt(at, r, c);
  }
}

// Cells of `cells` ([row, col]) plus their neighbours within `radius` (default 1): the tiles whose
// transitions can change when the cells themselves change.
export function regionAround(cells, radius = 1) {
  const seen = new Set();
  const out = [];
  for (const [r, c] of cells) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const k = (r + dr) + ',' + (c + dc);
        if (!seen.has(k)) { seen.add(k); out.push([r + dr, c + dc]); }
      }
    }
  }
  return out;
}
