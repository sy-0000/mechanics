// 產生自訂教具範例(public/samples/aids/cus_sample1/{model.glb, rig.json} + catalog.json)。
// 用法:BASE=http://localhost:5173/ node scripts/make-sample-aids.mjs
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`${BASE}teacher.html`, { waitUntil: 'domcontentloaded' });
const out = await page.evaluate(async () => {
  const B = await import('/scripts/sample-aids/builder.js');
  const u = new Uint8Array(await B.exportGLB(B.build())); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return { glb: btoa(s), rig: B.RIG };
});
const dir = 'public/samples/aids/cus_sample1'; mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/model.glb`, Buffer.from(out.glb, 'base64'));
writeFileSync(`${dir}/rig.json`, JSON.stringify(out.rig, null, 2) + '\n');
writeFileSync('public/samples/aids/catalog.json', JSON.stringify([{ id: 'cus_sample1', title: out.rig.title }], null, 2) + '\n');
console.log('ok', Buffer.from(out.glb, 'base64').length, 'bytes');
await browser.close();
