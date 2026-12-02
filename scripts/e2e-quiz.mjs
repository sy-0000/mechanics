// 端對端(瀏覽器):測驗(規格 v3 P8)。老師開始測驗 → 學生在 3D 教室點選項牌作答(另外 19 位用 WebSocket 模擬)
// → 老師看到人數 → 公布答案(學生的牌子打勾)→ 結束 → 測驗結果與 CSV。需要 wrangler dev(含 dist)。
// 用法:BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-quiz.mjs
import { createRequire } from 'node:module';
import WebSocket from 'ws';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function jar() {
  const c = new Map();
  const f = async (method, path, body) => {
    const res = await fetch(BASE + path, { method, headers: { Origin: BASE, 'Content-Type': 'application/json', Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
  f.cookie = () => [...c].map(([k, v]) => `${k}=${v}`).join('; ');
  return f;
}
const QUIZ = [
  { id: 'q1', q: '雨刷是哪一種四連桿?', choices: ['雙曲柄', '曲柄搖桿', '雙搖桿', '變點機構'], answer: 1 },
  { id: 'q2', q: '曲柄滑塊的行程是曲柄長的幾倍?', choices: ['1 倍', '2 倍', '3 倍'], answer: 1 },
];
const admin = jar(), teacher = jar(), username = `q_${Date.now().toString(36)}`;
await admin('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
await teacher('POST', '/api/teachers/register', { invite, username, displayName: '吳老師', password: 'password123' });
const room = (await teacher('POST', '/api/classrooms', {})).data.classroom;
await teacher('PUT', `/api/classrooms/${room.id}`, { config: { ...room.config, title: '八年一班 機構', quiz: QUIZ } });

// 19 位模擬學生(座號 4–22)
const enc = (t, p = {}) => JSON.stringify({ t, v: 2, ...p });
const bots = await Promise.all(Array.from({ length: 19 }, (_, i) => new Promise((res, rej) => {
  const seat = i + 4, ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws?code=${room.code}&role=student`, { headers: { Origin: BASE } });
  ws.on('open', () => { ws.send(enc('hello', { clientId: `bot-${seat}`, seat, name: `同學${seat}` })); res({ ws, seat }); });
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'state' && m.quiz?.open && m.quiz.questionId) ws.send(enc('answer', { questionId: m.quiz.questionId, choice: seat % m.quiz.question.choices.length })); });
  ws.on('error', rej);
})));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const page = async (dpr, w, h) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); return p; };

// 學生(3 號)進教室
const s = await page(1, 1280, 800);
await s.goto(`${BASE}/?skip=1&code=${room.code}&seat=3&quality=vr-baked`, { timeout: 180000 });
await s.waitForFunction(() => window.__app?.app?.current && window.__app.sync?.online, null, { timeout: 180000 });

// 老師開始測驗
const t = await page(2, 1100, 1000);
await t.goto(`${BASE}/teacher`);
await t.fill('input[name=username]', username); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('[data-act=live]'); await t.click('[data-act=live]');
await t.waitForSelector('[data-quiz=start]');
await t.click('[data-quiz=start]');
const entered = await s.waitForFunction(() => window.__app.app.quizTable && !window.__app.app.state.currentId, null, { timeout: 60000 }).then(() => true, () => false);
step(entered, '老師按「開始測驗」→ 學生的中央桌換成題目牌 + 選項牌(教具卸載)');

// 學生用滑鼠點 B(和 VR 射線同一套判定)
await s.waitForTimeout(1500);
const xy = await s.evaluate(() => { const { app, camera, scene, THREE } = window.__app; scene.updateMatrixWorld(true); const b = app.quizTable.root.getObjectByName('quizOption:B'); const v = new THREE.Box3().setFromObject(b).getCenter(new THREE.Vector3()).project(camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight }; });
await s.mouse.click(xy.x, xy.y);
const marked = await s.waitForFunction(() => window.__app.app.quizTable?.mine === 1, null, { timeout: 20000 }).then(() => true, () => false);
step(marked, '學生點選項牌 B:牌子壓下變色,伺服器確認答案');
await t.waitForFunction(() => /已作答 20 \/ 20/.test(document.body.textContent), null, { timeout: 30000 });
step(true, '老師頁即時顯示「已作答 20 / 20」與各選項人數');
await t.screenshot({ path: `${OUT}/p8-teacher-quiz.png`, fullPage: true });
await s.waitForTimeout(2500);
await s.screenshot({ path: `${OUT}/p8-student-quiz.jpg`, quality: 85, timeout: 180000 });
await s.evaluate(() => window.__app.classroom.views.goTo('board'));
await s.waitForTimeout(4000);
await s.screenshot({ path: `${OUT}/p8-student-board.jpg`, quality: 85, timeout: 180000 });
const right = await s.evaluate(() => window.__app.classroom.board.content('right')?.lines?.map(l => l.text).join(' '));
step(/已作答 20 \/ 20/.test(right ?? ''), `黑板右區:「${right}」`);

// 公布答案
await t.click('[data-quiz=reveal]');
const revealed = await s.waitForFunction(() => window.__app.app.state.quiz?.reveal && /答案:B/.test(window.__app.classroom.board.content('right')?.lines?.map(l => l.text).join(' ') ?? ''), null, { timeout: 30000 }).then(() => true, () => false);
step(revealed, '公布答案:黑板顯示「答案:B」,正確的牌子亮起,學生的牌子打勾');
await s.evaluate(() => window.__app.classroom.views.goTo('seat'));
await s.waitForTimeout(4000);
await s.screenshot({ path: `${OUT}/p8-student-reveal.jpg`, quality: 85, timeout: 180000 });

// 下一題 → 結束
await t.click('[data-quiz=next]');
await s.waitForFunction(() => window.__app.app.state.quiz?.questionId === 'q2', null, { timeout: 30000 });
step(await s.evaluate(() => window.__app.app.quizTable.mine === null), '下一題:選項牌重建、自己的答案清空');
await sleep(1500);
await t.click('[data-quiz=end]');
const ended = await s.waitForFunction(() => !window.__app.app.quizTable && window.__app.app.state.pageId, null, { timeout: 30000 }).then(() => true, () => false);
step(ended, '結束測驗:中央桌清空,黑板回到原本的頁');

// 測驗結果 + CSV
await t.waitForSelector('[data-quiz-results]', { timeout: 20000 });
await t.click('[data-quiz-results]');
await t.waitForSelector('a[download]');
await t.screenshot({ path: `${OUT}/p8-teacher-results.png`, fullPage: true });
const href = await t.getAttribute('a[download]', 'href');
const csv = await teacher('GET', href);
const lines = String(csv.data).replace(/^﻿/, '').trim().split('\r\n');
step(lines[0] === '座號,名字,第1題,第1題對錯,第2題,第2題對錯,總分(滿分 2)' && lines.length === 21, `CSV:${lines.length - 1} 位學生;${lines[0]}`);
step(lines.find(l => l.startsWith('3,'))?.startsWith('3,dev,B,○') ?? false, `3 號(3D 學生)那一列:${lines.find(l => l.startsWith('3,'))}`);
step(!errs.length, errs.length ? `頁面錯誤:${errs.slice(0, 3).join(' | ')}` : '沒有頁面錯誤');
for (const b of bots) b.ws.close();
await browser.close();
