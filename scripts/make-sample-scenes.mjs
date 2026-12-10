// 產生自訂場景樣板與範例(public/samples/scenes/template.glb、sce_sample1/model.glb)。
// 用法:BASE=http://localhost:5173/ node scripts/make-sample-scenes.mjs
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
  const B = await import('/scripts/sample-scenes/builder.js');
  const b64 = async root => { const u = new Uint8Array(await B.exportGLB(root)); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  return { template: await b64(B.buildTemplate()), sample: await b64(B.buildSample()) };
});
mkdirSync('public/samples/scenes/sce_sample1', { recursive: true });
writeFileSync('public/samples/scenes/template.glb', Buffer.from(out.template, 'base64'));
writeFileSync('public/samples/scenes/sce_sample1/model.glb', Buffer.from(out.sample, 'base64'));
console.log('template', Buffer.from(out.template, 'base64').length, 'sample', Buffer.from(out.sample, 'base64').length);
await browser.close();
