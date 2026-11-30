// 管理頁 API(規格 v3 第 8.6、12 節,P10):學期審查、保留一年、刪除(R2 + 教室設定)、預設作品、用量統計、清理。
// 需要 wrangler dev:`npm run test:integration`(ASSET_GRACE_MS = 3000)。
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { serverUp, newTeacher, client, API, ADMIN_PASSWORD } from './helpers/server.js';
import { termOf } from '../src/admin/terms.js';

const sample = (id, f) => readFileSync(new URL(`../public/samples/works/${id}/${f}`, import.meta.url));
function form(extra = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ seat: '1', name: '小明', title: '作品', bbox: '[0.22,0.12,0.13]', ...extra })) f.set(k, v);
  f.set('full', new Blob([sample('wrk_s01', 'full.glb')]), 'full.glb'); f.set('lod', new Blob([sample('wrk_s01', 'lod.glb')]), 'lod.glb'); f.set('thumb', new Blob([sample('wrk_s01', 'thumb.webp')]), 'thumb.webp');
  return f;
}
const file = (path, headers = {}) => fetch(API + path, { headers });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = 86_400_000;

describe.skipIf(!serverUp)('管理頁:學期審查與用量', () => {
  let admin, A, B, a1, a2, b1, stu, w1, w2, w3;
  const cfgOf = async (T, room) => (await T.get(`/api/classrooms/${room.id}`)).data.classroom;
  const upload = async (code, seat, title) => (await stu.post('/api/works', form({ code, seat: String(seat), title }), { raw: true })).data.work.id;

  beforeAll(async () => {
    admin = client(); expect((await admin.post('/api/admin/login', { password: ADMIN_PASSWORD })).status).toBe(200);
    A = await newTeacher(); B = await newTeacher(); stu = client();
    a1 = (await A.post('/api/classrooms', {})).data.classroom;
    a2 = (await A.post('/api/classrooms', {})).data.classroom;
    b1 = (await B.post('/api/classrooms', {})).data.classroom;
    w1 = await upload(a1.code, 3, '風車'); w2 = await upload(a1.code, 4, '吊橋'); w3 = await upload(a1.code, 5, '水車');
    for (const id of [w1, w2]) expect((await A.post(`/api/works/${id}/approve`)).status).toBe(200);
    const c1 = await cfgOf(A, a1), c2 = await cfgOf(A, a2);
    expect((await A.put(`/api/classrooms/${a1.id}`, { config: { ...c1.config, cabinet: [w1, w2] } })).status).toBe(200);
    expect((await A.put(`/api/classrooms/${a2.id}`, { config: { ...c2.config, showcase: [[w1], [w2]] } })).status).toBe(200);
  });

  it('沒有管理員 session 一律 401', async () => {
    const t = client();
    for (const [m, p] of [['get', '/api/admin/works'], ['get', '/api/admin/usage'], ['post', '/api/admin/works/review'], ['post', `/api/admin/works/${w1}/default`], ['post', '/api/admin/cleanup']])
      expect((await t[m](p, m === 'post' ? {} : undefined)).status).toBe(401);
    expect((await A.get('/api/admin/works')).status).toBe(401);             // 老師也不行
  });

  it('清單:依學期、老師、教室、狀態篩選;顯示老師 / 教室 / 到期狀態', async () => {
    const term = termOf(Date.now()).id;
    const byA = (await admin.get(`/api/admin/works?classroom=${a1.id}`)).data;
    expect(byA.works.map(w => w.id).sort()).toEqual([w1, w2, w3].sort());
    const one = byA.works.find(w => w.id === w1);
    expect(one).toMatchObject({ title: '風車', seat: 3, authorName: '小明', classroomId: a1.id, teacherUsername: A.username, status: 'approved', term, expiry: 'ok', keepUntil: null });
    expect(one.effectiveExpiry - one.createdAt).toBe(365 * DAY);
    const tid = one.teacherId;
    expect((await admin.get(`/api/admin/works?teacher=${tid}`)).data.works.every(w => w.teacherId === tid)).toBe(true);
    expect((await admin.get(`/api/admin/works?classroom=${a1.id}&status=pending`)).data.works.map(w => w.id)).toEqual([w3]);
    expect((await admin.get(`/api/admin/works?classroom=${a1.id}&term=${term}`)).data.works).toHaveLength(3);
    expect((await admin.get(`/api/admin/works?classroom=${a1.id}&term=100-1`)).data.works).toHaveLength(0);
    expect((await admin.get(`/api/admin/works?classroom=${a1.id}&expiry=soon`)).data.works).toHaveLength(0);
    expect((await admin.get('/api/admin/works?term=abc')).status).toBe(400);
    expect(byA.filters.terms[0].id).toBe(term);
    expect(byA.filters.classrooms.map(c => c.id)).toEqual(expect.arrayContaining([a1.id, a2.id, b1.id]));
    expect(byA.reminder).toMatchObject({ soon: expect.any(Number), expired: expect.any(Number) });
  });

  it('管理員看得到還沒核准的作品檔案(審查時預覽)', async () => {
    expect((await file(`/files/works/${w3}/thumb.webp`)).status).toBe(404);
    expect((await file(`/files/works/${w3}/thumb.webp`, { Cookie: admin.cookieHeader() })).status).toBe(200);
  });

  it('保留一年:keep_until = 今天 + 365 天,不會縮短', async () => {
    const r = await admin.post('/api/admin/works/review', { keep: [w2] });
    expect(r.data).toMatchObject({ ok: true, kept: 1, deleted: 0 });
    const w = (await admin.get(`/api/admin/works?classroom=${a1.id}`)).data.works.find(x => x.id === w2);
    expect(Math.abs(w.keepUntil - (Date.now() + 365 * DAY))).toBeLessThan(60_000);
    expect((await admin.post('/api/admin/works/review', { keep: [w2], delete: [w2] })).status).toBe(400);
    expect((await admin.post('/api/admin/works/review', { delete: ['nope'] })).status).toBe(400);
    expect((await admin.post('/api/admin/works/review', {})).status).toBe(400);
  });

  it('刪除:檔案、資料列都刪掉,同一位老師兩間教室的櫃子 / 展示組都拿掉,版本 + 1', async () => {
    const [v1, v2] = [(await cfgOf(A, a1)).configVersion, (await cfgOf(A, a2)).configVersion];
    const r = await admin.post('/api/admin/works/review', { delete: [w1, w3] });
    expect(r.data).toMatchObject({ ok: true, deleted: 2, configsUpdated: 2 });
    const c1 = await cfgOf(A, a1), c2 = await cfgOf(A, a2);
    expect(c1.config.cabinet).toEqual([w2]); expect(c2.config.showcase).toEqual([[w2]]);
    expect(c1.configVersion).toBe(v1 + 1); expect(c2.configVersion).toBe(v2 + 1);
    for (const id of [w1, w3]) for (const f of ['full.glb', 'lod.glb', 'thumb.webp']) expect((await file(`/files/works/${id}/${f}`, { Cookie: admin.cookieHeader() })).status).toBe(404);
    expect((await admin.get(`/api/admin/works?classroom=${a1.id}`)).data.works.map(w => w.id)).toEqual([w2]);
  });

  it('預設作品:設為預設 → 別的老師能用、不顯示作者;取消 → 從別的老師的教室拿掉,原老師保留', async () => {
    expect((await admin.post(`/api/admin/works/${w2}/default`, { isDefault: true })).data).toMatchObject({ ok: true, isDefault: true });
    const cb = await cfgOf(B, b1);
    expect((await B.put(`/api/classrooms/${b1.id}`, { config: { ...cb.config, cabinet: [w2] } })).status).toBe(200);
    const jw = (await client().get(`/api/join/${b1.code}`)).data.works.find(w => w.id === w2);
    expect(jw).toMatchObject({ isDefault: true }); expect(jw.author_name).toBeUndefined();
    const r = await admin.post(`/api/admin/works/${w2}/default`, { isDefault: false });
    expect(r.data).toMatchObject({ ok: true, isDefault: false, configsUpdated: 1 });
    expect((await cfgOf(B, b1)).config.cabinet).toEqual([]);
    expect((await cfgOf(A, a1)).config.cabinet).toEqual([w2]);
    const pend = await upload(a1.code, 6, '未核准');
    expect((await admin.post(`/api/admin/works/${pend}/default`, { isDefault: true })).data.error).toBe('not_approved');
  });

  it('管理員上傳預設作品:直接核准、所有教室能用;不能取消預設,刪除時從所有教室拿掉', async () => {
    const r = await admin.post('/api/admin/works', form({ title: '示範齒輪' }), { raw: true });
    expect(r.status).toBe(201);
    const id = r.data.work.id;
    expect((await file(`/files/works/${id}/lod.glb`)).status).toBe(200);
    for (const [T, room] of [[A, a2], [B, b1]]) {
      const c = await cfgOf(T, room);
      expect((await T.put(`/api/classrooms/${room.id}`, { config: { ...c.config, cabinet: [id] } })).status).toBe(200);
    }
    expect((await admin.post(`/api/admin/works/${id}/default`, { isDefault: false })).data.error).toBe('no_owner');
    const listed = (await admin.get('/api/admin/works?kind=default')).data.works.find(w => w.id === id);
    expect(listed).toMatchObject({ isDefault: true, classroomId: null, status: 'approved' });
    expect((await admin.post('/api/admin/works/review', { delete: [id] })).data).toMatchObject({ deleted: 1, configsUpdated: 2 });
    expect((await cfgOf(A, a2)).config.cabinet).toEqual([]); expect((await cfgOf(B, b1)).config.cabinet).toEqual([]);
    expect((await file(`/files/works/${id}/lod.glb`)).status).toBe(404);
  });

  it('用量統計 + 清理沒用到的黑板圖片;刪除後 R2 沒有殘留檔案', async () => {
    const webp = sample('wrk_s01', 'thumb.webp');
    const put = async () => { const f = new FormData(); f.set('file', new Blob([webp]), 'a.webp'); return (await A.post(`/api/classrooms/${a1.id}/board-assets`, f, { raw: true })).data; };
    const used = await put(), unused = await put();
    const c = await cfgOf(A, a1);
    const cfg = { ...c.config, boardPages: [{ ...c.config.boardPages[0], right: { type: 'image', asset: used.asset } }, ...c.config.boardPages.slice(1)] };
    expect((await A.put(`/api/classrooms/${a1.id}`, { config: cfg })).status).toBe(200);
    await sleep(3300);                                                          // 寬限時間(ASSET_GRACE_MS)

    const u = (await admin.get('/api/admin/usage')).data;
    expect(u.teachers.total).toBeGreaterThanOrEqual(2);
    expect(u.classrooms).toBeGreaterThanOrEqual(3);
    expect(u.works.approved).toBeGreaterThanOrEqual(1);
    expect(u.r2.total).toBeGreaterThan(0); expect(u.r2.freeBytes).toBe(10 * 1024 ** 3);
    expect(u.unused.boardAssets).toBeGreaterThanOrEqual(1);
    expect(u.unused.orphanObjects).toBe(0);                                     // 刪掉的作品沒有留下 R2 檔案
    const mine = u.perTeacher.find(t => t.username === A.username);
    expect(mine).toMatchObject({ classrooms: 2, works: 2 });                    // w2 + 未核准的那件

    const cl = await admin.post('/api/admin/cleanup');
    expect(cl.data.boardAssets).toBeGreaterThanOrEqual(1);
    expect((await file(unused.url)).status).toBe(404);
    expect((await file(used.url)).status).toBe(200);
    const after = (await admin.get('/api/admin/usage')).data;
    expect(after.unused).toMatchObject({ boardAssets: 0, orphanObjects: 0 });
  });
});
