// 端對端(瀏覽器):老師頁完整走一遍(規格 v3 P9 驗收「建立教室 → 上課 → 測驗 → 匯出」)。
// 註冊 → 建立教室 → 學生上傳作品(API)→ 核准 → 編輯(教具、黑板頁 + 圖片 + 溢出擋存檔、作品櫃背包、展示組、測驗、名冊貼上)
// → 上課控場(跟隨、翻頁、展示組、從櫃子選作品)→ 測驗 → 結果 → 匯出 CSV。學生端用 3D 頁面確認每一步都同步。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-teacher.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(method, path, body, cookie = '') {
  const res = await fetch(BASE + path, { method, headers: { Origin: BASE, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), Cookie: cookie }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  const c = res.headers.getSetCookie().map(x => x.split(';')[0]).join('; ');
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, cookie: c };
}
const adm = await api('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await api('POST', '/api/admin/invites', { count: 1, days: 1 }, adm.cookie)).data.invites[0].code;
const username = `t9_${Date.now().toString(36)}`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const newPage = async (dpr, w, h) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); return p; };

// 1. 註冊、建立教室
const t = await newPage(2, 1200, 1000);
await t.goto(`${BASE}/teacher`);
await t.click('#switch');
await t.fill('input[name=invite]', invite); await t.fill('input[name=username]', username); await t.fill('input[name=displayName]', '陳老師'); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('#create'); await t.click('#create');
await t.waitForSelector('.classroom .code');
const code = (await t.textContent('.classroom .code')).trim();
step(true, `註冊並建立教室 ${code}`);

// 2. 學生上傳三件作品(API),老師核准
for (const [i, id, title] of [[1, 'wrk_s06', '齒輪塔'], [2, 'wrk_s01', '橡皮筋車'], [3, 'wrk_s12', '聖誕樹']]) {
  const f = new FormData();
  f.set('code', code); f.set('seat', String(i)); f.set('name', ''); f.set('title', title); f.set('bbox', JSON.stringify([0.2, 0.25, 0.2]));
  for (const k of ['full.glb', 'lod.glb', 'thumb.webp']) f.set(k.split('.')[0], new Blob([readFileSync(`public/samples/works/${id}/${k}`)]), k);
  const r = await api('POST', '/api/works', f);
  if (r.status !== 201) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`);
}
await t.reload(); await t.waitForSelector('#pending .work');
for (let i = 0; i < 3; i++) { await t.click('#pending .work [data-act=approve]'); await sleep(500); }
await t.waitForFunction(() => document.querySelector('#pending').hidden, null, { timeout: 20000 });
step(true, '核准三件學生作品');

// 3. 編輯:基本與教具
await t.click('[data-act=edit]');
await t.waitForSelector('#title');
await t.fill('#title', '七年三班 四連桿');
await t.click('li[data-aid=crusher] input'); await t.click('li[data-aid=bike] input');
await t.click('li[data-aid=clock] [data-up]');
await t.screenshot({ path: `${OUT}/p9-editor-basic.png` });
step((await t.textContent('#status')).includes('還沒儲存'), '修改後顯示「有修改還沒儲存」');

// 黑板:改第 1 頁標題;新增一頁(中區文字 + 右區圖片);溢出的頁擋存檔
await t.click('[data-tab=board]');
await t.waitForSelector('#lt');
await t.fill('#lt', '今天:四連桿');
await t.click('#add');
await t.waitForSelector('#lt');
await t.fill('#lt', '雨刷的尺寸');
await t.fill('[data-point="0"]', '最短 + 最長 ≤ 另外兩根');
await t.fill('[data-zone=center] [data-text]', '\\color{orange}{曲柄} 6 cm、\\color{yellow}{連桿} 19 cm\n擺動角 = 84°\nF_{in} × r_{1} = F_{out} × r_{2}');
await t.check('[data-zone=right] input[value=image]');
await t.waitForSelector('[data-zone=right] [data-file]', { state: 'attached' });
await t.setInputFiles('[data-zone=right] [data-file]', 'public/samples/boards/brd_clockface.webp');
await t.waitForSelector('[data-zone=right] img', { timeout: 30000 });
await sleep(1500);
await t.screenshot({ path: `${OUT}/p9-editor-board.png` });
step(true, '新增黑板頁:左塊主題、中區文字(含上下標與顏色)、右區上傳圖片(瀏覽器處理成 WebP)');
// 溢出:把中區塞滿分數 → 存檔被擋 → 改回來
const tooMuch = Array(8).fill('\\frac{z_{B}}{z_{A}} × \\frac{θ_{A}}{θ_{B}} = 1,所以 \\frac{z_{B}}{z_{A}} = \\frac{θ_{A}}{θ_{B}}').join('\n');
await t.fill('[data-zone=center] [data-text]', tooMuch);
await t.waitForFunction(() => /放不下/.test(document.querySelector('#pvWarn')?.textContent ?? ''), null, { timeout: 10000 });
await t.click('#save');
await t.waitForFunction(() => /放不下/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 10000 });
step(true, '中區字太多:預覽標紅,按儲存被擋下並說明是哪一頁');
await t.fill('[data-zone=center] [data-text]', '\\color{orange}{曲柄} 6 cm、\\color{yellow}{連桿} 19 cm\n擺動角 = 84°');

// 作品櫃:點選放進格子、拖曳到展示組
await t.click('[data-tab=cabinet]');
await t.waitForSelector('#lib .item');
const items = await t.$$eval('#lib .item', els => els.map(e => e.dataset.id));
await t.click(`#lib .item[data-id="${items[0]}"]`); await t.click('.slot[data-where=cab][data-i="0"]');
await t.click(`#lib .item[data-id="${items[1]}"]`); await t.click('.slot[data-where=cab][data-i="1"]');
await t.click('#addg');
await t.dragAndDrop(`#lib .item[data-id="${items[2]}"]`, '.slot[data-where=g0][data-i="0"]');
await t.dragAndDrop(`#lib .item[data-id="${items[0]}"]`, '.slot[data-where=g0][data-i="1"]');
await t.screenshot({ path: `${OUT}/p9-editor-cabinet.png` });
step((await t.$$('.slot[data-where=cab]:not(.empty)')).length === 2 && (await t.$$('.slot[data-where=g0]:not(.empty)')).length === 2, '作品櫃 2 件(點選放格子)、展示組 1 有 2 件(拖曳)');

// 測驗
await t.click('[data-tab=quiz]');
for (let i = 0; i < 2; i++) { await t.click('#addq'); }
await t.fill('[data-q="0"] [data-text]', '雨刷是哪一種四連桿?');
for (const [ci, v] of ['雙曲柄', '曲柄搖桿', '雙搖桿', '變點'].entries()) await t.fill(`[data-q="0"] [data-choice="${ci}"]`, v);
await t.check('[data-q="0"] [data-ans="1"]');
await t.fill('[data-q="1"] [data-text]', '行程是曲柄長的幾倍?');
await t.click('[data-q="1"] [data-rmc="3"]'); await t.click('[data-q="1"] [data-rmc="2"]');
await t.fill('[data-q="1"] [data-choice="0"]', '1 倍'); await t.fill('[data-q="1"] [data-choice="1"]', '2 倍');
await t.check('[data-q="1"] [data-ans="1"]');
await t.screenshot({ path: `${OUT}/p9-editor-quiz.png` });

// 名冊:貼上 Excel
await t.click('[data-tab=roster]');
await t.fill('#paste', '座號\t姓名\n1\t王小明\n2\t李小華\n3\t張雅婷\n4\t\n5\t林志豪');
await t.click('#replace');
await t.waitForSelector('tr[data-r="4"]');
await t.screenshot({ path: `${OUT}/p9-editor-roster.png` });
step((await t.$$('tr[data-r]')).length === 5, '名冊貼上 5 人(含標題列略過、空白名字)');

// 儲存
await t.click('#save');
await t.waitForFunction(() => /已儲存/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 20000 });
const tc = (await t.context().cookies()).map(c => `${c.name}=${c.value}`).join('; ');
const list = (await api('GET', '/api/classrooms', undefined, tc)).data.classrooms;
const cfg = (await api('GET', `/api/classrooms/${list[0].id}`, undefined, tc)).data.classroom.config;
step(cfg.title === '七年三班 四連桿' && cfg.aids.join() === 'wiper,engine,clock,gears,driver' && cfg.boardPages.length === 8 && cfg.boardPages[7].right?.type === 'image'
  && cfg.cabinet.length === 2 && cfg.showcase[0].length === 2 && cfg.quiz.length === 2 && cfg.quiz[1].choices.length === 2 && cfg.roster.length === 5,
  `儲存成功:教具 ${cfg.aids.join(',')}、黑板 ${cfg.boardPages.length} 頁、櫃子 ${cfg.cabinet.length}、展示組 ${cfg.showcase.map(g => g.length)}、測驗 ${cfg.quiz.length} 題、名冊 ${cfg.roster.length} 人`);

// 4. 上課:學生 2 號(李小華)進來
await t.click('#back');
await t.waitForSelector('[data-act=live]'); await t.click('[data-act=live]');
await t.waitForSelector('[data-mode=follow]');
const s = await newPage(1, 1280, 800);
await s.goto(`${BASE}/?skip=1&code=${code}&seat=2&quality=vr-baked&view=board`, { timeout: 180000 });
await s.waitForFunction(() => window.__app?.app?.current && window.__app.sync?.online && window.__app.app.cabinet.ids.length === 2, null, { timeout: 180000 });
step(await s.evaluate(() => window.__app.app.aids.join() === 'wiper,engine,clock,gears,driver'), '學生的選單是編輯後的 5 個教具(順序相同)、作品櫃 2 件');
await t.waitForFunction(() => /李小華/.test(document.body.textContent) && /還沒進來/.test(document.body.textContent), null, { timeout: 20000 });
step(true, '老師頁名冊:名冊上的 5 人都列出,2 號上線、其他「還沒進來」');
await t.click('[data-mode=follow]'); await sleep(300);
await t.click(`[data-page="${cfg.boardPages[7].id}"]`);
const img = await s.waitForFunction(() => window.__app.classroom.board.content('left')?.topic?.title === '雨刷的尺寸' && window.__app.classroom.board.metrics().right?.image, null, { timeout: 30000 }).then(() => true, () => false);
step(img, '老師翻到新的黑板頁 → 學生黑板顯示新標題與右區圖片');
await sleep(2500);
await s.screenshot({ path: `${OUT}/p9-student-board.jpg`, quality: 85, timeout: 180000 });
await t.click('[data-show="0"]');
const sc = await s.waitForFunction(n => window.__app.app.state.workIds.length === n, 2, { timeout: 60000 }).then(() => true, () => false);
step(sc, '展示組 1 → 學生中央桌 2 件作品');
await t.click(`[data-pick="${cfg.cabinet[1]}"]`); await t.click('[data-putworks]');
const pk = await s.waitForFunction(id => window.__app.app.state.workIds.join() === id, cfg.cabinet[1], { timeout: 60000 }).then(() => true, () => false);
step(pk, '從作品櫃選 1 件放上中央桌 → 學生同步');
await t.screenshot({ path: `${OUT}/p9-live.png`, fullPage: true });

// 5. 測驗 → 結果 → 匯出
await t.click('[data-quiz=start]');
await s.waitForFunction(() => window.__app.app.quizTable, null, { timeout: 60000 });
await s.evaluate(() => window.__app.app.quizTable.root.getObjectByName('quizOption:B').userData.touchable.onTouch());
await t.waitForFunction(() => /已作答 1 \/ 1/.test(document.body.textContent), null, { timeout: 20000 });
await t.click('[data-quiz=reveal]'); await sleep(500);
await t.click('[data-quiz=end]');
await t.waitForSelector('[data-quiz-results]', { timeout: 20000 });
await t.click('[data-quiz-results]');
await t.waitForSelector('a[download]');
const csv = await api('GET', await t.getAttribute('a[download]', 'href'), undefined, tc);
const lines = String(csv.data).replace(/^\uFEFF/, '').trim().split('\r\n');
step(lines.length === 6 && lines[2] === '2,李小華,B,○,,未答,1', `測驗結束 → 結果頁 → CSV(名冊 5 人):${lines[2]}`);
step(!errs.length, errs.length ? `頁面錯誤:${errs.slice(0, 3).join(' | ')}` : '沒有頁面錯誤');
await browser.close();
