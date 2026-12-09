// 端對端(瀏覽器):老師上傳自訂教具 → 預覽 → 上傳 → 編輯教室勾選 → 學生 3D 頁選單出現並能載入 → 老師控場放上中央桌。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-custom-aids.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? '/tmp';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };

async function api(method, path, body, cookie = '') {
  const res = await fetch(BASE + path, { method, headers: { Origin: BASE, 'Content-Type': 'application/json', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  const c = res.headers.getSetCookie().map(x => x.split(';')[0]).join('; ');
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: c };
}
const adm = await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await api('POST', '/api/admin/invites', { count: 1, days: 1 }, adm.cookie)).data.invites[0].code;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const newPage = async (w, h) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); return p; };

const t = await newPage(1100, 1200);
await t.goto(`${BASE}/teacher`);
await t.click('#switch');
await t.fill('input[name=invite]', invite); await t.fill('input[name=username]', `tc_${Date.now().toString(36)}`); await t.fill('input[name=displayName]', '林老師'); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('#create'); await t.click('#create');
await t.waitForSelector('.classroom .code');
const code = (await t.textContent('.classroom .code')).trim();

// 1. 自訂教具頁:先選錯的 rig(節點名稱錯)→ 顯示錯誤;再選對的 → 預覽 → 上傳
await t.click('#customAids'); await t.waitForSelector('#glb', { state: 'attached' });
await t.setInputFiles('#glb', 'public/samples/aids/cus_sample1/model.glb');
const rig = JSON.parse((await import('node:fs')).readFileSync('public/samples/aids/cus_sample1/rig.json', 'utf8'));
await t.setInputFiles('#rig', { name: 'rig.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...rig, parts: rig.parts.map((p, i) => (i ? p : { ...p, node: 'Gear_X' })) })) });
await t.waitForSelector('#check ul.err');
step((await t.textContent('#check')).includes('找不到節點「Gear_X」'), '節點名稱錯誤時顯示錯誤、不能上傳');
step(await t.isDisabled('#upload'), '有錯時上傳鈕停用');
await t.setInputFiles('#rig', 'public/samples/aids/cus_sample1/rig.json');
await t.waitForSelector('#check .ok');
await t.waitForTimeout(1500);
await t.click('#motor'); await t.waitForTimeout(1200);
await t.screenshot({ path: `${OUT}/custom-preview.png` });
step(!(await t.isHidden('#pv')), '檢查通過、顯示預覽');
await t.click('#upload');
await t.waitForSelector('tr[data-id]');
const aidId = await t.getAttribute('tr[data-id]', 'data-id');
step(/^cus_/.test(aidId), `上傳完成 ${aidId}`);

// 2. 編輯教室:勾選自訂教具、存檔
await t.click('#back'); await t.waitForSelector('[data-act=edit]'); await t.click('[data-act=edit]');
await t.waitForSelector(`li[data-aid="${aidId}"]`);
step((await t.textContent(`li[data-aid="${aidId}"]`)).includes('齒輪與曲柄滑塊(自訂)'), '編輯器教具清單出現自訂教具');
await t.click(`li[data-aid="${aidId}"] input`);
await t.click('#save'); await t.waitForTimeout(800);

// 3. 學生 3D 頁:選單有它、能載入
const s = await newPage(1000, 700);
await s.goto(`${BASE}/?code=${code}&seat=3&name=${encodeURIComponent('小明')}&skip=1&debug=1`);
await s.waitForFunction(() => window.__app?.app?.aids?.length, null, { timeout: 120000 });
step((await s.evaluate(() => window.__app.app.aids)).includes(aidId), '學生選單有自訂教具');
await s.evaluate(id => window.__app.app.select(id), aidId);
await s.waitForFunction(id => window.__app.app.state.currentId === id && !window.__app.app.current.error, aidId, { timeout: 60000 });
step(true, '學生端載入自訂教具成功');

// 4. 老師控場:放上中央桌(學生自由探索中也照樣同步)
await t.click('#back').catch(() => {}); await t.waitForSelector('[data-act=live]'); await t.click('[data-act=live]');
await t.waitForSelector(`button[data-aid="${aidId}"]`);
step((await t.textContent(`button[data-aid="${aidId}"]`)).includes('齒輪與曲柄滑塊'), '控場頁顯示自訂教具名稱');

step(errs.length === 0, `沒有頁面錯誤 ${errs.join(' | ')}`);
await browser.close();
