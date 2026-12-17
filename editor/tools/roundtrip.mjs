// Round-trip check of the editor's .h4c reader/writer against a folder of maps.
//   node editor/tools/roundtrip.mjs <maps folder>
// Compares the decoded map body against the re-encoded body byte for byte
// (gzip output differs between encoders, so the container is compared after
// decoding), then checks that saveH4c -> loadH4c still reproduces the body.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadH4c, saveH4c, isCampaignContainer, decodeContainer, encodeMapBody,
} from '../js/h4c.js';

const dir = process.argv[2];
if (!dir) { console.error('usage: roundtrip.mjs <maps folder>'); process.exit(2); }

function* walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.h4c$/i.test(e.name)) yield p;
  }
}

let ok = 0, campaign = 0, fail = 0;
const errors = new Map();
const t0 = Date.now();
for (const p of walk(dir)) {
  const bytes = new Uint8Array(fs.readFileSync(p));
  if (isCampaignContainer(bytes)) { campaign++; continue; }
  try {
    const { body } = await decodeContainer(bytes);
    const doc = await loadH4c(bytes);
    const out = encodeMapBody(doc);
    if (out.length !== body.length) throw new Error(`body length ${out.length} != ${body.length}`);
    let diff = -1;
    for (let i = 0; i < out.length; i++) if (out[i] !== body[i]) { diff = i; break; }
    if (diff >= 0) throw new Error(`body differs at ${diff} (0x${diff.toString(16)})`);
    // save -> load -> save must be stable
    const saved = await saveH4c(doc);
    const doc2 = await loadH4c(saved);
    const out2 = encodeMapBody(doc2);
    if (out2.length !== out.length) throw new Error(`re-save length ${out2.length} != ${out.length}`);
    for (let i = 0; i < out2.length; i++) if (out2[i] !== out[i]) throw new Error(`re-save differs at 0x${i.toString(16)}`);
    ok++;
  } catch (e) {
    fail++;
    const raw = String(e.message || e);
    const key = raw.slice(0, 120).replace(/[\u0000-\u001f]/g, ' ');
    errors.set(key, (errors.get(key) || 0) + 1);
    if (fail <= 10) console.log('FAIL', path.relative(dir, p), '-', key);
  }
}
console.log(`ok=${ok} campaign=${campaign} fail=${fail} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (errors.size) {
  console.log('errors:');
  for (const [k, n] of [...errors].sort((a, b) => b[1] - a[1])) console.log(`  ${n} x ${k}`);
}
process.exit(fail ? 1 : 0);
