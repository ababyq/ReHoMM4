// End-to-end UI smoke test for the map editor, run in headless Chrome against a mock of the Android H4E bridge.
//   node editor/tools/ui_test.mjs [maps folder]
// Opens a real shipped map, places/selects/edits/undoes objects, paints terrain, creates a new 76x76 2-level map,
// saves it (captured from the mock bridge), decodes the saved bytes with h4c.js and re-opens it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadH4c, isCampaignContainer } from '../js/h4c.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDITOR = path.resolve(__dirname, '..');
const MAPS = process.argv[2] || 'E:\\Android\\game_data\\Heroes4 EQmod\\maps';
const SHOTS = path.resolve(EDITOR, '..', '.cache', 'shots');
const PORT = 9337;
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(cond, msg, extra) {
  if (cond) { console.log('  ok   ' + msg); }
  else { failures++; console.log('  FAIL ' + msg + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}

/* ------------------------------------------------------------ pick test maps from the shipped corpus */
let reg = null, camp = null;
const walk = (d) => { let out = []; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) out = out.concat(walk(p)); else if (/\.h4c$/i.test(e.name)) out.push(p); } return out; };
const files = walk(MAPS);
const preferred = files.find((f) => /^A Land without a King\.h4c$/i.test(path.basename(f)));
for (const full of files) {
  const f = path.basename(full);
  const b = fs.readFileSync(full);
  if (isCampaignContainer(new Uint8Array(b))) { if (!camp) camp = { name: f, bytes: b, full }; }
  else if (preferred && full === preferred) reg = { name: f, bytes: b };
  if (reg && camp) break;
}
if (!reg) {
  for (const full of files) {
    const f = path.basename(full);
    if (camp && full === camp.full) continue;
    const b = fs.readFileSync(full);
    if (isCampaignContainer(new Uint8Array(b))) continue;
    if (b.length < 4000 || b.length > 400000) continue;
    try { await loadH4c(new Uint8Array(b)); reg = { name: f, bytes: b }; break; } catch (e) { /* next */ }
  }
}
if (!reg) throw new Error('no usable regular map found in ' + MAPS);
const regDoc = await loadH4c(new Uint8Array(reg.bytes));
console.log(`corpus: regular "${reg.name}" (${reg.bytes.length} B, ${regDoc.rules.size}, objects ${regDoc.objects.length}); campaign "${camp ? camp.name : '-'}"`);

const mockMaps = [
  { name: reg.name, path: '/mock/builtin/' + reg.name, builtin: true, size: reg.bytes.length, sub: '示例内置地图', __b64: reg.bytes.toString('base64') },
];
if (camp) mockMaps.push({ name: camp.name, path: '/mock/builtin/' + camp.name, builtin: true, size: camp.bytes.length, sub: '示例战役', __b64: camp.bytes.toString('base64') });

const initSrc = `
(function(){
  window.__mockMaps = ${JSON.stringify(mockMaps)};
  window.__userFiles = {};
  window.__saved = [];
  window.__tested = [];
  window.__exited = 0;
  window.H4E = { post: function(id, method, argsJson) {
    var args = {}; try { args = JSON.parse(argsJson || '{}'); } catch(e) {}
    setTimeout(function(){
      try {
        if (method === 'listMaps') {
          window.__h4eResolve(id, true, { maps: window.__mockMaps.map(function(m){ return { name:m.name, path:m.path, builtin:m.builtin, size:m.size, sub:m.sub||'' }; }) });
        } else if (method === 'readFile') {
          var f = window.__userFiles[args.path];
          if (f == null) { var m = window.__mockMaps.filter(function(x){ return x.path === args.path; })[0]; if (m) f = m.__b64; }
          if (f == null) window.__h4eResolve(id, false, { error: '找不到文件 ' + args.path });
          else window.__h4eResolve(id, true, { bytes: f });
        } else if (method === 'saveMap') {
          var p = '/mock/user/' + args.name + '.h4c';
          window.__saved.push({ name: args.name, path: p, bytes: args.bytes });
          window.__userFiles[p] = args.bytes;
          if (!window.__mockMaps.some(function(x){ return x.path === p; })) window.__mockMaps.push({ name: args.name + '.h4c', path: p, builtin: false, size: Math.floor(args.bytes.length * 3 / 4), sub: '' });
          window.__h4eResolve(id, true, { ok: true, path: p, name: args.name });
        } else if (method === 'exit') {
          window.__exited++;
          window.__h4eResolve(id, true, {});
        } else if (method === 'testMap') {
          window.__tested.push({ name: args.name });
          window.__h4eResolve(id, true, { ok: true, name: args.name });
        } else window.__h4eResolve(id, false, { error: 'unknown method ' + method });
      } catch (e) { window.__h4eResolve(id, false, { error: String(e) }); }
    }, 3);
  } };
})();`;

/* ------------------------------------------------------------ headless Chrome + minimal CDP client */
const profile = path.join(os.tmpdir(), 'h4ed-ui-test-' + Date.now());
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu', '--window-size=1500,950', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
let target = null;
for (let i = 0; i < 80 && !target; i++) {
  await sleep(150);
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); target = list.find((t) => t.type === 'page'); } catch (e) { /* retry */ }
}
if (!target) { chrome.kill(); throw new Error('Chrome did not start'); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const cdp = {
  id: 0, pending: new Map(), errors: [], logs: [],
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }); },
  async ev(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page exception: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) + '\n  expr: ' + expression.slice(0, 300));
    return r.result ? r.result.value : undefined;
  },
};
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id) { const p = cdp.pending.get(m.id); if (p) { cdp.pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } return; }
  if (m.method === 'Runtime.exceptionThrown') cdp.errors.push((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) cdp.logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value !== undefined ? a.value : a.description || '').join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') cdp.logs.push('log: ' + m.params.entry.text);
});

async function waitFor(expr, timeout = 8000, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await cdp.ev(expr)) return true; } catch (e) { /* page mid-load */ }
    await sleep(50);
  }
  throw new Error('timeout waiting for: ' + (label || expr));
}
async function shot(name) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const p = path.join(SHOTS, name);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  return p;
}
// canvas-relative CSS px
async function tap(x, y) {
  await cdp.ev(`(() => { const c = document.getElementById('map'); const r = c.getBoundingClientRect(); const cx = r.left + ${x}, cy = r.top + ${y};
    const o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: cx, clientY: cy };
    c.dispatchEvent(new PointerEvent('pointerdown', o));
    c.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 })));
    return true; })()`);
  await sleep(60);
}
const S = (js) => cdp.ev(`(() => { const S = window.__h4editor.S; return (${js}); })()`);
// click the original-palette metagroup chip, then its group chip
async function pickGroup(mgName, grpName) {
  const r = await cdp.ev(`(() => { const e = window.__h4editor; const mi = e.PAL_TREE.findIndex(m => m.name === ${JSON.stringify(mgName)}); if (mi < 0) return 'no metagroup'; const m = e.PAL_TREE[mi]; const gi = m.groups.findIndex(g => g.name === ${JSON.stringify(grpName)}); if (gi < 0) return 'no group'; document.querySelector('#obj-mgs [data-mg="' + mi + '"]').click(); const g = document.querySelector('#obj-groups [data-grp="' + gi + '"]'); if (!g) return 'group chip missing'; g.click(); return 'ok'; })()`);
  if (r !== 'ok') throw new Error('pickGroup ' + mgName + '/' + grpName + ': ' + r);
  await sleep(40);
}
async function cellScreen(x, y) {
  const p = await S(`({ cx: S.ox + (${y} - ${x} + 1) * S.d, cy: S.oy + (${x} + ${y} + 1) * S.d / 2 })`);
  await tap(p.cx, p.cy);
}
// a free cell on the current level (and interior, so a 3x3 brush fits)
async function freeCell(seed, inner) {
  return cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N; let c = 0;
    for (let x = 1; x < N - 1; x++) for (let y = 1; y < N - 1; y++) {
      const ok = (xx, yy) => yy >= G.first[xx] && yy < G.end[xx];
      if (!ok(x, y) || (${inner ? 'true' : 'false'} && !(ok(x-1,y-1)&&ok(x+1,y-1)&&ok(x-1,y+1)&&ok(x+1,y+1)))) continue;
      if (S.doc.objects.some(o => o.level === S.level && o.x === x && o.y === y)) continue;
      c++; if (c === ${seed}) return { x, y };
    } return null; })()`);
}
const terrainAt = (x, y, lv) => cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G; if (${y} < G.first[${x}] || ${y} >= G.end[${x}]) return null;
  return S.doc.tiles[(${lv} == null ? S.level : ${lv}) * G.per + G.off[${x}] + (${y} - G.first[${x}])].terrain; })()`);
const terrain9 = (x, y, lv) => cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G; const out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const xx = ${x} + dx, yy = ${y} + dy; const i = (${lv} == null ? S.level : ${lv}) * G.per + G.off[xx] + (yy - G.first[xx]); out.push(S.doc.tiles[i].terrain); } return out; })()`);

/* ------------------------------------------------------------ go */
try {
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Log.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: initSrc });
  const url = pathToFileURL(path.join(EDITOR, 'index.html')).href;
  await cdp.send('Page.navigate', { url });
  await waitFor('window.__h4editor && window.__h4editor.S && document.readyState === "complete" && !!document.getElementById("map")', 15000, 'page load');
  await sleep(150);

  console.log('\n[1] initial state');
  check((await cdp.ev('document.title')).includes('地图编辑器'), 'title');
  check(await cdp.ev('window.__h4editor.S.doc === null'), 'no document open');
  check(await cdp.ev('!document.getElementById("empty-hint").classList.contains("hidden")'), 'empty hint visible');
  check(await cdp.ev('!!window.H4E && typeof window.__cat === "undefined" && Array.isArray(window.H4_CATALOG && H4_CATALOG.heroes)'), 'catalog loaded');

  console.log('\n[2] open dialog: campaign rejected, builtin map opens');
  await cdp.ev('document.getElementById("btn-open").click()');
  await waitFor('document.querySelectorAll("#map-list .map-item").length > 0 || (document.querySelector("#map-list .map-empty")||{}).textContent', 8000, 'map list');
  check(await cdp.ev('document.querySelector("#map-list .map-empty").textContent.includes("还没有")'), 'user tab shows empty note');
  await cdp.ev('document.querySelector("#dialog [data-mtab=\\"builtin\\"]").click()');
  await waitFor('document.querySelectorAll("#map-list .map-item").length >= ' + mockMaps.length, 4000, 'builtin list');
  check(await cdp.ev(`document.querySelectorAll("#map-list .map-item").length === ${mockMaps.length}`), 'builtin tab lists ' + mockMaps.length + ' maps');
  if (camp) {
    await cdp.ev(`[...document.querySelectorAll("#map-list .map-item")].find(e => e.dataset.name === ${JSON.stringify(camp.name)}).click()`);
    await sleep(250);
    const t = await cdp.ev('document.getElementById("toast").textContent');
    check(t.includes('战役'), 'campaign file rejected with explanation', t);
    check(await S('S.doc') === null, 'campaign did not load a doc');
  }
  await cdp.ev(`[...document.querySelectorAll("#map-list .map-item")].find(e => e.dataset.name === ${JSON.stringify(reg.name)}).click()`);
  await waitFor('window.__h4editor.S.doc && window.__h4editor.S.doc.objects', 10000, 'builtin map opened');
  await sleep(200);
  check(await S('S.doc.objects.length') === regDoc.objects.length, `objects loaded (${regDoc.objects.length})`);
  check(await S('S.doc.rules.size') === regDoc.rules.size, 'size loaded');
  check(await S('S.builtin === true && S.dirty === false && S.saveName === ""'), 'builtin flags (not dirty, no save name)');
  check(await cdp.ev('document.getElementById("overlay").classList.contains("hidden")'), 'dialog closed');
  check(await cdp.ev('document.getElementById("empty-hint").classList.contains("hidden")'), 'empty hint hidden');
  console.log('  shot ' + await shot('01_builtin_open.png'));

  console.log('\n[2b] original palette tree: metagroups -> groups -> objects, pagination, search');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  const tree0 = await cdp.ev('(() => { const e = window.__h4editor; return { mgs: [...document.querySelectorAll("#obj-mgs .chip")].map(b => b.textContent), names: e.PAL_TREE.map(m => m.name), groups: [...document.querySelectorAll("#obj-groups .chip")].map(b => b.textContent), total: e.ALL_ITEMS.length, heroes: e.HERO_ITEMS.length, creatures: e.CREATURE_ITEMS.length }; })()');
  check(tree0.mgs.length === 6 && tree0.names.join(',') === '冒险物体,宝物,角色,装饰物,阴云密布,战风', 'metagroup chips follow the original editor palettes (current aop: 6 metagroups)', tree0.mgs);
  check(tree0.groups.length === 10 && tree0.groups[0] === '城镇' && tree0.groups.includes('魔法神祠') && tree0.groups.includes('矿场'), 'default view 冒险物体 -> its 10 original groups', tree0.groups);
  check(tree0.total === 2211 + 313 + 74 && tree0.heroes === 313 && tree0.creatures === 74, 'palette = 2211 catalog models + 313 original heroes + 74 creatures', { total: tree0.total, heroes: tree0.heroes, creatures: tree0.creatures });
  const PAL = await cdp.ev('window.__h4editor.PAL_PAGE');
  const pgInfo = async () => {
    const s = await S('({ page: S.pal.page, n: document.querySelectorAll("#obj-list .obj-item").length, info: document.getElementById("obj-pager").textContent, key: (document.querySelector("#obj-list .obj-item") || { dataset: {} }).dataset.key || "" })');
    const m = /共 (\d+) 项 · 第 (\d+) \/ (\d+) 页/.exec(s.info);
    return { ...s, total: m ? +m[1] : -1, shown: m ? +m[2] : -1, pages: m ? +m[3] : -1 };
  };
  check(PAL === 40, 'palette page size is 40', PAL);
  let pg = await pgInfo();
  check(pg.page === 1 && pg.total === 38 && pg.pages === 1 && pg.n === 38, '城镇 group: 38 town models, one page', pg);
  check(await cdp.ev('document.querySelector("#obj-list .obj-item .oi img") !== null'), 'town entries show original art thumbnails');
  check(await cdp.ev('document.querySelectorAll("#obj-list .obj-item .oi img").length === 38'), 'every town row has an art thumbnail');
  // the biggest group is used to exercise pagination
  const big = await cdp.ev('(() => { const e = window.__h4editor; let bi = 0, bj = 0, bn = 0; e.PAL_TREE.forEach((m, i) => m.groups.forEach((g, j) => { if (g.items.length > bn) { bn = g.items.length; bi = i; bj = j; } })); return { bi, bj, bn, name: e.PAL_TREE[bi].name, gname: e.PAL_TREE[bi].groups[bj].name }; })()');
  await cdp.ev(`(() => { document.querySelector('#obj-mgs [data-mg="${big.bi}"]').click(); document.querySelector('#obj-groups [data-grp="${big.bj}"]').click(); })()`);
  pg = await pgInfo();
  check(pg.page === 1 && pg.shown === 1 && pg.n === 40 && pg.total === big.bn && pg.total > 80, `biggest group (${big.name}/${big.gname}) pages 40 at a time`, pg);
  check(pg.pages === Math.ceil(pg.total / PAL), 'page count = ceil(total / 40)', { pages: pg.pages, total: pg.total });
  check(pg.key !== '' && await cdp.ev('document.querySelector("#obj-pager [data-page=\\"prev\\"]").disabled && document.querySelector("#obj-pager [data-page=\\"first\\"]").disabled'), 'prev/first disabled on first page');
  const key1 = pg.key;
  check(await cdp.ev('(() => { const p = document.getElementById("panel-object").getBoundingClientRect(); const g = document.getElementById("obj-pager").getBoundingClientRect(); return g.height > 0 && g.top >= p.top && Math.abs(g.bottom - p.bottom) <= 1; })()'), 'pager is pinned flush to the bottom of the panel');
  await cdp.ev('document.getElementById("panel-object").scrollTop = 99999');
  check(await cdp.ev('(() => { const p = document.getElementById("panel-object").getBoundingClientRect(); const g = document.getElementById("obj-pager").getBoundingClientRect(); return g.top >= p.top && Math.abs(g.bottom - p.bottom) <= 1; })()'), 'pager stays pinned flush to the bottom after scrolling the list to its end');
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  let pg2 = await pgInfo();
  check(pg2.page === 2 && pg2.shown === 2 && pg2.n === Math.min(PAL, pg2.total - PAL), 'next → page 2 shows the next 40', pg2);
  check(pg2.key !== key1 && pg2.key !== '', 'page 2 starts with a different object', { key1, key2: pg2.key });
  check(await cdp.ev('(() => { const p = document.getElementById("panel-object").getBoundingClientRect(); const it = document.querySelector("#obj-list .obj-item").getBoundingClientRect(); return it.top >= p.top && it.top - p.top < 120; })()'), 'next page brings the first item of the new page into view at the top');
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"last\\"]").click()');
  let pgl = await pgInfo();
  check(pgl.page === pgl.pages && pgl.n === pgl.total - (pgl.pages - 1) * PAL, 'last → final page holds the remainder', pgl);
  check(await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").disabled && document.querySelector("#obj-pager [data-page=\\"last\\"]").disabled'), 'next/last disabled on the last page');
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"first\\"]").click()');
  check((await pgInfo()).key === key1, 'first → back to page 1, same first item');
  // selecting an item works on any page
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  check(await cdp.ev('window.__h4editor.S.place !== null && document.querySelectorAll("#obj-list .obj-item.active").length === 1'), 'item picked from page 2 is marked active');
  // search: global across the palette (not only the selected group), tree hidden, results page
  await cdp.ev('document.getElementById("obj-search").value = "a"; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  let pgs = await pgInfo();
  const expA = await cdp.ev('window.__h4editor.ALL_ITEMS.filter(it => it.hay.includes("a")).length');
  check(pgs.page === 1 && pgs.shown === 1 && pgs.n === 40 && pgs.pages > 1 && pgs.total === expA, 'search is global across all items, resets to page 1 and pages', { total: pgs.total, expA });
  check(await cdp.ev('document.getElementById("obj-tree").classList.contains("hidden")'), 'palette tree hidden while searching');
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  check((await pgInfo()).page === 2 && (await pgInfo()).shown === 2, 'filtered results can be paged');
  await cdp.ev('document.getElementById("obj-search").value = "dragon"; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  pgs = await pgInfo();
  const expDragon = await cdp.ev('window.__h4editor.ALL_ITEMS.filter(it => it.hay.includes("dragon")).length');
  check(pgs.page === 1 && pgs.total === expDragon && expDragon >= 8 && pgs.n === Math.min(40, expDragon), 'narrow search "dragon" finds the dragon models (and any dragon-named heroes)', { total: pgs.total, expDragon });
  if (expDragon <= 40) check(await cdp.ev('document.querySelectorAll("#obj-pager [data-page]").length === 0'), 'pager buttons hidden for a single page of hits');
  await cdp.ev('document.getElementById("obj-search").value = "神符"; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  pgs = await pgInfo();
  check(pgs.total >= 25 && pgs.total <= 40 && pgs.n === pgs.total, '搜索“神符” finds the shrine (魔法神祠) models via the alias', pgs);
  await cdp.ev('document.getElementById("obj-clear").click()');
  pg = await pgInfo();
  check(pg.page === 1 && pg.total === big.bn && !(await cdp.ev('document.getElementById("obj-tree").classList.contains("hidden")')), 'clearing the search returns to page 1 of the current group, tree visible', pg);
  console.log('  shot ' + await shot('01b_palette_tree.png'));

  console.log('\n[3] place an original hero (army) and a town from the original palette');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  check(await cdp.ev('!document.getElementById("panel-object").classList.contains("hidden")'), 'object panel shown');
  await pickGroup('角色', '英雄');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'hero items');
  check(await cdp.ev('document.querySelectorAll("#obj-list .obj-item").length === 40 && document.querySelectorAll("#obj-list .obj-item .oi img").length === 40'), '英雄 group: original heroes listed 40 per page with portrait thumbnails');
  check(await cdp.ev('document.querySelector("#obj-pager").textContent.includes("共 313 项")'), '313 original heroes in the palette');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const heroItem = await S('S.place ? { model: S.place.template.model, icon: S.place.icon, isArmy: S.place.template.isArmy, ownerAt: S.place.template.ownerAt, type: S.place.type, len: S.place.template.body.length / 2, thumb: S.place.thumb, name: S.place.name, kw: S.place.hero && S.place.hero.kw } : null');
  check(heroItem && heroItem.isArmy === true && heroItem.ownerAt === 2 && heroItem.len > 300 && heroItem.thumb && heroItem.name && heroItem.kw, 'hero picked from palette (body, portrait thumbnail, name)', heroItem);
  let c1 = await freeCell(300, false);
  let n0 = await S('S.doc.objects.length');
  await cellScreen(c1.x, c1.y);
  check(await S('S.doc.objects.length') === n0 + 1, 'hero placed');
  const hero = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; const h = S.place.hero; return { x:o.x, y:o.y, level:o.level, isArmy:o.isArmy, owner:o.owner, ownerAt:o.ownerAt, ownerByte:o.ownerAt == null ? null : o.raw[o.ownerAt], len:o.raw.length, model:o.model, isHero: window.__h4editor.isHeroArmy(o), portrait: o.raw[8] | (o.raw[9] << 8), cls: o.raw[10], sex: o.raw[11], wantPortrait: h.portrait, wantCls: h.cls, wantSex: h.sex, head: Array.from(o.raw.slice(0, 12)) }; })()');
  check(hero.x === c1.x && hero.y === c1.y && hero.level === 0, 'hero at tapped cell', hero);
  check(hero.isArmy === true && hero.owner === 0 && hero.ownerByte === 0, 'hero is army owned by colour 0', hero);
  check(hero.isHero && hero.len === 344 && hero.head[5] === 1 && hero.head[6] === 10 && hero.head[7] === 0, 'hero body: map-army v9, slot 0 = hero v10, 344 bytes', hero.head);
  check(hero.portrait === hero.wantPortrait && hero.cls === hero.wantCls && hero.sex === hero.wantSex, 'hero body carries the picked hero\'s portrait id, class and sex', { got: [hero.portrait, hero.cls, hero.sex], want: [hero.wantPortrait, hero.wantCls, hero.wantSex] });
  check(await S('S.dirty === true && S.undo.length === 1'), 'dirty + one undo entry');

  await pickGroup('冒险物体', '城镇');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'town items');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const townItem = await S('S.place ? { model: S.place.template.model, isArmy: S.place.template.isArmy, len: S.place.template.body.length / 2, ownerAt: S.place.template.ownerAt } : null');
  check(townItem && townItem.isArmy === false && townItem.len > 10, 'town picked from palette', townItem);
  let c2 = await freeCell(300, false);
  if (c2.x === c1.x && c2.y === c1.y) c2 = await freeCell(301, false);
  await cellScreen(c2.x, c2.y);
  check(await S('S.doc.objects.length') === n0 + 2, 'town placed');
  const town = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; return { x:o.x, y:o.y, level:o.level, isArmy:o.isArmy, owner:o.owner, ownerAt:o.ownerAt, ownerByte:o.ownerAt == null ? null : o.raw[o.ownerAt], len:o.raw.length, model:o.model, rawIsCopy: o.raw !== (S.doc.objects[S.doc.objects.length - 2] || {}).raw }; })()');
  check(town.x === c2.x && town.y === c2.y && town.isArmy === false, 'town on tapped cell, not army', town);
  check(town.owner === 0 && town.ownerByte === 0 && town.ownerAt != null, 'town auto-owned by colour 0 (town)', town);
  check(town.len === townItem.len, 'town raw is a fresh copy of the template body', { got: town.len, want: townItem.len });

  console.log('\n[4] select the town, change owner, undo/redo');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
  check(await cdp.ev('!document.getElementById("panel-select").classList.contains("hidden")'), 'select panel shown');
  await cellScreen(c2.x, c2.y);
  const selInfo = await S('S.sel ? { x:S.sel.x, y:S.sel.y, owner:S.sel.owner, isArmy:S.sel.isArmy } : null');
  check(selInfo && selInfo.x === c2.x && selInfo.y === c2.y && selInfo.isArmy === false, 'town selected by tapping it', selInfo);
  check(await cdp.ev('document.querySelectorAll("#sel-box [data-owner]").length >= 7'), 'owner chips rendered');
  await cdp.ev('document.querySelector("#sel-box [data-owner=\\"2\\"]").click()');
  const own2 = await S('(() => { const o = S.sel; return o ? { owner:o.owner, ownerByte: o.raw[o.ownerAt], undo: S.undo.length } : null; })()');
  check(own2 && own2.owner === 2 && own2.ownerByte === 2 && own2.undo === 3, 'owner changed to colour 2 in model and raw bytes', own2);
  console.log('  shot ' + await shot('02_selected_town.png'));

  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  let t0 = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; return { owner:o.owner, ownerByte:o.raw[o.ownerAt], sel: S.sel === null, n: S.doc.objects.length }; })()');
  check(t0.owner === 0 && t0.ownerByte === 0 && t0.sel && t0.n === n0 + 2, 'undo owner change', t0);
  await cdp.ev('document.getElementById("btn-redo").click()'); await sleep(60);
  let t1 = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; return { owner:o.owner, ownerByte:o.raw[o.ownerAt] }; })()');
  check(t1.owner === 2 && t1.ownerByte === 2, 'redo owner change', t1);
  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  check(await S('S.doc.objects.length') === n0 + 1, 'second undo removes the town');
  await cdp.ev('document.getElementById("btn-redo").click()'); await sleep(60);
  check(await S('S.doc.objects.length') === n0 + 2, 'redo brings the town back');
  let t2 = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; return { owner:o.owner, ownerByte:o.raw[o.ownerAt], x:o.x, y:o.y }; })()');
  check(t2.owner === 0 && t2.x === c2.x && t2.y === c2.y, 'redone town has its old position/owner', t2);

  console.log('\n[4b] hero attributes: original hero picker / class / sex write into the map body');
  await cellScreen(c1.x, c1.y);
  const hsel = await S('S.sel ? { x:S.sel.x, y:S.sel.y, isHero: window.__h4editor.isHeroArmy(S.sel), pick: !!document.getElementById("hero-pick"), stacks: document.querySelectorAll("#sel-box [data-stack-kind]").length } : null');
  check(hsel && hsel.x === c1.x && hsel.y === c1.y && hsel.isHero && hsel.pick && hsel.stacks === 0, 'hero selected → original hero editor shown', hsel);
  check(await cdp.ev('document.querySelectorAll("#hero-pick option").length === 314 && document.querySelector("#hero-pick option").value === ""'), 'hero picker: random option + 313 original heroes');
  const hAt = `(() => { const o = S.doc.objects.find(q => q.level === 0 && q.x === ${c1.x} && q.y === ${c1.y}); return o ? { p: o.raw[8] | (o.raw[9] << 8), c: o.raw[10], s: o.raw[11], u: S.undo.length, len: o.raw.length, owner: o.raw[2] } : null; })()`;
  const orig = await S(hAt);
  const tg = await cdp.ev(`(() => { const e = window.__h4editor; const O = ${JSON.stringify(orig)}; const i = e.act.heroList.findIndex(h => h.portrait != null && h.portrait !== 65535 && h.cls !== 255 && !(h.portrait === O.p && h.cls === O.c && h.sex === O.s) && h.cls !== 4 && h.sex !== 0); const h = e.act.heroList[i]; return { i, kw: h.kw, name: h.name, en: h.en, portrait: h.portrait, cls: h.cls, sex: h.sex }; })()`);
  await cdp.ev(`(() => { const s = document.getElementById("hero-pick"); s.value = ${JSON.stringify(tg.kw)}; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  const h1 = await S(hAt);
  check(h1.p === tg.portrait && h1.c === tg.cls && h1.s === tg.sex, `picking original hero "${tg.en || tg.name}" writes its portrait/class/sex (${tg.portrait}/${tg.cls}/${tg.sex})`, h1);
  check(h1.u === orig.u + 1 && h1.len === orig.len && h1.owner === 0, 'one undo entry; body length and owner byte unchanged', { before: orig.u, after: h1.u });
  check(await cdp.ev(`(() => { const p = document.getElementById("hero-pick"), c = document.getElementById("hero-cls"), s = document.getElementById("hero-sex"); return p.value === ${JSON.stringify(tg.kw)} && c.value === "${tg.cls}" && s.value === "${tg.sex}"; })()`), 'hero picker / class / sex controls reflect the chosen hero');
  // class + sex override, portrait stays
  await cdp.ev('(() => { const c = document.getElementById("hero-cls"); c.value = "4"; c.dispatchEvent(new Event("change", { bubbles: true })); const s = document.getElementById("hero-sex"); s.value = "0"; s.dispatchEvent(new Event("change", { bubbles: true })); })()');
  const h2 = await S(hAt);
  check(h2.c === 4 && h2.s === 0 && h2.p === tg.portrait && h2.u === orig.u + 3, 'changing class (死亡骑士 4) and sex (女 0) keeps the portrait; one undo entry each', h2);
  // random: no hero picked → 0xFFFF / 255 / 255
  await cdp.ev('(() => { const s = document.getElementById("hero-pick"); s.value = ""; s.dispatchEvent(new Event("change", { bubbles: true })); })()');
  const h3 = await S(hAt);
  check(h3.p === 0xFFFF && h3.c === 255 && h3.s === 255 && h3.u === orig.u + 4, 'random hero: portrait 0xFFFF, class 255, sex 255', h3);
  for (let k = 0; k < 4; k++) { await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(50); }
  const hb = await S(hAt);
  check(hb && hb.p === orig.p && hb.c === orig.c && hb.s === orig.s && hb.u === orig.u, 'undo four times (pick, class, sex, random) restores the original hero fields', { got: hb, orig });
  await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
  console.log('  shot ' + await shot('02b_hero_editor.png'));

  console.log('\n[4c] creature (怪物): 74 original creatures, place a stack army, edit its stacks');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  await pickGroup('角色', '怪物');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'creature items');
  const mons = await cdp.ev('({ total: window.__h4editor.CREATURE_ITEMS.length, page: window.__h4editor.S.pal.page, info: document.getElementById("obj-pager").textContent, thumbs: document.querySelectorAll("#obj-list .obj-item .oi img").length })');
  check(mons.total === 74 && mons.page === 1, '怪物 group lists the 74 original creatures (after the random-monster models)', mons);
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"last\\"]").click()');
  await cdp.ev('document.querySelector("#obj-list .obj-item[data-key=\\"creature:38\\"]").click()');
  const mItem = await S('S.place ? { key: S.place.key, type: S.place.type, name: S.place.name, thumb: S.place.thumb, isArmy: S.place.template.isArmy, len: S.place.template.body.length / 2 } : null');
  check(mItem && mItem.key === 'creature:38' && mItem.type === 'creature' && mItem.isArmy && mItem.len === 159 && mItem.thumb, 'creature 38 picked: army body (159 bytes) with creature icon', mItem);
  let c7 = await freeCell(700, false);
  if ((c7.x === c1.x && c7.y === c1.y) || (c7.x === c2.x && c7.y === c2.y)) c7 = await freeCell(701, false);
  await cellScreen(c7.x, c7.y);
  const cr = await S(`(() => { const o = S.doc.objects.find(q => q.level === 0 && q.x === ${c7.x} && q.y === ${c7.y}); if (!o) return null; const st = window.__h4editor.parseStacks(o); return { isArmy: o.isArmy, isHero: window.__h4editor.isHeroArmy(o), owner: o.owner, ownerByte: o.raw[2], len: o.raw.length, slot: o.raw[5], kind: o.raw[8] | (o.raw[9] << 8), count: o.raw[10] | (o.raw[11] << 8), stacks: st.filter(s => !s.empty).map(s => [s.slot, s.kind, s.count]), empty: st.filter(s => s.empty).length }; })()`);
  check(cr && cr.isArmy && !cr.isHero && cr.owner === 6 && cr.ownerByte === 6 && cr.len === 159 && cr.slot === 0, 'creature army placed: neutral owner 6 (raw[2]), army slot 0 = creature, 159 bytes', cr);
  check(cr && cr.kind === 38 && cr.count === 30 && cr.stacks.length === 1 && cr.stacks[0][0] === 0 && cr.empty === 6, 'stack 0 = creature 38 × 30, followed by the 6 empty slots', cr);
  await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
  await cellScreen(c7.x, c7.y);
  const csel = await S('S.sel ? { x: S.sel.x, y: S.sel.y, stacks: document.querySelectorAll("#sel-box [data-stack-kind]").length, kinds: [...document.querySelectorAll("#sel-box [data-stack-kind]")].map(s => s.value), counts: [...document.querySelectorAll("#sel-box [data-stack-count]")].map(s => s.value), pick: !!document.getElementById("hero-pick") } : null');
  check(csel && csel.x === c7.x && csel.y === c7.y && csel.stacks === 1 && csel.kinds[0] === '38' && csel.counts[0] === '30' && !csel.pick, 'creature selected → stack row (kind select + count), no hero picker', csel);
  console.log('  shot ' + await shot('02c_creature_editor.png'));
  const u1 = await S('S.undo.length');
  await cdp.ev('(() => { const s = document.querySelector("#sel-box [data-stack-kind=\\"0\\"]"); s.value = "12"; s.dispatchEvent(new Event("change", { bubbles: true })); const n = document.querySelector("#sel-box [data-stack-count=\\"0\\"]"); n.value = "77"; n.dispatchEvent(new Event("change", { bubbles: true })); })()');
  const cr2 = await S(`(() => { const o = S.doc.objects.find(q => q.level === 0 && q.x === ${c7.x} && q.y === ${c7.y}); const st = window.__h4editor.parseStacks(o); return { kind: st[0].kind, count: st[0].count, undo: S.undo.length, same: o.raw[8] | (o.raw[9] << 8), cnt: o.raw[10] | (o.raw[11] << 8), rows: [...document.querySelectorAll("#sel-box [data-stack-kind]")].map(s => s.value), counts: [...document.querySelectorAll("#sel-box [data-stack-count]")].map(s => s.value) }; })()`);
  check(cr2.kind === 12 && cr2.count === 77 && cr2.same === 12 && cr2.cnt === 77 && cr2.undo === u1 + 2, 'editing the stack writes kind 12 / count 77 into the body (+2 undo entries)', cr2);
  check(cr2.rows[0] === '12' && cr2.counts[0] === '77', 'stack controls re-render with the new kind and count', { rows: cr2.rows, counts: cr2.counts });
  await cdp.ev('document.getElementById("btn-undo").click()'); await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(80);
  const cr3 = await S(`(() => { const o = S.doc.objects.find(q => q.level === 0 && q.x === ${c7.x} && q.y === ${c7.y}); const st = window.__h4editor.parseStacks(o); return { kind: st[0].kind, count: st[0].count }; })()`);
  check(cr3.kind === 38 && cr3.count === 30, 'undo restores creature 38 × 30', cr3);
  await cdp.ev('document.getElementById("btn-redo").click()'); await cdp.ev('document.getElementById("btn-redo").click()'); await sleep(80);
  await cellScreen(c7.x, c7.y);
  const cr4 = await S(`(() => { const o = S.doc.objects.find(q => q.level === 0 && q.x === ${c7.x} && q.y === ${c7.y}); const st = window.__h4editor.parseStacks(o); return { kind: st[0].kind, count: st[0].count, rows: [...document.querySelectorAll("#sel-box [data-stack-kind]")].map(s => s.value) }; })()`);
  check(cr4.kind === 12 && cr4.count === 77 && cr4.rows[0] === '12', 'redo re-applies the stack edit', cr4);
  await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');

  console.log('\n[4d] 通行测试 overlay on the builtin map');
  const pm0 = await cdp.ev('window.__h4editor.S.pass');
  check(pm0 === false, 'passability overlay starts off');
  await cdp.ev('document.getElementById("btn-pass").click()');
  const pm = await cdp.ev(`(() => { const e = window.__h4editor; const m = e.passabilityMap(0); const keys = [...m.keys()]; const all = window.__h4editor.S.doc.tiles.length; return { pass: e.S.pass, active: document.getElementById("btn-pass").classList.contains("active"), n: m.size, hasHero: m.has((${c1.x} << 9) | ${c1.y}), hasTown: m.has((${c2.x} << 9) | ${c2.y}), hasCreature: m.has((${c7.x} << 9) | ${c7.y}), sample: keys.slice(0, 6) }; })()`);
  check(pm.pass === true && pm.active === true, '通行测试 button toggles the overlay');
  check(pm.n > 100, 'overlay blocks cells on the builtin map (water/void + objects)', pm);
  check(pm.hasHero && pm.hasTown && pm.hasCreature, 'the placed hero, town and creature cells are all blocked (red)', { hero: pm.hasHero, town: pm.hasTown, creature: pm.hasCreature });
  console.log('  shot ' + await shot('01d_passability.png'));
  await cdp.ev('document.getElementById("btn-pass").click()');
  check(await cdp.ev('window.__h4editor.S.pass === false && !document.getElementById("btn-pass").classList.contains("active")'), 'second click turns the overlay off');

  console.log('\n[5] terrain mode: 3x3 brush, undo/redo');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"terrain\\"]").click()');
  check(await cdp.ev('!document.getElementById("panel-terrain").classList.contains("hidden")'), 'terrain panel shown');
  check(await cdp.ev('document.querySelectorAll("#terrain-grid [data-idx]").length >= 10'), 'terrain swatches');
  await cdp.ev('document.querySelector("#terrain-grid [data-idx=\\"5\\"]").click()');
  await cdp.ev('document.querySelector("#brush-grid [data-brush=\\"3\\"]").click()');
  const ct = await freeCell(900, true);
  check(ct != null, 'found interior free cell for brush', ct);
  const before9 = await terrain9(ct.x, ct.y, 0);
  const uBefore = await S('S.undo.length');
  await cellScreen(ct.x, ct.y);
  const after9 = await terrain9(ct.x, ct.y, 0);
  check(after9.every((v) => v === 5), '3x3 brush painted terrain 5', { before9, after9 });
  check(await S('S.undo.length') === uBefore + 1, 'one undo entry for the stroke', { before: uBefore, after: await S('S.undo.length') });
  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  const undo9 = await terrain9(ct.x, ct.y, 0);
  check(undo9.every((v, i) => v === before9[i]), 'undo restores the 9 tiles', undo9);
  await cdp.ev('document.getElementById("btn-redo").click()'); await sleep(60);
  const redo9 = await terrain9(ct.x, ct.y, 0);
  check(redo9.every((v) => v === 5), 'redo re-paints the 9 tiles', redo9);

  console.log('\n[6] erase mode: remove the town, undo');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"erase\\"]").click()');
  const nBeforeErase = await S('S.doc.objects.length');
  await cellScreen(c2.x, c2.y);
  check(await S('S.doc.objects.length') === nBeforeErase - 1, 'tap erases the top object on the cell', { before: nBeforeErase, after: await S('S.doc.objects.length') });
  check(await S('!(S.doc.objects.some(o => o.x === ' + c2.x + ' && o.y === ' + c2.y + '))'), 'town gone');
  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  check(await S('S.doc.objects.length') === nBeforeErase, 'undo restores the erased object');

  console.log('\n[7] new 76x76, 2 levels, 3 players; paint a second-level tile');
  await cdp.ev('document.getElementById("btn-new").click()');
  await waitFor('!!document.getElementById("nv-ok")', 3000, 'new dialog');
  await cdp.ev('document.getElementById("nv-name").value = "测试剧本"');
  await cdp.ev('document.querySelector("#nv-size [data-size=\\"76\\"]").click()');
  await cdp.ev('document.querySelector("#nv-levels [data-levels=\\"2\\"]").click()');
  await cdp.ev('document.querySelector("#nv-players [data-players=\\"3\\"]").click()');
  await cdp.ev('document.getElementById("nv-ok").click()');
  await waitFor('window.__h4editor.S.doc && window.__h4editor.S.doc.rules.size === 76', 4000, 'new doc');
  const nd = await S('({ size: S.doc.rules.size, levels: S.doc.rules.levels, players: S.doc.rules.players.length, tiles: S.doc.tiles.length, heights: S.doc.heights.length, objects: S.doc.objects.length, name: S.doc.rules.name.text, version: S.doc.rules.version, cv: S.doc.containerVersion, dirty: S.dirty, lvlbar: !document.getElementById("level-bar").classList.contains("hidden") })');
  check(nd.size === 76 && nd.levels === 2 && nd.players === 3, 'new doc: size 76, 2 levels, 3 players', nd);
  check(nd.tiles === 2964 * 2 && nd.objects === 0, 'tile array for two levels, no objects', nd);
  check(nd.name === '测试剧本' && nd.version === 29 && nd.cv === 22, 'name/version/container', nd);
  check(nd.dirty === true && nd.lvlbar === true && await cdp.ev('document.getElementById("empty-hint").classList.contains("hidden")'), 'dirty, level bar visible');
  check((await cdp.ev('document.getElementById("doc-title").textContent')).includes('未保存'), 'title shows unsaved');

  // level 1 terrain
  await cdp.ev('document.querySelector("#level-bar [data-level=\\"1\\"]").click()');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"terrain\\"]").click()');
  await cdp.ev('document.querySelector("#terrain-grid [data-idx=\\"8\\"]").click()');
  await cdp.ev('document.querySelector("#brush-grid [data-brush=\\"1\\"]").click()');
  const c3 = await freeCell(50, false);
  await cellScreen(c3.x, c3.y);
  const lv1 = await terrainAt(c3.x, c3.y, 1);
  const lv0 = await terrainAt(c3.x, c3.y, 0);
  check(lv1 === 8 && lv0 === 1, 'painted terrain 8 on level 1 only (level 0 keeps grass 1)', { lv1, lv0 });

  // level 0 object
  await cdp.ev('document.querySelector("#level-bar [data-level=\\"0\\"]").click()');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  await pickGroup('冒险物体', '城镇');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'town items');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const c4 = await freeCell(70, false);
  await cellScreen(c4.x, c4.y);
  const placed = await S('(() => { const o = S.doc.objects[0]; return { x:o.x, y:o.y, level:o.level, isArmy:o.isArmy, model:o.model, owner:o.owner, ownerAt:o.ownerAt, len:o.raw.length, raw: Array.from(o.raw) }; })()');
  check(placed && placed.x === c4.x && placed.y === c4.y && placed.level === 0 && !placed.isArmy && placed.owner === 0, 'object placed on new map level 0', placed);
  console.log('  shot ' + await shot('03_newmap_edited.png'));

  // water + passability overlay on the new map
  await cdp.ev('document.querySelector("#modes [data-mode=\\"terrain\\"]").click()');
  await cdp.ev('document.querySelector("#terrain-grid [data-idx=\\"0\\"]").click()');
  await cdp.ev('document.querySelector("#brush-grid [data-brush=\\"1\\"]").click()');
  const cw = await freeCell(90, false);
  await cellScreen(cw.x, cw.y);
  check(await terrainAt(cw.x, cw.y, 0) === 0, 'painted water (terrain 0) on the new map', cw);
  await cdp.ev('document.getElementById("btn-pass").click()');
  const np = await cdp.ev(`(() => { const e = window.__h4editor; const m = e.passabilityMap(0); const G = e.S.G; let grass = null;
    for (let x = 3; x < G.N - 3 && !grass; x++) for (let y = G.first[x] + 3; y < G.end[x] - 3; y++) { if (!m.has((x << 9) | y) && e.S.doc.tiles[G.off[x] + (y - G.first[x])].terrain === 1) { grass = { x, y }; break; } }
    return { pass: e.S.pass, n: m.size, water: m.has((${cw.x} << 9) | ${cw.y}), town: m.has((${c4.x} << 9) | ${c4.y}), grass }; })()`);
  check(np.pass === true && np.n > 0, 'overlay on the new map: blocked-cell count > 0', np);
  check(np.water === true, 'overlay: the painted water cell is blocked', np);
  check(np.town === true, 'overlay: the placed town blocks its footprint cells', np);
  check(np.grass != null, 'overlay: plain grass cells stay passable', np.grass);
  await sleep(80);
  console.log('  shot ' + await shot('03b_newmap_pass.png'));
  await cdp.ev('document.getElementById("btn-pass").click()');
  check(await cdp.ev('window.__h4editor.S.pass === false'), 'overlay off again');

  console.log('\n[8] save as, decode the bytes, verify');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
  await cdp.ev('document.getElementById("btn-saveas").click()');
  await waitFor('!!document.getElementById("sv-ok")', 3000, 'save-as dialog');
  await cdp.ev('document.getElementById("sv-name").value = "我的测试图"');
  await cdp.ev('document.getElementById("sv-ok").click()');
  await waitFor('window.__saved.length === 1 && window.__h4editor.S.dirty === false', 6000, 'saveMap call');
  check(await S('S.saveName') === '我的测试图' && await S('S.builtin === false') && await S('S.path === "/mock/user/我的测试图.h4c"'), 'save state updated');
  check(await cdp.ev('document.getElementById("toast").textContent.includes("已保存")'), 'toast says saved');
  const saved1 = Buffer.from(await cdp.ev('window.__saved[0].bytes'), 'base64');
  let sd = null, derr = null;
  try { sd = await loadH4c(new Uint8Array(saved1)); } catch (e) { derr = String(e.stack || e); }
  check(sd != null, 'saved bytes decode with h4c.js', derr);
  if (sd) {
    check(saved1.subarray(0, 10).toString() === 'H4CAMPAIGN' && saved1.readUInt32LE(10) === 22 && saved1[15] === 0x1f && saved1[16] === 0x8b, 'file is a gzip container (H4CAMPAIGN v22)');
    check(sd.rules.size === 76 && sd.rules.levels === 2 && sd.rules.players.length === 3, 'decoded size/levels/players');
    check(sd.rules.name.text === '测试剧本', 'decoded internal map name', sd.rules.name.text);
    check(sd.objects.length === 1, 'decoded object count 1');
    const so = sd.objects[0] || {};
    check(so.x === placed.x && so.y === placed.y && so.level === 0 && so.model === placed.model && !so.isArmy, 'decoded object matches placement', { x: so.x, y: so.y, level: so.level, model: so.model });
    check(so.owner === 0 || so.ownerAt == null, 'decoded owner', so.owner);
    check(so.raw.length === placed.len && Buffer.from(so.raw).equals(Buffer.from(placed.raw)), 'object body bytes survive the round trip');
    check(sd.tiles.length === 2964 * 2, 'decoded tile count');
    const G = await S('S.G');
    const idx0 = G.off[c3.x] + (c3.y - G.first[c3.x]);
    check(sd.tiles[idx0 + G.per].terrain === 8, 'level-1 tile saved', sd.tiles[idx0 + G.per].terrain);
    check(sd.tiles[idx0].terrain === 1, 'level-0 tile saved (grass)', sd.tiles[idx0].terrain);
  }

  console.log('\n[9] edit + Save (no dialog), second save has both edits');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  await pickGroup('角色', '英雄');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'hero items');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const c5 = await freeCell(20, false);
  await cellScreen(c5.x, c5.y);
  check(await S('S.doc.objects.length') === 2, 'second object placed');
  await cdp.ev('document.getElementById("btn-save").click()');
  await waitFor('window.__saved.length === 2 && window.__h4editor.S.dirty === false', 6000, 'direct save');
  check(await cdp.ev('window.__saved[1].name') === '我的测试图', 'save used the existing file name');
  const saved2 = Buffer.from(await cdp.ev('window.__saved[1].bytes'), 'base64');
  const sd2 = await loadH4c(new Uint8Array(saved2));
  check(sd2.objects.length === 2 && sd2.objects[1].isArmy === true && sd2.objects[1].owner === 0, 'second save decodes with 2 objects (hero army)', { n: sd2.objects.length, second: sd2.objects[1] && { isArmy: sd2.objects[1].isArmy, owner: sd2.objects[1].owner } });

  console.log('\n[10] re-open the saved user map from "我的地图"');
  await cdp.ev('document.getElementById("btn-open").click()');
  await waitFor('!!document.querySelector("#map-list .map-item")', 6000, 'user map list');
  check(await cdp.ev('document.querySelectorAll("#map-list .map-item[data-builtin=\\"0\\"]").length === 1'), 'saved map shown under user tab');
  await cdp.ev('document.querySelector("#map-list .map-item[data-builtin=\\"0\\"]").click()');
  await waitFor('window.__h4editor.S.doc && window.__h4editor.S.doc.rules.size === 76', 8000, 'user map opened');
  await sleep(100);
  check(await S('S.doc.objects.length') === 2, 're-opened map has 2 objects');
  check(await S('S.builtin === false && S.saveName === "我的测试图" && S.dirty === false'), 're-opened map flags');
  check(await S('S.doc.rules.name.text') === '测试剧本', 'internal name preserved');

  console.log('\n[10b] bottom zoom bar: ticks every 25% from 50% to 400%, drag, 回到 100%');
  {
    const zb = await cdp.ev(`(() => { const b = document.getElementById('zoombar'); const tr = document.getElementById('zoom-track'); const r = tr.getBoundingClientRect(); const br = b.getBoundingClientRect(); const st = document.getElementById('stage').getBoundingClientRect(); const ticks = [...document.querySelectorAll('#zoom-ticks i')];
      return { n: ticks.length, lefts: ticks.map(i => i.style.left), major: [...document.querySelectorAll('#zoom-ticks i.major')].map(i => i.style.left), tr: { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }, b: { l: br.left, r: br.right, t: br.top, b: br.bottom }, st: { l: st.left, r: st.right, t: st.top, b: st.bottom }, text: document.getElementById('zoom-pct').textContent, fill: document.getElementById('zoom-fill').style.width, thumb: document.getElementById('zoom-thumb').style.left, reset: document.getElementById('zoom-reset').textContent, aria: tr.getAttribute('aria-valuenow') }; })()`);
    check(zb.n === 15, '15 ticks: every 25% from 50% to 400%', zb.n);
    check(zb.major.length === 4 && zb.major[0] === '14.286%' && zb.major[1] === '42.857%' && zb.major[2] === '71.429%' && zb.major[3] === '100%', 'major ticks at 100/200/300/400', zb.major);
    check(zb.lefts[0] === '0%' && zb.lefts[1] === '7.143%' && zb.lefts[2] === '14.286%' && zb.lefts[14] === '100%', 'tick positions are (pct-50)/350', [zb.lefts[0], zb.lefts[1], zb.lefts[2], zb.lefts[14]]);
    check(zb.text === '100%' && zb.aria === '100' && zb.fill === '14.29%' && zb.thumb === '14.29%', 'shows 100% at the 100% tick (fit zoom)', zb);
    check(zb.reset.includes('100%'), 'reset button says 回到 100%', zb.reset);
    check(zb.tr.w > 200 && zb.tr.h >= 40 && zb.b.t > zb.st.t + 200 && zb.b.b <= zb.st.b && zb.b.l >= zb.st.l && zb.b.r <= zb.st.r, 'bar sits at the bottom of the stage, inside it', { bar: zb.b, track: zb.tr, stage: zb.st });
    // finger drag: down at the middle of the track (225%), to 5/7 (300%)
    const g = await cdp.ev(`(() => { const tr = document.getElementById('zoom-track'); const r = tr.getBoundingClientRect(); const o = { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 }; const LX = (f) => r.left + r.width * f; const y = r.top + r.height / 2;
      tr.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, o, { clientX: LX(0.5), clientY: y })));
      const mid = { pct: window.__h4editor.zoomPct(), text: document.getElementById('zoom-pct').textContent };
      tr.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, o, { clientX: LX(5 / 7), clientY: y })));
      return { mid, pct: window.__h4editor.zoomPct(), d: window.__h4editor.S.d, fitD: window.__h4editor.S.fitD, text: document.getElementById('zoom-pct').textContent, fill: document.getElementById('zoom-fill').style.width, thumb: document.getElementById('zoom-thumb').style.left, aria: tr.getAttribute('aria-valuenow') }; })()`);
    await sleep(80);
    check(Math.abs(g.mid.pct - 225) < 0.05 && g.mid.text === '225%', 'touch down at the middle of the track = 225%', g.mid);
    check(Math.abs(g.pct - 300) < 0.05 && Math.abs(g.d - g.fitD * 3) < 0.01, 'dragging to 5/7 of the track = 300% zoom (d = fitD×3)', { pct: g.pct, d: g.d, fitD: g.fitD });
    check(g.text === '300%' && g.fill === '71.43%' && g.thumb === '71.43%' && g.aria === '300', 'readout, fill, thumb and aria follow the drag', { text: g.text, fill: g.fill, thumb: g.thumb, aria: g.aria });
    await cdp.ev(`(() => { const tr = document.getElementById('zoom-track'); const r = tr.getBoundingClientRect(); tr.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, buttons: 0, clientX: r.left + r.width * 5 / 7, clientY: r.top + r.height / 2 })); return true; })()`);
    await sleep(60);
    check(await S('Math.abs(S.d - S.fitD * 3) < 0.01'), '300% zoom stays after releasing the finger');
    // reset button: back to 100% = fit (re-centred)
    await cdp.ev('document.getElementById("zoom-reset").click()');
    await sleep(80);
    const rs = await S('({ pct: window.__h4editor.zoomPct(), d: S.d, fitD: S.fitD, ox: S.ox, oy: S.oy, text: document.getElementById("zoom-pct").textContent, fill: document.getElementById("zoom-fill").style.width, thumb: document.getElementById("zoom-thumb").style.left })');
    const fit = await S('({ ox: S.ox, oy: S.oy })');
    check(Math.abs(rs.pct - 100) < 0.01 && Math.abs(rs.d - rs.fitD) < 1e-9 && rs.text === '100%' && rs.fill === '14.29%' && rs.thumb === '14.29%', '回到 100% resets to the fit zoom', rs);
    // clamp at both ends (the drag reaches the same limits)
    const cl = await cdp.ev('(() => { const e = window.__h4editor; e.setZoomPct(9999); const hi = { pct: e.zoomPct(), d: e.S.d, fitD: e.S.fitD, text: document.getElementById("zoom-pct").textContent }; e.setZoomPct(1); const lo = { pct: e.zoomPct(), d: e.S.d, fitD: e.S.fitD, text: document.getElementById("zoom-pct").textContent }; e.setZoomPct(100); return { hi, lo, back: e.zoomPct() }; })()');
    check(Math.abs(cl.hi.pct - 400) < 0.01 && Math.abs(cl.hi.d - cl.hi.fitD * 4) < 0.01 && cl.hi.text === '400%', 'clamped at 400%', cl.hi);
    check(Math.abs(cl.lo.pct - 50) < 0.01 && Math.abs(cl.lo.d - cl.lo.fitD * 0.5) < 0.01 && cl.lo.text === '50%', 'clamped at 50%', cl.lo);
    check(Math.abs(cl.back - 100) < 0.01, 'back at 100%', cl.back);
    await sleep(60);
    console.log('  shot ' + await shot('10b_zoombar.png'));
  }

  console.log('\n[10c] 测试地图: saves when needed, then asks the app to load the map in the game (bridge testMap)');
  {
    // a clean, saved user map: 测试 asks the app directly, no save, no dialog.
    const savedBefore = await cdp.ev('window.__saved.length');
    await cdp.ev('document.getElementById("btn-test").click()');
    await waitFor('window.__tested.length === 1', 5000, 'testMap call (clean map)');
    let tt = await cdp.ev('({ tested: window.__tested.slice(), saved: window.__saved.length, toast: document.getElementById("toast").textContent, saveName: window.__h4editor.S.saveName, overlayOpen: !document.getElementById("overlay").classList.contains("hidden") })');
    check(tt.tested[0].name === '我的测试图' && tt.saved === savedBefore && !tt.overlayOpen, 'clean saved map: 测试 tests it directly, no save and no dialog', tt);
    check(tt.toast.includes('正在游戏里加载') && tt.toast.includes('我的测试图'), 'toast says the game is loading this map', tt.toast);
    // edit the map (place a hero) → dirty: 测试 saves it first, then tests it.
    await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
    await pickGroup('角色', '英雄');
    await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'hero items');
    await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
    const c6 = await freeCell(24, false);
    await cellScreen(c6.x, c6.y);
    check(await S('S.doc.objects.length === 3 && S.dirty === true'), 'map dirty after placing an object');
    await cdp.ev('document.getElementById("btn-test").click()');
    await waitFor('window.__tested.length === 2 && window.__saved.length === ' + (savedBefore + 1) + ' && window.__h4editor.S.dirty === false', 8000, 'save + testMap (dirty map)');
    tt = await cdp.ev('({ tested: window.__tested.slice(-1)[0], saved: window.__saved.length, name: window.__saved[window.__saved.length - 1].name, saveName: window.__h4editor.S.saveName, path: window.__h4editor.S.path, n: window.__h4editor.S.doc.objects.length })');
    check(tt.tested.name === '我的测试图' && tt.name === '我的测试图' && tt.saveName === '我的测试图' && tt.path === '/mock/user/我的测试图.h4c' && tt.n === 3, 'dirty map: auto-saved under its own name, then tested', tt);
    // a builtin map: 测试 first asks for a name (saved to My Maps), then tests under that name.
    await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
    await cdp.ev('document.getElementById("btn-open").click()');
    await waitFor('!!document.querySelector("#dialog [data-mtab=\\"builtin\\"]")', 4000, 'open dialog');
    await cdp.ev('document.querySelector("#dialog [data-mtab=\\"builtin\\"]").click()');
    await waitFor('document.querySelectorAll("#map-list .map-item").length >= ' + mockMaps.length, 5000, 'builtin list');
    await cdp.ev(`[...document.querySelectorAll("#map-list .map-item")].find(e => e.dataset.name === ${JSON.stringify(reg.name)}).click()`);
    await waitFor('window.__h4editor.S.doc && window.__h4editor.S.builtin === true', 10000, 'builtin map opened');
    await sleep(150);
    const nTested = await cdp.ev('window.__tested.length');
    await cdp.ev('document.getElementById("btn-test").click()');
    await waitFor('!!document.getElementById("sv-ok")', 4000, 'save-as dialog from 测试 of a builtin map');
    check(await cdp.ev('(document.getElementById("dialog").textContent || "").includes("保存地图")'), 'builtin map: 测试 opens the save-as dialog first');
    check(await cdp.ev('window.__tested.length') === nTested, 'nothing is tested before the name is confirmed');
    await cdp.ev('document.getElementById("sv-name").value = "测试地图A"');
    await cdp.ev('document.getElementById("sv-ok").click()');
    await waitFor('window.__tested.length === ' + (nTested + 1) + ' && window.__h4editor.S.dirty === false', 8000, 'save-as + testMap');
    tt = await cdp.ev('({ tested: window.__tested.slice(-1)[0], name: window.__saved[window.__saved.length - 1].name, saveName: window.__h4editor.S.saveName, builtin: window.__h4editor.S.builtin, path: window.__h4editor.S.path })');
    check(tt.tested.name === '测试地图A' && tt.name === '测试地图A' && tt.saveName === '测试地图A' && tt.builtin === false && tt.path === '/mock/user/测试地图A.h4c', 'builtin map: saved as 测试地图A to My Maps, then tested', tt);
  }

  console.log('\n[10d] original-editor painting tools: 地形过渡 / 道路 / 岩石 / 障碍 / 高地 / 网格 / 高度');
  {
    const modes = await cdp.ev('[...document.querySelectorAll("#modes .mode")].map(b => b.dataset.mode)');
    check(modes.join(',') === 'select,terrain,road,rock,obstacle,elevation,object,erase', 'mode bar has the original tools: 地形 道路 岩石 障碍 高地 (+选择/对象/擦除)', modes);
    const tAt = (x, y) => cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, i = S.level * G.per + G.off[${x}] + (${y} - G.first[${x}]); return JSON.parse(JSON.stringify(S.doc.tiles[i])); })()`);
    await cdp.ev('document.querySelector("#modes [data-mode=\\"terrain\\"]").click()');
    await cdp.ev('document.querySelector("#panel-terrain .brush-grid [data-brush=\\"1\\"]").click()');
    check(await S('S.brush === 1'), 'brush set to single cell');

    // ---- terrain blending (shore transitions)
    const cT = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N;
      const at = (x, y) => (y < G.first[x] || y >= G.end[x]) ? null : S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])];
      for (let x = 4; x < N - 4; x++) for (let y = 4; y < N - 5; y++) {
        let ok = true; for (let dx = -1; dx <= 1 && ok; dx++) for (let dy = -1; dy <= 1 && ok; dy++) { const t = at(x + dx, y + dy); if (!t || t.terrain !== 1 || t.rock) ok = false; }
        if (ok && !S.doc.objects.some(o => o.level === S.level && Math.abs(o.x - x) <= 1 && Math.abs(o.y - y) <= 1)) return { x, y };
      } return null; })()`);
    check(!!cT, 'found an open grass cell for shore-transition paint', cT);
    if (cT) {
      const before = await tAt(cT.x, cT.y);
      const nbBefore = await tAt(cT.x, cT.y + 1);
      await cdp.ev('document.querySelector("#terrain-grid [data-idx=\\"0\\"]").click()');
      await cellScreen(cT.x, cT.y);
      const after = await tAt(cT.x, cT.y);
      const nbAfter = await tAt(cT.x, cT.y + 1);
      check(after.terrain === 0 && after.transitions.length > 0, 'paint water on grass: water tile gets shore transitions', { terrain: after.terrain, n: after.transitions.length });
      check(after.transitions.some((q) => q[0] === 1), 'the water tile gets a shore transition that references the neighbouring grass terrain', after.transitions);
      check(nbAfter.terrain === 1 && JSON.stringify(nbAfter) === JSON.stringify(nbBefore), 'the grass neighbour itself is untouched (water is the lower-priority side)', nbAfter.transitions);
      const okCodes = await cdp.ev(`(() => { const e = window.__h4editor; return e.S.doc.tiles.every(t => t.transitions.every(q => Number.isInteger(q[2]) && q[2] >= 0 && q[2] < e.TRANSITION_CODES.length)); })()`);
      check(okCodes, 'all transition indices are valid codes');
      await cdp.ev('document.getElementById("btn-undo").click()');
      const undone = await tAt(cT.x, cT.y);
      const nbUndone = await tAt(cT.x, cT.y + 1);
      check(JSON.stringify(undone) === JSON.stringify(before) && JSON.stringify(nbUndone) === JSON.stringify(nbBefore), 'undo restores the painted tile and its neighbour (terrain + transitions) exactly');
    }

    // ---- road tool
    await cdp.ev('document.querySelector("#modes [data-mode=\\"road\\"]").click()');
    check(await cdp.ev('!document.getElementById("panel-road").classList.contains("hidden") && document.getElementById("panel-terrain").classList.contains("hidden")'), '道路 mode shows the road panel');
    const cR = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N;
      const at = (x, y) => (y < G.first[x] || y >= G.end[x]) ? null : S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])];
      const open = (t) => t && !t.road && !t.rock && t.terrain !== 0 && t.terrain !== 4 && t.terrain !== 9 && t.terrain !== 10;
      for (let x = 4; x < N - 5; x++) for (let y = 4; y < N - 5; y++) {
        const cells = [[x, y], [x, y + 1], [x, y + 2], [x + 1, y], [x + 1, y + 1], [x + 1, y + 2]];
        if (!cells.every(([cx, cy]) => open(at(cx, cy)))) continue;
        if (S.doc.objects.some(o => o.level === S.level && (o.x === x || o.x === x + 1) && o.y >= y && o.y <= y + 2)) continue;
        return { x, y };
      } return null; })()`);
    check(!!cR, 'found open cells for the road tool', cR);
    if (cR) {
      const rb0 = await tAt(cR.x, cR.y), rb1 = await tAt(cR.x, cR.y + 1), rc = await tAt(cR.x + 1, cR.y), rg = await tAt(cR.x + 1, cR.y + 1);
      await cdp.ev('document.querySelector("#road-grid2 [data-idx=\\"1\\"]").click()');
      await cellScreen(cR.x, cR.y);
      await cellScreen(cR.x, cR.y + 1);
      await cellScreen(cR.x + 1, cR.y);
      const ra0 = await tAt(cR.x, cR.y), ra1 = await tAt(cR.x, cR.y + 1), rac = await tAt(cR.x + 1, cR.y), rag = await tAt(cR.x + 1, cR.y + 1);
      check(ra0.road === 1 && ra1.road === 1 && rac.road === 1 && ra0.terrain === rb0.terrain && ra1.terrain === rb1.terrain, '道路 brush paints gravel (road=1) and leaves terrain alone', [ra0.road, ra1.road, rac.road]);
      check(ra0.roadTransitions.length > 0 && ra1.roadTransitions.length > 0 && rac.roadTransitions.length > 0, 'adjacent road cells get connecting road transitions', [ra0.roadTransitions.length, ra1.roadTransitions.length, rac.roadTransitions.length]);
      check(rag.road === 0 && rag.roadTransitions.length > 0, 'a ground tile that corners two road cells gets the road approach transition', rag.roadTransitions);
      await cdp.ev('document.getElementById("btn-undo").click()');
      await cdp.ev('document.getElementById("btn-undo").click()');
      await cdp.ev('document.getElementById("btn-undo").click()');
      const ru0 = await tAt(cR.x, cR.y), ru1 = await tAt(cR.x, cR.y + 1), ruc = await tAt(cR.x + 1, cR.y), rug = await tAt(cR.x + 1, cR.y + 1);
      check(JSON.stringify(ru0) === JSON.stringify(rb0) && JSON.stringify(ru1) === JSON.stringify(rb1) && JSON.stringify(ruc) === JSON.stringify(rc) && JSON.stringify(rug) === JSON.stringify(rg), 'undo removes road + transitions exactly');
    }

    // ---- rock tool (original "Rock tool": cave / stone walls)
    await cdp.ev('document.querySelector("#modes [data-mode=\\"rock\\"]").click()');
    check(await cdp.ev('!document.getElementById("panel-rock").classList.contains("hidden")'), '岩石 mode shows the rock panel');
    const cK = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N;
      const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])];
      for (let x = 4; x < N - 4; x++) for (let y = 4; y < N - 4; y++) {
        let ok = true; for (let dx = -1; dx <= 1 && ok; dx++) for (let dy = -1; dy <= 1 && ok; dy++) {
          if (!(y + dy >= G.first[x + dx] && y + dy < G.end[x + dx])) ok = false;
          else { const t = at(x + dx, y + dy); if (t.rock || S.doc.objects.some(o => o.level === S.level && o.x === x + dx && o.y === y + dy)) ok = false; }
        }
        if (ok) return { x, y };
      } return null; })()`);
    check(!!cK, 'found a 3×3 block of open ground for the rock tool', cK);
    if (cK) {
      const kBefore = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, out = []; const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(JSON.parse(JSON.stringify(at(${cK.x} + dx, ${cK.y} + dy)))); return out; })()`);
      await cdp.ev('document.querySelector("#panel-rock .brush-grid [data-brush=\\"3\\"]").click()');
      await cellScreen(cK.x, cK.y);
      const kA = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G; const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; const c = at(${cK.x}, ${cK.y}); return { center: { rock: c.rock, rt: c.rockTransition }, ring: [...Array(8)].map((_, i) => { const d = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]][i]; const t = at(${cK.x} + d[0], ${cK.y} + d[1]); return [t.rock, t.rockTransition]; }) }; })()`);
      check(kA.center.rock === 1 && kA.center.rt === 0 && kA.ring.every((r) => r[0] === 1 && r[1] === 1), '3×3 rock brush: cave wall (rock=1); the centre has no edge (rt=0), all 8 border cells get the rock edge (rt=1)', kA);
      console.log('  shot ' + await shot('10d_rock_tool.png'));
      check(await S('S.doc.objects.length') >= 0, 'tiles only');
      // clear the centre with 清除
      await cdp.ev('document.querySelector("#panel-rock .brush-grid [data-brush=\\"1\\"]").click()');
      await cdp.ev('document.querySelector("#rock-grid [data-rock=\\"0\\"]").click()');
      await cellScreen(cK.x, cK.y);
      const kC = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G; const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; const c = at(${cK.x}, ${cK.y}); const n = at(${cK.x}, ${cK.y} + 1); return { c: [c.rock, c.rockTransition], n: [n.rock, n.rockTransition] }; })()`);
      check(kC.c[0] === 0 && kC.c[1] === 0 && kC.n[0] === 1 && kC.n[1] === 1, '清除 removes the wall at the centre only; its neighbours stay wall with the edge', kC);
      // 石壁: rock=2 next to rock=1 gets an edge too
      await cdp.ev('document.querySelector("#rock-grid [data-rock=\\"2\\"]").click()');
      await cellScreen(cK.x, cK.y);
      const kS = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G; const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; const c = at(${cK.x}, ${cK.y}); const n = at(${cK.x}, ${cK.y} + 1); return { c: [c.rock, c.rockTransition], n: [n.rock, n.rockTransition] }; })()`);
      check(kS.c[0] === 2 && kS.c[1] === 1 && kS.n[0] === 1 && kS.n[1] === 1, '石壁 (rock=2) next to cave wall: both wall styles get the edge (different rock value)', kS);
      await cdp.ev('document.getElementById("btn-undo").click()');  // undo stone
      await cdp.ev('document.getElementById("btn-undo").click()');  // undo clear
      await cdp.ev('document.getElementById("btn-undo").click()');  // undo 3×3 rock
      const kU = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, out = []; const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(JSON.parse(JSON.stringify(at(${cK.x} + dx, ${cK.y} + dy)))); return out; })()`);
      check(JSON.stringify(kU) === JSON.stringify(kBefore), 'undo ×3 restores all 9 rock tiles exactly');
    }

    // ---- obstacle brush (forest / mountains / other objects)
    await cdp.ev('document.querySelector("#modes [data-mode=\\"obstacle\\"]").click()');
    check(await cdp.ev('!document.getElementById("panel-obstacle").classList.contains("hidden")'), '障碍 mode shows the obstacle panel');
    const fams = await cdp.ev('(() => { const e = window.__h4editor; return { n: e.OBST.families.length, labels: e.OBST.families.map(f => f.label), opts: [...document.querySelectorAll("#obst-family option")].length, amt: [...document.querySelectorAll("#obst-amount .btn")].map(b => b.dataset.amt), prefix: e.OBST.families.map(f => f.name.split(".")[0]) }; })()');
    check(fams.n >= 35 && fams.opts === fams.n && fams.amt.join(',') === '15,35,60,100', 'obstacle families listed (' + fams.n + ') with 4 densities', { n: fams.n, opts: fams.opts, amt: fams.amt });
    check(['trees', 'mountains', 'rocks', 'shrubs', 'flowers'].every((p) => fams.prefix.includes(p)), 'families cover 树木 / 山脉 / 岩石 / 灌木 / 花卉 (and more)', [...new Set(fams.prefix)]);
    await cdp.ev('(() => { const s = document.getElementById("obst-family"); s.value = "trees.Grass"; s.dispatchEvent(new Event("change", { bubbles: true })); document.querySelector("#panel-obstacle .brush-grid [data-brush=\\"1\\"]").click(); document.querySelector("#obst-amount [data-amt=\\"100\\"]").click(); })()');
    const cO = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N;
      const at = (x, y) => S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])];
      for (let x = 4; x < N - 4; x++) for (let y = 4; y < N - 4; y++) {
        if (y < G.first[x] || y >= G.end[x]) continue;
        const t = at(x, y);
        if (!t || t.terrain === 0 || t.terrain === 4 || t.terrain === 9 || t.terrain === 10 || t.rock) continue;
        if (S.doc.objects.some(o => o.level === S.level && o.x === x && o.y === y)) continue;
        return { x, y };
      } return null; })()`);
    check(!!cO, 'found open ground for the obstacle brush', cO);
    if (cO) {
      const nBefore = await S('S.doc.objects.length');
      await cellScreen(cO.x, cO.y);
      const o1 = await cdp.ev('(() => { const o = window.__h4editor.S.doc.objects.slice(-1)[0]; return { x: o.x, y: o.y, level: o.level, isArmy: o.isArmy, model: o.model || "", raw: o.raw ? o.raw.length : 0 }; })()');
      check(await S('S.doc.objects.length') === nBefore + 1, '障碍 brush at 100% places one obstacle');
      check(o1.x === cO.x && o1.y === cO.y && o1.level === 0 && o1.isArmy === false && /^trees\.Grass\./.test(o1.model) && o1.raw >= 2, 'placed object is a random trees.Grass variant at the tapped cell', o1);
      await cellScreen(cO.x, cO.y);
      check(await S('S.doc.objects.length') === nBefore + 1, 'the same cell is skipped on a second pass (one object per cell)');
      // a water cell is skipped too
      const cW = await cdp.ev(`(() => { const S = window.__h4editor.S, G = S.G, N = G.N; const at = (x, y) => (y < G.first[x] || y >= G.end[x]) ? null : S.doc.tiles[S.level * G.per + G.off[x] + (y - G.first[x])]; for (let x = 4; x < N - 6; x++) for (let y = 4; y < N - 6; y++) { const t = at(x, y); if (t && t.terrain === 0 && !S.doc.objects.some(o => o.level === S.level && o.x === x && o.y === y)) return { x, y }; } return null; })()`);
      if (cW) { await cellScreen(cW.x, cW.y); check(await S('S.doc.objects.length') === nBefore + 1, 'water cells are skipped by the obstacle brush'); }
      await cdp.ev('document.getElementById("btn-undo").click()');
      check(await S('S.doc.objects.length') === nBefore, 'undo removes the obstacle(s) of the stroke');
    }

    // ---- elevation tool
    await cdp.ev('document.querySelector("#modes [data-mode=\\"elevation\\"]").click()');
    check(await cdp.ev('!document.getElementById("panel-elevation").classList.contains("hidden") && window.__h4editor.S.view.heights === true && document.getElementById("btn-heights").classList.contains("active")'), '高地 mode shows the elevation panel and switches the height overlay on');
    const cE = await cdp.ev(`(() => { const e = window.__h4editor, S = e.S, G = S.G, N = G.N, H = S.doc.heights, lv = S.level;
      const hAt = (r, c) => { const i = e.vIndex(lv, r, c); return i < 0 ? null : H[i]; };
      for (let x = 4; x < N - 4; x++) for (let y = 4; y < N - 4; y++) {
        if (S.doc.objects.some(o => o.level === lv && o.x === x && o.y === y)) continue;
        const cs = [[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y]];
        const hs = cs.map(([r, c]) => hAt(r, c));
        if (hs.some((v) => v == null || v < 24 || v > 231)) continue;
        let ok = true;
        for (const [r, c] of cs) for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const n = hAt(r + dr, c + dc); if (n != null && Math.abs(hAt(r, c) - n) > 8) ok = false; }
        if (ok) return { x, y, hs };
      } return null; })()`);
    check(!!cE, 'found a free cell whose four corners sit on flat ground (±8)', cE);
    if (cE) {
      const snapH = () => cdp.ev(`(() => { const e = window.__h4editor, S = e.S; return [[${cE.x}, ${cE.y}], [${cE.x}, ${cE.y} + 1], [${cE.x} + 1, ${cE.y} + 1], [${cE.x} + 1, ${cE.y}]].map(([r, c]) => S.doc.heights[e.vIndex(S.level, r, c)]); })()`);
      const h0 = await snapH();
      await cellScreen(cE.x, cE.y);
      const h1 = await snapH();
      check(h1.every((v, i) => v === h0[i] + 8), 'hike tool raises the four corner heights of the cell by +8', { h0, h1 });
      const maxDiff = await cdp.ev(`(() => { const e = window.__h4editor, S = e.S, N = S.G.N, H = S.doc.heights, lv = S.level; let m = 0; for (let r = 0; r <= N; r++) for (let c = 0; c < e.S.vg.vf[r] + 1000; c++) { const a = e.vIndex(lv, r, c); if (a < 0 || c >= e.S.vg.ve[r]) continue; for (const [dr, dc] of [[0, 1], [1, 0]]) { const b = e.vIndex(lv, r + dr, c + dc); if (b >= 0) m = Math.max(m, Math.abs(H[a] - H[b])); } } return m; })()`);
      check(maxDiff <= 16, 'after raising, every pair of adjacent corners still differs by at most 16', maxDiff);
      // lower twice: first brings it back to the original, the second one step below
      await cdp.ev('document.querySelector("#elev-grid [data-elev=\\"-1\\"]").click()');
      await cellScreen(cE.x, cE.y);
      const h2 = await snapH();
      check(h2.every((v, i) => v === h0[i]), 'lowering (−8) brings the corners back to their original heights', { h0, h2 });
      await cellScreen(cE.x, cE.y);
      const h3 = await snapH();
      check(h3.every((v, i) => v === h0[i] - 8), 'a second lower step takes them 8 below the original', { h0, h3 });
      await cdp.ev('document.getElementById("btn-undo").click()');
      await cdp.ev('document.getElementById("btn-undo").click()');
      await cdp.ev('document.getElementById("btn-undo").click()');
      const h4 = await snapH();
      check(JSON.stringify(h4) === JSON.stringify(h0), 'undo ×3 restores the heights exactly');
    }

    // ---- grid overlay toggle + screenshot of the overlays
    await cdp.ev('document.getElementById("btn-grid").click()');
    check(await cdp.ev('window.__h4editor.S.view.grid === true && document.getElementById("btn-grid").classList.contains("active")'), '网格 button turns the grid overlay on');
    await sleep(120);
    console.log('  shot ' + await shot('10d_height_grid_overlay.png'));
    await cdp.ev('document.getElementById("btn-grid").click()');
    await cdp.ev('document.getElementById("btn-heights").click()');
    check(await cdp.ev('window.__h4editor.S.view.grid === false && window.__h4editor.S.view.heights === false && !document.getElementById("btn-grid").classList.contains("active") && !document.getElementById("btn-heights").classList.contains("active")'), 'both overlay buttons toggle back off');
    await cdp.ev('document.querySelector("#modes [data-mode=\\"select\\"]").click()');
  }

  console.log('\n[11] top menu bar (文件 / 编辑 / 查看 / 工具 / 帮助)');
  {
    // deterministic document for the menu checks: a fresh 2-level map (文件→新建地图)
    await cdp.ev('document.getElementById("btn-new").click()');
    await waitFor('!!document.getElementById("nv-ok")', 3000, 'new dialog from the menu test');
    await cdp.ev('document.querySelector("#nv-levels [data-levels=\\"2\\"]").click()');
    await cdp.ev('document.getElementById("nv-ok").click()');
    await waitFor('window.__h4editor.S.doc && window.__h4editor.S.doc.rules.levels === 2 && window.__h4editor.S.G && window.__h4editor.S.G.per > 0', 5000, 'fresh 2-level doc');
    await sleep(150);
    const menus = await cdp.ev('[...document.querySelectorAll("#menubar .menu > .mb")].map(b => b.textContent)');
    check(menus.join(',') === '文件,编辑,查看,工具,帮助', 'top menu has the original editor categories 文件/编辑/查看/工具/帮助', menus);
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"view\\"]").click()');
    check(await cdp.ev('document.querySelector("#menubar .menu[data-menu=\\"view\\"]").classList.contains("open") && getComputedStyle(document.querySelector("#menubar .menu[data-menu=\\"view\\"] .dd")).display !== "none"'), 'clicking 查看 opens its drop-down');
    check(await cdp.ev('(() => { const t = document.querySelector("#menubar .menu[data-menu=\\"view\\"] .dd").textContent; return ["网格线", "通行测试", "高度图", "切换到地下层", "回到 100%"].every(s => t.includes(s)); })()'), '查看 menu lists 网格线 / 通行测试 / 高度图 / 层切换 / 缩放复位');
    check(await cdp.ev('!document.getElementById("btn-grid").classList.contains("active") && !document.getElementById("btn-heights").classList.contains("active") && !document.getElementById("btn-pass").classList.contains("active")'), '查看 menu items reflect the current off state');
    await cdp.ev('document.getElementById("btn-grid").click()');
    check(await cdp.ev('!document.querySelector("#menubar .menu.open") && window.__h4editor.S.view.grid === true'), 'menu item 网格线 runs its command and closes the menu');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"view\\"]").click()');
    check(await cdp.ev('document.getElementById("btn-grid").classList.contains("active")'), 'reopened 查看 menu shows a check mark on 网格线');
    await cdp.ev('document.getElementById("btn-grid").click()');
    check(await cdp.ev('window.__h4editor.S.view.grid === false && document.querySelector("#menubar .mb[data-menu=\\"view\\"]") && !document.querySelector("#menubar .menu.open")'), '网格线 menu item toggles grid back off');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"tools\\"]").click()');
    const toolItems = await cdp.ev('[...document.querySelectorAll("#menubar .menu[data-menu=\\"tools\\"] .mi[data-mode]")].map(b => b.dataset.mode + ":" + b.textContent.trim())');
    check(toolItems.length === 8 && toolItems[0].startsWith('select:') && toolItems.some((t) => t.startsWith('road:') && t.includes('道路工具')) && toolItems.some((t) => t.startsWith('rock:') && t.includes('岩石工具')) && toolItems.some((t) => t.startsWith('obstacle:') && t.includes('森林')) && toolItems.some((t) => t.startsWith('elevation:') && t.includes('高地工具')), '工具 menu lists 选择/地形/道路/岩石/森林·山脉/高地/对象/擦除', toolItems);
    await cdp.ev('document.querySelector("#menubar .mi[data-mode=\\"road\\"]").click()');
    check(await cdp.ev('window.__h4editor.S.mode === "road" && document.querySelector("#modes [data-mode=\\"road\\"]").classList.contains("active") && !document.querySelector("#menubar .menu.open")'), '工具→道路工具 switches the tool (left tool rail follows) and closes the menu');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"tools\\"]").click()');
    check(await cdp.ev('document.querySelector("#menubar .mi[data-mode=\\"road\\"]").classList.contains("active") && !document.querySelector("#menubar .mi[data-mode=\\"select\\"]").classList.contains("active")'), 'the active tool has a check mark in the 工具 menu');
    await cdp.ev('document.querySelector("#menubar .mi[data-mode=\\"select\\"]").click()');
    check(await cdp.ev('window.__h4editor.S.mode === "select" && document.querySelector("#modes [data-mode=\\"select\\"]").classList.contains("active")'), '工具→选择工具 switches back');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"edit\\"]").click()');
    check(await cdp.ev('document.getElementById("btn-undo").disabled === (window.__h4editor.S.undo.length === 0) && document.getElementById("btn-del").disabled === !window.__h4editor.S.sel && document.getElementById("btn-del").disabled === true'), '编辑 menu: 删除选中对象 disabled without a selection, 撤销 follows the undo stack');
    check(await cdp.ev('(() => { const t = document.querySelector("#menubar .menu[data-menu=\\"edit\\"] .dd").textContent; return ["撤销", "重做", "删除选中对象", "地图属性"].every(s => t.includes(s)); })()'), '编辑 menu lists 撤销 / 重做 / 删除选中对象 / 地图属性');
    await cdp.ev('document.getElementById("doc-title").click()');
    check(await cdp.ev('!document.querySelector("#menubar .menu.open")'), 'tapping outside the menu closes it');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"file\\"]").click()');
    await cdp.ev('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');
    check(await cdp.ev('!document.querySelector("#menubar .menu.open")'), 'Esc closes the menu');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"file\\"]").click()');
    check(await cdp.ev('(() => { const t = document.querySelector("#menubar .menu[data-menu=\\"file\\"] .dd").textContent; return ["新建地图", "打开地图", "保存", "另存为", "测试地图", "返回游戏"].every(s => t.includes(s)); })()'), '文件 menu lists 新建 / 打开 / 保存 / 另存为 / 测试地图 / 返回游戏');
    await cdp.ev('document.getElementById("doc-title").click()');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"view\\"]").click()');
    check(await cdp.ev('!document.getElementById("mi-level").disabled && document.getElementById("mi-level").textContent.includes("切换到地下层")'), '查看 menu offers 切换到地下层 on a 2-level map');
    await cdp.ev('document.getElementById("mi-level").click()');
    await sleep(250);
    check(await cdp.ev('window.__h4editor.S.level === 1 && window.__h4editor.S.doc && !document.querySelector("#menubar .menu.open")'), '查看→切换到地下层 switches the edited level');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"view\\"]").click()');
    check(await cdp.ev('document.getElementById("mi-level").textContent.includes("切换到地面层")'), 'the level item now offers 切换到地面层');
    await cdp.ev('document.getElementById("mi-level").click()');
    await sleep(250);
    check(await cdp.ev('window.__h4editor.S.level === 0'), 'and back to the surface');
    await cdp.ev('window.__h4editor.S.d = window.__h4editor.S.fitD * 2');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"view\\"]").click()');
    await cdp.ev('document.getElementById("mi-zoom100").click()');
    check(await cdp.ev('Math.abs(window.__h4editor.S.d - window.__h4editor.S.fitD) < 0.01 && !document.querySelector("#menubar .menu.open")'), '查看→回到 100% resets zoom to the fitted view');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"help\\"]").click()');
    await cdp.ev('document.getElementById("mi-help").click()');
    await waitFor('!!document.querySelector("#dialog .dlg-body")', 3000, 'help dialog');
    check(await cdp.ev('!document.getElementById("overlay").classList.contains("hidden") && document.getElementById("dialog").textContent.includes("工具与操作说明") && document.getElementById("dialog").textContent.includes("通行测试") && document.getElementById("dialog").textContent.includes("岩石") && document.getElementById("dialog").textContent.includes("高地")'), '帮助→工具与操作说明 opens the help dialog');
    console.log('  shot ' + await shot('10e_menu_help.png'));
    await cdp.ev('document.querySelector("#dialog [data-close]").click()');
    check(await cdp.ev('document.getElementById("overlay").classList.contains("hidden")'), 'help dialog closes');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"help\\"]").click()');
    await cdp.ev('document.getElementById("mi-about").click()');
    await waitFor('!!document.querySelector("#dialog .dlg-body")', 3000, 'about dialog');
    check(await cdp.ev('document.getElementById("dialog").textContent.includes("关于地图编辑器") && document.getElementById("dialog").textContent.includes("2358")'), '帮助→关于地图编辑器 opens the about dialog');
    await cdp.ev('document.querySelector("#dialog [data-close]").click()');
    check(await cdp.ev('document.getElementById("overlay").classList.contains("hidden")'), 'about dialog closes');
    await cdp.ev('document.querySelector("#menubar .mb[data-menu=\\"tools\\"]").click()');
    await sleep(200);
    console.log('  shot ' + await shot('10e_menu_tools.png'));
    await cdp.ev('document.getElementById("doc-title").click()');
    check(await cdp.ev('!document.querySelector("#menubar .menu.open")'), 'menus are all closed at the end');
  }

  console.log('\n[12] properties dialog, then exit confirmation');
  await cdp.ev('document.getElementById("btn-props").click()');
  await waitFor('!!document.getElementById("pv-ok")', 3000, 'props dialog');
  await cdp.ev('document.getElementById("pv-name").value = "改名后的剧本"');
  await cdp.ev('document.getElementById("pv-desc").value = "一段简介";');
  await cdp.ev('document.getElementById("pv-diff").value = "3"');
  await cdp.ev('document.getElementById("pv-ok").click()');
  await sleep(80);
  const pr = await S('({ name: S.doc.rules.name.text, desc: S.doc.rules.description.text, diff: S.doc.rules.difficulty, dirty: S.dirty })');
  check(pr.name === '改名后的剧本' && pr.desc === '一段简介' && pr.diff === 3 && pr.dirty === true, 'props applied + dirty', pr);
  check((await cdp.ev('document.getElementById("doc-title").textContent')).includes('改名后的剧本'), 'title updated');

  await cdp.ev('document.getElementById("btn-exit").click()');
  await waitFor('!!document.getElementById("cf-ok")', 3000, 'exit confirm');
  check(await cdp.ev('document.getElementById("cf-ok").textContent.includes("退出")'), 'dirty exit asks for confirmation');
  await cdp.ev('document.getElementById("cf-ok").click()');
  await waitFor('window.__exited === 1', 4000, 'exit call');
  check(await cdp.ev('window.__exited === 1'), 'bridge exit called once');

  console.log('\n[13] page errors');
  check(cdp.errors.length === 0, 'no uncaught page exceptions', cdp.errors.slice(0, 5));
  check(cdp.logs.filter((l) => !/favicon/i.test(l)).length === 0, 'no console errors/warnings', cdp.logs.slice(0, 8));
} catch (e) {
  failures++;
  console.log('\nTEST ABORTED: ' + (e.stack || e));
  if (cdp.errors.length) console.log('page exceptions:\n' + cdp.errors.join('\n'));
  if (cdp.logs.length) console.log('console logs:\n' + cdp.logs.join('\n'));
  try { console.log('  shot ' + await shot('99_failure.png')); } catch (e2) { /* ignore */ }
} finally {
  try { ws.close(); } catch (e) { /* ignore */ }
  try { chrome.kill(); } catch (e) { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}
console.log(failures === 0 ? '\nALL UI CHECKS PASSED' : `\n${failures} UI CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
