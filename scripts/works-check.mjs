// P4 檢查:作品櫃(12 件簡化版)與中央桌(1–4 件精細版)的排列、名牌、轉盤,以及 vr 畫質下的 draw calls / 三角面
// (規格 v3 第 15 節預算)。作品櫃從「作品櫃前」量,中央桌從「座位」量,與只有教室時相減。
// 用法:BASE=http://localhost:5173/ node scripts/works-check.mjs [quality=vr]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const Q = process.argv[2] ?? 'vr';
const CFG = '/samples/classroom-sample.json';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
async function open(query) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(`${BASE}?skip=1&quality=${Q}&${query}`, { waitUntil: 'commit', timeout: 180000 });
  await page.waitForFunction(() => window.__app?.classroom, null, { timeout: 180000 });
  await page.evaluate(() => window.__app.app.ready);
  await page.waitForTimeout(3000);
  return page;
}
const frame = page => page.evaluate(() => new Promise(r => {
  const { classroom, renderer } = window.__app; let n = 0;
  const tick = () => { if (++n < 3) return requestAnimationFrame(tick); classroom.update(); classroom.render(); r({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }); };
  requestAnimationFrame(tick);
}));
const view = async (page, v) => { await page.evaluate(v => { const { classroom } = window.__app; const D = { seat: [[0, 1.58, 0.62], [0, 0.9, -0.75]], gallery: [[1.25, 1.5, 1.2], [1.25, 0.95, 3.4]] }[v]; classroom.debugSetCamera(...D); }, v); await page.waitForTimeout(500); };
const out = { quality: Q };
let bad = 0;
const check = (ok, msg) => { if (!ok) bad++; console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); };

// 1. 預設教室(裝飾作品)vs 範例教室(12 件簡化版):從作品櫃前量
const p0 = await open('aid=none');
await view(p0, 'gallery'); const g0 = await frame(p0);
await view(p0, 'seat'); const s0 = await frame(p0);
const p1 = await open(`aid=none&config=${CFG}`);
const cab = await p1.evaluate(() => { const { app, classroom } = window.__app; let decor = null; classroom.anchors.cabinet.parent.traverse(o => { if (o.name === 'decorWorks') decor = o.visible; }); return { ids: app.cabinet.ids, stats: app.cabinet.stats(), decor }; });
await view(p1, 'gallery'); const g1 = await frame(p1);
out.cabinet = { ids: cab.ids.length, own: cab.stats, viewDelta: { calls: g1.calls - g0.calls, tris: g1.tris - g0.tris }, decorVisible: cab.decor };
check(cab.ids.length === 12 && cab.decor === false, `作品櫃 12 件簡化版、裝飾作品隱藏(${cab.ids.length} 件、裝飾 ${cab.decor ? '顯示' : '隱藏'})`);
check(cab.stats.tris <= 36000 && cab.stats.drawCalls <= 24, `作品櫃合計 ${cab.stats.tris} 面(≤ 36,000)、${cab.stats.drawCalls} 個 Mesh(≤ 24);作品櫃前畫面 draw calls 與裝飾作品相比 ${g1.calls - g0.calls >= 0 ? '+' : ''}${g1.calls - g0.calls}`);

// 2. 中央桌 1–4 件(展示組 1 = 四件接近面數上限的壓力測試)
const table = {};
for (const list of [['wrk_s06'], ['wrk_s01', 'wrk_s02'], ['wrk_s03', 'wrk_s05', 'wrk_s12'], ['wrk_s10', 'wrk_s13', 'wrk_s14', 'wrk_s15']]) {
  const r = await p1.evaluate(async list => {
    const { app, scene, THREE } = window.__app;
    const ids = await app.showWorks(list); scene.updateMatrixWorld(true);
    const anchor = window.__app.classroom.anchors.teachingAid, half = 0.4 + 1e-3;
    let inside = true, bottom = Infinity, maxH = 0;
    for (const t of app.table.root.children.filter(c => c.name.startsWith('turntable:'))) {
      const b = new THREE.Box3().setFromObject(t); const lo = anchor.worldToLocal(b.min.clone()), hi = anchor.worldToLocal(b.max.clone());
      if (Math.abs(lo.x) > half || Math.abs(hi.x) > half || Math.abs(lo.z) > half || Math.abs(hi.z) > half) inside = false;
      bottom = Math.min(bottom, lo.y); maxH = Math.max(maxH, hi.y - lo.y);
    }
    return { ids, stats: app.table.stats(), inside, bottom: +bottom.toFixed(4), maxH: +maxH.toFixed(3), plates: !!app.table.root.getObjectByName('workPlates') };
  }, list);
  await view(p1, 'seat'); const f = await frame(p1);
  table[list.length] = { ...r, viewDelta: { calls: f.calls - s0.calls, tris: f.tris - s0.tris }, total: f };
  check(r.ids.length === list.length && r.inside && Math.abs(r.bottom) < 0.002 && r.plates, `中央桌 ${list.length} 件:都在 0.8 m 掛載區內、底部貼齊桌面(${r.bottom} m)、最高 ${r.maxH} m、有名牌`);
}
const t4 = table[4];
out.table = table;
check(t4.stats.tris <= 200000 && t4.stats.drawCalls <= 32, `中央桌 4 件合計 ${t4.stats.tris} 面(≤ 200,000)、${t4.stats.drawCalls} 個 draw call(≤ 32)`);

// 3. 轉盤:拖曳後放手會慢慢停下
const spin = await p1.evaluate(async () => {
  const { app } = window.__app; await app.showWorks(['wrk_s06']);
  const o = app.table.root.getObjectByName('turntable:wrk_s06'), spinner = o.children[0], work = spinner.children[0].children[0];
  // 用固定時鐘模擬 60 fps 拖曳(軟體繪製一幀約 1 秒,真實計時會讓速度變得很小)
  const realNow = performance.now.bind(performance); let t = realNow(); performance.now = () => t;
  const g = work.userData.grabbable; g.onGrab(); for (let i = 0; i < 5; i++) { t += 16; g.onRotate(0.05); } g.onRelease();
  performance.now = realNow;
  const a0 = spinner.rotation.z; app.update(0.1, 0); const a1 = spinner.rotation.z; for (let i = 0; i < 60; i++) app.update(0.1, 0);
  return { coast: a1 - a0, stopped: !app.table.moving };
});
check(spin.coast > 0 && spin.stopped, `轉盤:放手後繼續轉(0.1 秒 ${spin.coast.toFixed(3)} rad)、6 秒內停下`);

// 4. 總計(最壞情況:教室 + 作品櫃 + 中央桌 4 件,三者分開量後相加)
const total = { calls: s0.calls + Math.max(0, out.cabinet.viewDelta.calls) + t4.viewDelta.calls, tris: s0.tris + Math.max(0, out.cabinet.viewDelta.tris) + t4.viewDelta.tris };
out.total = total; out.classroom = s0;
console.log(`教室(座位,${Q}):${s0.calls} draw calls / ${s0.tris} 面;中央桌 4 件 +${t4.viewDelta.calls} / +${t4.viewDelta.tris};作品櫃 +${out.cabinet.viewDelta.calls} / +${out.cabinet.viewDelta.tris}`);
check(total.calls <= 260 && total.tris <= 750000, `最壞情況合計 ${total.calls} draw calls(≤ 260)、${total.tris} 面(≤ 750,000)`);
writeFileSync(`docs/perf-works-${Q}.json`, JSON.stringify(out, null, 2) + '\n');
if (errs.length) { bad++; console.log('pageerror', errs); }
await browser.close();
console.log(bad ? `${bad} 項不合格` : '全部合格');
process.exit(bad ? 1 : 0);
