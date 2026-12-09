// 即時同步整合測試(規格 v3 第 13 節):每間教室一個 ClassroomLive,兩間教室同時上課互不干擾。
// 需要 wrangler dev:`npm run test:integration` 會自動啟動。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { serverUp, newTeacher, connect, enc, client } from './helpers/server.js';

describe.skipIf(!serverUp)('ClassroomLive', () => {
  let A, B, roomA, roomB, tA, tB, a1, a2, b1;
  const isState = m => m.t === 'state';

  beforeAll(async () => {
    A = await newTeacher(); B = await newTeacher();
    roomA = (await A.post('/api/classrooms', {})).data.classroom;
    roomB = (await B.post('/api/classrooms', {})).data.classroom;
    a1 = await connect({ code: roomA.code }); a1.send(enc('hello', { clientId: 'a-c1', seat: 1, name: '小明' }));
    a2 = await connect({ code: roomA.code.toLowerCase() }); a2.send(enc('hello', { clientId: 'a-c2', seat: 2, name: '小華' }));
    b1 = await connect({ code: roomB.code }); b1.send(enc('hello', { clientId: 'b-c1', seat: 1, name: '阿美' }));
    await Promise.all([a1, a2, b1].map(s => s.next(isState)));
    tA = await connect({ code: roomA.code, role: 'teacher', cookie: A.cookieHeader() });
    tB = await connect({ code: roomB.code, role: 'teacher', cookie: B.cookieHeader() });
  });
  afterAll(() => { for (const s of [tA, tB, a1, a2, b1]) s?.ws.close(); });

  it('學生用教室代碼連線,收到初始狀態(新格式)', async () => {
    const s = await a1.next(isState);
    expect(s).toMatchObject({ mode: 'free', viewpoint: 'seat', table: { kind: 'empty' }, configVersion: 1 });
  });
  it('教室代碼不存在 404、格式錯誤 400', async () => {
    await expect(connect({ code: 'ZZZZZZ' })).rejects.toMatchObject({ status: 404 });
    await expect(connect({ code: 'abc' })).rejects.toMatchObject({ status: 400 });
  });
  it('老師:沒登入 401;別人的教室 403;自己的教室連上就收到狀態與名冊', async () => {
    await expect(connect({ code: roomA.code, role: 'teacher' })).rejects.toMatchObject({ status: 401 });
    await expect(connect({ code: roomB.code, role: 'teacher', cookie: A.cookieHeader() })).rejects.toMatchObject({ status: 403 });
    const r = await tA.next(m => m.t === 'roster' && m.roster.length === 2);
    expect(r.roster.map(x => [x.seat, x.name, x.online])).toEqual([[1, '小明', true], [2, '小華', true]]);
  });
  it('兩間教室同時上課互不干擾', async () => {
    tA.send(enc('cmd', { mode: 'follow', table: { kind: 'aid', aid: 'clock', stage: 1 }, viewpoint: 'board' }));
    const [s1, s2] = await Promise.all([a1, a2].map(s => s.next(m => isState(m) && m.mode === 'follow')));
    expect(s1.table).toEqual({ kind: 'aid', aid: 'clock', works: [], stage: 1 });
    expect(s2.viewpoint).toBe('board');
    expect(await b1.silent(isState)).toBe(true);           // B 教室沒收到
    tB.send(enc('cmd', { mode: 'pause' }));
    const sb = await b1.next(m => isState(m) && m.mode === 'pause');
    expect(sb.table.kind).toBe('empty');                    // B 的狀態沒被 A 改到
    expect(await a1.silent(m => isState(m) && m.mode === 'pause')).toBe(true);
  });
  it('學生送老師指令無效;不合法的指令不廣播', async () => {
    a1.send(enc('cmd', { mode: 'pause' }));
    expect(await a2.silent(m => isState(m) && m.mode === 'pause')).toBe(true);
    tA.send(enc('cmd', { mode: 'party', table: { kind: 'quiz' } }));
    expect(await a1.silent(isState)).toBe(true);
  });
  it('老師存檔 → 設定版本 + 1 推給學生(學生端重新抓設定)', async () => {
    const cfg = (await A.get(`/api/classrooms/${roomA.id}`)).data.classroom.config;
    expect((await A.put(`/api/classrooms/${roomA.id}`, { config: { ...cfg, title: '改過了' } })).status).toBe(200);
    const s = await a1.next(m => isState(m) && m.configVersion === 2);
    expect(s.configVersion).toBe(2);
    expect(await b1.silent(m => isState(m) && m.configVersion === 2)).toBe(true);
  });
  it('全員重新定位、踢出座號', async () => {
    tA.send(enc('recenter'));
    await Promise.all([a1, a2].map(s => s.next(m => m.t === 'recenter')));
    tA.send(enc('kick', { seat: 2 }));
    expect(await a2.closed).toBe(4003);
    const r = await tA.next(m => m.t === 'roster' && m.roster.length === 1);
    expect(r.roster[0].seat).toBe(1);
  });
  it('進度回報更新名冊(徽章、教具)', async () => {
    a1.send(enc('progress', { aid: 'wiper', stage: 2, badges: ['wiper:hand-wipe'] }));
    const r = await tA.next(m => m.t === 'roster' && m.roster.some(x => x.badges.includes('wiper:hand-wipe')));
    expect(r.roster[0]).toMatchObject({ seat: 1, aid: 'wiper', stage: 2 });
  });
  it('超過 4 KB 的訊息直接斷線', async () => {
    const s = await connect({ code: roomA.code });
    s.send(enc('hello', { clientId: 'big', seat: 9, name: 'x'.repeat(5000) }));
    expect(await s.closed).toBe(1009);
  });
  it('刪除教室 → 所有連線關閉(4004),代碼失效', async () => {
    const R = (await B.post('/api/classrooms', {})).data.classroom;
    const s = await connect({ code: R.code }); s.send(enc('hello', { clientId: 'x1', seat: 3, name: '' }));
    await s.next(isState);
    expect((await B.del(`/api/classrooms/${R.id}`)).status).toBe(200);
    expect(await s.closed).toBe(4004);
    await expect(connect({ code: R.code })).rejects.toMatchObject({ status: 404 });
  });
});

describe.skipIf(!serverUp)('學生入口(P6)', () => {
  let A, room;
  beforeAll(async () => {
    A = await newTeacher();
    room = (await A.post('/api/classrooms', {})).data.classroom;
    const cfg = { ...room.config, roster: [{ seat: 1, name: '王小明' }, { seat: 2, name: '' }],
      quiz: [{ id: 'q1', q: '雨刷是哪一種四連桿?', choices: ['雙曲柄', '曲柄搖桿'], answer: 1 }] };
    expect((await A.put(`/api/classrooms/${room.id}`, { config: cfg })).status).toBe(200);
  });

  it('GET /api/join/:code:公開欄位、名冊;不含測驗與答案;代碼不分大小寫', async () => {
    const r = await client().get(`/api/join/${room.code.toLowerCase()}`);
    expect(r.status).toBe(200);
    expect(r.data.classroom).toMatchObject({ code: room.code, configVersion: 2 });
    expect(r.data.config.aids).toHaveLength(5);
    expect(r.data.config.roster).toEqual([{ seat: 1, name: '王小明' }, { seat: 2, name: '' }]);
    expect(r.data.config).not.toHaveProperty('quiz');
    expect(JSON.stringify(r.data)).not.toContain('曲柄搖桿"],"answer');
    expect(r.data.assetBase).toBe(`/files/boards/${room.id}/`);
    expect(r.data.works).toEqual([]);
    expect(r.data.onlineSeats).toEqual([]);
  });
  it('找不到代碼 404;同一個 IP 猜錯 20 次後 429', async () => {
    const c = client(`198.51.100.${Math.floor(Math.random() * 250)}`);
    for (let i = 0; i < 20; i++) expect((await c.get('/api/join/ZZZZZZ')).status).toBe(404);
    expect((await c.get(`/api/join/${room.code}`)).status).toBe(429);
  });
  it('hello 必須有座號', async () => {
    const s = await connect({ code: room.code });
    s.send(enc('hello', { clientId: 'noseat', name: '小明' }));
    expect(await s.closed).toBe(4000);
  });
  it('同一座號第二台裝置:先問要不要接手;接手後舊裝置斷線(4005)、名冊只剩新裝置;在線座號出現在 join', async () => {
    const d1 = await connect({ code: room.code }); d1.send(enc('hello', { clientId: 'dev-1', seat: 7, name: '小芳' }));
    await d1.next(m => m.t === 'state');
    expect((await client().get(`/api/join/${room.code}`)).data.onlineSeats).toEqual([7]);
    const d2 = await connect({ code: room.code }); d2.send(enc('hello', { clientId: 'dev-2', seat: 7, name: '小芳' }));
    expect(await d2.next(m => m.t === 'seatTaken')).toMatchObject({ seat: 7 });
    expect(await d1.silent(m => m.t === 'takenOver', 500)).toBe(true);     // 還沒接手:舊裝置不受影響
    d2.send(enc('hello', { clientId: 'dev-2', seat: 7, name: '小芳', takeover: true }));
    await d1.next(m => m.t === 'takenOver');
    expect(await d1.closed).toBe(4005);
    await d2.next(m => m.t === 'state');
    const t = await connect({ code: room.code, role: 'teacher', cookie: A.cookieHeader() });
    const r = await t.next(m => m.t === 'roster');
    expect(r.roster.filter(x => x.seat === 7)).toHaveLength(1);
    expect(r.roster.find(x => x.seat === 7).online).toBe(true);
    // 同一台裝置重連(同一個 clientId):直接換掉舊連線,不問
    const d2b = await connect({ code: room.code }); d2b.send(enc('hello', { clientId: 'dev-2', seat: 7, name: '小芳' }));
    await d2b.next(m => m.t === 'state');
    expect(await d2.closed).toBe(4006);
    const r2 = await t.next(m => m.t === 'roster' && m.roster.some(x => x.seat === 7 && x.online));
    expect(r2.roster.filter(x => x.seat === 7)).toHaveLength(1);
    for (const s of [d2b, t]) s.ws.close();
  });
});
