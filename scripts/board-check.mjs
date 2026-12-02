// 黑板可讀性檢查:每個教具的黑板頁(或 CONFIG 設定檔的每一頁)寫完後,三區的最小字高 ≥ 4 cm、沒有溢出。
// 也檢查「看黑板」站位到板面的距離。用法:BASE=http://localhost:5173/ node scripts/board-check.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`${BASE}?skip=1&aid=none&quality=vr-baked`, { waitUntil: 'commit', timeout: 180000 });
await page.waitForFunction(() => window.__app?.classroom, null, { timeout: 180000 });
let bad = 0;
const dist = await page.evaluate(() => { const b = window.__app.classroom.anchors.boardViewpoint, s = window.__app.classroom.anchors.boardSurface.object; const p = new window.__app.THREE.Vector3(); s.getWorldPosition(p); return Math.abs(p.z - b.position.z); });
console.log(`看黑板站位到板面:${dist.toFixed(2)} m`); if (Math.abs(dist - 2) > 0.05) bad++;
// CONFIG=/samples/xxx.json:逐頁檢查該設定的黑板頁;否則逐個教具檢查預設教室
const CONFIG = process.env.CONFIG;
if (CONFIG) { await page.goto(`${BASE}?skip=1&aid=none&quality=vr-baked&config=${CONFIG}`, { waitUntil: 'commit', timeout: 180000 }); await page.waitForFunction(() => window.__app?.classroom, null, { timeout: 180000 }); }
const targets = CONFIG ? await page.evaluate(() => window.__app.config.boardPages.map(p => p.id)) : (process.env.AIDS ?? 'wiper,engine,crusher,gears,bike,clock,driver').split(',');
for (const id of targets) {
  await page.evaluate(async ([id, byPage]) => { const a = window.__app.app; if (byPage) a.showPage(id); else await a.select(id); }, [id, !!CONFIG]);
  await page.waitForTimeout(6000);
  const m = await page.evaluate(() => window.__app.classroom.board.metrics());
  for (const [z, v] of Object.entries(m)) {
    if (!v) continue;
    if (v.image) { console.log(`OK  ${id.padEnd(8)} ${z.padEnd(6)} 圖片`); continue; }
    const ok = v.minGlyphM >= 0.0399 && !v.overflow; if (!ok) bad++;
    console.log(`${ok ? 'OK ' : 'BAD'} ${id.padEnd(8)} ${z.padEnd(6)} 最小字高 ${(v.minGlyphM * 100).toFixed(1)} cm、${v.rows} 行、縮放 ${v.scale.toFixed(2)}${v.overflow ? '、溢出 ' + JSON.stringify(v.wide) : ''}`);
  }
}
await browser.close();
console.log(bad ? `${bad} 項不合格` : '全部合格');
process.exit(bad ? 1 : 0);
