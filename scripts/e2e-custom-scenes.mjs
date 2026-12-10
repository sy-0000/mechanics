// 端對端(瀏覽器):老師上傳自訂場景 → 檢查(擋到保留區會警告)→ 預覽 → 上傳 → 編輯教室選場景 → 學生 3D 頁載入房間 → 上課中換場景。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-custom-scenes.mjs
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

const t = await newPage(1100, 1300);
await t.goto(`${BASE}/teacher`);
await t.click('#switch');
await t.fill('input[name=invite]', invite); await t.fill('input[name=username]', `ts_${Date.now().toString(36)}`); await t.fill('input[name=displayName]', '陳老師'); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('#create'); await t.click('#create');
await t.waitForSelector('.classroom .code');
const code = (await t.textContent('.classroom .code')).trim();
step((await t.textContent('.classroom .hint')).includes('生活科技工作坊'), '教室卡片顯示場景名稱');

// 1. 樣板直接上傳(GUIDE 方塊會被拿掉,只剩地板和前牆)→ 沒有擋到保留區;範例房間 → 預覽、上傳
await t.click('#customScenes'); await t.waitForSelector('#glb', { state: 'attached' });
// 擋到中央桌的房間:在樣板的 GUIDE_table 改名成 Crate
const fs = await import('node:fs');
const tpl = fs.readFileSync('public/samples/scenes/template.glb');
const blocked = Buffer.from(tpl.toString('latin1').replace('GUIDE_table', 'Crate_table'), 'latin1');
await t.setInputFiles('#glb', { name: 'blocked.glb', mimeType: 'model/gltf-binary', buffer: blocked });
await t.waitForFunction(() => document.querySelector('#check')?.textContent.includes('擋到'), null, { timeout: 60000 });
step((await t.textContent('#check')).includes('「Crate_table」擋到中央桌與教具的位置'), '擋到保留區時顯示警告');
await t.setInputFiles('#glb', 'public/samples/scenes/sce_sample1/model.glb');
await t.waitForSelector('#check .ok');
await t.waitForTimeout(2500);
step(!(await t.textContent('#check')).includes('擋到'), '範例房間沒有警告');
await t.fill('#title', '明亮工作室');
await t.screenshot({ path: `${OUT}/scene-preview.png` });
await t.click('#upload');
await t.waitForSelector('tr[data-id]');
const sceneId = await t.getAttribute('tr[data-id]', 'data-id');
step(/^sce_/.test(sceneId), `上傳完成 ${sceneId}`);
// 第二個場景(換場景用):樣板本身
await t.setInputFiles('#glb', { name: 'plain.glb', mimeType: 'model/gltf-binary', buffer: tpl });
await t.waitForSelector('#check .ok'); await t.fill('#title', '空房間'); await t.waitForTimeout(800);
await t.click('#upload');
await t.waitForFunction(() => document.querySelectorAll('tr[data-id]').length === 2);
const scene2 = await t.getAttribute('tr[data-id]', 'data-id');

// 2. 編輯教室:選場景、存檔
await t.click('#back'); await t.waitForSelector('[data-act=edit]'); await t.click('[data-act=edit]');
await t.waitForSelector('#scene');
await t.selectOption('#scene', sceneId);
await t.click('#save'); await t.waitForTimeout(800);
step((await t.textContent('#status')).includes('已儲存'), '選自訂場景後儲存成功');

// 3. 學生 3D 頁:房間載入
const s = await newPage(1000, 700);
await s.goto(`${BASE}/?code=${code}&seat=3&name=${encodeURIComponent('小明')}&skip=1&aid=none`);
await s.waitForFunction(() => window.__app?.classroom, null, { timeout: 120000 });
await s.waitForTimeout(2000);
const st = await s.evaluate(() => { let n = 0, names = []; window.__app.scene.traverse(o => { if (o.userData.customRoom && o.isMesh) n++; if (o.name === 'customRoom') names.push(o.name); }); return { custom: window.__app.classroom.customRoom, n }; });
step(st.custom && st.n > 5, `學生端載入自訂房間(${st.n} 個網格)`);
await s.evaluate(() => window.__app.classroom.debugSetCamera([-3, 2.3, 3.2], [1, 0.8, -2]));
await s.waitForTimeout(2500);
await s.screenshot({ path: `${OUT}/scene-student.png` });

// 4. 上課中換場景(自訂 → 自訂):學生端就地換房間
await t.selectOption('#scene', scene2);
await t.click('#save');
await s.waitForFunction(id => window.__app.config.scene === id, scene2, { timeout: 30000 });
await s.waitForTimeout(1500);
const n2 = await s.evaluate(() => { let n = 0; window.__app.scene.traverse(o => { if (o.userData.customRoom && o.isMesh) n++; }); return n; });
step(n2 > 0 && n2 < st.n, `上課中換成另一個自訂場景(${n2} 個網格,GUIDE 方塊已拿掉)`);

// 5. 刪掉使用中的場景 → 教室改回工作坊
await t.click('#back'); await t.waitForSelector('#customScenes'); await t.click('#customScenes');
await t.waitForSelector(`tr[data-id="${scene2}"]`);
await t.click(`tr[data-id="${scene2}"] [data-del]`);
await t.waitForFunction(() => document.querySelectorAll('tr[data-id]').length === 1);
const j = await api('GET', `/api/join/${code}`);
step(j.data.config.scene === 'workshop', '刪除使用中的場景後,教室改回工作坊');

step(errs.length === 0, `沒有頁面錯誤 ${errs.join(' | ')}`);
await browser.close();
