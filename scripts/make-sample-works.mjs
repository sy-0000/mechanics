// 產生範例作品(public/samples/works/<id>/{full.glb, lod.glb, thumb.webp} + catalog.json),給 P4 的本機測試用。
// 用法:BASE=http://localhost:5173/ node scripts/make-sample-works.mjs
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`${BASE}teacher.html`, { waitUntil: 'domcontentloaded' });
const out = await page.evaluate(async () => {
  const B = await import('/scripts/sample-works/builder.js'), THREE = B.THREE;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const b64 = async ab => { const u = new Uint8Array(ab); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const res = [];
  for (const m of B.MODELS) {
    const full = B.buildFull(m), lod = B.buildLod(m);
    const box = new THREE.Box3().setFromObject(full).getSize(new THREE.Vector3());
    const thumb = await B.thumbnail(full, renderer);
    res.push({ meta: { id: m.id, title: m.title, seat: m.seat, author_name: m.author_name, tris: B.triCount(full), tris_lod: B.triCount(lod), draw_calls: B.drawCalls(full), bbox: box.toArray().map(v => +v.toFixed(3)) },
      full: await b64(await B.exportGLB(full)), lod: await b64(await B.exportGLB(lod)), thumb: await b64(await thumb.arrayBuffer()) });
  }
  return res;
});
const catalog = [];
for (const w of out) {
  const dir = `public/samples/works/${w.meta.id}`; mkdirSync(dir, { recursive: true });
  const bufs = { full: Buffer.from(w.full, 'base64'), lod: Buffer.from(w.lod, 'base64'), thumb: Buffer.from(w.thumb, 'base64') };
  writeFileSync(`${dir}/full.glb`, bufs.full); writeFileSync(`${dir}/lod.glb`, bufs.lod); writeFileSync(`${dir}/thumb.webp`, bufs.thumb);
  catalog.push({ ...w.meta, bytes_full: bufs.full.length, bytes_lod: bufs.lod.length });
  console.log(w.meta.id, w.meta.title.padEnd(6, ' '), `${w.meta.tris} 面 / ${w.meta.draw_calls} dc / ${(bufs.full.length / 1024).toFixed(0)} KB`, `lod ${w.meta.tris_lod} 面 ${(bufs.lod.length / 1024).toFixed(0)} KB`, `縮圖 ${(bufs.thumb.length / 1024).toFixed(0)} KB`);
}
writeFileSync('public/samples/works/catalog.json', JSON.stringify(catalog, null, 2) + '\n');
await browser.close();
