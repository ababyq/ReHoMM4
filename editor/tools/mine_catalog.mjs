// Mine the shipped map corpus for a palette catalogue of placeable map objects.
//   node editor/tools/mine_catalog.mjs <maps folder> <out catalog.js>
// For every model it records the most common object header (kind ids/names) and
// body bytes, plus how often the model occurs and how many body variants exist.
import fs from 'node:fs';
import path from 'node:path';
import { loadH4c, isCampaignContainer, H4Text } from '../js/h4c.js';

const dir = process.argv[2];
const outFile = process.argv[3] || new URL('../data/catalog.js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
if (!dir) { console.error('usage: mine_catalog.mjs <maps folder> [out catalog.js]'); process.exit(2); }

function* walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.h4c$/i.test(e.name)) yield p;
  }
}

const hex = (b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex');
const models = new Map(); // model -> { total, sigs: Map<sig, {count, kind, body, ownerAt, len}> }
const heroArmies = new Map(); // body hex -> { count, name, cls, sex, portrait }
let maps = 0, skipped = 0, armyObjects = 0, objects = 0, failed = 0;
const t0 = Date.now();
for (const p of walk(dir)) {
  const bytes = new Uint8Array(fs.readFileSync(p));
  if (isCampaignContainer(bytes)) { skipped++; continue; }
  let doc;
  try { doc = await loadH4c(bytes); } catch (e) { failed++; console.error('skip', path.basename(p), String(e.message).slice(0, 80)); continue; }
  maps++;
  for (const o of doc.objects) {
    if (o.isArmy) {
      armyObjects++;
      // Hero armies (map army v9 with a hero in the first slot): keep templates for the palette.
      const b = o.raw;
      if (b.length > 20 && b[0] === 9 && b[1] === 0 && b[5] === 1) {
        const hexBody = Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('hex');
        let h = heroArmies.get(hexBody);
        if (!h) {
          h = { count: 0, name: '', cls: b[10], sex: b[11], portrait: b[8] | (b[9] << 8) };
          try {
            const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
            let p = 17;
            const rdStr = () => {
              if (p + 2 > b.length) throw new Error('eof');
              const n = dv.getUint16(p, true); p += 2;
              if (p + n > b.length) throw new Error('eof');
              const t = new H4Text(b.subarray(p, p + n)); p += n;
              return t.text;
            };
            rdStr(); // biography
            h.name = rdStr();
          } catch { /* keep raw template */ }
          heroArmies.set(hexBody, h);
        }
        h.count++;
      }
      continue;
    }
    objects++;
    const body = hex(o.raw);
    const sigKind = o.kind.map((k) => k[1].toString()).join('|');
    const sig = sigKind + '\u0001' + body;
    let m = models.get(o.model);
    if (!m) { m = { total: 0, sigs: new Map() }; models.set(o.model, m); }
    m.total++;
    let s = m.sigs.get(sig);
    if (!s) {
      s = { count: 0, kind: o.kind.map((k) => [k[0], k[1].toString()]), body, ownerAt: o.ownerAt, len: o.raw.length };
      m.sigs.set(sig, s);
    }
    s.count++;
    if (s.ownerAt === null && o.ownerAt !== null) s.ownerAt = o.ownerAt;
  }
  if (maps % 100 === 0) console.error(`  ${maps} maps...`);
}

const list = [...models.entries()].map(([model, m]) => {
  const entries = [...m.sigs.values()].sort((a, b) => b.count - a.count);
  const best = entries[0];
  // Owner byte offset of the default (most common) body: bodies of one model can differ
  // (e.g. a random town's random link shifts where the owner byte sits), so use the
  // template body's own offset instead of requiring every variant to agree.
  const ownerAt = best.ownerAt;
  return {
    model, type: best.kind[0][1], total: m.total, kinds: best.kind,
    body: best.body, bodyCount: best.count, variants: entries.length, ownerAt,
    // a few extra body variants (when a model carries different contents, e.g. artifact piles)
    samples: entries.slice(1, 4).map((e) => ({ body: e.body, count: e.count })),
  };
});
list.sort((a, b) => a.type.localeCompare(b.type) || b.total - a.total || a.model.localeCompare(b.model));
const catalog = { generated: new Date().toISOString(), maps, objects, armyObjects, models: list };
// Distinct hero arms: the most common of each class, so the palette has one of every kind.
const byClass = new Map();
for (const [hexBody, h] of heroArmies) {
  const cur = byClass.get(h.cls);
  if (!cur || h.count > cur.count) byClass.set(h.cls, { ...h, body: hexBody });
}
const heroes = [...byClass.values()].sort((a, b) => a.cls - b.cls).map((h, i) => ({
  name: h.name || `英雄${i + 1}`, cls: h.cls, sex: h.sex, portrait: h.portrait, count: h.count, body: h.body,
}));
catalog.heroes = heroes;
console.log(`heroArmies: ${heroArmies.size} distinct; hero templates: ${heroes.length}`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, '// Generated by editor/tools/mine_catalog.mjs from the shipped maps; do not edit.\nwindow.H4_CATALOG = ' + JSON.stringify(catalog) + ';\n');
const size = fs.statSync(outFile).size;
console.log(`maps=${maps} skipped=${skipped} failed=${failed} objects=${objects} armyObjects=${armyObjects} models=${list.length} -> ${outFile} (${(size / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
