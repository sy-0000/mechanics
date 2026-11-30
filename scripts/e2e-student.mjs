// 端對端(瀏覽器):學生入口(規格 10)。教室代碼 → 選座號(名單)→ 進教室;第二台裝置接手同一座號;
// 裝置記住身分;老師存檔後學生端就地更新設定(不重新載入)。需要 wrangler dev(含 dist)。
// 用法:BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-student.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };

// ---- 準備:管理員 → 邀請碼 → 老師 → 兩間教室(一間有名冊)----
function jar() {
  const c = new Map();
  return async (method, path, body) => {
    const res = await fetch(BASE + path, { method, headers: { Origin: BASE, 'Content-Type': 'application/json', Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return { status: res.status, data: await res.json() };
  };
}
const admin = jar(), teacher = jar();
await admin('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
await teacher('POST', '/api/teachers/register', { invite, username: `s_${Date.now().toString(36)}`, displayName: '陳老師', password: 'password123' });
const R = (await teacher('POST', '/api/classrooms', {})).data.classroom;
const cfgR = { ...R.config, title: '七年三班 機構', roster: [{ seat: 1, name: '王小明' }, { seat: 2, name: '李小華' }, { seat: 3, name: '' }, { seat: 4, name: '張雅婷' }] };
await teacher('PUT', `/api/classrooms/${R.id}`, { config: cfgR });
const N = (await teacher('POST', '/api/classrooms', {})).data.classroom;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const device = async (dpr = 2) => {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 820 }, deviceScaleFactor: dpr });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => { p.lastDialog = d.message(); d.accept(); });
  return p;
};
const inClass = p => p.waitForFunction(() => window.__app?.app?.current && window.__app.sync?.online, null, { timeout: 180000 });

// 1. 第一台:代碼 → 名冊座號 → 進教室
const d1 = await device();
await d1.goto(`${BASE}/`);
await d1.waitForSelector('#code');
await d1.screenshot({ path: `${OUT}/p6-code.png` });
await d1.fill('#code', R.code.toLowerCase());
await d1.click('#next');
await d1.waitForSelector('.seats');
await d1.screenshot({ path: `${OUT}/p6-seats-roster.png` });
step((await d1.$$('.seat')).length === 4, '有名冊:只顯示名冊上的 4 個座號,附名字');
await d1.click('[data-seat="2"]', { noWaitAfter: true });
await inClass(d1);
step(true, '第一台選 2 號(李小華)進教室,已連線');

// 2. 第二台:2 號顯示「使用中」→ 接手 → 第一台離開
const d2 = await device();
await d2.goto(`${BASE}/?code=${R.code}`);
await d2.click('#next');
await d2.waitForSelector('.seat.busy');
await d2.screenshot({ path: `${OUT}/p6-seats-busy.png` });
step(await d2.$eval('[data-seat="2"]', b => b.classList.contains('busy')), '第二台看到 2 號「使用中」');
await d2.click('[data-seat="2"]', { noWaitAfter: true });
step(/接手/.test(d2.lastDialog ?? ''), `點使用中的座號會問要不要接手:「${d2.lastDialog}」`);
await inClass(d2);
const d1Notice = await d1.waitForFunction(() => /另一台裝置/.test(document.body.textContent), null, { timeout: 20000 }).then(() => true, () => false);
step(d1Notice && !(await d1.evaluate(() => window.__app.sync.online)), '第一台收到「座號已在另一台裝置進入教室」並離線,不會自動重連');
await d1.screenshot({ path: `${OUT}/p6-taken-over.jpg`, quality: 85, timeout: 180000 });

// 3. 老師存檔 → 第二台就地更新(教具清單、黑板)
const page0 = cfgR.boardPages[0];
const cfg2 = { ...cfgR, aids: ['wiper', 'clock'], boardPages: [{ ...page0, left: { ...page0.left, title: '雨刷(改過)' } }, ...cfgR.boardPages.slice(1)] };
const put = await teacher('PUT', `/api/classrooms/${R.id}`, { config: cfg2 });
const updated = await d2.waitForFunction(() => { const a = window.__app.app; return a.aids.join() === 'wiper,clock' && window.__app.classroom.board.content('left')?.topic?.title === '雨刷(改過)'; }, null, { timeout: 30000 }).then(() => true, () => false);
step(put.status === 200 && updated, '老師存檔 → 學生端教具清單變成 2 個、黑板左塊標題更新,沒有重新載入頁面');

// 4. 裝置記住身分:重新整理 → 歡迎回來 → 進入
await d2.reload();
await d2.waitForSelector('.who');
await d2.screenshot({ path: `${OUT}/p6-welcome.png` });
const who = await d2.textContent('.who');
step(/2 號/.test(who) && /李小華/.test(who), '重新整理後顯示「歡迎回來 2 號 李小華」,只要按進入');

// 5. 沒有名冊的教室:1–40 號 + 名字
const d3 = await device();
await d3.goto(`${BASE}/`);
await d3.fill('#code', N.code);
await d3.click('#next');
await d3.waitForSelector('.seats');
step((await d3.$$('.seat')).length === 40, '沒有名冊:顯示 1–40 號(另有「座號超過 40」)');
await d3.screenshot({ path: `${OUT}/p6-seats-noroster.png` });
await d3.click('[data-seat="17"]');
await d3.waitForSelector('#name');
await d3.fill('#name', '林志豪');
await d3.screenshot({ path: `${OUT}/p6-name.png` });
await d3.click('#f button', { noWaitAfter: true });
await inClass(d3);
step(true, '17 號輸入名字後進教室');

// 6. 代碼錯誤
const d4 = await device(1);
await d4.goto(`${BASE}/`);
await d4.fill('#code', 'ZZZZZZ');
await d4.click('#next');
await d4.waitForFunction(() => /找不到/.test(document.querySelector('#err')?.textContent ?? ''), null, { timeout: 10000 });
step(true, '代碼錯誤顯示「找不到這個教室代碼」');
step(!errs.length, errs.length ? `頁面錯誤:${errs.join(' | ')}` : '沒有頁面錯誤');
await browser.close();
