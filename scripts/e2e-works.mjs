// 端對端(瀏覽器):作品全流程(規格 v3 P7 驗收)。
// 學生在 /upload 上傳(GLB、STL(公釐)、OBJ)→ 超限檔案被拒 → 老師預覽、核准 → 放進作品櫃 → 學生在 3D 教室看到作品櫃與中央桌。
// 需要 wrangler dev(含 dist):BASE=http://localhost:8790/ ADMIN_PASSWORD=… node scripts/e2e-works.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = (process.env.BASE ?? 'http://localhost:8790/').replace(/\/$/, '');
const OUT = process.env.OUT ?? 'docs/screenshots/v3';
const step = (ok, msg) => { console.log(`${ok ? 'OK ' : 'BAD'} ${msg}`); if (!ok) process.exitCode = 1; };

// ---- 測試檔案 ----
/** 二進位 STL:一個 40 × 40 × 12 mm 的齒輪狀稜柱(公釐,測單位換算)。 */
function makeStl() {
  const tris = [], N = 24, R = 20, r = 16, H = 12;
  const pt = (i, z) => { const a = (i / (N * 2)) * Math.PI * 2, rr = i % 2 ? r : R; return [Math.cos(a) * rr, Math.sin(a) * rr, z]; };
  for (let i = 0; i < N * 2; i++) {
    const a0 = pt(i, 0), a1 = pt(i + 1, 0), b0 = pt(i, H), b1 = pt(i + 1, H);
    tris.push([a0, a1, b1], [a0, b1, b0], [[0, 0, 0], a1, a0], [[0, 0, H], b0, b1]);
  }
  const buf = Buffer.alloc(84 + tris.length * 50); buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, k) => { let o = 84 + k * 50 + 12; for (const v of t) for (const c of v) { buf.writeFloatLE(c, o); o += 4; } });
  return buf;
}
/** OBJ:一個方塊 + 一個金字塔,兩個材質群組(沒有 .mtl,套預設顏色)。 */
function makeObj() {
  return Buffer.from(`o cube\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nusemtl wood\nf 1 2 3 4\nf 5 8 7 6\nf 1 5 6 2\nf 2 6 7 3\nf 3 7 8 4\nf 5 1 4 8\n` +
    `o roof\nv 0 1 0\nv 1 1 0\nv 1 1 1\nv 0 1 1\nv 0.5 1.6 0.5\nusemtl red\nf 9 10 13\nf 10 11 13\nf 11 12 13\nf 12 9 13\n`.replace(/\n/g, '\n'));
}
/** 假 GLB:accessor 說有 60,000 面(超過上限)。 */
function makeBigGlb() {
  const json = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 180000, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 12 }], buffers: [{ byteLength: 12 }] });
  const j = Buffer.from(json + ' '.repeat((4 - (json.length % 4)) % 4)), bin = Buffer.alloc(12);
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, jh, j, bh, bin]);
}

// ---- 準備:管理員 → 老師 → 教室 ----
function jar() {
  const c = new Map();
  return async (method, path, body) => {
    const res = await fetch(BASE + path, { method, headers: { Origin: BASE, 'Content-Type': 'application/json', Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    return { status: res.status, data: await res.json() };
  };
}
const admin = jar(), teacher = jar(), username = `w_${Date.now().toString(36)}`;
await admin('POST', '/api/admin/login', { password: process.env.ADMIN_PASSWORD ?? 'e2e-admin-pw' });
const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
await teacher('POST', '/api/teachers/register', { invite, username, displayName: '黃老師', password: 'password123' });
const room = (await teacher('POST', '/api/classrooms', {})).data.classroom;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const page = async (dpr = 2, w = 1000, h = 900) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept(p.answer ?? '')); return p; };

// 1. 學生上傳
const s = await page();
s.answer = '林小美';
await s.goto(`${BASE}/upload?code=${room.code}`);
await s.click('button.primary');
await s.waitForSelector('[data-seat="9"]');
await s.click('[data-seat="9"]');
await s.waitForSelector('#f input[name=title]');
async function tryUpload(title, file, { expectError } = {}) {
  await s.fill('#f input[name=title]', title);
  await s.setInputFiles('#f input[name=file]', file);
  await s.click('#go');
  if (expectError) {
    await s.waitForFunction(() => document.querySelector('#err')?.textContent, null, { timeout: 60000 });
    return s.textContent('#err');
  }
  await s.waitForFunction(() => document.querySelector('#info li'), null, { timeout: 180000 });
  const info = await s.textContent('#info');
  return info;
}
const big = Buffer.alloc(5 * 1024 * 1024 + 10);
step(/太大/.test(await tryUpload('太大', { name: 'big.glb', mimeType: 'model/gltf-binary', buffer: big }, { expectError: true })), '超過 5 MB 的檔案被拒');
step(/三角面太多/.test(await tryUpload('面太多', { name: 'many.glb', mimeType: 'model/gltf-binary', buffer: makeBigGlb() }, { expectError: true })), '超過 50,000 面的 GLB 被拒');
step(/單一的 \.glb/.test(await tryUpload('gltf', { name: 'scene.gltf', mimeType: 'model/gltf+json', buffer: Buffer.from('{}') }, { expectError: true })), '.gltf(外部檔案)被拒並提示改用 GLB');

const files = [
  ['齒輪塔', { name: 'gear-tower.glb', mimeType: 'model/gltf-binary', buffer: readFileSync('public/samples/works/wrk_s06/full.glb') }],
  ['齒輪(公釐)', { name: 'gear-mm.stl', mimeType: 'model/stl', buffer: makeStl() }],
  ['小屋', { name: 'house.obj', mimeType: 'text/plain', buffer: makeObj() }],
];
for (const [title, f] of files) {
  const info = await tryUpload(title, f);
  if (title === '齒輪(公釐)') step(/公釐/.test(info) && /4\.0 × 1\.2 × 4\.0/.test(info.replace(/\s/g, ' ')), `STL(公釐、Z 朝上)換算成公尺並轉成 Y 朝上:${info.replace(/\s+/g, ' ').slice(0, 120)}`);
  else step(/三角面/.test(info), `${title}:${info.replace(/\s+/g, ' ').slice(0, 110)}`);
  if (title === '齒輪塔') await s.screenshot({ path: `${OUT}/p7-upload-preview.jpg`, quality: 85, timeout: 120000 });
  await s.click('#send');
  await s.waitForFunction(t => [...document.querySelectorAll('.work b')].some(b => b.textContent === t), title, { timeout: 60000 });
}
step((await s.$$('.chip.pending')).length === 3, '三件作品都在「等待老師核准」');
step(/最多 3 件/.test(await s.textContent('#form')), '已達 3 件:上傳表單關閉並說明');
await s.screenshot({ path: `${OUT}/p7-upload-mine.png` });

// 2. 老師:預覽、核准、放進作品櫃
const t = await page();
await t.goto(`${BASE}/teacher`);
await t.fill('input[name=username]', username); await t.fill('input[name=password]', 'password123');
await t.click('button.primary');
await t.waitForSelector('#pending .work');
step((await t.$$('#pending .work')).length === 3, '老師頁「待核准作品」有 3 件');
await t.screenshot({ path: `${OUT}/p7-teacher-pending.png` });
await t.click('#pending .work img');
await t.waitForFunction(() => /面/.test(document.querySelector('.modal #st')?.textContent ?? ''), null, { timeout: 120000 });
await t.screenshot({ path: `${OUT}/p7-teacher-preview.png`, timeout: 120000 });
await t.click('.modal #x');
for (let i = 0; i < 3; i++) { await t.click('#pending .work [data-act=approve]'); await t.waitForTimeout(600); }
await t.waitForFunction(() => document.querySelector('#pending').hidden, null, { timeout: 20000 });
step(true, '三件都核准了');
await t.click('[data-act=cabinet]');
await t.waitForSelector('#lib .item');
const ids = await t.$$eval('#lib .item', els => els.map(e => e.dataset.id));
for (const [i, wid] of ids.entries()) { await t.click(`#lib .item[data-id="${wid}"]`); await t.click(`.slot[data-where=cab][data-i="${i}"]`); }
await t.click('#save');
await t.waitForFunction(() => /已儲存/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 20000 });
step(true, '老師把三件放進作品櫃並儲存');
await t.screenshot({ path: `${OUT}/p7-teacher-cabinet.png` });

// 3. 學生 3D:作品櫃(簡化版)與中央桌(精細版)
const v = await page(1, 1280, 800);
await v.goto(`${BASE}/?skip=1&code=${room.code}&seat=9&quality=vr-baked&view=gallery`, { timeout: 180000 });
await v.waitForFunction(() => window.__app?.app?.cabinet?.ids?.length === 3, null, { timeout: 180000 });
step(true, '學生的作品櫃顯示 3 件(簡化版,從 /files 下載)');
await v.waitForTimeout(4000);
await v.screenshot({ path: `${OUT}/p7-student-cabinet.jpg`, quality: 85, timeout: 180000 });
const shown = await v.evaluate(async () => { const a = window.__app.app; const ids = await a.showWorks(a.cabinet.ids); window.__app.classroom.views.goTo('seat'); return ids.length; });
step(shown === 3, '三件作品放上中央桌(精細版)');
await v.waitForTimeout(5000);
await v.screenshot({ path: `${OUT}/p7-student-table.jpg`, quality: 85, timeout: 180000 });
step(!errs.length, errs.length ? `頁面錯誤:${errs.slice(0, 3).join(' | ')}` : '沒有頁面錯誤');
await browser.close();
