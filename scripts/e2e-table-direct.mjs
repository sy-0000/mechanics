// 端對端(瀏覽器):老師上課時從「其他已核准作品」直接放上中央桌(作品不在作品櫃 / 展示組),學生端補抓名牌資料並顯示。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-table-direct.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };

function jar() {
  const c = new Map();
  return async (method, path, body, raw) => {
    const res = await fetch(BASE + path, { method, headers: { Origin: BASE, ...(raw ? {} : { 'Content-Type': 'application/json' }), Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return { status: res.status, data: await res.json() };
  };
}
const admin = jar(), teacher = jar(), stu = jar(), username = `d_${Date.now().toString(36)}`;
await admin('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
await teacher('POST', '/api/teachers/register', { invite, username, displayName: '黃老師', password: 'password123' });
const room = (await teacher('POST', '/api/classrooms', {})).data.classroom;
// 學生上傳兩件(用範例作品的檔案)→ 老師核准;櫃子保持空的
const ids = [];
for (const [seat, title, w] of [[3, '橡皮筋動力車', 'wrk_s01'], [7, '紙箱機器人', 'wrk_s02']]) {
  const f = new FormData(), rd = n => new Blob([readFileSync(`public/samples/works/${w}/${n}`)]);
  f.set('code', room.code); f.set('seat', String(seat)); f.set('name', '同學'); f.set('title', title); f.set('bbox', '[0.2,0.2,0.2]');
  f.set('full', rd('full.glb'), 'full.glb'); f.set('lod', rd('lod.glb'), 'lod.glb'); f.set('thumb', rd('thumb.webp'), 'thumb.webp');
  const r = await stu('POST', '/api/works', f, true); ids.push(r.data.work.id);
  await teacher('POST', `/api/works/${r.data.work.id}/approve`);
}
const cfg = (await teacher('GET', `/api/classrooms/${room.id}`)).data.classroom.config;
step(!(cfg.cabinet ?? []).some(id => ids.includes(id)), '兩件已核准,但不在作品櫃');

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const page = async (dpr = 2, w = 1100, h = 1200) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p; };

// 學生先進教室
const v = await page(1, 1280, 800);
await v.goto(`${BASE}/?skip=1&code=${room.code}&seat=3&quality=vr-baked`, { timeout: 180000 });
await v.waitForFunction(() => window.__app?.sync, null, { timeout: 180000 });

// 老師:上課 → 全班跟隨 → 展開「其他已核准作品」→ 選兩件 → 放上中央桌
const t = await page();
await t.goto(`${BASE}/teacher`);
await t.fill('input[name=username]', username); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.click('[data-act=live]');
await t.waitForSelector('[data-mode=follow]');
await t.click('[data-mode=follow]');
await t.waitForSelector('[data-mode=follow].active');
const summary = await t.textContent('details summary');
step(summary.includes("其他已核准作品") && summary.includes("2 件"), `控場頁出現「${summary.trim()}」`);
for (const id of ids) await t.click(`[data-pick="${id}"]`);
await t.screenshot({ path: `${OUT}/live-direct-pick.png`, fullPage: true });
await t.click('[data-putworks]');
await t.waitForFunction(() => /中央桌:/.test(document.body.textContent), null, { timeout: 10000 });
step(true, '老師按「放上中央桌(2)」');

await v.waitForFunction(n => window.__app.app.table.ids.length === n, ids.length, { timeout: 180000, polling: 1000 }).catch(e => console.log('wait:', e.message.split('\n')[0]));
const shown = await v.evaluate(() => window.__app.app.table?.ids ?? window.__app.app.state?.workIds ?? []);
step(ids.every(id => shown.includes(id)), `學生中央桌顯示 ${shown.length} 件(補抓名牌資料後載入精細版)`);
await v.waitForTimeout(4000);
await v.screenshot({ path: `${OUT}/live-direct-student.jpg`, quality: 85, timeout: 180000 });
step(!errs.length, errs.length ? `頁面錯誤:${errs.slice(0, 3).join(' | ')}` : '沒有頁面錯誤');
await browser.close();
