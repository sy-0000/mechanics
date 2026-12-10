// 作品上傳、核准、展示、檔案權限(規格 v3 第 8、12、16 節)。需要 wrangler dev:`npm run test:integration`。
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { serverUp, newTeacher, client, API } from './helpers/server.js';
import { makeGlb } from './helpers/glb.js';

const sample = (id, f) => readFileSync(new URL(`../public/samples/works/${id}/${f}`, import.meta.url));
const tri = (count = 3) => makeGlb({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }] }, new Uint8Array(36));

/** 組上傳表單(預設用範例作品 wrk_s01 的三個檔案)。 */
function form({ code, seat = 1, name = '小明', title = '橡皮筋車', bbox = [0.22, 0.12, 0.13], full = sample('wrk_s01', 'full.glb'), lod = sample('wrk_s01', 'lod.glb'), thumb = sample('wrk_s01', 'thumb.webp') }) {
  const f = new FormData();
  f.set('code', code); f.set('seat', String(seat)); f.set('name', name); f.set('title', title); f.set('bbox', JSON.stringify(bbox));
  f.set('full', new Blob([full]), 'full.glb'); f.set('lod', new Blob([lod]), 'lod.glb'); f.set('thumb', new Blob([thumb]), 'thumb.webp');
  return f;
}
const up = (c, opts) => c.post('/api/works', form(opts), { raw: true });
const file = (path, headers = {}) => fetch(API + path, { headers });

describe.skipIf(!serverUp)('作品上傳與核准', () => {
  let A, B, a1, a2, b1, stu;
  beforeAll(async () => {
    A = await newTeacher(); B = await newTeacher(); stu = client();
    a1 = (await A.post('/api/classrooms', {})).data.classroom;
    a2 = (await A.post('/api/classrooms', {})).data.classroom;
    b1 = (await B.post('/api/classrooms', {})).data.classroom;
  });

  it('學生上傳 → 等待核准;自己看得到狀態;檔案只有上傳者與老師拿得到', async () => {
    const r = await up(stu, { code: a1.code, seat: 5, title: '<b>橡皮筋動力車</b>' });
    expect(r.status).toBe(201);
    expect(r.data.work).toMatchObject({ title: '橡皮筋動力車', seat: 5, status: 'pending', tris: 2108 });
    const id = r.data.work.id;
    const mine = await stu.get(`/api/works/mine?code=${a1.code}&seat=5`);
    expect(mine.data.works.map(w => [w.id, w.status])).toEqual([[id, 'pending']]);
    expect((await file(`/files/works/${id}/thumb.webp`)).status).toBe(404);
    const own = await file(`/files/works/${id}/thumb.webp?code=${a1.code}&seat=5`);
    expect(own.status).toBe(200); expect(own.headers.get('cache-control')).toMatch(/no-store/);
    expect((await file(`/files/works/${id}/thumb.webp?code=${a1.code}&seat=6`)).status).toBe(404);
    expect((await file(`/files/works/${id}/full.glb`, { Cookie: A.cookieHeader() })).status).toBe(200);
    expect((await file(`/files/works/${id}/full.glb`, { Cookie: B.cookieHeader() })).status).toBe(404);
    expect((await A.get('/api/works?status=pending')).data.works.map(w => w.id)).toContain(id);
    expect((await B.get('/api/works?status=pending')).data.works.map(w => w.id)).not.toContain(id);
  });

  it('核准後公開(長快取);同一位老師的兩間教室都能放進櫃子;別的老師不能', async () => {
    const id = (await up(stu, { code: a1.code, seat: 6, name: '小華', title: '小車' })).data.work.id;
    expect((await B.post(`/api/works/${id}/approve`)).status).toBe(404);          // 別班老師不能核准
    expect((await A.post(`/api/works/${id}/approve`)).status).toBe(200);
    const pub = await file(`/files/works/${id}/lod.glb`);
    expect(pub.status).toBe(200); expect(pub.headers.get('content-type')).toBe('model/gltf-binary'); expect(pub.headers.get('cache-control')).toMatch(/immutable/);
    for (const room of [a1, a2]) {
      const cfg = (await A.get(`/api/classrooms/${room.id}`)).data.classroom.config;
      expect((await A.put(`/api/classrooms/${room.id}`, { config: { ...cfg, cabinet: [id], showcase: [[id]] } })).status).toBe(200);
    }
    const cfgB = (await B.get(`/api/classrooms/${b1.id}`)).data.classroom.config;
    expect((await B.put(`/api/classrooms/${b1.id}`, { config: { ...cfgB, cabinet: [id] } })).data.error).toBe('works_not_approved');
    // join:本班作品給座號名字;別班(同一位老師)作品加班級名稱
    const j1 = (await client().get(`/api/join/${a1.code}`)).data.works.find(w => w.id === id);
    expect(j1).toMatchObject({ title: '小車', seat: 6, author_name: '小華' }); expect(j1).not.toHaveProperty('class_title');
    const j2 = (await client().get(`/api/join/${a2.code}`)).data.works.find(w => w.id === id);
    expect(j2.class_title).toBe(a1.title);
    expect((await A.get('/api/works?status=approved')).data.works.map(w => w.id)).toContain(id);
  });

  it('上課時直接放上桌(不在櫃子):/api/join/:code/works 只回這位老師已核准的作品', async () => {
    const ok = (await up(stu, { code: a1.code, seat: 9, name: '小安', title: '陀螺' })).data.work.id;
    const wait = (await up(stu, { code: a1.code, seat: 10, title: '還沒核准' })).data.work.id;
    await A.post(`/api/works/${ok}/approve`);
    const r = await client().get(`/api/join/${a2.code}/works?ids=${ok},${wait},wrk_nope`);
    expect(r.status).toBe(200);
    expect(r.data.works.map(w => w.id)).toEqual([ok]);
    expect(r.data.works[0]).toMatchObject({ title: '陀螺', seat: 9, author_name: '小安', class_title: a1.title });
    expect((await client().get(`/api/join/${b1.code}/works?ids=${ok}`)).data.works).toEqual([]);   // 別的老師的教室拿不到
  });

  it('下架 / 退回:自動從這位老師所有教室的櫃子拿掉(版本 + 1),檔案不再公開;退回附原因', async () => {
    const id = (await up(stu, { code: a1.code, seat: 7, title: '風車' })).data.work.id;
    await A.post(`/api/works/${id}/approve`);
    const cfg = (await A.get(`/api/classrooms/${a2.id}`)).data.classroom;
    await A.put(`/api/classrooms/${a2.id}`, { config: { ...cfg.config, cabinet: [...cfg.config.cabinet, id] } });
    const v = (await A.get(`/api/classrooms/${a2.id}`)).data.classroom.configVersion;
    expect((await A.post(`/api/works/${id}/hide`)).status).toBe(200);
    const after = (await A.get(`/api/classrooms/${a2.id}`)).data.classroom;
    expect(after.config.cabinet).not.toContain(id); expect(after.configVersion).toBe(v + 1);
    expect((await file(`/files/works/${id}/full.glb`)).status).toBe(404);
    const id2 = (await up(stu, { code: a1.code, seat: 8, title: '帆船' })).data.work.id;
    expect((await A.post(`/api/works/${id2}/reject`, { reason: '模型破洞,請修好再傳' })).status).toBe(200);
    expect((await stu.get(`/api/works/mine?code=${a1.code}&seat=8`)).data.works[0]).toMatchObject({ status: 'rejected', rejectReason: '模型破洞,請修好再傳' });
  });

  it('每人最多 3 件(等待中 + 已核准);退回的不算', async () => {
    const T = await newTeacher(); const r = (await T.post('/api/classrooms', {})).data.classroom;
    const ids = [];
    for (let i = 0; i < 3; i++) { const x = await up(client(), { code: r.code, seat: 9, title: `作品${i}` }); expect(x.status).toBe(201); ids.push(x.data.work.id); }
    expect((await up(client(), { code: r.code, seat: 9, title: '第四件' })).data.error).toBe('too_many_works');
    await T.post(`/api/works/${ids[0]}/reject`, { reason: '' });
    expect((await up(client(), { code: r.code, seat: 9, title: '第四件' })).status).toBe(201);
  });

  it('伺服器端檢查:不是 GLB、外部 URI、三角面太多、簡化版超過、縮圖不是 WebP、名冊外座號、名稱空白', async () => {
    const T = await newTeacher(); const r = (await T.post('/api/classrooms', {})).data.classroom;
    const c = client(), code = r.code;
    expect((await up(c, { code, full: new TextEncoder().encode('solid x\nendsolid x') })).data.error).toBe('bad_model');
    const ext = makeGlb({ asset: { version: '2.0' }, buffers: [{ byteLength: 4, uri: 'https://evil.example/a.bin' }] });
    const e = await up(c, { code, full: ext }); expect(e.data.error).toBe('bad_model'); expect(e.data.message).toMatch(/外部/);
    expect((await up(c, { code, full: tri(300000) })).data.error).toBe('too_many_tris');
    expect((await up(c, { code, lod: tri(30000) })).data.error).toBe('bad_lod');
    expect((await up(c, { code, thumb: new TextEncoder().encode('\x89PNG....') })).data.error).toBe('bad_thumb');
    expect((await up(c, { code, title: '   ' })).data.error).toBe('bad_title');
    expect((await up(c, { code, bbox: [0, 1, 1] })).data.error).toBe('bad_bbox');
    const cfg = (await T.get(`/api/classrooms/${r.id}`)).data.classroom.config;
    await T.put(`/api/classrooms/${r.id}`, { config: { ...cfg, roster: [{ seat: 1, name: '王小明' }] } });
    expect((await up(c, { code, seat: 2 })).data.error).toBe('bad_seat');
    const ok = await up(c, { code, seat: 1, name: '亂填的名字' });
    expect(ok.status).toBe(201);
    expect((await T.get('/api/works?status=pending')).data.works.find(w => w.id === ok.data.work.id).authorName).toBe('王小明');  // 名字以名冊為準
  });

  it('限流:同一個教室代碼每分鐘最多上傳 10 次', async () => {
    const T = await newTeacher(); const r = (await T.post('/api/classrooms', {})).data.classroom;
    for (let i = 0; i < 10; i++) await up(client(), { code: r.code, seat: 20 + i, title: `x${i}` });
    expect((await up(client(), { code: r.code, seat: 40 })).status).toBe(429);
  });

  it('限流:同一個 IP 跨教室每分鐘最多上傳 20 次;不存在的代碼不計入教室限流', async () => {
    const T = await newTeacher();
    const r1 = (await T.post('/api/classrooms', {})).data.classroom, r2 = (await T.post('/api/classrooms', {})).data.classroom;
    const c = client();
    expect((await up(c, { code: 'ZZZZZZ' })).status).toBe(404);
    for (let i = 0; i < 9; i++) await up(c, { code: r1.code, title: '   ' });
    for (let i = 0; i < 10; i++) await up(c, { code: r2.code, title: '   ' });
    expect((await up(c, { code: r1.code })).status).toBe(429);                 // 第 21 次:IP 超量
    expect((await up(client(), { code: r1.code, seat: 50 })).status).toBe(201); // 別的 IP、教室還沒滿 10 次
  });

  it('刪除教室:作品與檔案一起刪,並從同一位老師其他教室的櫃子拿掉', async () => {
    const T = await newTeacher();
    const r1 = (await T.post('/api/classrooms', {})).data.classroom, r2 = (await T.post('/api/classrooms', {})).data.classroom;
    const id = (await up(client(), { code: r1.code, seat: 3 })).data.work.id;
    await T.post(`/api/works/${id}/approve`);
    const cfg = (await T.get(`/api/classrooms/${r2.id}`)).data.classroom.config;
    await T.put(`/api/classrooms/${r2.id}`, { config: { ...cfg, cabinet: [id] } });
    const d = await T.del(`/api/classrooms/${r1.id}`);
    expect(d.data.deletedWorks).toBe(1);
    expect((await file(`/files/works/${id}/thumb.webp`)).status).toBe(404);
    expect((await T.get(`/api/classrooms/${r2.id}`)).data.classroom.config.cabinet).toEqual([]);
  });
});
