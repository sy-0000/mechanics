// 端對端(瀏覽器):管理頁(規格 v3 P10 驗收)。
// 學期審查(篩選、到期提醒、保留一年、刪除)→ 刪除後 R2 與教室設定都清乾淨;預設作品(設定、上傳);用量統計與清理。
// 需要 wrangler dev(含 dist,ASSET_GRACE_MS 設短):
//   npx wrangler dev --port 8790 --persist-to $STATE --var ADMIN_PASSWORD:e2e-admin-pw --var ASSET_GRACE_MS:2000
//   STATE=$STATE BASE=http://localhost:8790/ node scripts/e2e-admin.mjs
// STATE 用來以 wrangler d1 execute 把幾件作品的日期往前調(模擬快到期 / 已到期 / 上學期)。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const STATE = process.env.STATE;
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86_400_000;

function jar() {
  const c = new Map();
  const call = async (method, path, body, raw = false) => {
    const headers = { Origin: BASE, Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body && !raw) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: body ? (raw ? body : JSON.stringify(body)) : undefined });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  call.cookie = () => [...c].map(([k, v]) => `${k}=${v}`).join('; ');
  return call;
}
const sample = f => readFileSync(`public/samples/works/wrk_s0${f[0]}/${f[1]}`);
function workForm(code, seat, name, title, s) {
  const f = new FormData();
  Object.entries({ code, seat: String(seat), name, title, bbox: '[0.2,0.15,0.2]' }).forEach(([k, v]) => f.set(k, v));
  for (const k of ['full', 'lod']) f.set(k, new Blob([sample([s, `${k}.glb`])]), `${k}.glb`);
  f.set('thumb', new Blob([sample([s, 'thumb.webp'])]), 'thumb.webp');
  return f;
}
const sql = cmd => execSync(`npx wrangler d1 execute DB --local --persist-to ${STATE} --command "${cmd}"`, { stdio: 'pipe', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });

// ---- 準備:兩位老師、三間教室、學生作品 ----
const admin = jar();
await admin('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const teachers = [];
for (const [name, n] of [['黃老師', 2], ['陳老師', 1]]) {
  const t = jar(), username = `a_${Math.random().toString(36).slice(2, 7)}`;
  const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
  await t('POST', '/api/teachers/register', { invite, username, displayName: name, password: 'password123' });
  const rooms = [];
  for (let i = 0; i < n; i++) {
    const r = (await t('POST', '/api/classrooms', {})).data.classroom;
    const cfg = { ...r.config, title: `${name.slice(0, 1)}老師 ${['七年一班', '七年二班'][i]}` };
    await t('PUT', `/api/classrooms/${r.id}`, { config: cfg });
    rooms.push({ ...r, config: cfg });
  }
  teachers.push({ t, username, rooms });
}
const [H, C] = teachers, [h1, h2] = H.rooms, [c1] = C.rooms;
const stu = jar();
const W = {};
const plan = [[h1, 3, '林小美', '風車', 1], [h1, 4, '王大明', '吊橋', 2], [h1, 5, '張小華', '水車', 3], [h2, 7, '李小安', '投石機', 4], [h2, 8, '吳小玉', '齒輪塔', 6], [c1, 2, '周小傑', '小船', 5]];
for (const [room, seat, name, title, s] of plan) W[title] = (await stu('POST', '/api/works', workForm(room.code, seat, name, title, s), true)).data.work.id;
for (const k of ['風車', '吊橋', '水車', '投石機', '小船']) await (k === '小船' ? C : H).t('POST', `/api/works/${W[k]}/approve`);
const putCfg = async (T, room, patch) => { const cur = (await T('GET', `/api/classrooms/${room.id}`)).data.classroom; return T('PUT', `/api/classrooms/${room.id}`, { config: { ...cur.config, ...patch } }); };
await putCfg(H.t, h1, { cabinet: [W['風車'], W['吊橋'], W['水車']] });
await putCfg(H.t, h2, { cabinet: [W['投石機']], showcase: [[W['風車'], W['投石機']]] });
// 一張沒用到的黑板圖片
{ const f = new FormData(); f.set('file', new Blob([sample([1, 'thumb.webp'])]), 'a.webp'); await H.t('POST', `/api/classrooms/${h1.id}/board-assets`, f, true); }
// 調日期:風車 已到期、吊橋 10 天後到期、小船 是上學期上傳的
const now = Date.now();
if (STATE) {
  sql(`UPDATE works SET created_at = ${now - 370 * DAY}, expires_at = ${now - 5 * DAY} WHERE id = '${W['風車']}'`);
  sql(`UPDATE works SET created_at = ${now - 355 * DAY}, expires_at = ${now + 10 * DAY} WHERE id = '${W['吊橋']}'`);
  sql(`UPDATE works SET created_at = ${now - 200 * DAY}, expires_at = ${now + 165 * DAY} WHERE id = '${W['小船']}'`);
} else step(false, '沒有 STATE:不能調日期,略過到期提醒的檢查');

// ---- 瀏覽器 ----
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
p.on('dialog', d => d.accept());
await p.goto(`${BASE}/admin`);
await p.fill('input[name=password]', process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw');
await p.click('button.primary');
await p.waitForSelector('.wtable');
const msg = () => p.textContent('#msg');
const rows = () => p.$$eval('.wtable tbody tr[data-id]', els => els.map(e => e.dataset.id));
const pick = async ids => { for (const id of ids) await p.check(`[data-pick="${id}"]`); };
const waitMsg = re => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#msg')?.textContent ?? ''), re.source, { timeout: 20000 });

if (STATE) {
  const banner = await p.textContent('.banner');
  step(/1 件作品 30 天內到期,1 件已到期/.test(banner.replace(/\s+/g, ' ')), `到期提醒:${banner.replace(/\s+/g, ' ').trim().slice(0, 60)}`);
  step((await p.textContent('#remind')) === '2', '分頁標籤顯示 2(快到期 + 已到期)');
  step(/已到期/.test(await p.textContent(`tr[data-id="${W['風車']}"]`)) && /天後到期/.test(await p.textContent(`tr[data-id="${W['吊橋']}"]`)), '已到期 / 快到期的作品有標記(沒有被自動刪除)');
}
await p.screenshot({ path: `${OUT}/p10-admin-review.png` });

// 篩選:老師、教室、學期
const hid = (await admin('GET', '/api/admin/works')).data.filters.teachers.find(t => t.username === H.username).id;
await p.selectOption('select[name=teacher]', hid); await p.waitForTimeout(500);
step((await rows()).length === 5, `篩選黃老師:5 件(${(await rows()).length})`);
await p.selectOption('select[name=classroom]', h2.id); await p.waitForTimeout(500);
step((await rows()).length === 2, '再篩選七年二班:2 件');
await p.click('#reset'); await p.waitForTimeout(500);
if (STATE) {
  const terms = await p.$$eval('select[name=term] option', o => o.map(x => x.value).filter(Boolean));
  step(terms.length >= 2, `學期選單:${terms.join(', ')}`);
  await p.selectOption('select[name=term]', terms[0]); await p.waitForTimeout(500);
  step(!(await rows()).includes(W['小船']), '本學期篩選不含上學期上傳的「小船」');
  await p.click('#reset'); await p.waitForTimeout(500);
  await p.click('[data-quick=expired]'); await p.waitForTimeout(500);
  step(JSON.stringify(await rows()) === JSON.stringify([W['風車']]), '「只看已到期」= 風車');
  await p.click('#reset'); await p.waitForTimeout(500);
}

// 保留一年:吊橋
await pick([W['吊橋']]); await p.click('[data-bulk=keep]'); await waitMsg(/已保留 1 件/);
step(!/天後到期/.test(await p.textContent(`tr[data-id="${W['吊橋']}"]`)) && /已保留/.test(await p.textContent(`tr[data-id="${W['吊橋']}"]`)), '吊橋保留一年:到期日延後、提醒消失');

// 刪除:風車(在七年一班櫃子、七年二班展示組)+ 待核准的齒輪塔
const before = [(await H.t('GET', `/api/classrooms/${h1.id}`)).data.classroom.configVersion, (await H.t('GET', `/api/classrooms/${h2.id}`)).data.classroom.configVersion];
await pick([W['風車'], W['齒輪塔']]); await p.click('[data-bulk=delete]'); await waitMsg(/已刪除 2 件/);
step(/更新了 2 間教室/.test(await msg()), `刪除訊息:${await msg()}`);
await p.screenshot({ path: `${OUT}/p10-admin-deleted.png` });
const a = (await H.t('GET', `/api/classrooms/${h1.id}`)).data.classroom, b = (await H.t('GET', `/api/classrooms/${h2.id}`)).data.classroom;
step(!a.config.cabinet.includes(W['風車']) && a.config.cabinet.length === 2, `七年一班櫃子拿掉風車:${a.config.cabinet.length} 件`);
step(JSON.stringify(b.config.showcase) === JSON.stringify([[W['投石機']]]), '七年二班展示組拿掉風車');
step(a.configVersion === before[0] + 1 && b.configVersion === before[1] + 1, '兩間教室的設定版本 + 1(上課中的學生會收到更新)');
for (const id of [W['風車'], W['齒輪塔']]) step((await fetch(`${BASE}/files/works/${id}/full.glb`, { headers: { Cookie: admin.cookie() } })).status === 404, `${id} 的檔案拿不到了`);

// 預設作品:把陳老師的「小船」設為預設 → 黃老師可以放進櫃子
await pick([W['小船']]); await p.click('[data-bulk=default]'); await waitMsg(/設為預設 1 件/);
step((await putCfg(H.t, h2, { cabinet: [W['投石機'], W['小船']] })).status === 200, '小船設為預設後,黃老師的教室可以用');
// 上傳預設作品(STL,在瀏覽器處理)
const stl = (() => { const tris = [], N = 24, R = 20, r = 16, Hh = 12; const pt = (i, z) => { const an = (i / (N * 2)) * Math.PI * 2, rr = i % 2 ? r : R; return [Math.cos(an) * rr, Math.sin(an) * rr, z]; };
  for (let i = 0; i < N * 2; i++) { const a0 = pt(i, 0), a1 = pt(i + 1, 0), b0 = pt(i, Hh), b1 = pt(i + 1, Hh); tris.push([a0, a1, b1], [a0, b1, b0], [[0, 0, 0], a1, a0], [[0, 0, Hh], b0, b1]); }
  const buf = Buffer.alloc(84 + tris.length * 50); buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, k) => { let o = 84 + k * 50 + 12; for (const v of t) for (const c of v) { buf.writeFloatLE(c, o); o += 4; } }); return buf; })();
await p.fill('#up input[name=title]', '示範齒輪');
await p.setInputFiles('#up input[name=file]', { name: 'gear.stl', mimeType: 'model/stl', buffer: stl });
await p.click('#up button');
await waitMsg(/已上傳預設作品「示範齒輪」/).catch(() => {});
step(/已上傳預設作品「示範齒輪」/.test(await msg()), `上傳預設作品:${await msg()}`);
await p.selectOption('select[name=kind]', 'default'); await p.waitForTimeout(600);
step((await rows()).length === 2, '「預設作品」篩選:小船 + 示範齒輪');
await p.screenshot({ path: `${OUT}/p10-admin-defaults.png` });
await p.click('#reset'); await p.waitForTimeout(400);

// 用量統計 + 清理
await sleep(2200);                                                // ASSET_GRACE_MS
await p.click('[data-tab=usage]');
await p.waitForSelector('.tiles');
const u = (await admin('GET', '/api/admin/usage')).data;
step(u.unused.orphanObjects === 0, `R2 沒有殘留檔案(刪除的作品檔案都刪掉了):${u.r2.objects} 個檔案、${(u.r2.total / 1048576).toFixed(1)} MB`);
step(u.unused.boardAssets === 1, '找到 1 張沒用到的黑板圖片');
await p.screenshot({ path: `${OUT}/p10-admin-usage.png`, fullPage: true });
await p.click('#clean');
await p.waitForFunction(() => /已刪除 1 張圖片/.test(document.querySelector('#msg')?.textContent ?? ''), null, { timeout: 20000 });
const u2 = (await admin('GET', '/api/admin/usage')).data;
step(u2.unused.boardAssets === 0 && u2.unused.orphanObjects === 0 && u2.r2.objects === u.r2.objects - 1, `清理後:沒用到的圖片 0、R2 檔案 ${u2.r2.objects} 個`);

// 手機寬度
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await ctx.storageState() });
const mp = await m.newPage(); mp.on('pageerror', e => errs.push(e.message));
await mp.goto(`${BASE}/admin`); await mp.click('[data-tab=works]'); await mp.waitForSelector('.wtable');
step(await mp.evaluate(() => document.documentElement.scrollWidth <= 392), '手機寬度沒有橫向捲動');
await mp.screenshot({ path: `${OUT}/p10-admin-mobile.png` });
step(!errs.length, errs.length ? `頁面錯誤:${errs.slice(0, 3).join(' | ')}` : '沒有頁面錯誤');
await browser.close();
