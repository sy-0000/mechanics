// 端對端(瀏覽器):管理員產生邀請碼 → 老師註冊 → 建立教室 → 上課控場 → 學生用教室代碼進來 → 老師指令同步到學生的 3D 畫面。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-live.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:8790/';
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const page = async (dpr = 2) => { const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: dpr }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p; };
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };

// 1. 管理員
const admin = await page();
await admin.goto(`${BASE}admin`);
await admin.fill('input[name=password]', process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw');
await admin.click('button.primary');
await admin.waitForSelector('#gen');
await admin.click('#gen button');
await admin.waitForSelector('.code.small');
const invite = (await admin.textContent('.code.small')).trim();
step(/^[A-HJ-KM-NP-Z2-9]{8}$/.test(invite), `管理員產生邀請碼 ${invite}`);

// 2. 老師註冊、建立教室
const t = await page();
await t.goto(`${BASE}teacher`);
await t.click('#switch');
await t.fill('input[name=invite]', invite);
await t.fill('input[name=username]', `e2e_${Date.now().toString(36)}`);
await t.fill('input[name=displayName]', '林老師');
await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('#create');
await t.click('#create');
await t.waitForSelector('.classroom .code');
const code = (await t.textContent('.classroom .code')).trim();
step(/^[A-HJ-KM-NP-Z2-9]{6}$/.test(code), `老師註冊並建立教室,代碼 ${code}`);
await t.screenshot({ path: `${OUT}/p5-teacher-home.png` });
await admin.reload(); await admin.waitForSelector('table');
await admin.screenshot({ path: `${OUT}/p5-admin.png`, fullPage: true });

// 3. 上課控場 + 學生進教室
await t.click('[data-act=live]');
await t.waitForSelector('[data-mode=follow]');
const s = await page(1);
await s.goto(`${BASE}?skip=1&code=${code}&seat=5&quality=vr-baked&aid=wiper`, { timeout: 180000 });
await s.waitForFunction(() => window.__app?.app?.current, null, { timeout: 180000 });
await t.waitForFunction(() => /在線 1 人/.test(document.body.textContent), null, { timeout: 30000 });
step(true, '學生(5 號)用教室代碼進來,老師頁名冊顯示在線 1 人');

// 4. 老師指令 → 學生
await t.click('[data-mode=follow]'); await t.waitForTimeout(300);
await t.click('[data-aid=gears]'); await t.waitForTimeout(300);
await t.click('[data-view=board]'); await t.waitForTimeout(300);
await t.click('[data-page=clock]');
const r = await s.waitForFunction(() => { const { app, classroom } = window.__app; return app.state.mode === 'follow' && app.state.currentId === 'gears' && classroom.views.current === 'board' && app.state.pageId === 'clock' && classroom.menu.locked; }, null, { timeout: 60000 }).then(() => true, () => false);
const st = await s.evaluate(() => { const { app, classroom } = window.__app; return { mode: app.state.mode, aid: app.state.currentId, view: classroom.views.current, page: app.state.pageId, locked: classroom.menu.locked }; });
step(r, `跟隨模式 + 中央桌齒輪 + 到黑板前 + 黑板翻到「時鐘」都同步到學生:${JSON.stringify(st)}`);
await t.waitForTimeout(500);
await t.screenshot({ path: `${OUT}/p5-teacher-live.png`, fullPage: true });
await s.waitForTimeout(3000);
await s.screenshot({ path: `${OUT}/p5-student-board.jpg`, quality: 85 });

// 5. 暫停 → 學生桌前升起「請看老師」
await t.click('[data-mode=pause]');
const paused = await s.waitForFunction(() => window.__app.app.state.paused, null, { timeout: 20000 }).then(() => true, () => false);
step(paused, '暫停模式同步到學生');
step(!errs.length, errs.length ? `頁面錯誤:${errs.join(' | ')}` : '沒有頁面錯誤');
await browser.close();
