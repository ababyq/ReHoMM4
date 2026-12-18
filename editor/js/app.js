// ReHoMM4 map editor UI + renderer.
// Runs inside the bundle after h4c.js (classic script, no modules), so the h4c helpers
// (TC, H4Text, loadH4c, saveH4c, newMapDoc, makeObject, setOwner, rowRanges, ...) are in scope.
//
// Coordinates: x = map row (file i32), y = map column (file i32).  The playable cells are a
// diamond: row x holds columns [first, end).  On screen the map is an isometric square:
//   screenX = ox + (y - x) * d,  screenY = oy + (y + x) * d   (d = half tile diagonal in px)
// so every cell is a diamond and neighbouring cells share edges.
(function () {
'use strict';

const $ = (id) => document.getElementById(id);
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const CAT = (window.H4_CATALOG && window.H4_CATALOG.models) ? window.H4_CATALOG : { models: [], heroes: [] };
const canvas = $('map');
const stage = $('stage');
const ctx = canvas.getContext('2d');

/* ================================================================ game art */

// The original adventure-map pictures: terrain metatiles and object sprites cut from the game's
// .h4r archives by editor/tools/extract_art.py into editor/art (window.H4_ART from art/manifest.js).
// Without the art (or before an image has loaded) the renderer falls back to flat diamonds + emoji.
const ART = (window.H4_ART && window.H4_ART.terrain && window.H4_ART.models) ? window.H4_ART : null;
const ART_IMG = new Map();   // manifest path -> Image (._ok once loaded)
const ART_TILE = new Map();  // composed 64x32 tile -> canvas
const TERR_BASE = ['water', 'grass', 'rough', 'swamp', 'lava', 'snow', 'sand', 'dirt', 'subterranean',
  'river.water', 'river.lava', 'river.ice', 'magic.all', 'magic.life', 'magic.order',
  'magic.death', 'magic.chaos', 'magic.nature', 'special.personal_combat'];
const ROAD_RES = ['', 'gravel', 'dirt', 'cobblestone'];

/* ---- original editor palette data + hero/creature actors + passability masks ---- */
// data/palette.js (editor/tools/mine_palette.py): the original editor's metagroup/group tree and
// which object model belongs to each group.  art/actors.js (extract_actors.py): hero portraits,
// hero/creature map sprites and creature icons.  data/pass.js (mine_pass.py): the per-cell
// impassable mask of every object model (from the original adv_object data).
const PAL = (window.H4_PALETTE && window.H4_PALETTE.metagroups && window.H4_PALETTE.metagroups.length) ? window.H4_PALETTE : null;
const ACT = (window.H4_ACTORS && window.H4_ACTORS.heroList) ? window.H4_ACTORS : null;
const PASS = (window.H4_PASS && typeof window.H4_PASS === 'object') ? window.H4_PASS : null;
const TOWN_LABEL = { life: '生命', order: '秩序', death: '死亡', chaos: '混乱', nature: '自然', might: '力量' };
const TERRAIN_BLOCKED = { 0: 1, 4: 1, 9: 1, 10: 1 };   // water, lava, river water / lava
const WALK_OVERRIDE = { bridge: 1 };                    // a bridge makes its water cells walkable

function artImage(fn) {
  let im = ART_IMG.get(fn);
  if (!im) {
    im = new Image();
    im._ok = false;
    im.onload = () => { im._ok = true; requestRender(); };
    im.src = 'art/' + fn;
    ART_IMG.set(fn, im);
    return null;
  }
  return im._ok ? im : null;
}

// The pictures a terrain draws with: two alternating variants per base terrain and subtype
// (water .. subterranean), rivers and the dark/order magic terrains; magic.all / life / order
// have a single picture.
function terrKeys(terrain, subtype) {
  if (terrain == null || terrain < 0 || terrain >= TERR_BASE.length) return null;
  const base = TERR_BASE[terrain], sub = ((subtype | 0) & 1) + 1;
  if (terrain <= 8) return [base + '.' + sub + '.1', base + '.' + sub + '.2'];
  if (terrain <= 11 || terrain >= 15) return [base + '.1', base + '.2'];
  return [base];
}
function roadKeys(road) {
  const r = ROAD_RES[road | 0];
  return r ? ['road.' + r + '.1', 'road.' + r + '.2'] : null;
}

// One 64x32 map tile laid out the way the game draws maps without stored transitions: four
// 10x10 metatiles overlap each cell, alternating the two pictures by (block row + block column)
// parity; also how the game's own map editor keeps uniform ground.
function tileImage(keys, row, col) {
  const ir = Math.floor(row / 5), ic = Math.floor(col / 5);
  const r5 = row % 5, c5 = col % 5, par = (ir + ic) & 1;
  const ck = keys.join('|') + '@' + r5 + ',' + c5 + ',' + par;
  let cv = ART_TILE.get(ck);
  if (cv) return cv;
  const ims = [];
  for (let e = 0; e < 2; e++) {
    for (let f = 0; f < 2; f++) {
      const key = keys[(ir + ic + e + f) & 1] || keys[0];
      const fn = ART.terrain[key];
      if (!fn) return null;
      const im = artImage(fn);
      if (!im) return null;
      ims.push({ e, f, im });
    }
  }
  cv = document.createElement('canvas');
  cv.width = 64; cv.height = 32;
  const c2 = cv.getContext('2d');
  for (const { e, f, im } of ims) {
    const r = r5 + 5 * e, c = c5 + 5 * f;   // our map cell inside this 10x10 metatile
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr > 9 || cc < 0 || cc > 9) continue;
        // the neighbour tile's box in the metatile picture, relative to our cell's box
        c2.drawImage(im, 288 + (cc - rr) * 32, (rr + cc) * 16, 64, 32, (dc - dr) * 32, (dr + dc) * 16, 64, 32);
      }
    }
  }
  ART_TILE.set(ck, cv);
  return cv;
}

/* ================================================================ tables */

const COLORS = [
  { v: 0, name: '红', css: '#d94a3d' },
  { v: 1, name: '蓝', css: '#4a7fe0' },
  { v: 2, name: '绿', css: '#3fa34d' },
  { v: 3, name: '橙', css: '#e08a2e' },
  { v: 4, name: '紫', css: '#9a5bd6' },
  { v: 5, name: '青', css: '#2fa8a0' },
  { v: 6, name: '无主', css: '#8a8798' },
];
const ownerCss = (v) => (v != null && COLORS[v]) ? COLORS[v].css : '#8a8798';
const SIZE_LABEL = { 76: '小型', 152: '中型', 228: '大型', 304: '巨型' };
const DIFF_LABEL = ['简单', '普通', '困难', '专家', '不可能'];

const TERRAIN_CSS = ['#2f6f9f', '#4d8a3a', '#8a7a4a', '#4a6b45', '#4a3a3a', '#d8e0e8', '#d9c27a', '#7a5c3a',
  '#3a3f4a', '#3d86b8', '#c2452a', '#a8d8e8', '#7a5fbf', '#5fae6a', '#5f7fcf', '#6a5a78', '#bf5f4a', '#7fae4a', '#6a5a4a'];

const TYPE_LABEL = {
  town: '城镇', random_town: '随机城镇', mine: '矿井', abandoned_mine: '废弃矿井', vein: '矿脉',
  weekly_material_generator: '周期资源点', random_weekly_material_generator: '随机周期资源点',
  material_pile: '资源堆', random_material_pile: '随机资源堆', treasure: '宝箱/资源',
  creature_dwelling: '生物巢穴', random_creature_dwelling: '随机巢穴', random_monster: '随机怪物',
  random_random_monster: '随机怪物', creature_bank: '生物宝库',
  artifact: '宝物', artifact_pile: '宝物堆', random_artifact: '随机宝物', random_potion: '随机药水',
  random_staff: '随机法杖', random_tome: '随机魔法书',
  shrine: '神龛', random_shrine: '随机神龛', magic_gem: '魔法宝石', mana_recharger: '魔法恢复点',
  fountain: '泉水', academy: '学院', arena: '竞技场', coliseum: '角斗场', mercenary_camp: '佣兵营',
  sphinx: '狮身人面像', training_grounds: '训练场', tree_of_knowledge: '知识之树', sacred_grove: '神圣泉',
  sanctuary: '庇护所', blacksmith: '铁匠铺', trading_post: '贸易站', tavern: '酒馆', seers_hut: '先知小屋',
  teacher: '学者', random_teacher: '随机学者', temple: '神庙', random_temple: '随机神庙',
  conservatory: '魔法学院', random_conservatory: '随机魔法学院', mage_guilds: '法师公会',
  school: '技能学院', idol_of_fortune: '幸运图腾', faerie_ring: '仙女环', clover_field: '三叶草地',
  rainbow: '彩虹', oyster: '牡蛎', campfire: '篝火', medicine_wagon: '医疗车', pandoras_box: '潘多拉魔盒',
  cartographer: '制图师', eye_of_the_magi: '法师之眼', hut_of_the_magi: '法师小屋', tower: '驱雾塔',
  blattner_stone: '幸运石',
  border_guard: '边境守卫', border_gate: '边境大门', chain: '锁链', garrison: '驻军', quest_guard: '任务守卫',
  quest_gate: '任务门', keymaster_tent: '钥匙大师', teleporter_entrance: '传送门(入口)',
  teleporter_exit: '传送门(出口)', gateway: '通道', subterranean_gate: '地底之门', ferry: '渡船',
  whirlpool: '漩涡', bridge: '桥', pathfinder: '探路者', movement_booster: '移动增益', lighthouse: '灯塔',
  windmill: '风车', buoy: '浮标', port: '港口', shipyard: '船厂', shipwreck_survivor: '沉船幸存者',
  victory_flag: '胜利旗帜', carryover_hero: '继承英雄', prison: '监狱',
  event_trigger: '事件触发器', sign: '路牌', deletion_marker: '删除标记',
  obelisk: '方尖碑', obelisk_marker: '方尖碑标记',
  decorative: '装饰', nothing: '障碍/围栏', flotsam: '漂浮物', dolphin_school: '海豚', ocean_bottle: '漂流瓶',
  corpse: '尸体',
};

const TYPE_ICON = {
  town: '🏰', random_town: '🏰', mine: '⛏️', abandoned_mine: '⛏️', vein: '⛏️',
  weekly_material_generator: '⛏️', random_weekly_material_generator: '⛏️', material_pile: '💰',
  random_material_pile: '💰', treasure: '🎁', creature_dwelling: '🐉', random_creature_dwelling: '🐉',
  random_monster: '👾', random_random_monster: '👾', creature_bank: '🏛️',
  artifact: '💎', artifact_pile: '💎', random_artifact: '💎', random_potion: '🧪', random_staff: '🪄',
  random_tome: '📖', shrine: '⛩️', random_shrine: '⛩️', magic_gem: '🔮', mana_recharger: '🔮',
  fountain: '⛲', academy: '📚', arena: '⚔️', coliseum: '⚔️', mercenary_camp: '🏕️', sphinx: '🗿',
  training_grounds: '🏋️', tree_of_knowledge: '🌳', sacred_grove: '🌳', sanctuary: '🕊️', blacksmith: '🔨',
  trading_post: '🏪', tavern: '🍺', seers_hut: '🔮', teacher: '🧑‍🏫', random_teacher: '🧑‍🏫', temple: '🛕',
  random_temple: '🛕', conservatory: '🏫', random_conservatory: '🏫', mage_guilds: '🏫', school: '📜',
  idol_of_fortune: '🗿', faerie_ring: '🧚', clover_field: '🍀', rainbow: '🌈', oyster: '🦪', campfire: '🔥',
  medicine_wagon: '🛒', pandoras_box: '📦', cartographer: '🗺️', eye_of_the_magi: '👁️',
  hut_of_the_magi: '🛖', tower: '🗼', blattner_stone: '🍀',
  border_guard: '🛡️', border_gate: '🚧', chain: '⛓️', garrison: '🏯', quest_guard: '🛡️', quest_gate: '🚧',
  keymaster_tent: '⛺', teleporter_entrance: '🌀', teleporter_exit: '🌀', gateway: '🌀',
  subterranean_gate: '🕳️', ferry: '⛴️', whirlpool: '🌪️', bridge: '🌉', pathfinder: '🧭',
  movement_booster: '👢', lighthouse: '🗼', windmill: '🌬️', buoy: '🛟', port: '⚓', shipyard: '🚢',
  shipwreck_survivor: '🧍', victory_flag: '🚩', carryover_hero: '🦸', prison: '🔒',
  event_trigger: '⚡', sign: '🪧', deletion_marker: '💣', obelisk: '🗿', obelisk_marker: '📍',
  decorative: '🌲', nothing: '🧱', flotsam: '🪵', dolphin_school: '🐬', ocean_bottle: '🍾', corpse: '💀',
};

const HERO_CLASS = {
  0: '骑士', 1: '牧师', 2: '领主', 3: '法师', 4: '死亡骑士', 5: '亡灵巫师',
  6: '盗贼', 7: '术士', 8: '射手', 9: '德鲁伊', 10: '野蛮人', 11: '战斗法师', 255: '特殊英雄',
};

const CATS = [
  { id: 'all', name: '全部' },
  { id: 'hero', name: '英雄' },
  { id: 'town', name: '城镇', types: ['town', 'random_town'] },
  { id: 'mine', name: '矿井资源', types: ['mine', 'abandoned_mine', 'vein', 'weekly_material_generator', 'random_weekly_material_generator', 'material_pile', 'treasure', 'random_material_pile'] },
  { id: 'creature', name: '生物巢穴', types: ['creature_dwelling', 'random_creature_dwelling', 'random_monster', 'random_random_monster', 'creature_bank'] },
  { id: 'art', name: '宝物', types: ['artifact', 'artifact_pile', 'random_artifact', 'random_potion', 'random_staff', 'random_tome'] },
  { id: 'magic', name: '魔法增益', types: ['shrine', 'random_shrine', 'magic_gem', 'mana_recharger', 'fountain', 'academy', 'arena', 'coliseum', 'mercenary_camp', 'sphinx', 'training_grounds', 'tree_of_knowledge', 'sacred_grove', 'sanctuary', 'blacksmith', 'trading_post', 'tavern', 'seers_hut', 'teacher', 'random_teacher', 'temple', 'random_temple', 'conservatory', 'random_conservatory', 'mage_guilds', 'school', 'idol_of_fortune', 'faerie_ring', 'clover_field', 'rainbow', 'oyster', 'campfire', 'medicine_wagon', 'pandoras_box', 'cartographer', 'eye_of_the_magi', 'hut_of_the_magi', 'tower', 'blattner_stone'] },
  { id: 'guard', name: '守卫通道', types: ['border_guard', 'border_gate', 'chain', 'garrison', 'quest_guard', 'quest_gate', 'keymaster_tent', 'teleporter_entrance', 'teleporter_exit', 'gateway', 'subterranean_gate', 'ferry', 'whirlpool', 'bridge', 'pathfinder', 'movement_booster', 'lighthouse', 'windmill', 'buoy', 'port', 'shipyard', 'shipwreck_survivor', 'victory_flag', 'carryover_hero', 'prison'] },
  { id: 'event', name: '事件标志', types: ['event_trigger', 'sign', 'deletion_marker'] },
  { id: 'shroud', name: '驱雾方尖碑', types: ['obelisk', 'obelisk_marker'] },
  { id: 'deco', name: '装饰环境', types: ['decorative', 'nothing', 'flotsam', 'dolphin_school', 'ocean_bottle', 'corpse'] },
  { id: 'other', name: '其它' },
];
const EXCLUDED_TYPES = new Set(['system_object', 'path_arrow', 'selection_ring']);
const TYPE_CAT = {};
for (const c of CATS) if (c.types) for (const t of c.types) TYPE_CAT[t] = c.id;

let ALL_ITEMS = [];
let ITEM_BY_KEY = new Map();
let MODEL_ITEM = new Map();      // catalog model name -> palette item
let HERO_ITEMS = [];             // the original heroes (one per portrait / hero keyword)
let CREATURE_ITEMS = [];         // the 74 map creatures (creature ids 0..73)
let PAL_TREE = [];               // [{name, groups: [{name, items}]}], the original editor's tree

function shortModel(model) {
  const parts = String(model || '').split('.');
  return parts.length > 1 ? parts[parts.length - 1] : String(model || '对象');
}

/* ---- army bodies: map heroes and creature stacks ----
   Map object bodies (h4c.js decodeMapBody):
     hero:     [0..1] 09 00 | [2] owner | [3..4] 00 00 | [5] 01 | [6..7] 0a 00 | [8..9] portrait u16
               | [10] class | [11] sex | [12] 00 | ... (name, bio, defaults)
     creature: [0..1] 09 00 | [2] owner | [3..4] 00 00 | [5] 00 | version u16 | kind u16 | count u16
               | artifacts... then more stacks (00 ...) or empty slots (FF); 7 slots in all.
   Creature ids are the game's 0..73 (same order as table.creatures and the creature icons);
   every creature army in the original maps has this same body, only kind / count vary. */
const CREATURE_BODY_HEX = '0900020000000100260096000000ffffffffffff0000000200030073657100000000000000000000000000000000000000000000000000000000000000007f0300000200030073657100000000000000000000000000000000000000000000000000000000000000007f0300000200030073657100000000000000000000000000000000000000000000000000000000000000007f03000000000000ff0000';

function isHeroArmy(o) { return !!(o && o.isArmy && o.raw && o.raw[5] === 1); }

function heroBodyBase() {
  // The catalog's blank hero ("英雄12": class 255, sex 255 = random) is the game's own blank
  // hero body; the same bytes are the prefix of every hero placed in the original maps.
  const cat = (CAT.heroes || []).find((h) => h.cls === 255 && h.sex === 255 && h.body) || (CAT.heroes || [])[0];
  let b = null;
  if (cat && cat.body) b = hexToBytes(cat.body);
  if (!b || b.length < 20) {
    b = new Uint8Array(344);
    b.set([9, 0, 0, 0, 0, 1, 10, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0]);
  }
  return b;
}
function makeHeroBody(cls, sex, portrait) {
  const b = heroBodyBase();
  if (b.length < 20) b = new Uint8Array(344);
  b[2] = 0;                                   // owner, set when placed
  b[8] = (portrait == null ? 0xFFFF : portrait) & 0xFF;
  b[9] = ((portrait == null ? 0xFFFF : portrait) >> 8) & 0xFF;
  b[10] = cls == null ? 0xFF : cls & 0xFF;
  b[11] = sex == null ? 0xFF : sex & 0xFF;
  return b;
}
function heroFields(o) {
  if (!isHeroArmy(o) || o.raw.length < 12) return null;
  return { portrait: o.raw[8] | (o.raw[9] << 8), cls: o.raw[10], sex: o.raw[11] };
}
function makeCreatureBody(kind, count) {
  const b = hexToBytes(CREATURE_BODY_HEX);
  b[2] = 0;                                   // owner, set when placed
  b[8] = kind & 0xFF; b[9] = (kind >> 8) & 0xFF;
  b[10] = count & 0xFF; b[11] = (count >> 8) & 0xFF;
  return b;
}
// The stacks of a creature army body: [{slot, empty, off, v, kind, count}] (up to 7 slots).
function parseStacks(o) {
  const raw = o && o.raw, out = [];
  if (!o || !o.isArmy || !raw || raw.length < 8 || raw[5] === 1) return out;
  let p = 5;
  for (let i = 0; i < 7 && p < raw.length; i++) {
    if (raw[p] === 0xFF) { out.push({ slot: i, empty: true, off: p }); p += 1; continue; }
    if (raw[p] !== 0x00 || p + 7 > raw.length) break;
    const v = raw[p + 1] | (raw[p + 2] << 8), kind = raw[p + 3] | (raw[p + 4] << 8), count = raw[p + 5] | (raw[p + 6] << 8);
    out.push({ slot: i, empty: false, off: p, v, kind, count });
    p += 7;
    if (v >= 1) {
      if (p + 2 > raw.length) break;
      const n = raw[p] | (raw[p + 1] << 8); p += 2;
      for (let k = 0; k < n && p + 2 <= raw.length; k++) {
        const t = raw[p] | (raw[p + 1] << 8); p += 2;
        if (t === 0x7C || t === 0xA6) p += 2;
      }
    }
  }
  return out;
}
function creatureName(kind) {
  const c = ACT && ACT.creatures ? ACT.creatures[kind] : null;
  return c ? c.name : ('生物 #' + kind);
}

// The map sprite (art/actors/*.webp + anchor-relative offsets) drawn for an army object.
// Hero: the generic actor of its class+sex; special heroes through their portrait's actor.
// Creature: the first stack's creature actor.
function heroActor(o) {
  if (!ACT || !isHeroArmy(o)) return null;
  const f = heroFields(o);
  if (!f) return null;
  if (f.cls !== 255) return ACT.heroes[f.cls + '.' + f.sex] || ACT.heroes[f.cls + '.255'] || null;
  const h = f.portrait !== 0xFFFF ? ACT.heroList.find((x) => x.portrait === f.portrait) : null;
  if (h) {
    if (h.actor && ACT.heroes[h.actor]) return ACT.heroes[h.actor];
    if (h.special && ACT.specials[h.special]) return ACT.specials[h.special];
  }
  return null;
}
function creatureActor(o) {
  if (!ACT || !o.isArmy || isHeroArmy(o)) return null;
  const st = parseStacks(o)[0];
  const c = st && !st.empty ? ACT.creatures[st.kind] : null;
  return c || null;
}
function setHeroFields(o, cls, sex, portrait) {
  if (!isHeroArmy(o) || o.raw.length < 12) return;
  o.raw[8] = portrait & 0xFF; o.raw[9] = (portrait >> 8) & 0xFF;
  o.raw[10] = cls & 0xFF; o.raw[11] = sex & 0xFF;
}
function applyHeroFields(o, cls, sex, portrait) {
  if (!isHeroArmy(o) || o.raw.length < 12) return;
  const before = snapObjects();
  setHeroFields(o, cls, sex, portrait);
  pushObjUndo(before);
  markDirty(); updateSelPanel(); requestRender();
}
function applyStack(o, st, kind, count) {
  if (!o.isArmy || !o.raw || st.empty || st.off + 7 > o.raw.length) return;
  const before = snapObjects();
  o.raw[st.off + 3] = kind & 0xFF; o.raw[st.off + 4] = (kind >> 8) & 0xFF;
  o.raw[st.off + 5] = count & 0xFF; o.raw[st.off + 6] = (count >> 8) & 0xFF;
  pushObjUndo(before);
  markDirty(); updateSelPanel(); requestRender();
}

function buildPalette() {
  // reuse the exported containers (window.__h4editor holds references to them)
  ALL_ITEMS.length = 0; ITEM_BY_KEY.clear(); MODEL_ITEM.clear(); HERO_ITEMS.length = 0; CREATURE_ITEMS.length = 0; PAL_TREE.length = 0;
  const add = (it) => { ALL_ITEMS.push(it); ITEM_BY_KEY.set(it.key, it); return it; };
  const models = (CAT.models || []).filter((m) => !EXCLUDED_TYPES.has(m.type));
  for (const m of models) {
    const it = add({
      key: 'm:' + m.model, name: m.model, sub: TYPE_LABEL[m.type] || m.type, icon: TYPE_ICON[m.type] || '⬜',
      thumb: (ART && ART.models[m.model]) ? ('art/' + ART.models[m.model].f) : null,
      type: m.type, count: m.total,
      template: { model: m.model, modelRaw: null, kind: m.kinds, body: m.body, ownerAt: m.ownerAt, isArmy: false, owner: null },
    });
    MODEL_ITEM.set(m.model, it);
  }
  if (ACT) {
    // the original heroes: one palette item per hero (portrait + class + sex), image = portrait
    for (const h of ACT.heroList) {
      const body = bytesToHex(makeHeroBody(h.cls, h.sex, h.portrait));
      const town = TOWN_LABEL[h.town] || h.town || '';
      const cls = HERO_CLASS[h.cls] || ('职业 ' + h.cls);
      const sex = h.sex === 0 ? '女' : h.sex === 1 ? '男' : '';
      HERO_ITEMS.push(add({
        key: 'hero:' + h.kw, name: h.name, sub: [town, cls, sex].filter(Boolean).join(' · '),
        icon: '🦸', thumb: h.file ? ('art/' + h.file) : null, type: 'hero', count: null, hero: h,
        template: { model: '', modelRaw: null, kind: [], body, ownerAt: 2, isArmy: true, owner: null },
      }));
    }
    // the 74 map creatures: Chinese name, creature icon, a one-stack army body
    for (let id = 0; id < 74; id++) {
      const c = ACT.creatures[id];
      if (!c) continue;
      CREATURE_ITEMS.push(add({
        key: 'creature:' + id, name: c.name, sub: '生物 · ' + (c.en || ('#' + id)), icon: '👾',
        thumb: c.icon ? ('art/' + c.icon) : null, type: 'creature', count: null, creature: c,
        template: { model: '', modelRaw: null, kind: [], body: bytesToHex(makeCreatureBody(id, 30)), ownerAt: 2, isArmy: true, owner: null },
      }));
    }
  }
  // The original editor's palette tree (metagroup -> group -> objects).  Groups the original
  // keeps as hero / monster palettes (not object models) are filled from the hero / creature lists.
  if (PAL) {
    for (const mg of PAL.metagroups) {
      const groups = [];
      for (const g of mg.groups) {
        let items;
        if (g.heroes) items = HERO_ITEMS.slice();
        else {
          items = [];
          const seen = new Set();
          for (const n of (g.models || [])) {
            const it = MODEL_ITEM.get(n);
            if (it && !seen.has(it.key)) { seen.add(it.key); items.push(it); }
          }
          if (g.monsters) for (const it of CREATURE_ITEMS) items.push(it);
        }
        groups.push({ name: g.name, items });
      }
      PAL_TREE.push({ name: mg.name, groups });
    }
  } else {
    // fallback when data/palette.js is missing: the old heuristic categories as one tree level
    const byCat = new Map(CATS.map((c) => [c.id, []]));
    for (const it of ALL_ITEMS) {
      let cat = TYPE_CAT[it.type] || 'other';
      if (it.type === 'hero') cat = 'hero';
      if (it.type === 'creature') cat = 'creature';
      if (byCat.has(cat)) byCat.get(cat).push(it);
    }
    PAL_TREE.push({ name: '全部', groups: [...byCat].filter(([, items]) => items.length).map(([id, items]) => ({ name: (CATS.find((c) => c.id === id) || {}).name || id, items })) });
  }
  // search text: names, type label, group names, plus a few aliases players may type
  const ALIAS = { '神祠': '神符 shrine', '神符': '神祠 shrine', '方尖碑': '驱雾 obelisk', '宝物': 'art 宝', '矿': 'mine 矿', '生物': '怪物 creature', '怪物': '生物 creature', '英雄': 'hero', '城镇': '城堡 town', '城堡': '城镇 town' };
  const groupOf = new Map();
  for (const mg of PAL_TREE) for (const g of mg.groups) for (const it of g.items) if (!groupOf.has(it)) groupOf.set(it, mg.name + ' ' + g.name);
  for (const it of ALL_ITEMS) {
    let h = [it.name, it.sub, TYPE_LABEL[it.type] || '', it.type || '', it.template && it.template.model || '', groupOf.get(it) || '', it.hero ? (it.hero.en + ' ' + it.hero.kw + ' ' + (TOWN_LABEL[it.hero.town] || '')) : ''].join(' ');
    for (const k in ALIAS) if (h.includes(k)) h += ' ' + ALIAS[k];
    it.hay = h.toLowerCase();
  }
}

/* ---- extra original-editor tools: road, rock, obstacles, elevation ---- */
// rock 1 = cave wall ("岩壁"), 2 = stone wall ("石壁"), 0 clears it (original "Rock tool")
const ROCK_OPTIONS = [
  { v: 1, name: '岩壁（洞窟）', css: '#0b0a0e' },
  { v: 2, name: '石壁（石质）', css: '#4a443d' },
  { v: 0, name: '清除岩石', css: '' },
];
const OBST_PREFIX_LABEL = { trees: '树木', mountains: '山脉', rocks: '岩石', shrubs: '灌木', flowers: '花卉', Logs: '倒木', Stumps: '树桩', Mushrooms: '蘑菇' };
const OBST_PART_LABEL = {
  Autumn: '秋色', Dead: '枯树', Desert: '沙漠', Grass: '草地', 'Grass rough': '草地·荒地', Lava: '熔岩', Rough: '荒地',
  Sand: '沙地', Snow: '雪地', Subterranean: '地下', Swamp: '沼泽', Swamps: '沼泽', Water: '水域', Pine: '松树',
  'Snow tufts': '雪丛', Vines: '藤蔓', brush: '灌木丛', cactus: '仙人掌', cattails: '香蒲', reeds: '芦苇', subterranean: '地下',
};
const OBST = { families: [], byName: new Map() };
function obstLabel(name) {
  const parts = name.split('.');
  if (parts.length === 1) return OBST_PREFIX_LABEL[parts[0]] || parts[0];
  return (OBST_PREFIX_LABEL[parts[0]] || parts[0]) + ' · ' + (OBST_PART_LABEL[parts[1]] || parts[1]);
}
// The original editor's forest / mountain / other-object brush: every obstacle family of object
// models (variants of one kind of tree, rock, mountain, shrub...) that maps use as scenery.
function buildObstacleFamilies() {
  const map = new Map();
  for (const it of ALL_ITEMS) {
    const tpl = it.template;
    if (!tpl || !tpl.model || tpl.isArmy) continue;
    const mm = /^(trees|shrubs|mountains|rocks|flowers|Logs|Stumps|Mushrooms)\.([^.]+)/.exec(tpl.model);
    if (!mm) continue;
    const base = mm[1];
    const fam = (base === 'flowers' || base === 'Logs' || base === 'Stumps' || base === 'Mushrooms') ? base : base + '.' + mm[2];
    if (!map.has(fam)) map.set(fam, []);
    map.get(fam).push(it);
  }
  const rank = { trees: 0, mountains: 1, rocks: 2, shrubs: 3, flowers: 4, Logs: 5, Stumps: 6, Mushrooms: 7 };
  const names = [...map.keys()].sort((a, b) => {
    const pa = rank[a.split('.')[0]], pb = rank[b.split('.')[0]];
    return (pa - pb) || (a < b ? -1 : a > b ? 1 : 0);
  });
  OBST.families = names.map((name) => ({ name, label: obstLabel(name), items: map.get(name) }));
  OBST.byName = new Map(OBST.families.map((f) => [f.name, f]));
}
const ELEV_STEP = 8, ELEV_MAX_DELTA = 16;   // heights 0..255, corners differ by at most 16
const PAINT_MODES = { terrain: 1, road: 1, rock: 1, obstacle: 1, elevation: 1, erase: 1 };

/* ================================================================ state */

const S = {
  doc: null, G: null, path: null, saveName: '', builtin: false, dirty: false,
  mode: 'select',
  sel: null, moving: false,
  place: null, placeOwner: 'auto',
  terrain: { terrain: 1, subtype: 0, road: 0 },
  brush: 1,
  rockVal: 1,
  obstFamily: 'trees.Grass',
  obstAmount: 35,
  elevDir: 1,
  view: { heights: false, grid: false },
  vg: null,
  level: 0,
  d: 12, ox: 0, oy: 0, fitD: 12,
  undo: [], redo: [],
  maps: [], mapsLoaded: false,
  pal: { mg: 0, grp: 0, q: '', page: 1 },
  pass: false,
  stroke: null,
};
const ptrs = new Map();
let drag = null;
let pinch = null;

/* ================================================================ geometry */

function mapGeom(doc) {
  const N = doc.rules.size;
  const rr = rowRanges(N);
  const first = new Int32Array(N), end = new Int32Array(N), off = new Int32Array(N);
  let per = 0, umin = 1e9, umax = -1e9, vmin = 1e9, vmax = -1e9;
  for (let x = 0; x < N; x++) {
    let a = rr[x][0], b = rr[x][1];
    if (a == null || b == null) { a = 0; b = 0; }
    if (b > a && (a < 0 || b > N)) { a = clamp(a, 0, N); b = clamp(b, 0, N); }
    first[x] = a; end[x] = b; off[x] = per; per += b - a;
    if (b > a) {
      umin = Math.min(umin, a - x); umax = Math.max(umax, b - 1 - x);
      vmin = Math.min(vmin, a + x); vmax = Math.max(vmax, b - 1 + x);
    }
  }
  return { N, first, end, off, per, umin, umax, vmin, vmax };
}

function tileAt(x, y, lv) {
  const G = S.G;
  if (!G || x < 0 || x >= G.N || y < G.first[x] || y >= G.end[x]) return -1;
  return (lv | 0) * G.per + G.off[x] + (y - G.first[x]);
}

function cellOf(x, y) {
  const G = S.G;
  if (!G || x < 0 || x >= G.N) return false;
  return y >= G.first[x] && y < G.end[x];
}

// Height vertices: one more row than tiles (vertexRowRanges); tile (x,y) has the corners
// (x,y) top, (x,y+1) right, (x+1,y+1) bottom, (x+1,y) left.  One byte per vertex, per level.
function vertexGeom(doc) {
  const N = doc.rules.size, vr = vertexRowRanges(N);
  const vf = new Int32Array(N + 1), ve = new Int32Array(N + 1), vo = new Int32Array(N + 1);
  let vper = 0;
  for (let r = 0; r <= N; r++) { vf[r] = vr[r][0]; ve[r] = vr[r][1]; vo[r] = vper; vper += ve[r] - vf[r]; }
  return { N, vf, ve, vo, vper };
}
function vIndex(lv, r, c) {
  const V = S.vg;
  if (!V || r < 0 || r > V.N || c < V.vf[r] || c >= V.ve[r]) return -1;
  return (lv | 0) * V.vper + V.vo[r] + (c - V.vf[r]);
}

function pickCell(px, py) {
  const G = S.G;
  if (!G) return null;
  // 2:1 view: cell (x,y) corner at u = y - x, v = x + y, centre at u = y - x + 1, v = x + y + 1
  const u = (px - S.ox) / S.d, v = 2 * (py - S.oy) / S.d;
  const xc = (v - u) / 2, yc = (v + u - 2) / 2;
  const x0 = Math.floor(xc), y0 = Math.floor(yc);
  let best = null, bd = 1e9;
  for (let ax = -1; ax <= 2; ax++) {
    for (let ay = -1; ay <= 2; ay++) {
      const x = x0 + ax, y = y0 + ay;
      if (!cellOf(x, y)) continue;
      const du = (y - x + 1) - u, dv = (x + y + 1) - v;
      const dd = du * du + dv * dv;
      if (dd < bd) { bd = dd; best = { x, y }; }
    }
  }
  return best;
}

function fitView() {
  if (!S.doc || !S.G) return;
  const G = S.G;
  const W = stage.clientWidth || 800, H = stage.clientHeight || 600;
  // 2:1 board: u = y - x runs umin..umax, v = x + y runs vmin..vmax; a cell is 2d wide and d
  // tall (u spans 2 beyond the cell coordinates, v spans 2 -> d/2 each)
  const uw = G.umax - G.umin + 2, vh = (G.vmax - G.vmin + 2) / 2;
  const d = Math.max(0.8, Math.min(W / uw, H / vh) * 0.96);
  S.fitD = d; S.d = d;
  S.ox = W / 2 - ((G.umin + G.umax + 2) / 2) * d;
  S.oy = H / 2 - ((G.vmin + G.vmax + 2) / 4) * d;
  syncZoomUI();
}

// 底部缩放条：50%–400%（100% = 适应窗口，即 fitView 的 d），每 25% 一个刻度。
const ZOOM_MIN = 50, ZOOM_MAX = 400, ZOOM_STEP = 25;
function clampPct(p) { return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, p)); }
function zoomPct() { return S.fitD ? (S.d / S.fitD) * 100 : 100; }
function minD() { return Math.max(0.8, (S.fitD || 1) * ZOOM_MIN / 100); }
function maxD() { return Math.max(4, (S.fitD || 1) * ZOOM_MAX / 100); }

function syncZoomUI() {
  const fill = $('zoom-fill');
  if (!fill) return;
  const pct = Math.round(clampPct(zoomPct()));
  const f = ((pct - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 100;
  fill.style.width = f.toFixed(2) + '%';
  const thumb = $('zoom-thumb');
  if (thumb) thumb.style.left = f.toFixed(2) + '%';
  const label = $('zoom-pct');
  if (label) label.textContent = pct + '%';
  const tr = $('zoom-track');
  if (tr) { tr.setAttribute('aria-valuenow', String(pct)); tr.setAttribute('aria-valuetext', pct + '%'); }
}

// Sets the zoom to pct% of the fit (100 = fitView's d), keeping the map point at (px, py) (stage CSS
// pixels; default the stage centre) where it is: the zoom bar and its 回到 100% button.
function setZoomPct(pct, px, py) {
  if (!S.doc || !(S.fitD > 0)) return;
  pct = clampPct(+pct || 0);
  const d1 = Math.max(0.05, S.fitD * pct / 100);
  const cx = px === undefined ? (canvas.clientWidth || 800) / 2 : px;
  const cy = py === undefined ? (canvas.clientHeight || 600) / 2 : py;
  if (!(S.d > 0)) S.d = d1;
  else if (Math.abs(d1 - S.d) > 1e-9) { zoomAt(cx, cy, d1 / S.d); return; }
  syncZoomUI();
}

function zoomAt(px, py, factor) {
  const d0 = S.d;
  const d1 = clamp(d0 * factor, minD(), maxD());
  if (d1 === d0) return;
  const k = d1 / d0;
  S.ox = px - (px - S.ox) * k;
  S.oy = py - (py - S.oy) * k;
  S.d = d1;
  syncZoomUI();
  requestRender();
}

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

/* ================================================================ render */

let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function tileClone(t) {
  return {
    terrain: t.terrain, subtype: t.subtype, road: t.road, rock: t.rock, rockTransition: t.rockTransition,
    visibility: t.visibility, transitions: t.transitions.map((x) => x.slice()), roadTransitions: t.roadTransitions.map((x) => x.slice()),
  };
}
function sameTerrain(a, b) {
  return a.terrain === b.terrain && a.subtype === b.subtype && a.road === b.road;
}

function drawRoadDot(cx, cy, d, road) {
  ctx.fillStyle = ['', 'rgba(222,214,196,0.85)', 'rgba(150,104,56,0.95)', 'rgba(190,190,200,0.95)'][road] || 'rgba(200,200,200,0.8)';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1.2, d * 0.2), 0, Math.PI * 2);
  ctx.fill();
}

function drawObject(o, cx, cy, d) {
  const icon = o.isArmy ? (isHeroArmy(o) ? '🦸' : '👾') : (TYPE_ICON[o.kind && o.kind[0] && o.kind[0][1]] || '⬜');
  const s = clamp(d * 1.45, 11, 34);
  const r = Math.min(6, s * 0.24);
  const x = cx - s / 2, y = cy - s / 2;
  const rr = (x0, y0, w, h, rad) => {
    ctx.beginPath();
    ctx.moveTo(x0 + rad, y0);
    ctx.lineTo(x0 + w - rad, y0); ctx.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + rad);
    ctx.lineTo(x0 + w, y0 + h - rad); ctx.quadraticCurveTo(x0 + w, y0 + h, x0 + w - rad, y0 + h);
    ctx.lineTo(x0 + rad, y0 + h); ctx.quadraticCurveTo(x0, y0 + h, x0, y0 + h - rad);
    ctx.lineTo(x0, y0 + rad); ctx.quadraticCurveTo(x0, y0, x0 + rad, y0);
    ctx.closePath();
  };
  rr(x, y, s, s, r);
  ctx.fillStyle = 'rgba(18,17,24,0.86)';
  ctx.fill();
  if (o.ownerAt != null) {
    ctx.strokeStyle = ownerCss(o.owner);
    ctx.lineWidth = Math.max(1.6, s * 0.12);
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(150,146,170,0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.font = `${Math.round(s * 0.66)}px "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  try { ctx.fillText(icon, cx, cy + s * 0.04); } catch (e) { /* ignore */ }
}

/* ---- passability test overlay ---- */
const PASS_MASK_CACHE = new Map();
function passMask(model) {
  if (PASS_MASK_CACHE.has(model)) return PASS_MASK_CACHE.get(model);
  let m = null;
  const hex = PASS && PASS[model];
  const meta = ART && ART.models[model];
  if (hex && meta) m = { w: meta.fw, h: meta.fh, bytes: hexToBytes(hex) };
  PASS_MASK_CACHE.set(model, m);
  return m;
}
// Cells a hero on foot cannot enter: water/lava (rivers included), every cell an object marks
// impassable (its adv_object mask, bit i = cell (i % w, i / w) of the footprint), armies, and
// objects without a mask.  A bridge makes its own cells walkable again over water.
function passabilityMap(level) {
  const G = S.G, doc = S.doc, blocked = new Set();
  const base = level * G.per;
  for (let x = 0; x < G.N; x++) {
    const f = G.first[x], e = G.end[x];
    for (let y = f; y < e; y++) {
      const t = doc.tiles[base + G.off[x] + (y - f)];
      if (t && TERRAIN_BLOCKED[t.terrain]) blocked.add((x << 9) | y);
    }
  }
  for (const o of doc.objects) {
    if (o.level !== level) continue;
    if (o.isArmy) { blocked.add((o.x << 9) | o.y); continue; }
    const m = passMask(o.model);
    const type = o.kind && o.kind[0] ? o.kind[0][1] : '';
    if (!m) { blocked.add((o.x << 9) | o.y); continue; }
    for (let i = 0; i < m.w * m.h; i++) {
      const bx = o.x + (i % m.w), by = o.y + Math.floor(i / m.w);
      if (bx < 0 || by < 0) continue;
      if (m.bytes[i >> 3] & (1 << (i & 7))) blocked.add((bx << 9) | by);
      else if (WALK_OVERRIDE[type]) blocked.delete((bx << 9) | by);
    }
  }
  return blocked;
}

/* ---- rock walls, grid and elevation overlays ---- */
function diamondPath(cx, cy, d) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - d / 2); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d / 2); ctx.lineTo(cx - d, cy);
  ctx.closePath();
}
// Rock (the original rock tool's cave / stone wall): an opaque dark cell; the rock transition marks
// the wall's border against open ground with a lighter rim.
function drawRockOverlay(bx, by, d, t) {
  const cx = bx + d, cy = by + d / 2;
  diamondPath(cx, cy, d);
  ctx.fillStyle = t.rock === 2 ? 'rgba(58,52,45,0.96)' : 'rgba(7,6,10,0.96)';
  ctx.fill();
  if (t.rockTransition) {
    ctx.strokeStyle = t.rock === 2 ? 'rgba(196,174,140,0.8)' : 'rgba(148,138,170,0.8)';
    ctx.lineWidth = Math.max(1.2, d * 0.085);
    diamondPath(cx, cy, d * 0.84);
    ctx.stroke();
  }
}
function drawGridOverlay(bx, by, d) {
  ctx.strokeStyle = 'rgba(255,255,255,0.17)';
  ctx.lineWidth = 1;
  diamondPath(bx + d, by + d / 2, d);
  ctx.stroke();
}

function render() {
  const W = stage.clientWidth, H = stage.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  const cw = Math.max(1, Math.round(W * dpr)), ch = Math.max(1, Math.round(H * dpr));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0f0e14';
  ctx.fillRect(0, 0, W, H);
  if (!S.doc || !S.G) return;
  const doc = S.doc, G = S.G, d = S.d, ox = S.ox, oy = S.oy, lv = S.level;
  const base = lv * G.per;
  // elevation overlay ("高度" button or while the elevation tool is active): tint each cell by the
  // mean height of its four corners and (when zoomed in) print that height
  const showH = !!(S.view.heights && S.vg);
  let hmn = 0, hmx = 0;
  if (showH) {
    const H = doc.heights, baseV = lv * S.vg.vper;
    hmn = 255; hmx = 0;
    for (let i = 0; i < S.vg.vper; i++) { const v = H[baseV + i]; if (v < hmn) hmn = v; if (v > hmx) hmx = v; }
    if (hmx - hmn < 8) { hmn -= 8; hmx += 8; }
  }
  // tiles (2:1: cell (x,y) top corner at ox+(y-x)*d, oy+(x+y)*d/2; a tile is 2d wide, d tall)
  const ux0 = -ox / d - 3, ux1 = (W - ox) / d + 3;
  const vy0 = -oy * 2 / d - 3, vy1 = (H - oy) * 2 / d + 3;
  for (let x = 0; x < G.N; x++) {
    const f = G.first[x], e = G.end[x];
    if (e <= f) continue;
    const y0 = Math.max(f, Math.ceil(x + ux0), Math.ceil(vy0 - x));
    const y1 = Math.min(e - 1, Math.floor(x + ux1), Math.floor(vy1 - x));
    if (y0 > y1) continue;
    const off = base + G.off[x];
    for (let y = y0; y <= y1; y++) {
      const t = doc.tiles[off + (y - f)];
      if (!t) continue;
      const bx = ox + (y - x) * d, by = oy + (x + y) * d / 2;
      const keys = ART ? terrKeys(t.terrain, t.subtype) : null;
      const cv = keys ? tileImage(keys, x, y) : null;
      if (cv) {
        ctx.imageSmoothingEnabled = d < 32;
        ctx.drawImage(cv, bx, by, 2 * d, d);
        if (t.road) {
          const rk = roadKeys(t.road);
          const rcv = rk ? tileImage(rk, x, y) : null;
          if (rcv) ctx.drawImage(rcv, bx, by, 2 * d, d);
          else { ctx.imageSmoothingEnabled = true; drawRoadDot(bx + d, by + d / 2, d, t.road); }
        }
        ctx.imageSmoothingEnabled = true;
      } else {
        drawFlatTile(bx, by, d, t);
      }
      if (t.rock) drawRockOverlay(bx, by, d, t);
      if (S.view.grid) drawGridOverlay(bx, by, d);
    }
  }
  if (showH) {
    const H = doc.heights;
    const vh = (r, c) => { const vi = vIndex(lv, r, c); return vi < 0 ? 0 : H[vi]; };
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let x = 0; x < G.N; x++) {
      const f = G.first[x], e = G.end[x];
      if (e <= f) continue;
      const y0 = Math.max(f, Math.ceil(x + ux0), Math.ceil(vy0 - x));
      const y1 = Math.min(e - 1, Math.floor(x + ux1), Math.floor(vy1 - x));
      if (y0 > y1) continue;
      for (let y = y0; y <= y1; y++) {
        const avg = (vh(x, y) + vh(x, y + 1) + vh(x + 1, y + 1) + vh(x + 1, y)) / 4;
        const fr = clamp((avg - hmn) / Math.max(1, hmx - hmn), 0, 1);
        const bx = ox + (y - x) * d, by = oy + (x + y) * d / 2;
        const a = Math.abs(fr - 0.5) * 2;
        if (a > 0.02) {
          ctx.fillStyle = fr >= 0.5 ? `rgba(255,246,220,${(a * 0.55).toFixed(3)})` : `rgba(0,4,18,${(a * 0.62).toFixed(3)})`;
          diamondPath(bx + d, by + d / 2, d);
          ctx.fill();
        }
        if (d >= 22) {
          const fs = Math.round(Math.max(9, Math.min(15, d * 0.3)));
          ctx.font = `600 ${fs}px system-ui, sans-serif`;
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
          ctx.strokeText(String(Math.round(avg)), bx + d, by + d / 2);
          ctx.fillStyle = '#fff';
          ctx.fillText(String(Math.round(avg)), bx + d, by + d / 2);
        }
      }
    }
  }
  // objects of the current level: the original sprites where extracted, emoji fallback otherwise;
  // far to near by the bottom-most footprint cell (x + y + footprint - 1)
  const list = [];
  for (let i = 0; i < doc.objects.length; i++) {
    const o = doc.objects[i];
    if (o.level !== lv || !cellOf(o.x, o.y)) continue;
    let meta = null, actor = null;
    if (o.isArmy) actor = isHeroArmy(o) ? heroActor(o) : creatureActor(o);
    else meta = ART ? ART.models[o.model] : null;
    list.push({ o, meta, actor, k: o.x + o.y + (meta ? (meta.fw - 1) + (meta.fh - 1) : 0), i });
  }
  list.sort((a, b) => (a.k - b.k) || (a.i - b.i));
  for (const it of list) {
    const o = it.o;
    const cx = ox + (o.y - o.x + 1) * d, cy = oy + (o.x + o.y + 1) * d / 2;
    // armies: the original hero portrait actors / creature sprites; feet stand on the cell centre
    if (it.actor) {
      const a = it.actor;
      const im = artImage(a.f);
      if (im) {
        const s = d / 32;
        const dx = cx + a.x * s, dy = cy + a.y * s;
        const dw = a.w * s, dh = a.h * s;
        if (dx + dw < -8 || dx > W + 8 || dy + dh < -8 || dy > H + 8) continue;
        ctx.imageSmoothingEnabled = s < 1;
        ctx.drawImage(im, dx, dy, dw, dh);
        ctx.imageSmoothingEnabled = true;
        continue;
      }
    }
    let im = null;
    if (it.meta) {
      im = artImage(it.meta.f);
      if (im) {
        const s = d / 32;
        const dx = cx + it.meta.x * s, dy = (cy - d / 2) + it.meta.y * s;
        const dw = it.meta.w * s, dh = it.meta.h * s;
        if (dx + dw < -8 || dx > W + 8 || dy + dh < -8 || dy > H + 8) continue;
        ctx.imageSmoothingEnabled = s < 1;
        ctx.drawImage(im, dx, dy, dw, dh);
        ctx.imageSmoothingEnabled = true;
        continue;
      }
    }
    if (cx < -40 || cx > W + 40 || cy < -40 || cy > H + 40) continue;
    drawObject(o, cx, cy, d);
  }
  // passability test overlay: red diamonds = cells a hero on foot cannot enter
  if (S.pass) {
    const blocked = passabilityMap(lv);
    ctx.save();
    ctx.fillStyle = 'rgba(255,64,64,0.42)';
    for (let x = 0; x < G.N; x++) {
      const f = G.first[x], e = G.end[x];
      const y0 = Math.max(f, Math.ceil(x + ux0), Math.ceil(vy0 - x));
      const y1 = Math.min(e - 1, Math.floor(x + ux1), Math.floor(vy1 - x));
      for (let y = y0; y <= y1; y++) {
        if (!blocked.has((x << 9) | y)) continue;
        const bx = ox + (y - x) * d, by = oy + (x + y) * d / 2;
        const cx = bx + d, cy = by + d / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - d / 2); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d / 2); ctx.lineTo(cx - d, cy);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }
  // selection (diamond around the object's cell)
  if (S.sel && S.sel.level === lv && cellOf(S.sel.x, S.sel.y)) {
    const o = S.sel;
    const cx = ox + (o.y - o.x + 1) * d, cy = oy + (o.x + o.y + 1) * d / 2;
    ctx.strokeStyle = '#f3cd77';
    ctx.lineWidth = Math.max(2, d * 0.1);
    ctx.beginPath();
    ctx.moveTo(cx, cy - d / 2); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d / 2); ctx.lineTo(cx - d, cy);
    ctx.closePath();
    ctx.stroke();
  }
}

// flat diamond in the screen colour of a terrain, for when a tile's picture is not available
function drawFlatTile(bx, by, d, t) {
  const cx = bx + d, cy = by + d / 2;
  ctx.fillStyle = TERRAIN_CSS[t.terrain] || '#555';
  ctx.beginPath();
  ctx.moveTo(cx, cy - d / 2); ctx.lineTo(cx + d, cy); ctx.lineTo(cx, cy + d / 2); ctx.lineTo(cx - d, cy);
  ctx.closePath();
  ctx.fill();
  if (d >= 7) { ctx.strokeStyle = 'rgba(0,0,0,0.17)'; ctx.lineWidth = 1; ctx.stroke(); }
  if (t.subtype) {
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - d * 0.275); ctx.lineTo(cx + d * 0.55, cy); ctx.lineTo(cx, cy + d * 0.275); ctx.lineTo(cx - d * 0.55, cy);
    ctx.closePath(); ctx.fill();
  }
  if (t.road) drawRoadDot(cx, cy, d, t.road);
}

/* ================================================================ undo */

function snapObjects() {
  return S.doc.objects.map((o) => ({
    x: o.x, y: o.y, level: o.level, isArmy: o.isArmy, model: o.model, modelRaw: o.modelRaw,
    kind: o.kind, owner: o.owner, ownerAt: o.ownerAt, raw: o.raw.slice(),
  }));
}

function syncUndoUI() {
  $('btn-undo').disabled = !S.undo.length;
  $('btn-redo').disabled = !S.redo.length;
}

function pushObjUndo(before) {
  S.undo.push({ type: 'obj', snap: before });
  if (S.undo.length > 60) S.undo.shift();
  S.redo.length = 0;
  syncUndoUI();
}

function pushTileUndo(cells) {
  if (!cells.length) return;
  S.undo.push({ type: 'tiles', cells });
  if (S.undo.length > 60) S.undo.shift();
  S.redo.length = 0;
  syncUndoUI();
}

function pushHeightUndo(cells) {
  if (!cells.length) return;
  S.undo.push({ type: 'heights', cells });
  if (S.undo.length > 60) S.undo.shift();
  S.redo.length = 0;
  syncUndoUI();
}

function undo() {
  if (!S.doc || !S.undo.length) return;
  const e = S.undo.pop();
  if (e.type === 'obj') {
    const cur = snapObjects();
    S.doc.objects = e.snap;
    e.snap = cur;
    S.redo.push(e);
    S.sel = null; S.moving = false;
  } else if (e.type === 'heights') {
    for (const c of e.cells) S.doc.heights[c.i] = c.b;
    S.redo.push(e);
  } else {
    for (const c of e.cells) S.doc.tiles[c.i] = tileClone(c.b);
    S.redo.push(e);
  }
  markDirty(); updateSelPanel(); syncUndoUI(); updateEraseCount(); requestRender();
}

function redo() {
  if (!S.doc || !S.redo.length) return;
  const e = S.redo.pop();
  if (e.type === 'obj') {
    const cur = snapObjects();
    S.doc.objects = e.snap;
    e.snap = cur;
    S.undo.push(e);
    S.sel = null; S.moving = false;
  } else if (e.type === 'heights') {
    for (const c of e.cells) S.doc.heights[c.i] = c.a;
    S.undo.push(e);
  } else {
    for (const c of e.cells) S.doc.tiles[c.i] = tileClone(c.a);
    S.undo.push(e);
  }
  markDirty(); updateSelPanel(); syncUndoUI(); updateEraseCount(); requestRender();
}

/* ================================================================ editing ops */

function markDirty() { S.dirty = true; updateTitle(); }

function notify(msg, err) { toast(msg, err); }

function placeAt(cell) {
  const item = S.place;
  if (!item) { toast('先在左侧选一个要放置的对象'); return; }
  const before = snapObjects();
  const o = makeObject(item.template, cell.x, cell.y, S.level);
  if (o.ownerAt != null) {
    let c;
    if (S.placeOwner === 'auto') {
      if (o.isArmy) c = isHeroArmy(o) ? 0 : 6;
      else {
        const t = o.kind && o.kind[0] ? String(o.kind[0][1]) : '';
        c = (t === 'town' || t === 'random_town') ? 0 : 6;
      }
    } else c = S.placeOwner;
    setOwner(o, c);
    o.owner = c;
  }
  S.doc.objects.push(o);
  pushObjUndo(before);
  markDirty(); updateEraseCount(); requestRender();
}

function deleteSelected() {
  if (!S.sel || !S.doc) return;
  const idx = S.doc.objects.indexOf(S.sel);
  if (idx < 0) { S.sel = null; updateSelPanel(); return; }
  const before = snapObjects();
  S.doc.objects.splice(idx, 1);
  pushObjUndo(before);
  S.sel = null; S.moving = false;
  markDirty(); updateSelPanel(); updateEraseCount(); requestRender();
  toast('已删除');
}

function changeOwner(color) {
  if (!S.sel || S.sel.ownerAt == null) return;
  if (S.sel.owner === color) return;
  const before = snapObjects();
  setOwner(S.sel, color);
  S.sel.owner = color;
  pushObjUndo(before);
  markDirty(); updateSelPanel(); requestRender();
}

function moveSelected(cell) {
  if (!S.sel) { S.moving = false; return; }
  if (!cell) { toast('目标在地图之外', true); return; }
  if (cell.x === S.sel.x && cell.y === S.sel.y) { S.moving = false; updateSelPanel(); requestRender(); return; }
  const before = snapObjects();
  S.sel.x = cell.x; S.sel.y = cell.y;
  pushObjUndo(before);
  S.moving = false;
  markDirty(); updateSelPanel(); requestRender();
  toast('已移动');
}

function selectObj(o) {
  S.sel = o || null; S.moving = false;
  updateSelPanel(); requestRender();
}

/* ---- brushes: terrain, road, rock, obstacles, elevation ---- */

// Cells a brush at `cell` touches, clipped to the map.
function brushCells(cell) {
  const r = Math.floor(S.brush / 2), out = [];
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const x = cell.x + dx, y = cell.y + dy;
    if (tileAt(x, y, S.level) >= 0) out.push([x, y]);
  }
  return out;
}

function tileSig(t) {
  return t.terrain + '/' + t.subtype + '/' + t.road + '/' + t.rock + '/' + t.rockTransition + '/' + t.visibility + '|'
    + t.transitions.map((q) => q.join(',')).join(';') + '|' + t.roadTransitions.map((q) => q.join(',')).join(';');
}

// Snapshot every tile in `cells` before the stroke touches it (first time only), so the whole
// stroke can be undone.  Returns the records.
function snapshotTiles(st, cells) {
  const out = [];
  for (const [x, y] of cells) {
    const i = tileAt(x, y, S.level);
    if (i < 0) continue;
    let rec = st.cells.get(i);
    if (!rec) { rec = { i, b: tileClone(S.doc.tiles[i]), a: null }; st.cells.set(i, rec); }
    out.push(rec);
  }
  return out;
}

// 地形: set terrain + subtype on the brush cells, then blend the shore/edge transitions of those
// cells and their 8 neighbours by the original editor's rules (js/transitions.js).
function brushTerrain(cell) {
  const st = S.stroke, b = S.terrain;
  const touched = brushCells(cell);
  const region = regionAround(touched, 1);
  const recs = snapshotTiles(st, region);
  for (const [x, y] of touched) {
    const t = S.doc.tiles[tileAt(x, y, S.level)];
    t.terrain = b.terrain; t.subtype = b.subtype;
  }
  recomputeTerrain(S.doc, S.G, S.level, region);
  for (const rec of recs) rec.a = tileClone(S.doc.tiles[rec.i]);
}

// 道路: set the road kind and reconnect road transitions around the brush cells.
function brushRoad(cell) {
  const st = S.stroke, road = S.terrain.road;
  const touched = brushCells(cell);
  const region = regionAround(touched, 1);
  const recs = snapshotTiles(st, region);
  for (const [x, y] of touched) S.doc.tiles[tileAt(x, y, S.level)].road = road;
  recomputeRoads(S.doc, S.G, S.level, region);
  for (const rec of recs) rec.a = tileClone(S.doc.tiles[rec.i]);
}

// 岩石: the rock tool.  rock 1 = cave wall, 2 = stone wall, 0 clears; rockTransition marks walls
// next to open ground / the other wall style (recomputed in the neighbourhood).
function brushRock(cell) {
  const st = S.stroke, val = S.rockVal;
  const touched = brushCells(cell);
  const region = regionAround(touched, 1);
  const recs = snapshotTiles(st, region);
  for (const [x, y] of touched) S.doc.tiles[tileAt(x, y, S.level)].rock = val;
  recomputeRocks(S.doc, S.G, S.level, region);
  for (const rec of recs) rec.a = tileClone(S.doc.tiles[rec.i]);
}

// 障碍: the forest / mountain / other-object brush.  Each new cell rolls the density; on success a
// random variant of the chosen family is placed, unless the cell already has an object, is a
// rock wall or is water/lava/river.
function brushObstacle(cell) {
  const st = S.stroke;
  const fam = OBST.byName.get(S.obstFamily) || OBST.families[0];
  if (!fam || !fam.items.length) return;
  const r = Math.floor(S.brush / 2), lv = S.level, objs = S.doc.objects, roll = S.obstAmount / 100;
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const x = cell.x + dx, y = cell.y + dy;
    const i = tileAt(x, y, lv);
    if (i < 0) continue;
    const t = S.doc.tiles[i];
    if (TERRAIN_BLOCKED[t.terrain] || t.rock) continue;
    const key = (x << 9) | y;
    if (st.visited.has(key)) continue;
    st.visited.add(key);
    if (Math.random() > roll) continue;
    if (objs.some((o) => o.level === lv && o.x === x && o.y === y)) continue;
    const it = fam.items[(Math.random() * fam.items.length) | 0];
    const o = makeObject(it.template, x, y, lv);
    if (o.ownerAt != null) { setOwner(o, 6); o.owner = 6; }
    objs.push(o);
    st.placed++;
  }
}

// 高地: raise or lower the four corner heights of every brush cell by ±8, clamped to 0..255 and to
// at most 16 below / above each adjacent corner (the game's own height constraint).
function brushElevation(cell) {
  const st = S.stroke, H = S.doc.heights, lv = S.level, delta = S.elevDir * ELEV_STEP;
  const r = Math.floor(S.brush / 2);
  const seen = new Set();
  const apply = (vr, vc) => {
    const vi = vIndex(lv, vr, vc);
    if (vi < 0 || seen.has(vi)) return;
    seen.add(vi);
    let lim = delta > 0 ? 255 : 0;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const ni = vIndex(lv, vr + dr, vc + dc);
      if (ni < 0) continue;
      if (delta > 0) lim = Math.min(lim, H[ni] + ELEV_MAX_DELTA);
      else lim = Math.max(lim, H[ni] - ELEV_MAX_DELTA);
    }
    const old = H[vi];
    const v = delta > 0 ? Math.min(old + delta, lim) : Math.max(old + delta, lim);
    if (v === old) return;
    let rec = st.verts.get(vi);
    if (!rec) { rec = { i: vi, b: old, a: v }; st.verts.set(vi, rec); } else rec.a = v;
    H[vi] = v;
  };
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const x = cell.x + dx, y = cell.y + dy;
    if (tileAt(x, y, lv) < 0) continue;
    apply(x, y); apply(x, y + 1); apply(x + 1, y + 1); apply(x + 1, y);
  }
}

function strokeCell(cell) {
  const st = S.stroke;
  if (!st || st.kind === 'erase') return;
  const key = (cell.x << 9) | cell.y;
  if (st.kind === 'obstacle') { brushObstacle(cell); return; }
  if (st.kind === 'elevation') {
    if (st.visited.has(key)) return;
    st.visited.add(key);
    brushElevation(cell);
    return;
  }
  if (st.kind === 'terrain') brushTerrain(cell);
  else if (st.kind === 'road') brushRoad(cell);
  else if (st.kind === 'rock') brushRock(cell);
}

function strokeErase(cell) {
  const st = S.stroke;
  if (!st || st.kind !== 'erase') return;
  const objs = S.doc.objects;
  for (let i = objs.length - 1; i >= 0; i--) {
    const o = objs[i];
    if (o.level === S.level && o.x === cell.x && o.y === cell.y) {
      objs.splice(i, 1);
      st.changed = true;
      if (S.sel === o) S.sel = null;
      break;
    }
  }
}

function strokeAt(cell, first) {
  const st = S.stroke;
  if (!st) return;
  if (st.kind === 'erase') { strokeErase(cell); return; }
  if (first) { strokeCell(cell); return; }
  // walk from the previous cell so fast drags don't leave holes
  const last = st.lastCell;
  if (last && (last.x !== cell.x || last.y !== cell.y)) {
    const dx = cell.x - last.x, dy = cell.y - last.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let k = 1; k <= steps; k++) {
      strokeCell({ x: Math.round(last.x + dx * k / steps), y: Math.round(last.y + dy * k / steps) });
    }
  } else {
    strokeCell(cell);
  }
}

function beginStroke(pos) {
  const kind = S.mode === 'erase' ? 'erase' : S.mode === 'road' ? 'road' : S.mode === 'rock' ? 'rock'
    : S.mode === 'obstacle' ? 'obstacle' : S.mode === 'elevation' ? 'elevation' : 'terrain';
  S.stroke = {
    kind, cells: new Map(), verts: new Map(), visited: new Set(), placed: 0, changed: false, lastCell: null,
    before: (kind === 'erase' || kind === 'obstacle') ? snapObjects() : null,
  };
  const cell = pickCell(pos.x, pos.y);
  if (cell) { strokeAt(cell, true); S.stroke.lastCell = cell; }
}

function paintMove(pos) {
  if (!S.stroke) return;
  const cell = pickCell(pos.x, pos.y);
  if (!cell) return;
  const last = S.stroke.lastCell;
  if (last && last.x === cell.x && last.y === cell.y) return;
  strokeAt(cell, false);
  S.stroke.lastCell = cell;
  requestRender();
}

function endStroke() {
  const st = S.stroke;
  S.stroke = null;
  if (!st || !S.doc) return;
  if (st.kind === 'erase') {
    if (st.changed) {
      pushObjUndo(st.before);
      markDirty(); updateEraseCount(); updateSelPanel();
      if (S.sel && S.doc.objects.indexOf(S.sel) < 0) S.sel = null;
    }
  } else if (st.kind === 'obstacle') {
    if (st.placed) { pushObjUndo(st.before); markDirty(); updateEraseCount(); }
  } else if (st.kind === 'elevation') {
    const cells = [...st.verts.values()];
    if (cells.length) { pushHeightUndo(cells); markDirty(); }
  } else {
    const cells = [];
    for (const rec of st.cells.values()) {
      if (!rec.a) rec.a = tileClone(S.doc.tiles[rec.i]);
      if (tileSig(rec.b) !== tileSig(rec.a)) cells.push(rec);
    }
    if (cells.length) { pushTileUndo(cells); markDirty(); }
  }
  requestRender();
}

/* ================================================================ canvas input */

function onDown(e) {
  if (!S.doc) return;
  if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  const pos = canvasPos(e);
  ptrs.set(e.pointerId, pos);
  if (ptrs.size === 1) {
    drag = { startX: pos.x, startY: pos.y, ox: S.ox, oy: S.oy, moved: false, mode: null };
    if (PAINT_MODES[S.mode]) {
      drag.mode = 'paint';
      beginStroke(pos);
    }
  } else if (ptrs.size === 2) {
    if (S.stroke) endStroke();
    drag = null;
    const [a, b] = [...ptrs.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    pinch = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx, my, d: S.d, ox: S.ox, oy: S.oy };
  }
}

function onMove(e) {
  if (!ptrs.has(e.pointerId)) return;
  const pos = canvasPos(e);
  ptrs.set(e.pointerId, pos);
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const nd = clamp(pinch.d * dist / pinch.d0, minD(), maxD());
    const u = (pinch.mx - pinch.ox) / pinch.d, v = (pinch.my - pinch.oy) / pinch.d;
    S.d = nd; S.ox = mx - u * nd; S.oy = my - v * nd;
    requestRender();
    return;
  }
  updateHudPos(pos);
  if (!drag) return;
  const dx = pos.x - drag.startX, dy = pos.y - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) > 9) drag.moved = true;
  if (drag.mode === 'paint') { paintMove(pos); return; }
  if (!drag.moved) return;
  drag.mode = 'pan';
  S.ox = drag.ox + dx; S.oy = drag.oy + dy;
  requestRender();
}

function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  const pos = canvasPos(e);
  ptrs.delete(e.pointerId);
  if (pinch) {
    if (ptrs.size < 2) { pinch = null; drag = null; }
    return;
  }
  if (!drag) return;
  const d0 = drag;
  drag = null;
  if (d0.mode === 'paint') { endStroke(); return; }
  if (!d0.moved) handleTap(pos);
}

function onUp(e) { endPointer(e); }
function onCancel(e) {
  if (pinch) { pinch = null; }
  if (S.stroke) endStroke();
  drag = null;
  ptrs.delete(e.pointerId);
}

function updateHudPos(pos) {
  const el = $('hud-pos');
  if (!el) return;
  if (!S.doc) { el.textContent = '—'; return; }
  const cell = pickCell(pos.x, pos.y);
  el.textContent = cell ? `x ${cell.x}, y ${cell.y}` : '—';
}

function handleTap(pos) {
  if (!S.doc) return;
  const cell = pickCell(pos.x, pos.y);
  if (S.mode === 'object') {
    if (!S.place) { toast('先在左侧选一个要放置的对象'); return; }
    if (!cell) { toast('这里在地图之外', true); return; }
    placeAt(cell);
    return;
  }
  if (S.mode !== 'select') return;
  if (S.moving && S.sel) { moveSelected(cell); return; }
  if (!cell) { selectObj(null); return; }
  const hits = S.doc.objects.filter((o) => o.level === S.level && o.x === cell.x && o.y === cell.y);
  if (!hits.length) { selectObj(null); return; }
  let idx = hits.indexOf(S.sel);
  let next;
  if (idx < 0) next = hits[hits.length - 1];
  else next = hits[(idx + 1) % hits.length];
  selectObj(next);
}

function onWheel(e) {
  if (!S.doc) return;
  e.preventDefault();
  const pos = canvasPos(e);
  zoomAt(pos.x, pos.y, e.deltaY < 0 ? 1.15 : 1 / 1.15);
}

/* ================================================================ toast / dialogs */

let toastTimer = 0;
function toast(msg, err) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, err ? 3200 : 2000);
}

function showDialog(html) {
  $('dialog').innerHTML = html;
  $('overlay').classList.remove('hidden');
}
function closeDialog() {
  $('overlay').classList.add('hidden');
  $('dialog').innerHTML = '';
}

function confirmDialog(title, text, okLabel, onOk, danger) {
  showDialog(`
    <div class="dlg-head"><h3>${esc(title)}</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body"><div class="form-note">${esc(text)}</div></div>
    <div class="dlg-foot"><button class="btn" data-close>取消</button><button class="btn ${danger ? 'danger' : 'gold'}" id="cf-ok">${esc(okLabel)}</button></div>`);
  $('cf-ok').onclick = () => { closeDialog(); onOk(); };
}

/* ================================================================ bridge */

let bridgeSeq = 0;
const bridgePending = new Map();
const HAS_BRIDGE = !!(window.H4E && typeof window.H4E.post === 'function');

// Android's back button/gesture (EditorActivity.onBackPressed) asks the page first: the same way
// out as the toolbar's 返回游戏 button, with its unsaved-changes question.
window.__h4eBack = function () {
  const b = $('btn-exit');
  if (b) b.click();
};

window.__h4eResolve = function (id, ok, payload) {
  const p = bridgePending.get(id);
  if (!p) return;
  bridgePending.delete(id);
  if (ok) p.resolve(payload || {});
  else p.reject(new Error(payload && payload.error ? payload.error : '操作失败'));
};

function bridgeCall(method, args) {
  if (!HAS_BRIDGE) return Promise.reject(new Error('当前不在游戏内，无法访问地图文件'));
  return new Promise((resolve, reject) => {
    const id = ++bridgeSeq;
    bridgePending.set(id, { resolve, reject });
    try {
      window.H4E.post(id, method, JSON.stringify(args || {}));
    } catch (e) {
      bridgePending.delete(id);
      reject(e);
    }
  });
}

function bytesToB64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}
function b64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function packError(e) {
  const m = String(e && e.message ? e.message : e);
  if (/campaign/i.test(m)) return '这是战役文件，编辑器暂时只支持剧本(.h4c)地图';
  return m;
}

/* ================================================================ title / panels */

function updateTitle() {
  const el = $('doc-title');
  if (!S.doc) { el.textContent = '未打开地图'; return; }
  const r = S.doc.rules;
  const nm = r.name.text || '未命名';
  el.innerHTML = `<b>${esc(nm)}</b> · ${SIZE_LABEL[r.size] || r.size} · ${r.levels} 层` + (S.dirty ? ' <span class="dirty">● 未保存</span>' : '');
}

function updateEmpty() {
  $('empty-hint').classList.toggle('hidden', !!S.doc);
}

function updateEraseCount() {
  const n = S.doc ? S.doc.objects.filter((o) => o.level === S.level).length : 0;
  $('erase-count').textContent = '当前层对象：' + n;
}

function updateLevelBar() {
  const bar = $('level-bar');
  if (!S.doc || S.doc.rules.levels <= 1) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  bar.classList.remove('hidden');
  bar.innerHTML = [0, 1].slice(0, S.doc.rules.levels).map((lv) =>
    `<button class="btn small ${S.level === lv ? 'active' : ''}" data-level="${lv}">${lv === 0 ? '地面' : '地下'}</button>`).join('');
}

/* ---------- selection panel ---------- */

function hexPreview(raw, max) {
  if (!raw || !raw.length) return '(空)';
  let s = '';
  const n = Math.min(raw.length, max || 72);
  for (let i = 0; i < n; i++) s += (raw[i] < 16 ? '0' : '') + raw[i].toString(16) + ((i & 1) ? ' ' : '');
  if (raw.length > n) s += '… (' + raw.length + ' 字节)';
  return s.trim();
}

function ownerChipsHtml(current, attr) {
  const list = [6, 0, 1, 2, 3, 4, 5].map((v) => COLORS[v]);
  return list.map((c) => `<button class="owner-chip${current === c.v ? ' active' : ''}" ${attr}="${c.v}"><span class="dot" style="background:${c.css}"></span>${c.name}</button>`).join('');
}

/* hero editing: pick one of the original heroes (portrait + class + sex), or adjust class / sex
   on their own; portrait id is written at raw[8..9], class raw[10], sex raw[11]. */
function heroInfo(o) {
  const f = heroFields(o) || { cls: 255, sex: 255, portrait: 0xFFFF };
  const h = (ACT && f.portrait !== 0xFFFF) ? ACT.heroList.find((x) => x.portrait === f.portrait) : null;
  return { f, h };
}
function heroPickerHtml(o) {
  const { f } = heroInfo(o);
  if (!ACT) return '<div class="obj-over">缺少 art/actors.js（英雄头像数据），无法选择原版英雄</div>';
  const cur = ACT.heroList.find((h) => h.cls === f.cls && h.sex === f.sex && h.portrait === f.portrait)
    || (f.portrait !== 0xFFFF ? ACT.heroList.find((h) => h.portrait === f.portrait) : null);
  let opts = `<option value=""${cur ? '' : ' selected'}>随机英雄（按职业 / 性别在游戏里生成）</option>`;
  for (const h of ACT.heroList) {
    opts += `<option value="${esc(h.kw)}"${cur === h ? ' selected' : ''}>${esc(h.name)} · ${esc(TOWN_LABEL[h.town] || h.town || '')} ${esc(HERO_CLASS[h.cls] || '')}</option>`;
  }
  let clsOpts = '';
  for (const k of Object.keys(HERO_CLASS)) clsOpts += `<option value="${k}"${f.cls === +k ? ' selected' : ''}>${esc(HERO_CLASS[k])}</option>`;
  clsOpts += `<option value="255"${f.cls === 255 ? ' selected' : ''}>特殊英雄（255）</option>`;
  const sexOpts = [[0, '女'], [1, '男'], [255, '随机']].map(([v, n]) => `<option value="${v}"${f.sex === v ? ' selected' : ''}>${n}</option>`).join('');
  return `<div class="row"><span class="lab">原版英雄</span><select class="sel" id="hero-pick">${opts}</select></div>
    <div class="row"><span class="lab">职业</span><select class="sel" id="hero-cls">${clsOpts}</select><span class="lab">性别</span><select class="sel" id="hero-sex">${sexOpts}</select></div>
    <div class="obj-over">头像编号 ${f.portrait === 0xFFFF ? '随机（0xFFFF）' : '#' + f.portrait}${f.cls === 255 ? ' · 特殊英雄没有常规地图动作，可能用通用小人' : ''}；选“原版英雄”会同时套用其职业、性别和头像。</div>`;
}
function creatureEditorHtml(o) {
  const stackList = parseStacks(o).filter((s) => !s.empty);
  if (!stackList.length) return '<div class="obj-over">这个部队没有可编辑的生物堆</div>';
  const kindOpts = (sel) => {
    let out = '';
    for (let id = 0; id < 74; id++) out += `<option value="${id}"${id === sel ? ' selected' : ''}>${esc(creatureName(id))}</option>`;
    return out;
  };
  const actIcons = ACT ? ACT.creatures : {};
  const rows = stackList.map((s) => {
    const c = actIcons[s.kind];
    const ico = c && c.icon ? `<img src="art/${esc(c.icon)}" alt="">` : '👾';
    return `<div class="stack-row"><span class="si">${ico}</span><select class="sel" data-stack-kind="${s.slot}">${kindOpts(s.kind)}</select><input class="num" type="number" min="0" max="65535" step="1" inputmode="numeric" data-stack-count="${s.slot}" value="${s.count}"></div>`;
  }).join('');
  return rows + `<div class="obj-over">生物堆：改兵种或数量即写入地图（数量 0 在游戏里表示随机数量）。</div>`;
}

function updateSelPanel() {
  const box = $('sel-box');
  if (!S.doc) {
    box.className = 'sel-box empty';
    box.innerHTML = '未打开地图';
    return;
  }
  const o = S.sel;
  if (!o || S.doc.objects.indexOf(o) < 0) {
    S.sel = null;
    box.className = 'sel-box empty';
    box.innerHTML = '未选中对象。<br><span class="dim">轻点地图上的对象查看 / 修改；单指拖动平移，双指缩放。</span>';
    return;
  }
  const hits = S.doc.objects.filter((q) => q.level === o.level && q.x === o.x && q.y === o.y);
  let label, title, iconHtml, extra = '';
  if (o.isArmy) {
    if (isHeroArmy(o)) {
      const { f, h } = heroInfo(o);
      label = '英雄部队';
      title = (h && f.cls !== 255) ? h.name
        : (f.cls === 255 ? ((h && h.name) || '特殊英雄') : (HERO_CLASS[f.cls] || ('职业 ' + f.cls)) + (f.sex === 0 ? '（女）' : f.sex === 1 ? '（男）' : '（随机）'));
      iconHtml = (h && h.file) ? `<img src="art/${esc(h.file)}" alt="">` : '🦸';
      extra = heroPickerHtml(o);
    } else {
      label = '怪物部队';
      const st = parseStacks(o).find((s) => !s.empty);
      title = st ? creatureName(st.kind) : '怪物部队';
      const c = st && ACT ? ACT.creatures[st.kind] : null;
      iconHtml = (c && c.icon) ? `<img src="art/${esc(c.icon)}" alt="">` : '👾';
      extra = creatureEditorHtml(o);
    }
  } else {
    const typeName = o.kind && o.kind[0] ? o.kind[0][1] : '';
    label = TYPE_LABEL[typeName] || typeName || '对象';
    title = shortModel(o.model);
    iconHtml = TYPE_ICON[typeName] || '⬜';
  }
  box.className = 'sel-box';
  let html = `<div class="sel-head"><div class="sel-icon">${iconHtml}</div><div><div class="sel-name">${esc(title)}</div>
    <div class="sel-sub">${esc(label)} · 位置 x=${o.x}, y=${o.y}${o.level ? ' · 地下' : ''}</div></div></div>`;
  if (!o.isArmy) html += `<div class="sel-sub">${esc(o.model)}</div>`;
  html += extra;
  if (o.ownerAt != null) {
    html += `<div class="row"><span class="lab">归属</span>${ownerChipsHtml(o.owner, 'data-owner')}</div>`;
  } else {
    html += `<div class="obj-over">此对象没有归属字段</div>`;
  }
  html += `<div class="row">
      <button class="btn small ${S.moving ? 'gold active' : ''}" id="sel-move">${S.moving ? '点地图格子放置…' : '移动'}</button>
      <button class="btn small danger" id="sel-del">删除</button>
      ${hits.length > 1 ? `<button class="btn small" id="sel-next">同格 ${hits.length} 个 · 切换</button>` : ''}
    </div>`;
  html += `<div class="obj-over">内容 ${o.raw ? o.raw.length : 0} 字节</div><div class="hexview">${esc(hexPreview(o.raw, 96))}</div>`;
  box.innerHTML = html;
}

/* ---------- terrain / road / rock / obstacle / elevation panels ---------- */

function buildBrushGrids() {
  document.querySelectorAll('.brush-grid').forEach((el) => {
    el.innerHTML = [1, 3, 5].map((n) => `<button class="btn small" data-brush="${n}">${n === 1 ? '单格' : n + '×' + n}</button>`).join('');
  });
}

function buildTerrainUI() {
  const tg = $('terrain-grid');
  tg.innerHTML = TC.TERRAIN_NAMES.map((name, i) =>
    `<button class="tbtn" data-t="terrain" data-idx="${i}"><span class="sw" style="background:${TERRAIN_CSS[i]}"></span><span>${esc(TC.TERRAIN_LABELS[i] || name)}</span></button>`).join('');
  const roadHtml = TC.ROAD_NAMES.map((name, i) =>
    `<button class="tbtn" data-t="road" data-idx="${i}"><span>${esc(TC.ROAD_LABELS[i] || name)}</span></button>`).join('');
  $('road-grid').innerHTML = roadHtml;
  $('road-grid2').innerHTML = roadHtml;
  $('rock-grid').innerHTML = ROCK_OPTIONS.map((o) =>
    `<button class="btn rock-btn" data-rock="${o.v}">${o.css ? `<span class="sw" style="background:${o.css};border-color:#666"></span>` : ''}${esc(o.name)}</button>`).join('');
  const sel = $('obst-family');
  let html = '', lastP = '';
  for (const f of OBST.families) {
    const p = f.name.split('.')[0];
    if (p !== lastP) {
      if (lastP) html += '</optgroup>';
      html += `<optgroup label="${esc(OBST_PREFIX_LABEL[p] || p)}">`;
      lastP = p;
    }
    html += `<option value="${esc(f.name)}">${esc(f.label)}（${f.items.length} 种）</option>`;
  }
  if (lastP) html += '</optgroup>';
  sel.innerHTML = html;
  if (!OBST.byName.has(S.obstFamily) && OBST.families.length) S.obstFamily = OBST.families[0].name;
  $('obst-amount').innerHTML = [15, 35, 60, 100].map((n) =>
    `<button class="btn small" data-amt="${n}">${n === 15 ? '稀疏 15%' : n === 35 ? '一般 35%' : n === 60 ? '茂密 60%' : '铺满 100%'}</button>`).join('');
  $('elev-grid').innerHTML = `<button class="btn" data-elev="1">▲ 升高</button><button class="btn" data-elev="-1">▼ 降低</button>`;
  buildBrushGrids();
  syncTerrainUI();
}

function syncTerrainUI() {
  document.querySelectorAll('#terrain-grid .tbtn').forEach((b) => b.classList.toggle('active', +b.dataset.idx === S.terrain.terrain));
  document.querySelectorAll('#road-grid .tbtn, #road-grid2 .tbtn').forEach((b) => b.classList.toggle('active', +b.dataset.idx === S.terrain.road));
  document.querySelectorAll('.brush-grid .btn').forEach((b) => b.classList.toggle('gold', +b.dataset.brush === S.brush));
  document.querySelectorAll('#rock-grid .btn').forEach((b) => b.classList.toggle('gold', +b.dataset.rock === S.rockVal));
  const sel = $('obst-family');
  if (sel) sel.value = S.obstFamily;
  document.querySelectorAll('#obst-amount .btn').forEach((b) => b.classList.toggle('gold', +b.dataset.amt === S.obstAmount));
  document.querySelectorAll('#elev-grid .btn').forEach((b) => b.classList.toggle('gold', +b.dataset.elev === S.elevDir));
}

function syncViewUI() {
  const g = $('btn-grid'), h = $('btn-heights');
  if (g) g.classList.toggle('active', !!S.view.grid);
  if (h) h.classList.toggle('active', !!S.view.heights);
}

/* ================================================================ palette UI */

function currentPalGroup() {
  if (!PAL_TREE.length) return null;
  const mg = PAL_TREE[clamp(S.pal.mg | 0, 0, PAL_TREE.length - 1)];
  const grp = mg.groups[clamp(S.pal.grp | 0, 0, mg.groups.length - 1)];
  return grp || null;
}

function paletteItems() {
  const q = S.pal.q.trim().toLowerCase();
  if (q) {
    const toks = q.split(/\s+/).filter(Boolean);
    return ALL_ITEMS.filter((it) => toks.every((t) => it.hay.includes(t)));
  }
  const g = currentPalGroup();
  return g ? g.items : [];
}

const PAL_PAGE = 40;  // object-palette items per page

function renderPalette() {
  const q = S.pal.q.trim();
  const tree = $('obj-tree');
  if (tree) tree.classList.toggle('hidden', !!q);
  if (!q) {
    const mg = PAL_TREE[clamp(S.pal.mg | 0, 0, PAL_TREE.length - 1)];
    if (mg) S.pal.grp = clamp(S.pal.grp | 0, 0, mg.groups.length - 1);
    const mgs = $('obj-mgs'), grs = $('obj-groups');
    if (mgs) mgs.innerHTML = PAL_TREE.map((m, i) => `<button class="chip mg${S.pal.mg === i ? ' active' : ''}" data-mg="${i}">${esc(m.name)}</button>`).join('');
    if (grs) grs.innerHTML = mg ? mg.groups.map((g, i) => `<button class="chip${S.pal.grp === i ? ' active' : ''}" data-grp="${i}">${esc(g.name)}</button>`).join('') : '';
  }
  const items = paletteItems();
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / PAL_PAGE));
  S.pal.page = Math.min(pages, Math.max(1, S.pal.page | 0));
  const page = S.pal.page;
  const show = items.slice((page - 1) * PAL_PAGE, page * PAL_PAGE);
  let html = show.map((it) => {
    const active = S.place === it ? ' active' : '';
    const pic = it.thumb ? `<img src="${it.thumb}" alt="">` : it.icon;
    return `<div class="obj-item${active}" data-key="${esc(it.key)}"><span class="oi">${pic}</span><div class="ot"><div class="on">${esc(it.name)}</div><div class="om">${esc(it.sub)}</div></div><span class="oc">${it.count != null ? it.count : ''}</span></div>`;
  }).join('');
  if (!total) html += `<div class="obj-more">${q ? '没有匹配的对象' : '这个分类里没有可放置的对象'}</div>`;
  $('obj-list').innerHTML = html;
  const pager = $('obj-pager');
  if (!total) { pager.innerHTML = ''; return; }
  let nav = '';
  if (pages > 1) {
    const dis = (p) => page === p ? ' disabled' : '';
    nav = `<div class="pg-btns"><button class="btn small" data-page="first"${dis(1)}>« 首页</button><button class="btn small" data-page="prev"${dis(1)}>‹ 上一页</button><button class="btn small" data-page="next"${dis(pages)}>下一页 ›</button><button class="btn small" data-page="last"${dis(pages)}>末页 »</button></div>`;
  }
  pager.innerHTML = `<div class="pg-info">共 ${total} 项 · 第 ${page} / ${pages} 页</div>${nav}`;
}

function renderPicked() {
  const el = $('picked-box');
  if (!S.place) {
    el.className = 'picked empty';
    el.textContent = '先在下面选一个对象';
    return;
  }
  const p = S.place;
  el.className = 'picked';
  el.innerHTML = `<span class="pi">${p.thumb ? `<img src="${p.thumb}" alt="">` : p.icon}</span><div style="min-width:0"><div class="pn">${esc(p.name)}</div><div class="pw">${esc(p.sub)}</div></div>`;
}

function renderPlaceOwners() {
  const el = $('place-owner');
  const opts = [{ v: 'auto', name: '自动' }].concat(COLORS.map((c) => ({ v: c.v, name: c.name, css: c.css })));
  el.innerHTML = opts.map((o) => {
    const dot = o.css ? `<span class="dot" style="background:${o.css}"></span>` : '';
    return `<button class="owner-chip${S.placeOwner === o.v ? ' active' : ''}" data-powner="${o.v}">${dot}${o.name}</button>`;
  }).join('');
}

/* ================================================================ doc handling */

function setDoc(doc, opts) {
  opts = opts || {};
  S.doc = doc; S.G = mapGeom(doc); S.vg = vertexGeom(doc);
  S.path = opts.path || null; S.saveName = opts.saveName || ''; S.builtin = !!opts.builtin;
  S.dirty = !!opts.dirty;
  S.sel = null; S.moving = false; S.level = 0; S.undo = []; S.redo = [];
  S.stroke = null; ptrs.clear(); drag = null; pinch = null;
  fitView();
  updateTitle(); updateEmpty(); updateSelPanel(); updateEraseCount(); updateLevelBar(); syncUndoUI();
  requestRender();
}

function closeDoc() {
  S.doc = null; S.G = null; S.sel = null; S.undo = []; S.redo = [];
  updateTitle(); updateEmpty(); updateSelPanel(); updateEraseCount(); updateLevelBar(); syncUndoUI();
  requestRender();
}

function stripExt(name) {
  return String(name || '').replace(/\.h4c$/i, '');
}

async function loadBytes(bytes, path, name, builtin) {
  const doc = await loadH4c(bytes);
  doc.isNew = false;
  const g = mapGeom(doc);
  if (!g.per) throw new Error('地图内容为空');
  setDoc(doc, { path, saveName: builtin ? '' : stripExt(name || path || ''), builtin: !!builtin, dirty: false });
  toast('已打开：' + (doc.rules.name.text || name || '地图'));
}

/* ================================================================ dialogs: open */

function pickLocalFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.h4c,application/octet-stream';
  inp.style.display = 'none';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    document.body.removeChild(inp);
    if (!f) return;
    try {
      const buf = await f.arrayBuffer();
      await loadBytes(new Uint8Array(buf), null, f.name, false);
    } catch (e) {
      toast('无法打开：' + packError(e), true);
    }
  };
  document.body.appendChild(inp);
  inp.click();
}

async function refreshMaps(force) {
  if (S.mapsLoaded && !force) return S.maps;
  if (!HAS_BRIDGE) { S.maps = []; S.mapsLoaded = true; return S.maps; }
  const r = await bridgeCall('listMaps');
  S.maps = (r && Array.isArray(r.maps)) ? r.maps : [];
  S.mapsLoaded = true;
  return S.maps;
}

async function openMapByPath(entry) {
  try {
    const r = await bridgeCall('readFile', { path: entry.path });
    if (!r || typeof r.bytes !== 'string') throw new Error(r && r.error || '读取失败');
    const bytes = b64ToBytes(r.bytes);
    await loadBytes(bytes, entry.builtin ? null : entry.path, entry.name, !!entry.builtin);
    closeDialog();
  } catch (e) {
    toast('无法打开：' + packError(e), true);
  }
}

async function openMapDialog() {
  if (!HAS_BRIDGE) { pickLocalFile(); return; }
  showDialog(`
    <div class="dlg-head"><h3>打开地图</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="tabs"><button class="btn small active" data-mtab="user">我的地图</button><button class="btn small" data-mtab="builtin">游戏自带</button></div>
      <div class="search-row"><input id="map-search" type="search" placeholder="搜索地图名…" autocomplete="off"><button id="map-refresh" class="mini" title="刷新">↻</button></div>
      <div id="map-list" class="map-list"><div class="map-empty">读取中…</div></div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close>取消</button></div>`);
  let tab = 'user', q = '';
  const draw = () => {
    const list = $('map-list');
    if (!list) return;
    const items = S.maps.filter((m) => !!m.builtin === (tab === 'builtin'))
      .filter((m) => !q || String(m.name || '').toLowerCase().includes(q))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (!items.length) {
    list.innerHTML = `<div class="map-empty">${tab === 'user' ? '「My Maps」里还没有地图。新建一张地图并保存后会出现在这里。' : (q ? '没有匹配的地图' : '没有自带地图')}</div>`;
      return;
    }
    list.innerHTML = items.map((m) => {
      const kb = m.size ? Math.max(1, Math.round(m.size / 1024)) + ' KB' : '';
      return `<button class="map-item" data-path="${esc(m.path)}" data-builtin="${m.builtin ? 1 : 0}" data-name="${esc(m.name)}">
        <div class="mt"><div class="mn">${esc(stripExt(m.name))}</div><div class="ms">${m.sub || ''} ${kb}</div></div>
        <span class="tag ${m.builtin ? '' : 'mine'}">${m.builtin ? '自带' : '我的'}</span></button>`;
    }).join('');
    list.querySelectorAll('.map-item').forEach((el) => {
      el.addEventListener('click', () => openMapByPath({ path: el.dataset.path, builtin: el.dataset.builtin === '1', name: el.dataset.name }));
    });
  };
  document.querySelectorAll('#dialog [data-mtab]').forEach((b) => {
    b.addEventListener('click', () => {
      tab = b.dataset.mtab;
      document.querySelectorAll('#dialog [data-mtab]').forEach((x) => x.classList.toggle('active', x === b));
      draw();
    });
  });
  const search = $('map-search');
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); draw(); });
  $('map-refresh').addEventListener('click', async () => {
    $('map-list').innerHTML = '<div class="map-empty">读取中…</div>';
    try { await refreshMaps(true); } catch (e) { $('map-list').innerHTML = `<div class="map-empty">读取失败：${esc(e.message)}</div>`; return; }
    draw();
  });
  try {
    await refreshMaps(false);
  } catch (e) {
    $('map-list').innerHTML = `<div class="map-empty">读取失败：${esc(e.message)}</div>`;
    return;
  }
  draw();
}

/* ================================================================ dialogs: new */

function newMapDialog() {
  const sel = { size: 152, levels: 1, players: 2 };
  const seg = (id, opts, cur) => opts.map((o) =>
    `<button class="btn small ${o.v === cur ? 'gold active' : ''}" data-${id}="${o.v}">${esc(o.label)}</button>`).join('');
  showDialog(`
    <div class="dlg-head"><h3>新建剧本地图</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="field"><label>地图名称</label><input id="nv-name" type="text" value="新剧本地图" maxlength="60" autocomplete="off"></div>
      <div class="field"><label>地图尺寸</label><div class="seg" id="nv-size">${seg('size', [{ v: 76, label: '小型 76' }, { v: 152, label: '中型 152' }, { v: 228, label: '大型 228' }, { v: 304, label: '巨型 304' }], sel.size)}</div></div>
      <div class="field"><label>层数</label><div class="seg" id="nv-levels">${seg('levels', [{ v: 1, label: '仅地面' }, { v: 2, label: '地面 + 地下' }], sel.levels)}</div></div>
      <div class="field"><label>玩家数</label><div class="seg" id="nv-players">${seg('players', [{ v: 2, label: '2 人' }, { v: 3, label: '3 人' }, { v: 4, label: '4 人' }, { v: 5, label: '5 人' }, { v: 6, label: '6 人' }], sel.players)}</div></div>
      <div class="form-note">默认地形是草地，地面全部可见。创建后可用“地形”“对象”工具自由编辑；保存到固定文件夹「My Maps」（游戏“新游戏 → 剧本”列表里的 [My Maps] 文件夹）；回到游戏打开“新游戏 → 剧本 → [My Maps]”即可看到并开局。</div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="nv-ok">创建</button></div>`);
  const wire = (wrapId, key) => {
    document.querySelectorAll(`#${wrapId} .btn`).forEach((b) => b.addEventListener('click', () => {
      sel[key] = +b.dataset[key];
      document.querySelectorAll(`#${wrapId} .btn`).forEach((x) => x.classList.toggle('gold', x === b));
    }));
  };
  wire('nv-size', 'size'); wire('nv-levels', 'levels'); wire('nv-players', 'players');
  $('nv-ok').addEventListener('click', () => {
    const name = ($('nv-name').value || '').trim() || '新剧本地图';
    try {
      const doc = newMapDoc({ size: sel.size, levels: sel.levels, players: sel.players, name, description: '', difficulty: 1 });
      doc._bodyLen = 0;
      closeDialog();
      setDoc(doc, { path: null, saveName: '', builtin: false, dirty: true });
      toast('已创建：' + name);
    } catch (e) {
      toast('创建失败：' + e.message, true);
    }
  });
}

/* ================================================================ dialogs: props */

function propsDialog() {
  if (!S.doc) return;
  const r = S.doc.rules;
  showDialog(`
    <div class="dlg-head"><h3>地图属性</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="field"><label>地图名称（显示在游戏里）</label><input id="pv-name" type="text" value="${esc(r.name.text || '')}" maxlength="80" autocomplete="off"></div>
      <div class="field"><label>简介 / 描述</label><textarea id="pv-desc" rows="4">${esc(r.description ? r.description.text : '')}</textarea></div>
      <div class="field-row">
        <div class="field"><label>难度</label><select id="pv-diff">${DIFF_LABEL.map((l, i) => `<option value="${i}"${(r.difficulty === i) ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>地图信息</label><div class="form-note" style="padding-top:9px">${SIZE_LABEL[r.size] || r.size}（${r.size}）· ${r.levels} 层 · ${r.players.length} 名玩家 · 版本 ${r.version}</div></div>
      </div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="pv-ok">确定</button></div>`);
  $('pv-ok').addEventListener('click', () => {
    const name = ($('pv-name').value || '').trim() || '新剧本地图';
    r.name.text = name;
    r.description.text = $('pv-desc').value || '';
    r.difficulty = +$('pv-diff').value || 0;
    markDirty(); closeDialog(); updateTitle();
    toast('属性已更新');
  });
}

/* ================================================================ save */

async function fallbackDownload(name) {
  const bytes = await saveH4c(S.doc);
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name + '.h4c';
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 500);
  S.saveName = name; S.path = null; S.builtin = false; S.dirty = false; S.mapsLoaded = false;
  closeDialog(); updateTitle();
  toast('已下载：' + name + '.h4c');
}

// true when saved; false on failure or when the overwrite question is up (then onSaved runs after it is answered).
async function saveMapWithName(name, overwrite, onSaved) {
  try {
    if (!S.doc) return false;
    if (!HAS_BRIDGE) { await fallbackDownload(name); if (onSaved) onSaved(name); return true; }
    const doc = S.doc;
    if (doc.rules.name.text !== name && !doc._keepInternalName) { /* keep internal map name unchanged on rename-free save */ }
    const bytes = await saveH4c(doc);
    const b64 = bytesToB64(bytes);
    const r = await bridgeCall('saveMap', { name, bytes: b64, overwrite: !!overwrite });
    if (r && r.ok) {
      S.path = r.path || null; S.saveName = name; S.builtin = false; S.dirty = false; S.mapsLoaded = false;
      closeDialog(); updateTitle();
      toast('已保存到「My Maps」：' + name + '.h4c');
      if (onSaved) onSaved(name);
      return true;
    }
    if (r && r.exists && !overwrite) {
      confirmDialog('覆盖已有地图？', `地图目录里已有一张名为 “${name}” 的地图，覆盖后原文件将被替换。`, '覆盖保存', () => { saveMapWithName(name, true, onSaved); }, true);
      return false;
    }
    throw new Error((r && r.error) || '保存失败');
  } catch (e) {
    toast('保存失败：' + packError(e), true);
    return false;
  }
}

function saveAsDialog(onSaved) {
  if (!S.doc) return;
  const name0 = S.saveName || stripExt(S.doc.rules.name.text || '') || '新剧本地图';
  showDialog(`
    <div class="dlg-head"><h3>保存地图</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="field"><label>文件名（保存为 .h4c）</label><input id="sv-name" type="text" value="${esc(name0)}" maxlength="80" autocomplete="off"></div>
          <div class="form-note">保存到固定文件夹「My Maps」：游戏“新游戏 → 剧本”列表里的 [My Maps] 文件夹。地图标题（属性里设置）与文件名可以不同。</div>
    </div>
    <div class="dlg-foot"><button class="btn" data-close>取消</button><button class="btn primary" id="sv-ok">保存</button></div>`);
  $('sv-ok').addEventListener('click', async () => {
    let name = ($('sv-name').value || '').trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\.h4c$/i, '');
    if (!name) { toast('请输入文件名', true); return; }
    await saveMapWithName(name, false, onSaved);
  });
}

async function doSave() {
  if (!S.doc) return;
  if (!HAS_BRIDGE) { saveAsDialog(); return; }
  if (S.saveName && !S.builtin) { await saveMapWithName(S.saveName, true); }
  else saveAsDialog();
}

/* ================================================================ 测试地图（实机加载） */

// ▶ 测试: the map is saved to My Maps, then the app restarts with --test-map=<name>: the game
// itself is driven through its New Game > Scenario list (My Maps > the map > Next > Start) by
// driven by h4/src/resolution.cpp's TestMapTick, so the map is played by the real game code.
async function startTestMap(name) {
  try {
    const r = await bridgeCall('testMap', { name });
    if (r && r.ok) { toast('正在游戏里加载「' + (r.name || name) + '」…'); return; }
    toast('测试失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('测试失败：' + packError(e), true); }
}

async function testMap() {
  if (!S.doc) { toast('先打开或新建一张地图', true); return; }
  if (!HAS_BRIDGE) { toast('要在游戏里测试地图，请在游戏内打开编辑器', true); return; }
  if (S.builtin || !S.saveName) { saveAsDialog((name) => startTestMap(name)); return; }
  if (S.dirty) {
    const ok = await saveMapWithName(S.saveName, true);
    if (!ok) return;
  }
  await startTestMap(S.saveName);
}

/* ================================================================ toolbar / init */

function setMode(mode) {
  S.mode = mode;
  S.moving = false;
  document.querySelectorAll('#modes .mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  for (const m of ['select', 'terrain', 'road', 'rock', 'obstacle', 'elevation', 'object', 'erase']) $('panel-' + m).classList.toggle('hidden', m !== mode);
  if (mode === 'select') updateSelPanel();
  if (mode === 'erase') updateEraseCount();
  if (mode === 'elevation' && !S.view.heights) { S.view.heights = true; syncViewUI(); }
  requestRender();
}

function applySelOwnerFromBox(color) {
  // '选择'面板里改归属
  changeOwner(color);
}

// Bottom zoom bar: ticks every 25% (50..400), a finger drag (pointer events) or a tap sets the zoom
// (setZoomPct keeps the stage centre fixed), Home / 回到 100% = fitView again.
function bindZoomBar() {
  const tr = $('zoom-track');
  if (!tr) return;
  const ticks = $('zoom-ticks');
  if (ticks && !ticks.childElementCount) {
    for (let p = ZOOM_MIN; p <= ZOOM_MAX; p += ZOOM_STEP) {
      const t = document.createElement('i');
      t.style.left = (((p - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 100).toFixed(3) + '%';
      if (p % 100 === 0) t.className = 'major';
      ticks.appendChild(t);
    }
  }
  const pctAt = (clientX) => {
    const r = tr.getBoundingClientRect();
    const f = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    return ZOOM_MIN + f * (ZOOM_MAX - ZOOM_MIN);
  };
  let dragId = null;
  tr.addEventListener('pointerdown', (e) => {
    if (!S.doc) return;
    e.preventDefault();
    dragId = e.pointerId;
    try { tr.setPointerCapture(e.pointerId); } catch (_) { /* older WebView */ }
    setZoomPct(pctAt(e.clientX));
  });
  tr.addEventListener('pointermove', (e) => {
    if (dragId !== e.pointerId || !S.doc) return;
    e.preventDefault();
    setZoomPct(pctAt(e.clientX));
  });
  const end = (e) => {
    if (dragId !== e.pointerId) return;
    dragId = null;
    try { tr.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  };
  tr.addEventListener('pointerup', end);
  tr.addEventListener('pointercancel', end);
  tr.addEventListener('keydown', (e) => {
    if (!S.doc) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { setZoomPct(Math.round(zoomPct() / ZOOM_STEP) * ZOOM_STEP - ZOOM_STEP); e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { setZoomPct(Math.round(zoomPct() / ZOOM_STEP) * ZOOM_STEP + ZOOM_STEP); e.preventDefault(); }
    else if (e.key === 'Home') { fitView(); requestRender(); e.preventDefault(); }
  });
  $('zoom-reset').addEventListener('click', () => {
    if (!S.doc) return;
    fitView(); requestRender();
  });
  syncZoomUI();
}

/* ---------- top menu bar: 文件 / 编辑 / 查看 / 工具 / 帮助 (the original editor's menus) ---------- */

function closeMenus() {
  document.querySelectorAll('#menubar .menu.open').forEach((m) => m.classList.remove('open'));
}

// Refresh check marks / disabled state from S each time a menu opens (and after navigation).
function syncMenus() {
  for (const b of document.querySelectorAll('#menubar .mi[data-mode]')) b.classList.toggle('active', b.dataset.mode === S.mode);
  const set = (id, on) => { const el = $(id); if (el) el.classList.toggle('active', !!on); };
  set('btn-grid', S.view.grid); set('btn-heights', S.view.heights); set('btn-pass', S.pass);
  const u = $('btn-undo'), r = $('btn-redo'), d = $('btn-del');
  if (u) u.disabled = !S.undo.length;
  if (r) r.disabled = !S.redo.length;
  if (d) d.disabled = !S.sel;
  const lvl = $('mi-level');
  if (lvl) {
    const two = !!(S.doc && S.doc.rules.levels > 1);
    lvl.disabled = !two;
    const t = lvl.lastChild;
    if (t && t.nodeType === 3) t.textContent = S.level === 0 ? '切换到地下层' : '切换到地面层';
  }
}

function helpDialog() {
  showDialog(`
    <div class="dlg-head"><h3>工具与操作说明</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="form-note"><b>工具</b>（左侧栏，或顶部「工具」菜单；对应原版编辑器工具箱）</div>
      <div class="form-note"><b>选择工具</b>：轻点地图上的对象查看与修改（归属、移动、删除、更换英雄/兵种、内容字节）；点空地取消选择。</div>
      <div class="form-note"><b>地形工具</b>：选地形与笔刷大小，轻点或拖动绘制；岸边与不同地形的交界按原版规则自动生成过渡。</div>
      <div class="form-note"><b>道路工具</b>：砂石路 / 土路 / 碎石路等；相邻道路自动衔接转角与路面，路边地面自动接驳路缘；选「无」擦掉道路。</div>
      <div class="form-note"><b>岩石工具</b>：岩壁（洞窟）/ 石壁（石质）铺成不可通行的黑色岩壁、洞穴，与空地交界自动带岩石过渡；「清除岩石」恢复为普通地面。</div>
      <div class="form-note"><b>森林 / 山脉工具</b>（障碍）：按类别（树木、山脉、岩石、灌木、花卉、倒木、树桩、蘑菇等）与密度随机放置；已占用的格子、水面、熔岩、河道与岩壁会跳过。轻点或拖动。</div>
      <div class="form-note"><b>高地工具</b>：升高 / 降低（每格 ±8）；相邻角点高差自动限制在 16 以内；画布用明暗与高度数字显示起伏。</div>
      <div class="form-note"><b>对象工具</b>：原版对象调色板（冒险物体 / 宝物 / 角色 / 装饰物；阴云密布 / 战风），选类别后点条目放到地图上；可切换归属。</div>
      <div class="form-note"><b>擦除工具</b>：移除格子上的对象（从上往下），不改地形。</div>
      <div class="form-note"><b>地图操作</b>：单指拖动平移、双指缩放；底部缩放条 50%–400%，「回到 100%」恢复全图适应窗口。「查看」菜单可开关网格线、通行测试（红色＝英雄步行不能进入）与高度图，切换地面 / 地下层。</div>
      <div class="form-note"><b>文件</b>：「保存 / 另存为」写入固定文件夹「My Maps」（游戏「新游戏 → 剧本 → 我的地图」里可见）；「▶ 测试地图」保存后自动回到游戏加载开局试玩。</div>
    </div>
    <div class="dlg-foot"><button class="btn gold" data-close>知道了</button></div>`);
}

function aboutDialog() {
  showDialog(`
    <div class="dlg-head"><h3>关于地图编辑器</h3><button class="dlg-x" data-close>✕</button></div>
    <div class="dlg-body">
      <div class="form-note">ReHoMM4 应用内地图编辑器：用 HTML Canvas 重做的《英雄无敌 IV》剧本编辑工具，在游戏内打开，与游戏共用地图文件夹。</div>
      <div class="form-note">素材与规则来自原版：地形 / 道路 / 河流 / 悬崖元图块与 2358 个冒险地图精灵切自游戏 <code>.h4r</code>；对象分类取自原版编辑器调色板 <code>.aop</code>；313 位英雄、74 种怪物的原版头像、图标与地图动画取自 <code>text.h4r</code> 与图集；地形、道路、岩石的过渡按原版过渡表生成。</div>
      <div class="form-note">只支持单张剧本（<code>.h4c</code>）；多图战役文件会提示不支持。菜单与工具分类参考原版 Windows 战役编辑器：文件 / 编辑 / 查看 / 工具 / 帮助。</div>
    </div>
    <div class="dlg-foot"><button class="btn gold" data-close>好</button></div>`);
}

function initMenus() {
  const bar = $('menubar');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const mb = e.target.closest('.mb');
    if (mb) {
      const menu = mb.parentElement, was = menu.classList.contains('open');
      closeMenus();
      if (!was) { syncMenus(); menu.classList.add('open'); }
      return;
    }
    const mi = e.target.closest('.mi');
    if (!mi) return;
    closeMenus();
    if (mi.dataset.mode) { setMode(mi.dataset.mode); return; }
    if (mi.id === 'btn-del') { deleteSelected(); return; }
    if (mi.id === 'btn-props') { propsDialog(); return; }
    if (mi.id === 'mi-level') {
      if (S.doc && S.doc.rules.levels > 1) {
        const nb = document.querySelector(`#level-bar [data-level="${1 - S.level}"]`);
        if (nb) nb.click();
      }
      return;
    }
    if (mi.id === 'mi-zoom100') { fitView(); requestRender(); toast('缩放已回到 100%'); return; }
    if (mi.id === 'mi-help') { helpDialog(); return; }
    if (mi.id === 'mi-about') { aboutDialog(); return; }
    // The other items are the original buttons (#btn-new, #btn-open, ...): their own listeners run.
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#menubar')) closeMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
}

function bindEvents() {
  // top bar
  $('btn-open').addEventListener('click', openMapDialog);
  $('btn-new').addEventListener('click', newMapDialog);
  $('btn-props').addEventListener('click', propsDialog);
  $('btn-save').addEventListener('click', doSave);
  $('btn-saveas').addEventListener('click', () => saveAsDialog());
  $('btn-test').addEventListener('click', testMap);
  $('btn-pass').addEventListener('click', () => {
    S.pass = !S.pass;
    $('btn-pass').classList.toggle('active', S.pass);
    toast(S.pass ? '通行测试：红色格子英雄无法步行通过（水域、熔岩、建筑、树木、山川、部队等）' : '已关闭通行测试');
    requestRender();
  });
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('btn-grid').addEventListener('click', () => {
    S.view.grid = !S.view.grid; syncViewUI(); requestRender();
    toast(S.view.grid ? '已显示网格线' : '已隐藏网格线');
  });
  $('btn-heights').addEventListener('click', () => {
    S.view.heights = !S.view.heights; syncViewUI(); requestRender();
    toast(S.view.heights ? '已显示高度图（明暗 + 高度数字）。进入“高地”工具时也会自动显示' : '已隐藏高度图');
  });
  $('btn-exit').addEventListener('click', () => {
    const leave = async () => {
      if (HAS_BRIDGE) { try { await bridgeCall('exit'); } catch (e) { toast('退出失败：' + e.message, true); } }
      else { closeDialog(); toast('浏览器预览模式'); }
    };
    if (S.doc && S.dirty) {
      confirmDialog('退出编辑器？', '当前地图有未保存的修改，退出后这些修改会丢失。', '仍然退出', leave, true);
    } else leave();
  });

  initMenus();

  // modes
  document.querySelectorAll('#modes .mode').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // level bar
  $('level-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-level]');
    if (!b || !S.doc) return;
    S.level = +b.dataset.level;
    if (S.sel && S.sel.level !== S.level) { S.sel = null; S.moving = false; }
    updateLevelBar(); updateSelPanel(); updateEraseCount(); requestRender();
  });

  // selection panel
  $('sel-box').addEventListener('click', (e) => {
    const ob = e.target.closest('[data-owner]');
    if (ob) { applySelOwnerFromBox(+ob.dataset.owner); return; }
    if (e.target.closest('#sel-move')) {
      if (!S.sel) return;
      S.moving = !S.moving;
      updateSelPanel(); requestRender();
      toast(S.moving ? '轻点地图上的目标格子来移动对象' : '已取消移动');
      return;
    }
    if (e.target.closest('#sel-del')) { deleteSelected(); return; }
    if (e.target.closest('#sel-next')) {
      if (!S.sel) return;
      const hits = S.doc.objects.filter((o) => o.level === S.sel.level && o.x === S.sel.x && o.y === S.sel.y);
      if (hits.length < 2) return;
      const idx = hits.indexOf(S.sel);
      selectObj(hits[(idx + 1) % hits.length]);
      return;
    }
  });

  // hero / creature army editing in the selection panel
  $('sel-box').addEventListener('change', (e) => {
    const o = S.sel;
    if (!o || !o.isArmy) return;
    const t = e.target;
    if (t.id === 'hero-pick') {
      const h = ACT ? ACT.heroList.find((x) => x.kw === t.value) : null;
      if (h) applyHeroFields(o, h.cls, h.sex, h.portrait);
      else applyHeroFields(o, 255, 255, 0xFFFF);
      return;
    }
    if (t.id === 'hero-cls' || t.id === 'hero-sex') {
      const f = heroFields(o);
      if (!f) return;
      applyHeroFields(o, t.id === 'hero-cls' ? +t.value : f.cls, t.id === 'hero-sex' ? +t.value : f.sex, f.portrait);
      return;
    }
    if (t.dataset.stackKind != null || t.dataset.stackCount != null) {
      const slot = +(t.dataset.stackKind != null ? t.dataset.stackKind : t.dataset.stackCount);
      const st = parseStacks(o).find((s) => s.slot === slot);
      if (!st || st.empty) return;
      if (t.dataset.stackKind != null) applyStack(o, st, +t.value, st.count);
      else applyStack(o, st, st.kind, clamp(t.value | 0, 0, 65535));
      return;
    }
  });

  // terrain panel
  $('terrain-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-idx]');
    if (!b) return;
    S.terrain.terrain = +b.dataset.idx;
    S.terrain.subtype = 0;
    syncTerrainUI();
  });
  $('road-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-idx]');
    if (!b) return;
    S.terrain.road = +b.dataset.idx;
    syncTerrainUI();
  });
  document.querySelectorAll('.brush-grid').forEach((el) => el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-brush]');
    if (!b) return;
    S.brush = +b.dataset.brush;
    syncTerrainUI();
  }));
  // road / rock / obstacle / elevation panels (original editor tools)
  $('road-grid2').addEventListener('click', (e) => {
    const b = e.target.closest('[data-idx]');
    if (!b) return;
    S.terrain.road = +b.dataset.idx;
    syncTerrainUI();
  });
  $('rock-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rock]');
    if (!b) return;
    S.rockVal = +b.dataset.rock;
    syncTerrainUI();
  });
  $('obst-family').addEventListener('change', (e) => {
    S.obstFamily = e.target.value;
    syncTerrainUI();
  });
  $('obst-amount').addEventListener('click', (e) => {
    const b = e.target.closest('[data-amt]');
    if (!b) return;
    S.obstAmount = +b.dataset.amt;
    syncTerrainUI();
  });
  $('elev-grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-elev]');
    if (!b) return;
    S.elevDir = +b.dataset.elev;
    syncTerrainUI();
    toast(S.elevDir > 0 ? '高地工具：升高（每格 +8）' : '高地工具：降低（每格 -8）');
  });

  // palette: the original editor's tree (metagroup chips -> group chips -> objects), or search
  $('obj-mgs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mg]');
    if (!b) return;
    S.pal.mg = +b.dataset.mg; S.pal.grp = 0; S.pal.page = 1;
    renderPalette();
  });
  $('obj-groups').addEventListener('click', (e) => {
    const b = e.target.closest('[data-grp]');
    if (!b) return;
    S.pal.grp = +b.dataset.grp; S.pal.page = 1;
    renderPalette();
  });
  $('obj-list').addEventListener('click', (e) => {
    const el = e.target.closest('.obj-item');
    if (!el) return;
    const it = ITEM_BY_KEY.get(el.dataset.key);
    if (!it) return;
    S.place = it;
    renderPicked(); renderPalette();
  });
  $('obj-pager').addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.disabled) return;
    const pages = Math.max(1, Math.ceil(paletteItems().length / PAL_PAGE));
    let p = S.pal.page;
    const k = b.dataset.page;
    if (k === 'first') p = 1; else if (k === 'prev') p -= 1; else if (k === 'next') p += 1; else p = pages;
    p = Math.min(pages, Math.max(1, p));
    if (p === S.pal.page) return;
    S.pal.page = p;
    renderPalette();
    // bring the top of the new page back into view (the pager sits at the bottom of the panel)
    const panel = $('panel-object'), list = $('obj-list');
    panel.scrollTop = Math.max(0, list.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 6);
  });
  const search = $('obj-search');
  search.addEventListener('input', () => {
    S.pal.q = search.value || '';
    S.pal.page = 1;
    renderPalette();
  });
  $('obj-clear').addEventListener('click', () => {
    search.value = ''; S.pal.q = ''; S.pal.page = 1; renderPalette();
  });
  $('place-owner').addEventListener('click', (e) => {
    const b = e.target.closest('[data-powner]');
    if (!b) return;
    const v = b.dataset.powner;
    S.placeOwner = (v === 'auto') ? 'auto' : +v;
    renderPlaceOwners();
  });

  // dialog close (delegated)
  $('overlay').addEventListener('click', (e) => {
    if (e.target === $('overlay')) { closeDialog(); return; }
    if (e.target.closest('[data-close]') || e.target.closest('.dlg-x')) closeDialog();
  });

  // canvas
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // bottom zoom bar
  bindZoomBar();

  window.addEventListener('resize', () => {
    if (S.doc) { fitView(); requestRender(); }
  });
}

// Dev/test hook: lets the automated UI smoke test inspect state without reaching into the closure.
window.__h4editor = { S, fitView, requestRender, TOKEN: 'H4EDITOR', PAL_PAGE, setZoomPct, zoomPct, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP,
  paletteItems, currentPalGroup, PAL_TREE, ALL_ITEMS, HERO_ITEMS, CREATURE_ITEMS, parseStacks, passabilityMap, heroFields, isHeroArmy,
  act: ACT, pal: PAL, pass: PASS, OBST, ROCK_OPTIONS, tileSig, vIndex, brushCells,
  regionAround, recomputeTerrain, recomputeRoads, recomputeRocks, rockTransitionAt,
  TRANSITION_CODES, TRANSITION_INDEX };

function init() {
  buildPalette();
  buildObstacleFamilies();
  buildTerrainUI();
  renderPlaceOwners();
  renderPicked();
  renderPalette();
  bindEvents();
  updateTitle(); updateEmpty(); updateSelPanel(); updateEraseCount(); syncUndoUI(); syncViewUI();
  requestRender();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

})();
