// Visual preview of the editor's map rendering (boots index.html in headless Chrome with a mock
// bridge serving one real map from the game data; saves a screenshot).
//   node editor/tools/art_preview.mjs [map.h4c] [out.png]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EDITOR = path.resolve(__dirname, '..');
const MAP = process.argv[2] || 'E:\\Game\\windows\\Heroes4 EQmod\\maps\\A Land without a King.h4c';
const OUT = process.argv[3] || path.resolve(EDITOR, '..', '.cache', 'shots', 'art_preview.png');
const PORT = 9338;
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bytes = fs.readFileSync(MAP);
const name = path.basename(MAP);

const initSrc = `(function(){
  var map = ${JSON.stringify({ name, path: '/mock/builtin/' + name, builtin: true, size: bytes.length, sub: '', b64: bytes.toString('base64') })};
  window.H4E = { post: function(id, method, argsJson) {
    var args = {}; try { args = JSON.parse(argsJson || '{}'); } catch(e) {}
    setTimeout(function(){
      if (method === 'listMaps') window.__h4eResolve(id, true, { maps: [{ name: map.name, path: map.path, builtin: true, size: map.size, sub: '' }] });
      else if (method === 'readFile') window.__h4eResolve(id, true, { bytes: map.b64 });
      else window.__h4eResolve(id, false, { error: 'mock ' + method });
    }, 3);
  } };
})();`;

const profile = path.join(os.tmpdir(), 'h4ed-preview-' + Date.now());
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-gpu', '--window-size=1500,950', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
let target = null;
for (let i = 0; i < 80 && !target; i++) {
  await sleep(150);
  try { const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); target = list.find((t) => t.type === 'page'); } catch (e) { /* retry */ }
}
if (!target) { chrome.kill(); throw new Error('Chrome did not start'); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const pending = new Map(); let id = 0;
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } } });
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('page exception: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); return r.result ? r.result.value : undefined; };
async function waitFor(expr, timeout = 10000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await ev(expr)) return true; } catch (e) { /* mid load */ } await sleep(60); } throw new Error('timeout: ' + expr); }

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: initSrc });
  await send('Page.navigate', { url: pathToFileURL(path.join(EDITOR, 'index.html')).href });
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 860, deviceScaleFactor: 2, mobile: false });
  await waitFor('window.__h4editor && document.readyState === "complete"');
  await sleep(200);
  await ev('document.getElementById("btn-open").click()');
  await waitFor('document.querySelector("#map-list .map-empty") || document.querySelectorAll("#map-list .map-item").length > 0');
  await ev('document.querySelector("#dialog [data-mtab=\\"builtin\\"]").click()');
  await waitFor('document.querySelectorAll("#map-list .map-item").length > 0');
  await ev('document.querySelector("#map-list .map-item").click()');
  await waitFor('window.__h4editor.S.doc');
  // wait for the art images of the visible area to finish loading
  await sleep(1500);
  for (let i = 0; i < 40; i++) {
    const busy = await ev('(() => { let n = 0; for (const im of document.images) if (im.src.includes("/art/") && !im.complete) n++; return n + (window.__h4editor.artBusy ? 1 : 0); })()');
    await sleep(150);
    if (i > 3) break;
  }
  await sleep(800);
  const info = await ev('(() => { const S = window.__h4editor.S; const imgs = [...document.querySelectorAll("#obj-list img")]; return { objects: S.doc.objects.length, size: S.doc.rules.size, d: S.d, ox: S.ox, oy: S.oy, art: !!(window.H4_ART && window.H4_ART.models), models: window.H4_ART ? Object.keys(window.H4_ART.models).length : 0, terr: window.H4_ART ? Object.keys(window.H4_ART.terrain).length : 0 }; })()');
  console.log('info ' + JSON.stringify(info));
  const bbox = await ev(`(() => { const c = document.getElementById("map"); const st = document.getElementById("stage");
    return { canvasW: c.width, canvasH: c.height, cssW: c.clientWidth, cssH: c.clientHeight, stageW: st.clientWidth, stageH: st.clientHeight, dpr: devicePixelRatio, d: window.__h4editor.S.d, ox: window.__h4editor.S.ox, oy: window.__h4editor.S.oy, inner: [innerWidth, innerHeight] }; })()`);
  console.log('canvas ' + JSON.stringify(bbox));
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT, Buffer.from(r.data, 'base64'));
  console.log('wrote ' + OUT + ' (' + fs.statSync(OUT).size + ' B)');
} finally {
  try { ws.close(); } catch (e) { /* */ }
  chrome.kill();
}
