// REST API 整合測試(規格 v3 第 12 節)。需要 wrangler dev:`npm run test:integration` 會自動啟動。
import { describe, it, expect, beforeAll } from 'vitest';
import { serverUp, client, invites, newTeacher, uid, ADMIN_PASSWORD, API } from './helpers/server.js';
import { readFileSync } from 'node:fs';

describe.skipIf(!serverUp)('管理員與邀請碼', () => {
  it('密碼錯誤 401;正確才拿到管理員 session', async () => {
    const a = client();
    expect((await a.post('/api/admin/login', { password: 'nope' })).status).toBe(401);
    expect((await a.post('/api/admin/invites', { count: 1 })).status).toBe(401);
    const r = await a.post('/api/admin/login', { password: ADMIN_PASSWORD });
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie().join()).toMatch(/asid=.*HttpOnly.*Secure.*SameSite=Strict/);
  });
  it('產生邀請碼:8 碼、不含 0 O 1 I L、可設到期日;列表看得到', async () => {
    const a = client(); await a.post('/api/admin/login', { password: ADMIN_PASSWORD });
    const r = await a.post('/api/admin/invites', { count: 3, days: 14 });
    expect(r.status).toBe(201);
    expect(r.data.invites).toHaveLength(3);
    for (const i of r.data.invites) { expect(i.code).toMatch(/^[A-HJ-KM-NP-Z2-9]{8}$/); expect(i.expiresAt - i.createdAt).toBe(14 * 86400000); }
    const l = await a.get('/api/admin/invites');
    expect(l.data.invites.map(i => i.code)).toEqual(expect.arrayContaining(r.data.invites.map(i => i.code)));
    expect((await a.post('/api/admin/invites', { count: 21 })).status).toBe(400);
    expect((await a.post('/api/admin/invites', { count: 1, days: 0 })).status).toBe(400);
  });
});

describe.skipIf(!serverUp)('老師註冊與登入', () => {
  it('邀請碼一次性;帳號、密碼、顯示名稱檢查;帳號重複 409', async () => {
    const [code, code2] = await invites(2);
    const u = `t_${uid()}`;
    const bad = client();
    expect((await bad.post('/api/teachers/register', { invite: 'AAAAAAAA', username: u, displayName: 'x', password: 'password123' })).status).toBe(400);
    expect((await bad.post('/api/teachers/register', { invite: code, username: 'A!', displayName: 'x', password: 'password123' })).data.error).toBe('bad_username');
    expect((await bad.post('/api/teachers/register', { invite: code, username: u, displayName: 'x', password: 'short' })).data.error).toBe('bad_password');
    expect((await bad.post('/api/teachers/register', { invite: code, username: u, displayName: '<b></b>', password: 'password123' })).data.error).toBe('bad_display_name');
    const c = client();
    const r = await c.post('/api/teachers/register', { invite: code.toLowerCase(), username: u.toUpperCase(), displayName: '<i>王老師</i>', password: 'password123' });
    expect(r.status).toBe(201);
    expect(r.data.teacher).toMatchObject({ username: u, displayName: '王老師' });
    expect(r.data.teacher).not.toHaveProperty('pw_hash');
    expect((await c.get('/api/auth/me')).data.teacher.username).toBe(u);
    // 同一個邀請碼不能再用
    expect((await client().post('/api/teachers/register', { invite: code, username: `t_${uid()}`, displayName: 'x', password: 'password123' })).data.error).toBe('bad_invite');
    // 帳號重複:409,而且邀請碼沒有被用掉
    expect((await client().post('/api/teachers/register', { invite: code2, username: u, displayName: 'x', password: 'password123' })).status).toBe(409);
    expect((await client().post('/api/teachers/register', { invite: code2, username: `t_${uid()}`, displayName: 'x', password: 'password123' })).status).toBe(201);
  });
  it('登入 / 登出;session cookie 只存在 HttpOnly cookie', async () => {
    const t = await newTeacher();
    const c = client();
    expect((await c.post('/api/auth/login', { username: t.username, password: 'wrong-pass' })).status).toBe(401);
    expect((await c.post('/api/auth/login', { username: 'nobody_here', password: 'password123' })).status).toBe(401);
    const r = await c.post('/api/auth/login', { username: t.username, password: 'password123' });
    expect(r.status).toBe(200);
    expect(r.headers.getSetCookie().join()).toMatch(/sid=.*HttpOnly.*Secure.*SameSite=Strict/);
    expect((await c.get('/api/auth/me')).status).toBe(200);
    expect((await c.post('/api/auth/logout')).status).toBe(200);
    expect((await c.get('/api/auth/me')).status).toBe(401);
  });
  it('管理員停用老師:所有裝置登出、不能再登入;恢復後可以', async () => {
    const t = await newTeacher();
    const a = client(); await a.post('/api/admin/login', { password: ADMIN_PASSWORD });
    const id = (await a.get('/api/admin/teachers')).data.teachers.find(x => x.username === t.username).id;
    expect((await a.post(`/api/admin/teachers/${id}/disabled`, { disabled: true })).status).toBe(200);
    expect((await t.get('/api/auth/me')).status).toBe(401);
    expect((await client().post('/api/auth/login', { username: t.username, password: 'password123' })).status).toBe(401);
    await a.post(`/api/admin/teachers/${id}/disabled`, { disabled: false });
    expect((await client().post('/api/auth/login', { username: t.username, password: 'password123' })).status).toBe(200);
  });
  it('限流:同一個 IP 登入失敗 10 次後,第 11 次(即使密碼正確)回 429;別的 IP 不受影響', async () => {
    const t = await newTeacher();
    const c = client(`192.0.2.${Math.floor(Math.random() * 250)}`);
    for (let i = 0; i < 10; i++) expect((await c.post('/api/auth/login', { username: t.username, password: 'wrong-pass' })).status).toBe(401);
    const r = await c.post('/api/auth/login', { username: t.username, password: 'password123' });
    expect(r.status).toBe(429);
    expect(r.data.retryAfter).toBeGreaterThan(0);
    expect((await client().post('/api/auth/login', { username: t.username, password: 'password123' })).status).toBe(200);
  });
  it('防 CSRF:別的網域的 Origin 403;不是 JSON 415', async () => {
    const t = await newTeacher();
    expect((await t.post('/api/classrooms', {}, { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await t.post('/api/classrooms', 'config=x', { raw: true, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status).toBe(415);
  });
});

describe.skipIf(!serverUp)('教室 CRUD', () => {
  let A, B;
  beforeAll(async () => { A = await newTeacher(); B = await newTeacher(); });

  it('需要登入', async () => {
    expect((await client().get('/api/classrooms')).status).toBe(401);
  });
  it('匯入舊的 classroom.json(還有引擎、齒輪):自動拿掉停用的教具', async () => {
    const base = (await A.post('/api/classrooms', {})).data.classroom.config;
    const r = await A.post('/api/classrooms', { config: { ...base, aids: ['wiper', 'engine', 'gears', 'clock'] } });
    expect(r.status).toBe(201);
    expect(r.data.classroom.config.aids).toEqual(['wiper', 'clock']);
  });
  it('建立(複製預設教室):6 碼教室代碼、版本 1;列表與讀取', async () => {
    const r = await A.post('/api/classrooms', {});
    expect(r.status).toBe(201);
    const c = r.data.classroom;
    expect(c.id).toMatch(/^cls_/); expect(c.code).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/); expect(c.configVersion).toBe(1);
    expect(c.config.aids).toHaveLength(5);
    expect((await A.get('/api/classrooms')).data.classrooms.map(x => x.id)).toContain(c.id);
    expect((await A.get(`/api/classrooms/${c.id}`)).data.classroom.config.boardPages).toHaveLength(5);
  });
  it('儲存:驗證錯誤回 400 + 錯誤清單;成功版本 + 1;舊版本 409', async () => {
    const c = (await A.post('/api/classrooms', {})).data.classroom;
    const bad = await A.put(`/api/classrooms/${c.id}`, { config: { ...c.config, aids: ['rocket'] } });
    expect(bad.status).toBe(400); expect(bad.data.errors.map(e => e.path)).toContain('aids[0]');
    const cfg = { ...c.config, title: '四連桿與雨刷', aids: ['wiper', 'clock'] };
    const ok = await A.put(`/api/classrooms/${c.id}`, { config: cfg, version: 1 });
    expect(ok.status).toBe(200); expect(ok.data.classroom.configVersion).toBe(2); expect(ok.data.classroom.title).toBe('四連桿與雨刷');
    expect((await A.put(`/api/classrooms/${c.id}`, { config: cfg, version: 1 })).status).toBe(409);
    expect((await A.get(`/api/classrooms/${c.id}`)).data.classroom.config.aids).toEqual(['wiper', 'clock']);
  });
  it('櫃子只能放已核准的作品', async () => {
    const c = (await A.post('/api/classrooms', {})).data.classroom;
    const r = await A.put(`/api/classrooms/${c.id}`, { config: { ...c.config, cabinet: ['wrk_doesnotexist'] } });
    expect(r.status).toBe(400); expect(r.data.error).toBe('works_not_approved'); expect(r.data.works).toEqual(['wrk_doesnotexist']);
  });
  it('別的老師的教室:讀、改、刪、換代碼都是 404', async () => {
    const c = (await A.post('/api/classrooms', {})).data.classroom;
    expect((await B.get(`/api/classrooms/${c.id}`)).status).toBe(404);
    expect((await B.put(`/api/classrooms/${c.id}`, { config: c.config })).status).toBe(404);
    expect((await B.del(`/api/classrooms/${c.id}`)).status).toBe(404);
    expect((await B.post(`/api/classrooms/${c.id}/code`)).status).toBe(404);
    expect((await B.get('/api/classrooms')).data.classrooms.map(x => x.id)).not.toContain(c.id);
  });
  it('重新產生教室代碼;刪除後讀不到', async () => {
    const c = (await A.post('/api/classrooms', {})).data.classroom;
    const n = await A.post(`/api/classrooms/${c.id}/code`);
    expect(n.data.code).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/); expect(n.data.code).not.toBe(c.code);
    expect((await A.del(`/api/classrooms/${c.id}`)).status).toBe(200);
    expect((await A.get(`/api/classrooms/${c.id}`)).status).toBe(404);
  });
  it('每位老師最多 10 間', async () => {
    const T = await newTeacher();
    for (let i = 0; i < 10; i++) expect((await T.post('/api/classrooms', {})).status).toBe(201);
    const r = await T.post('/api/classrooms', {});
    expect(r.status).toBe(409); expect(r.data.error).toBe('too_many_classrooms');
  });
});

describe.skipIf(!serverUp)('黑板圖片上傳(P9)', () => {
  it('擁有者上傳 WebP → 公開網址;不是 WebP 400;別的老師 404;刪除教室時一起刪', async () => {
    const A = await newTeacher(), B = await newTeacher();
    const c = (await A.post('/api/classrooms', {})).data.classroom;
    const webp = readFileSync(new URL('../public/samples/boards/brd_gearsheet.webp', import.meta.url));
    const form = buf => { const f = new FormData(); f.set('file', new Blob([buf]), 'x.webp'); return f; };
    const r = await A.post(`/api/classrooms/${c.id}/board-assets`, form(webp), { raw: true });
    expect(r.status).toBe(201);
    expect(r.data.asset).toMatch(/^brd_[a-z0-9]+$/);
    const img = await fetch(API + r.data.url);
    expect(img.status).toBe(200); expect(img.headers.get('content-type')).toBe('image/webp');
    expect((await A.post(`/api/classrooms/${c.id}/board-assets`, form(new TextEncoder().encode('\x89PNG....')), { raw: true })).data.error).toBe('bad_image');
    expect((await B.post(`/api/classrooms/${c.id}/board-assets`, form(webp), { raw: true })).status).toBe(404);
    // 黑板頁引用這張圖可以存檔;學生 join 的 assetBase 指到同一個資料夾
    const cfg = { ...c.config, boardPages: [{ ...c.config.boardPages[0], right: { type: 'image', asset: r.data.asset } }, ...c.config.boardPages.slice(1)] };
    expect((await A.put(`/api/classrooms/${c.id}`, { config: cfg })).status).toBe(200);
    const j = (await client().get(`/api/join/${c.code}`)).data;
    expect(j.assetBase + r.data.asset + '.webp').toBe(r.data.url);
    await A.del(`/api/classrooms/${c.id}`);
    expect((await fetch(API + r.data.url)).status).toBe(404);
  });
});
