// Heroes IV scenario map (.h4c) reader/writer.
//
// Format knowledge comes from the h4r reverse-engineering notes (decomp/h4c.md,
// FORMATS.md) and the independent research in this repo's history; this file is a
// clean implementation for the in-app map editor, verified byte-for-byte against
// the shipped maps (tools/roundtrip.mjs).
//
// A map document keeps every byte it does not model: the "middle" rules block
// (events, obelisks, per-player settings, allowed bitsets, AI importance) is
// carried as raw bytes, objects keep their whole body (only positions, model,
// kinds and, where the field is fixed-width, the owner are editable), and text
// strings keep their original bytes so unedited values round-trip exactly.

export const TC = {
  TERRAIN_NAMES: ['water', 'grass', 'rough', 'swamp', 'volcanic', 'snow', 'sand', 'dirt',
    'subterranean', 'river', 'lava_river', 'ice_river', 'magic_all', 'magic_life', 'magic_order',
    'magic_death', 'magic_chaos', 'magic_nature', 'special_combat'],
  TERRAIN_LABELS: ['水', '草地', '荒地', '沼泽', '火山', '雪地', '沙地', '泥地', '地下',
    '河流', '熔岩河', '冰河', '魔法之地', '生命之地', '秩序之地', '死亡之地', '混乱之地',
    '自然之地', '战场'],
  TERRAIN_SUBTYPES: [2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  ROAD_NAMES: ['none', 'gravel', 'dirt', 'cobblestone'],
  ROAD_LABELS: ['无', '碎石路', '土路', '石板路'],
  DEFAULT_VISIBILITY: 0x80000,
};

export class H4Error extends Error {}

// ---------------------------------------------------------------- byte io

class Reader {
  constructor(data, pos = 0) {
    this.d = data;
    this.pos = pos;
    this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  need(n) {
    if (this.pos + n > this.d.length) throw new H4Error(`read past end at 0x${this.pos.toString(16)}`);
  }
  take(n) { this.need(n); const b = this.d.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  u8() { this.need(1); return this.d[this.pos++]; }
  u16() { this.need(2); const v = this.dv.getUint16(this.pos, true); this.pos += 2; return v; }
  u32() { this.need(4); const v = this.dv.getUint32(this.pos, true); this.pos += 4; return v; }
  i32() { this.need(4); const v = this.dv.getInt32(this.pos, true); this.pos += 4; return v; }
  i16() { this.need(2); const v = this.dv.getInt16(this.pos, true); this.pos += 2; return v; }
  zero(what) {
    const v = this.u16();
    if (v !== 0 && v !== 0xFFFF) throw new H4Error(`${what}: version ${v} at 0x${(this.pos - 2).toString(16)}`);
    return v;
  }
  // A length-prefixed byte string. The text is a best-effort decoding for display;
  // raw bytes are what gets written back when the text was not edited.
  string() {
    const raw = this.take(this.u16());
    return new H4Text(raw);
  }
}

class Writer {
  constructor() { this.chunks = []; this.len = 0; }
  bytes(b) { this.chunks.push(b); this.len += b.length; }
  u8(v) { this.bytes(new Uint8Array([v & 0xFF])); }
  u16(v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v & 0xFFFF, true); this.bytes(b); }
  u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); this.bytes(b); }
  i32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v | 0, true); this.bytes(b); }
  string(t) { const raw = t instanceof H4Text ? t.bytes() : encodeMapString(String(t)); this.u16(raw.length); this.bytes(raw); }
  result() {
    const out = new Uint8Array(this.len);
    let o = 0;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    return out;
  }
}

// ---------------------------------------------------------------- text

const CP1252_HIGH = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E,
  0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
};
const CP1252_UNDEF = new Set([0x81, 0x8D, 0x8F, 0x90, 0x9D]);
let cp1252Decoder = null;
let gbkDecoder = null;
let gbkEncoder = null;

function decoder(label) {
  try { return new TextDecoder(label, { fatal: true }); } catch { return null; }
}

function decodeRawAsText(raw) {
  // Matches the reference reader: cp1252 when every byte is defined, else latin-1.
  if (!cp1252Decoder) cp1252Decoder = decoder('windows-1252');
  if (cp1252Decoder) {
    let ok = true;
    for (const b of raw) if (b >= 0x80 && b <= 0x9F && CP1252_UNDEF.has(b)) { ok = false; break; }
    if (ok) return cp1252Decoder.decode(raw);
  }
  let s = '';
  for (const b of raw) s += String.fromCharCode(b);
  return s;
}

function decodeRawForDisplay(raw) {
  // Chinese mod maps store GBK bytes. TextDecoder('gbk') turns them into readable
  // text; the raw bytes stay the property of the H4Text either way.
  let high = 0;
  for (const b of raw) if (b >= 0x80) high++;
  if (high >= 2) {
    if (!gbkDecoder) gbkDecoder = decoder('gbk');
    if (gbkDecoder) {
      try {
        const s = gbkDecoder.decode(raw);
        if (/[\u3400-\u9fff]/.test(s)) return s;
      } catch { /* not GBK */ }
    }
  }
  return decodeRawAsText(raw);
}

function encodeMapString(s) {
  // ASCII/Latin-1 first, then cp1252 punctuation, then GBK for CJK.
  let latin = true;
  for (const ch of s) if (ch.codePointAt(0) > 0xFF) { latin = false; break; }
  if (latin) {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xFF;
    return out;
  }
  // GBK (build the reverse table once from the decoder).
  try {
    const bytes = encodeGbk(s);
    if (bytes) return bytes;
  } catch { /* fall through */ }
  // Last resort: cp1252 punctuation if possible, else '?'.
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp <= 0xFF) out.push(cp);
    else if (CP1252_HIGH[cp] !== undefined) out.push(CP1252_HIGH[cp]);
    else out.push(0x3F);
  }
  return new Uint8Array(out);
}

function encodeGbk(s) {
  if (!gbkEncoder) {
    gbkEncoder = new Map();
    const d = decoder('gbk');
    if (!d || d.encoding !== 'gbk') return null;
    const pair = new Uint8Array(2);
    const one = new Uint8Array(1);
    for (let a = 0x81; a <= 0xFE; a++) {
      for (let b = 0x40; b <= 0xFE; b++) {
        if (b === 0x7F) continue;
        pair[0] = a; pair[1] = b;
        try {
          const ch = d.decode(pair);
          if (ch.length === 1 && ch !== '\uFFFD' && !gbkEncoder.has(ch)) gbkEncoder.set(ch, (a << 8) | b);
        } catch { /* undefined pair */ }
      }
    }
    for (let a = 0x80; a <= 0xFE; a++) {
      if (a === 0x80 || a === 0xFF) continue;
      one[0] = a;
      try { const ch = d.decode(one); if (ch.length === 1 && !gbkEncoder.has(ch)) gbkEncoder.set(ch, a); } catch { /* */ }
    }
  }
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x7F) { out.push(cp); continue; }
    const code = gbkEncoder.get(ch);
    if (code === undefined) return null;
    if (code > 0xFF) { out.push(code >> 8, code & 0xFF); } else out.push(code);
  }
  return new Uint8Array(out);
}

export class H4Text {
  constructor(raw) {
    this.raw = raw;
    this._orig = undefined;
    this._text = null;
    this._dirty = false;
  }
  get orig() { if (this._orig === undefined) this._orig = decodeRawForDisplay(this.raw); return this._orig; }
  get text() { return this._dirty ? this._text : this.orig; }
  set text(v) { this._text = v; this._dirty = v !== this.orig; }
  get dirty() { return this._dirty; }
  static from(s) {
    const t = new H4Text(encodeMapString(s));
    t._orig = s;
    t._text = s;
    t._dirty = true;
    return t;
  }
  set(s) { this._text = s; this._dirty = s !== this.orig; }
  bytes() { return this._dirty ? encodeMapString(this._text) : this.raw; }
  toString() { return this.text; }
}

// ---------------------------------------------------------------- gzip

async function gunzip(bytes) {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gzip(bytes) {
  const cs = new CompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------------------------------------------------------------- container

const MAGIC = 'H4CAMPAIGN';

export function isCampaignContainer(bytes) {
  if (bytes.length < 15) return false;
  for (let i = 0; i < 10; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) return false;
  return bytes[14] !== 0;
}

export async function decodeContainer(bytes) {
  if (bytes.length < 15) throw new H4Error('不是 .h4c 文件（太短）');
  for (let i = 0; i < 10; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) throw new H4Error('不是 .h4c 文件');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint32(10, true);
  const flag = bytes[14];
  if (flag !== 0) throw new H4Error('这是战役容器（多张地图），编辑器只处理单张剧本地图');
  let body;
  try {
    body = await gunzip(bytes.subarray(15));
  } catch (e) {
    // Some user maps carry trailing bytes after the gzip stream; retry trimming them.
    let ok = false;
    for (let cut = 1; cut <= 16 && !ok; cut++) {
      try { body = await gunzip(bytes.subarray(15, bytes.length - cut)); ok = true; } catch { /* next */ }
    }
    if (!ok) throw new H4Error('地图数据解压失败：' + (e && e.message ? e.message : e));
  }
  return { version, body };
}

export async function encodeContainer(body, version = 22) {
  const packed = await gzip(body);
  const out = new Uint8Array(15 + packed.length);
  for (let i = 0; i < 10; i++) out[i] = MAGIC.charCodeAt(i);
  new DataView(out.buffer).setUint32(10, version, true);
  out[14] = 0;
  out.set(packed, 15);
  return out;
}

// ---------------------------------------------------------------- tiles helpers

export function rowRanges(size) {
  const half = size >> 1;
  const rows = [];
  for (let r = 0; r < size; r++) {
    const d = r < half ? r : size - 1 - r;
    rows.push([half - 1 - d, half + 1 + d]);
  }
  return rows;
}

export function vertexRowRanges(size) {
  const t = rowRanges(size);
  const rows = [[t[0][0], t[0][1] + 1]];
  for (let i = 1; i < size; i++) rows.push([Math.min(t[i - 1][0], t[i][0]), Math.max(t[i - 1][1], t[i][1]) + 1]);
  rows.push([t[t.length - 1][0], t[t.length - 1][1] + 1]);
  return rows;
}

export function makeTile() {
  return { terrain: 1, subtype: 0, road: 0, rock: 0, rockTransition: 0, visibility: TC.DEFAULT_VISIBILITY, transitions: [], roadTransitions: [] };
}

// ---------------------------------------------------------------- rules

function readRules(body) {
  const r = new Reader(body);
  const m = {};
  m.version = r.u16();
  m.expansion = m.version >= 28 ? r.u16() : 0;
  m.size = r.u16();
  m.levels = r.u8();
  m.terrainSeed = r.u32();
  const np = r.u8();
  m.players = [];
  for (let i = 0; i < np; i++) {
    const color = r.u8(), playable = r.u8(), unknown = r.u8();
    if (r.u8() !== 0) throw new H4Error('town type set version');
    m.players.push({ color, playable, unknown, townMask: r.u8() });
  }
  m.name = r.string();
  m.difficulty = r.u8();
  m.description = r.string();
  r.zero('teams');
  const nt = r.u8();
  m.teams = Array.from(r.take(nt));
  m.lossText = r.u8() ? r.string() : null;
  m.victoryText = r.u8() ? r.string() : null;
  if (m.version >= 25) m.flagA = r.u8();
  if (m.version >= 24) {
    m.cutScenes = [];
    for (let i = 0; i < 2; i++) {
      if (r.u8()) {
        r.zero('cut scene');
        m.cutScenes.push({ text: r.string(), first: r.string(), second: r.string() });
      } else m.cutScenes.push(null);
    }
  }
  if (m.version >= 27) m.notes = r.string();
  if (m.version >= 29) m.flagB = r.u8();
  const midStart = r.pos;
  readGlobalEvents(r);
  readMiddleRest(r, m);
  m.middleRaw = body.subarray(midStart, r.pos);
  return { rules: m, objectsOffset: r.pos };
}

function readBitset(r) {
  r.zero('bit set');
  const n = r.u16();
  r.take((n + 7) >> 3);
}

// Everything between the global event lists and the object count: obelisk
// rewards, per-player settings, allowed artifacts/skills/spells, the two
// artifact bitsets and the AI importance tables.
function readMiddleRest(r, m) {
  for (let i = 0; i < 12; i++) {
    r.zero('obelisk');
    const has = r.u8();
    r.u16();
    if (has) {
      const n = r.u16();
      for (let j = 0; j < n; j++) {
        r.zero('obelisk reward');
        const kind = r.string().toString();
        if (kind === 'artifact') { readArtifactType(r); r.u32(); }
        else if (kind === 'material') { r.u8(); r.u32(); }
        else throw new H4Error(`obelisk reward ${JSON.stringify(kind)}`);
      }
    }
  }
  for (let i = 0; i < m.players.length; i++) {
    r.u8();
    if (r.u8()) r.u16();
    if (m.version >= 23) r.u8();
  }
  if (m.version > 17) {
    if (r.u8()) readBitset(r);
    if (r.u8()) r.take(r.u16());
  }
  if (m.version >= 18 && r.u8()) {
    if (r.u8() !== 0) throw new H4Error('skill set version');
    r.take(5);
  }
  if (m.version > 17 && r.u8()) {
    const n = r.u16();
    r.take((n + 7) >> 3);
  }
  if (m.version >= 22) { readBitset(r); readBitset(r); }
  if (m.version >= 23) {
    for (let i = 0; i < 3; i++) { r.zero('AI importance'); r.take(3 * r.u16()); }
  }
}

function readGlobalEvents(r) {
  for (let i = 0, n = r.u16(); i < n; i++) { r.zero('timed event'); readTimedBase(r); r.take(2); }
  for (let i = 0, n = r.u16(); i < n; i++) { r.zero('triggerable event'); readDiscrete(r); r.string(); }
  for (let i = 0, n = r.u16(); i < n; i++) { r.zero('continuous event'); readScript(r); r.string(); }
  for (let i = 0, n = r.u16(); i < n; i++) {
    const v = r.u16();
    if (v > 1) throw new H4Error('placed event version');
    readDiscrete(r);
    if (v >= 1) r.take(2);
    r.string();
  }
}

function writeDefaultMiddle(rules) {
  const w = new Writer();
  for (let i = 0; i < 4; i++) w.u16(0);
  for (let i = 0; i < 12; i++) { w.u16(0); w.u8(0); w.u16(0xFFFF); }
  for (const p of rules.players) { w.u8(p.color); w.u8(0); w.u8(0); }
  w.u8(0); w.u8(0); w.u8(0); w.u8(0);
  for (const fill of [0xFF, 0x00]) { w.u16(0); w.u16(248); w.bytes(new Uint8Array(31).fill(fill)); }
  for (let i = 0; i < 3; i++) { w.u16(0); w.u16(0); }
  return w.result();
}

function writeRules(rules) {
  const w = new Writer();
  w.u16(rules.version);
  if (rules.version >= 28) w.u16(rules.expansion);
  w.u16(rules.size);
  w.u8(rules.levels);
  w.u32(rules.terrainSeed);
  w.u8(rules.players.length);
  for (const p of rules.players) { w.u8(p.color); w.u8(p.playable); w.u8(p.unknown); w.u8(0); w.u8(p.townMask); }
  w.string(rules.name);
  w.u8(rules.difficulty);
  w.string(rules.description);
  w.u16(0);
  w.u8(rules.teams.length);
  w.bytes(Uint8Array.from(rules.teams));
  for (const t of [rules.lossText, rules.victoryText]) {
    if (t) { w.u8(1); w.string(t); } else w.u8(0);
  }
  if (rules.version >= 25) w.u8(rules.flagA);
  if (rules.version >= 24) {
    for (const s of rules.cutScenes || [null, null]) {
      if (s) { w.u8(1); w.u16(0); w.string(s.text); w.string(s.first); w.string(s.second); } else w.u8(0);
    }
  }
  if (rules.version >= 27) w.string(rules.notes);
  if (rules.version >= 29) w.u8(rules.flagB);
  w.bytes(rules.middleRaw || writeDefaultMiddle(rules));
  return w.result();
}

// ---------------------------------------------------------------- scripts (only needed to find where things end)

function readScript(r) { const v = r.u16(); readAction(r, v); }
function readSequence(r, v) { for (let i = 0, n = r.u16(); i < n; i++) readAction(r, v); }
function readArtifactType(r) {
  const t = r.u16();
  if (t >= 249) throw new H4Error(`artifact type ${t}`);
  if (t === 0x7C || t === 0xA6) r.u16();
  return t;
}
function readArtifactList(r) { for (let i = 0, n = r.u16(); i < n; i++) readArtifactType(r); }
function readSpellSet(r) { const v = r.u8(); if (v > 2) throw new H4Error(`spell set version ${v}`); r.take(v === 0 ? 23 : 24); }
function readSkillSet(r) { if (r.u8() !== 0) throw new H4Error('skill set version'); r.take(5); }

const ACT_SIMPLE = new Set(['build', 'change_owner', 'clear_lc_text', 'clear_l_msg', 'clear_vc_text', 'clear_v_msg', 'disable_vc', 'enable_vc', 'lose', 'win']);
const ACT_U8_U16 = new Set(['dec_mana', 'inc_mana', 'dec_pop', 'inc_pop', 'give_spell']);
const ACT_U8_U16_U8 = new Set(['dec_damage', 'dec_max_hp', 'dec_max_mana', 'dec_speed', 'inc_damage', 'inc_max_hp', 'inc_max_mana', 'inc_speed']);
const ACT_U8_U8 = new Set(['dec_luck', 'dec_morale', 'inc_luck', 'inc_morale', 'inc_move', 'inc_level']);
const ACT_STR = new Set(['detonate', 'gosub']);
const ACT_STR_LIST = new Set(['give_artifact', 'rem_artifact']);
const ACT_CREATURE = new Set(['give_creature', 'take_creature']);
const ACT_MATERIAL = new Set(['give_material', 'take_material']);
const ACT_SKILL = new Set(['give_skill', 'inc_skill']);
const ACT_NOOP = new Set(['no_op', 'rem_event', 'rem_this']);
const ACT_LC = new Set(['set_lc_text', 'set_l_msg', 'set_vc_text', 'set_v_msg']);
const ACT_LONG = new Set(['ask', 'seq', 'if', 'text']);

function readAction(r, version) {
  const kind = r.string().toString();
  if (ACT_SIMPLE.has(kind)) { r.u8(); return; }
  if (kind === 'combat') { r.u8(); readArmy(r); readAction(r, version); readAction(r, version); return; }
  if (kind === 'if') { readBoolean(r); readAction(r, version); readAction(r, version); return; }
  if (ACT_U8_U16.has(kind)) { r.u8(); r.u16(); return; }
  if (ACT_U8_U16_U8.has(kind)) { r.u8(); r.u16(); r.u8(); return; }
  if (ACT_U8_U8.has(kind)) { r.u8(); r.u8(); return; }
  if (ACT_STR.has(kind)) { r.string(); return; }
  if (kind === 'text') { r.string(); if (version >= 1) readSequence(r, version); return; }
  if (ACT_STR_LIST.has(kind)) { r.u8(); readArtifactList(r); return; }
  if (ACT_CREATURE.has(kind)) { r.u8(); r.u16(); r.u16(); return; }
  if (ACT_MATERIAL.has(kind)) { r.u8(); r.take(28); return; }
  if (ACT_SKILL.has(kind)) { r.take(3); return; }
  if (kind === 'inc_exp') { r.u8(); r.u32(); return; }
  if (ACT_NOOP.has(kind)) return;
  if (kind === 'ask') { r.string(); readAction(r, version); readAction(r, version); return; }
  if (kind === 'seq') { readSequence(r, version); return; }
  if (kind === 'set_bool') { r.string(); readBoolean(r); return; }
  if (kind === 'set_num') { r.string(); readNumeric(r); return; }
  if (ACT_LC.has(kind)) { r.u8(); r.string(); return; }
  throw new H4Error(`unknown script action ${JSON.stringify(kind)} at 0x${r.pos.toString(16)}`);
}

function readNumeric(r) {
  const kind = r.string().toString();
  if (kind === 'day' || kind === 'dow' || kind === 'month' || kind === 'week' || kind === 'wom') return;
  if (kind === '/' || kind === '-' || kind === '+' || kind === '%' || kind === '*') { readNumeric(r); readNumeric(r); return; }
  if (kind === 'neg') { readNumeric(r); return; }
  if (kind === 'creatures') { r.u8(); r.u16(); return; }
  if (kind === 'exp_level' || kind === 'player' || kind === 'total_creatures' || kind === 'total_heroes') { r.u8(); return; }
  if (kind === 'mastery' || kind === 'materials') { r.take(2); return; }
  if (kind === 'lit') { r.take(4); return; }
  if (kind === 'rand') { r.take(8); return; }
  if (kind === 'var') { r.string(); return; }
  throw new H4Error(`unknown numeric expression ${JSON.stringify(kind)} at 0x${r.pos.toString(16)}`);
}

function readBoolean(r) {
  const kind = r.string().toString();
  if (kind === 'and' || kind === 'or') { readBoolean(r); readBoolean(r); return; }
  if (kind === 'not') { readBoolean(r); return; }
  if (kind === '==' || kind === '>' || kind === '>=' || kind === '<' || kind === '<=') { readNumeric(r); readNumeric(r); return; }
  if (kind === 'true' || kind === 'false') return;
  if (kind === 'has_alignment' || kind === 'is_alignment' || kind === 'is_color') { r.take(2); return; }
  if (kind === 'has_hero' || kind === 'owns_hero' || kind === 'owns_town') { r.u8(); r.string(); return; }
  if (kind === 'give_skill?') { r.take(3); return; }
  if (kind === 'has_artifact') { r.take(2); readArtifactType(r); return; }
  if (kind === 'is_dead' || kind === 'is_imprisoned' || kind === 'var') { r.string(); return; }
  if (kind === 'is_computer' || kind === 'is_eliminated' || kind === 'is_human') { r.u8(); return; }
  throw new H4Error(`unknown boolean expression ${JSON.stringify(kind)} at 0x${r.pos.toString(16)}`);
}

function readVersionedBoolean(r) { r.u16(); readBoolean(r); }

function readDiscrete(r) { readScript(r); r.string(); r.take(28); }
function readTimedBase(r) { readDiscrete(r); r.string(); r.u16(); r.u16(); }
function readBuiltIn(r) { r.zero('built-in event'); readDiscrete(r); r.take(2); }
function readOwnedTimed(r) { for (let i = 0, n = r.u16(); i < n; i++) { r.zero('owned timed event'); readTimedBase(r); r.take(2); } }
function readOwnedTriggerable(r) { for (let i = 0, n = r.u16(); i < n; i++) { r.zero('owned triggerable event'); readDiscrete(r); r.string(); r.take(2); } }
function readOwnedContinuous(r) { for (let i = 0, n = r.u16(); i < n; i++) { r.zero('owned continuous event'); readScript(r); r.string(); r.take(3); } }
function readOwnedEvents(r, n) { for (let i = 0; i < n; i++) readBuiltIn(r); readOwnedTimed(r); readOwnedTriggerable(r); readOwnedContinuous(r); }

function readArmy(r) {
  r.zero('army');
  for (let i = 0; i < 7; i++) {
    const slot = r.u8();
    if (slot === 0xFF) continue;
    if (slot === 0) {
      const v = r.u16();
      if (v > 1) throw new H4Error(`creature stack version ${v}`);
      r.take(4);
      if (v >= 1) readArtifactList(r);
    } else if (slot === 1) readHero(r);
    else throw new H4Error(`army slot ${slot} at 0x${(r.pos - 1).toString(16)}`);
  }
}

function readHero(r) {
  const v = r.u16();
  if (v < 8 || v > 10) throw new H4Error(`hero version ${v}`);
  r.take(5);
  r.take(v < 10 ? 4 : 2);
  r.take(2);
  r.string();
  r.string();
  if (r.u8()) r.take(36);
  readSpellSet(r);
  for (let i = 0; i < 14; i++) if (r.u8()) readArtifactType(r);
  readArtifactList(r);
  readOwnedEvents(r, 3);
  if (v >= 9) r.u8();
}

function readMapArmy(r) {
  const v = r.u16();
  if (v < 3 || v > 9) throw new H4Error(`map army version ${v}`);
  const owner = r.u8();
  readArmy(r);
  if (v === 4 || (v >= 5 && r.u8())) r.take(2);
  if (v >= 6) readOwnedEvents(r, 3);
  for (const k of [7, 8, 9]) if (v >= k) r.u8();
  return owner;
}

// ---------------------------------------------------------------- object bodies

const PLAIN = new Set(['academy', 'arena', 'artifact_pile', 'blacksmith', 'blattner_stone', 'border_gate', 'border_guard', 'bridge', 'buoy', 'campfire', 'cartographer', 'chain', 'clover_field', 'coliseum', 'corpse', 'creature_bank', 'decorative', 'dolphin_school', 'exhausted_mine', 'eye_of_the_magi', 'faerie_ring', 'flotsam', 'fountain', 'hut_of_the_magi', 'idol_of_fortune', 'kelp_beds', 'keymaster_tent', 'magic_gem', 'mana_recharger', 'material_pile', 'medicine_wagon', 'mercenary_camp', 'movement_booster', 'nothing', 'obelisk', 'oyster', 'path_arrow', 'pathfinder', 'port', 'rainbow', 'random_artifact', 'random_material_pile', 'random_potion', 'random_staff', 'random_tome', 'sacred_grove', 'sanctuary', 'selection_ring', 'ship', 'shipwreck_survivor', 'sphinx', 'stagecoach', 'system_object', 'tavern', 'temple', 'tower', 'trading_post', 'training_grounds', 'treasure', 'tree_of_knowledge', 'vein', 'victory_flag']);
const NAMED = new Set(['deletion_marker', 'event_trigger', 'ferry', 'gateway', 'ocean_bottle', 'pandoras_box', 'sign', 'subterranean_gate', 'teleporter_entrance', 'teleporter_exit', 'whirlpool']);
const SCRIPTABLE = new Set(['creature_dwelling', 'lighthouse', 'random_weekly_material_generator', 'shipyard', 'weekly_material_generator', 'windmill']);

function readVersion(r, top, what) {
  const v = r.u16();
  if (v > top) throw new H4Error(`${what}: version ${v} at 0x${(r.pos - 2).toString(16)}`);
  return v;
}

function readRandomKind(r) {
  r.zero('random kind');
  const k = r.string().toString();
  if (k === 'player') r.u8();
  else if (k === 'town') r.string();
  else if (k !== 'none') throw new H4Error(`random kind ${JSON.stringify(k)}`);
  return k;
}

function readOwnedScriptable(r, v) {
  let owner = null;
  if (v >= 1) owner = r.u8();
  if (v >= 2) readOwnedTriggerable(r);
  return owner;
}

function readTownData(r) {
  const v = r.u16();
  if (v < 6 || v > 8) throw new H4Error(`town data version ${v}`);
  const ownerAt = r.pos;
  const owner = r.u8();
  r.string();
  if (r.u8()) readArmy(r);
  if (r.u8()) r.take(12);
  else r.u8();
  for (let i = 0; i < 4; i++) readBuiltIn(r);
  readOwnedTimed(r); readOwnedTriggerable(r); readOwnedContinuous(r);
  if (v >= 7 && r.u8()) { readSkillSet(r); readSkillSet(r); }
  if (v >= 8) r.u8();
  return { owner, ownerAt };
}

// Returns { owner, ownerAt } (ownerAt = offset inside the body where the owner byte sits).
function readBody(r, t) {
  if (PLAIN.has(t)) { r.zero(t); return {}; }
  if (NAMED.has(t)) { if (readVersion(r, 1, t) >= 1) r.string(); return {}; }
  if (SCRIPTABLE.has(t)) {
    const v = readVersion(r, 2, t);
    const at = r.pos;
    const owner = readOwnedScriptable(r, v);
    return v >= 1 ? { owner, ownerAt: at } : {};
  }
  if (t === 'school' || t === 'teacher') {
    if (readVersion(r, 1, t) >= 1) { readSkillSet(r); readSkillSet(r); }
    return {};
  }
  if (t === 'mine' || t === 'garrison') {
    const v = readVersion(r, 2, t);
    const at = r.pos;
    const owner = v >= 1 ? r.u8() : 6;
    if (v >= 2 && owner !== 6) r.u8();
    if (v >= 2) for (let i = 0; i < 4; i++) readBuiltIn(r);
    readOwnedContinuous(r); readOwnedTimed(r); readOwnedTriggerable(r);
    if (v >= 2 && r.u8()) readArmy(r);
    return v >= 1 ? { owner, ownerAt: at } : {};
  }
  if (t === 'abandoned_mine') {
    const v = readVersion(r, 1, t);
    if (v >= 1) for (let i = 0; i < 4; i++) readBuiltIn(r);
    readOwnedContinuous(r); readOwnedTimed(r); readOwnedTriggerable(r);
    if (v >= 1 && r.u8()) readArmy(r);
    return {};
  }
  if (t === 'artifact') { if (readVersion(r, 1, t) >= 1) r.u32(); return {}; }
  if (t === 'conservatory') { if (readVersion(r, 1, t) >= 1) { readSpellSet(r); readSpellSet(r); } return {}; }
  if (t === 'obelisk_marker') { if (readVersion(r, 1, t) >= 1) r.u16(); return {}; }
  if (t === 'outpost') {
    if (readVersion(r, 1, t) >= 1) { const at = r.pos; return { owner: r.u8(), ownerAt: at }; }
    return {};
  }
  if (t === 'prison') { if (readVersion(r, 1, t) >= 1) readHero(r); return {}; }
  if (t === 'carryover_hero') {
    const v = readVersion(r, 2, t);
    if (v >= 1) {
      const at = r.pos;
      const owner = r.u8();
      r.string();
      if (v >= 2 && r.u8()) r.take(2);
      readOwnedEvents(r, 3);
      return { owner, ownerAt: at };
    }
    return {};
  }
  if (t === 'random_creature_dwelling') {
    const v = readVersion(r, 3, t);
    const at = r.pos;
    const seen = { 0: 0, 1: 1, 2: 1 }[v] !== undefined ? { 0: 0, 1: 1, 2: 1 }[v] : 2;
    const owner = readOwnedScriptable(r, seen);
    if (v >= 2) readRandomKind(r);
    return seen >= 1 ? { owner, ownerAt: at } : {};
  }
  if (t === 'random_conservatory') {
    const v = readVersion(r, 2, t);
    if (v === 2) { readSpellSet(r); readSpellSet(r); }
    if (v >= 1) readRandomKind(r);
    return {};
  }
  if (t === 'random_monster' || t === 'random_random_monster') {
    const v = readVersion(r, 4, t);
    if (v >= 3 && r.u8()) r.take(2);
    if (v >= 2) readOwnedEvents(r, 3);
    if (v >= 1) readRandomKind(r);
    if (v >= 4 && r.i32() >= 0) r.take(4);
    return {};
  }
  if (t === 'random_shrine') {
    const v = readVersion(r, 3, t);
    if (v === 1) r.take(23);
    else if (v >= 2) readSpellSet(r);
    if (v >= 3) readRandomKind(r);
    return {};
  }
  if (t === 'shrine') {
    const v = readVersion(r, 2, t);
    if (v === 1) r.take(23);
    else if (v === 2) readSpellSet(r);
    return {};
  }
  if (t === 'random_teacher') { if (readVersion(r, 1, t) >= 1) { r.u16(); readRandomKind(r); } return {}; }
  if (t === 'random_temple') { if (readVersion(r, 1, t) >= 1) readRandomKind(r); return {}; }
  if (t === 'quest_gate' || t === 'quest_guard' || t === 'seers_hut') {
    const v = readVersion(r, t === 'quest_gate' ? 1 : 2, t);
    if (v) {
      for (let i = 0; i < 4; i++) r.string();
      readScript(r); readVersionedBoolean(r);
      if (t === 'quest_guard') { r.string(); if (v >= 2) readScript(r); }
      else if (t === 'seers_hut') { r.string(); if (v >= 2) readScript(r); r.string(); if (v < 2) readScript(r); }
    }
    return {};
  }
  if (t === 'random_town') {
    if (r.u16() !== 7) throw new H4Error('random town version');
    readRandomKind(r);
    return readTownData(r);
  }
  if (t === 'town') {
    if (r.u16() !== 4) throw new H4Error('town version');
    readSpellSet(r); readSpellSet(r);
    return readTownData(r);
  }
  throw new H4Error(`object type ${JSON.stringify(t)} has no reader`);
}

// ---------------------------------------------------------------- map doc

export function decodeMapBody(body) {
  const { rules, objectsOffset } = readRules(body);
  const r = new Reader(body, objectsOffset);
  const count = r.u32();
  const objects = [];
  for (let i = 0; i < count; i++) {
    const x = r.i32(), y = r.i32(), level = r.i32(), isArmy = r.u8();
    const start = r.pos;
    if (isArmy) {
      const owner = readMapArmy(r);
      objects.push({ x, y, level, isArmy: true, model: '', kind: [], owner, ownerAt: 2, raw: body.subarray(start, r.pos) });
    } else {
      const model = r.string();
      r.zero('object type');
      const kind = [];
      for (let k = 0; k < 3; k++) { const id = r.u16(); kind.push([id, r.string()]); }
      const bodyStart = r.pos;
      const info = readBody(r, kind[0][1].toString());
      const raw = body.subarray(bodyStart, r.pos);
      objects.push({
        x, y, level, isArmy: false, model: model.toString(), modelRaw: model.raw, kind,
        owner: info.owner === undefined ? null : info.owner,
        ownerAt: info.ownerAt === undefined || info.ownerAt === null ? null : info.ownerAt - bodyStart,
        raw,
      });
    }
  }
  const tilesStart = r.pos;
  const nTiles = (() => { let n = 0; for (const [a, b] of rowRanges(rules.size)) n += b - a; return n * rules.levels; })();
  const tiles = [];
  for (let i = 0; i < nTiles; i++) {
    const terrain = r.u8(), subtype = r.u8(), road = r.u8(), rock = r.u8(), rockTransition = r.u8();
    const visibility = r.u32();
    const nt = r.u8();
    const transitions = [];
    for (let k = 0; k < nt; k++) transitions.push([r.u8(), r.u8(), r.u16(), r.u8()]);
    const nr = r.u8();
    const roadTransitions = [];
    for (let k = 0; k < nr; k++) roadTransitions.push([r.u8(), r.u16(), r.u8()]);
    tiles.push({ terrain, subtype, road, rock, rockTransition, visibility, transitions, roadTransitions });
  }
  const heights = r.take(body.length - r.pos);
  return {
    rules, objects, tiles, heights,
    _bodyLen: body.length, _tilesStart: tilesStart,
  };
}

export function encodeMapBody(doc) {
  const w = new Writer();
  w.bytes(writeRules(doc.rules));
  w.u32(doc.objects.length);
  for (const o of doc.objects) {
    w.i32(o.x); w.i32(o.y); w.i32(o.level); w.u8(o.isArmy ? 1 : 0);
    if (o.isArmy) {
      w.bytes(o.raw);
    } else {
      w.string(o.modelRaw ? new H4Text(o.modelRaw) : H4Text.from(o.model));
      w.u16(0);
      for (const [id, name] of o.kind) { w.u16(id); w.string(name); }
      w.bytes(o.raw);
    }
  }
  for (const t of doc.tiles) {
    w.u8(t.terrain); w.u8(t.subtype); w.u8(t.road); w.u8(t.rock); w.u8(t.rockTransition);
    w.u32(t.visibility >>> 0);
    w.u8(t.transitions.length);
    for (const [a, b, id, set] of t.transitions) { w.u8(a); w.u8(b); w.u16(id); w.u8(set); }
    w.u8(t.roadTransitions.length);
    for (const [rd, id, set] of t.roadTransitions) { w.u8(rd); w.u16(id); w.u8(set); }
  }
  w.bytes(doc.heights);
  return w.result();
}

// Load a .h4c file (Uint8Array) into a mutable document.
export async function loadH4c(bytes) {
  const { version, body } = await decodeContainer(bytes);
  const doc = decodeMapBody(body);
  doc.containerVersion = version;
  doc.fileBytes = bytes;
  return doc;
}

export async function saveH4c(doc) {
  const body = encodeMapBody(doc);
  return encodeContainer(body, doc.containerVersion || 22);
}

export function newMapDoc({ size = 76, levels = 1, players = 2, name = '新剧本地图', description = '', difficulty = 1 }) {
  const rules = {
    version: 29, expansion: 2, size, levels, terrainSeed: (Math.random() * 0xFFFFFFFF) >>> 0,
    players: Array.from({ length: players }, (_, i) => ({ color: i, playable: 1, unknown: 0, townMask: 0x3F })),
    name: H4Text.from(name), difficulty,
    description: H4Text.from(description),
    teams: Array.from({ length: players }, (_, i) => 1 << i),
    lossText: null, victoryText: null,
    flagA: 1, cutScenes: [null, null], notes: H4Text.from(''), flagB: 0, middleRaw: null,
  };
  const n = (() => { let k = 0; for (const [a, b] of rowRanges(size)) k += b - a; return k * levels; })();
  const tiles = Array.from({ length: n }, makeTile);
  const vrange = vertexRowRanges(size);
  let nv = 0;
  for (const [a, b] of vrange) nv += b - a;
  return {
    rules, objects: [], tiles, heights: new Uint8Array(nv * levels),
    containerVersion: 22, isNew: true,
  };
}

// Make a fresh object from a catalog template {model, kind:[[id,name],...], bodyHex}.
export function makeObject(template, x, y, level = 0) {
  const body = hexToBytes(template.body);
  // `raw` is the body only; the object header (model, type, kinds) is written by encodeMapBody.
  const ownerAt = template.ownerAt == null ? null : template.ownerAt;
  return {
    x, y, level, isArmy: template.isArmy === true, model: template.model, modelRaw: null,
    kind: template.kind, owner: template.owner ?? null, ownerAt, raw: body,
  };
}

export function setOwner(obj, color) {
  if (obj.ownerAt == null) return false;
  obj.raw[obj.ownerAt] = color;
  obj.owner = color;
  return true;
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export function bytesToHex(b) {
  let s = '';
  for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
  return s;
}
