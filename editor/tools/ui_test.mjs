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

  console.log('\n[2b] object palette pagination');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  await cdp.ev('document.querySelector("#obj-clear").click()');
  const PAL = await cdp.ev('window.__h4editor.PAL_PAGE');
  const pgInfo = async () => {
    const s = await S('({ page: S.pal.page, n: document.querySelectorAll("#obj-list .obj-item").length, info: document.getElementById("obj-pager").textContent, key: (document.querySelector("#obj-list .obj-item") || { dataset: {} }).dataset.key || "" })');
    const m = /共 (\d+) 项 · 第 (\d+) \/ (\d+) 页/.exec(s.info);
    return { ...s, total: m ? +m[1] : -1, shown: m ? +m[2] : -1, pages: m ? +m[3] : -1 };
  };
  check(PAL === 40, 'palette page size is 40', PAL);
  let pg = await pgInfo();
  check(pg.page === 1 && pg.shown === 1 && pg.n === 40 && pg.total > 80, 'all items: page 1 shows the first 40 of the total', pg);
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
  // search / clear / category change return to page 1
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  await cdp.ev('document.getElementById("obj-search").value = "a"; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  let pgs = await pgInfo();
  check(pgs.page === 1 && pgs.shown === 1 && pgs.n === 40 && pgs.pages > 1 && pgs.total < pg.total, 'searching resets to page 1 and the filtered hits page too', pgs);
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  check((await pgInfo()).page === 2 && (await pgInfo()).shown === 2, 'filtered results can be paged');
  await cdp.ev('document.getElementById("obj-search").value = "dragon"; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  pgs = await pgInfo();
  check(pgs.page === 1 && pgs.total === 8 && pgs.pages === 1 && pgs.n === 8, 'narrow search: 8 dragon models, one page, no pager buttons', pgs);
  check(await cdp.ev('document.querySelectorAll("#obj-pager [data-page]").length === 0'), 'pager buttons hidden for a single page of hits');
  await cdp.ev('document.getElementById("obj-search").value = ""; document.getElementById("obj-search").dispatchEvent(new Event("input", { bubbles: true }))');
  pg = await pgInfo();
  check(pg.page === 1 && pg.n === 40, 'clearing the search returns to page 1 of all items', pg);
  await cdp.ev('document.querySelector("#obj-pager [data-page=\\"next\\"]").click()');
  await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"town\\"]").click()');
  pg = await pgInfo();
  check(pg.page === 1 && pg.total === 38 && pg.pages === 1 && pg.n === 38, 'category change resets to page 1 (town: 38 items, one page)', pg);
  check(await cdp.ev('document.querySelectorAll("#obj-pager [data-page]").length === 0'), 'no pager buttons when everything fits on one page');
  await cdp.ev('document.querySelector("#obj-clear").click()');
  console.log('  shot ' + await shot('01b_pagination.png'));

  console.log('\n[3] place a hero (army) and a town on level 0');
  await cdp.ev('document.querySelector("#modes [data-mode=\\"object\\"]").click()');
  check(await cdp.ev('!document.getElementById("panel-object").classList.contains("hidden")'), 'object panel shown');
  await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"hero\\"]").click()');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'hero items');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const heroItem = await S('S.place ? { model: S.place.template.model, icon: S.place.icon, isArmy: S.place.template.isArmy, ownerAt: S.place.template.ownerAt, type: S.place.type, len: S.place.template.body.length / 2 } : null');
  check(heroItem && heroItem.isArmy === true && heroItem.ownerAt === 2 && heroItem.len > 20, 'hero picked from palette', heroItem);
  let c1 = await freeCell(300, false);
  let n0 = await S('S.doc.objects.length');
  await cellScreen(c1.x, c1.y);
  check(await S('S.doc.objects.length') === n0 + 1, 'hero placed');
  const hero = await S('(() => { const o = S.doc.objects[S.doc.objects.length - 1]; return { x:o.x, y:o.y, level:o.level, isArmy:o.isArmy, owner:o.owner, ownerAt:o.ownerAt, ownerByte:o.ownerAt == null ? null : o.raw[o.ownerAt], len:o.raw.length, model:o.model }; })()');
  check(hero.x === c1.x && hero.y === c1.y && hero.level === 0, 'hero at tapped cell', hero);
  check(hero.isArmy === true && hero.owner === 0 && hero.ownerByte === 0, 'hero is army owned by colour 0', hero);
  check(await S('S.dirty === true && S.undo.length === 1'), 'dirty + one undo entry');

  await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"town\\"]").click()');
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
  await cellScreen(c2.x, c2.y);
  check(await S('S.doc.objects.length') === n0 + 1, 'tap erases the top object on the cell');
  check(await S('!(S.doc.objects.some(o => o.x === ' + c2.x + ' && o.y === ' + c2.y + '))'), 'town gone');
  await cdp.ev('document.getElementById("btn-undo").click()'); await sleep(60);
  check(await S('S.doc.objects.length') === n0 + 2, 'undo restores the erased object');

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
  await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"town\\"]").click()');
  await waitFor('document.querySelectorAll("#obj-list .obj-item").length > 0', 4000, 'town items');
  await cdp.ev('document.querySelector("#obj-list .obj-item").click()');
  const c4 = await freeCell(70, false);
  await cellScreen(c4.x, c4.y);
  const placed = await S('(() => { const o = S.doc.objects[0]; return { x:o.x, y:o.y, level:o.level, isArmy:o.isArmy, model:o.model, owner:o.owner, ownerAt:o.ownerAt, len:o.raw.length, raw: Array.from(o.raw) }; })()');
  check(placed && placed.x === c4.x && placed.y === c4.y && placed.level === 0 && !placed.isArmy && placed.owner === 0, 'object placed on new map level 0', placed);
  console.log('  shot ' + await shot('03_newmap_edited.png'));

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
  await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"hero\\"]").click()');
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
    await cdp.ev('document.querySelector("#obj-cats [data-cat=\\"hero\\"]").click()');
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

  console.log('\n[11] properties dialog, then exit confirmation');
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

  console.log('\n[12] page errors');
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
