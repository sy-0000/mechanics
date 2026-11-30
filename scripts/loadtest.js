#!/usr/bin/env node
// 學生入口壓力測試(規格 v3 P6):模擬 N 位學生(預設 20)同時
//   1. GET /api/join/:code(取得教室設定)
//   2. 用教室代碼 + 座號連線、心跳、隨機回報徽章
// 老師連線後量:名冊人數、老師指令廣播到每位學生的延遲、存檔後設定版本推播的延遲。
//
// 用法(正式環境,老師帳號):
//   npm run loadtest -- --url https://xxx.workers.dev --code ABC234 --teacher 帳號:密碼
// 用法(本機 wrangler dev,自動建立老師與教室):
//   npm run loadtest -- --url http://localhost:8787 --admin <ADMIN_PASSWORD>
// 其他參數:--n 20(學生數)
import WebSocket from 'ws';

const args = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) { const v = process.argv[i + 1]; if (v && !v.startsWith('--')) { args[a.slice(2)] = v; i++; } else args[a.slice(2)] = true; } }
const HTTP = String(args.url || 'http://localhost:8787').replace(/^ws/, 'http').replace(/\/$/, '');
const WS = HTTP.replace(/^http/, 'ws');
const N = Number(args.n) || 20;
const V = 2;
const enc = (t, p = {}) => JSON.stringify({ t, v: V, ...p });
const BADGES = ['wiper:hand-wipe', 'wiper:design-wiper', 'engine:start-engine', 'gears:lift', 'clock:clockmaker'];
const AIDS = ['wiper', 'engine', 'gears', 'bike', 'clock', 'driver'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };

// ---- HTTP(帶 cookie)----
function jar() {
  const c = new Map();
  const fn = async (method, path, body) => {
    const res = await fetch(HTTP + path, { method, headers: { Origin: HTTP, 'Content-Type': 'application/json', Cookie: [...c].map(([k, v]) => `${k}=${v}`).join('; ') }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of res.headers.getSetCookie?.() ?? []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); c.set(kv.slice(0, i), kv.slice(i + 1)); }
    let data = null; try { data = await res.json(); } catch { /* 非 JSON */ }
    return { status: res.status, data };
  };
  fn.cookie = () => [...c].map(([k, v]) => `${k}=${v}`).join('; ');
  return fn;
}

const teacher = jar();
let code = args.code ? String(args.code).toUpperCase() : null, classroomId = null;
if (args.admin) {
  // 本機:管理員 → 邀請碼 → 老師 → 教室
  const admin = jar();
  if ((await admin('POST', '/api/admin/login', { password: String(args.admin) })).status !== 200) throw new Error('管理員密碼錯誤');
  const invite = (await admin('POST', '/api/admin/invites', { count: 1, days: 1 })).data.invites[0].code;
  const r = await teacher('POST', '/api/teachers/register', { invite, username: `load_${Date.now().toString(36)}`, displayName: '壓力測試', password: 'password123' });
  if (r.status !== 201) throw new Error(`註冊失敗 ${r.status}`);
  const c = (await teacher('POST', '/api/classrooms', {})).data.classroom;
  code = c.code; classroomId = c.id;
} else if (args.teacher) {
  const [username, password] = String(args.teacher).split(':');
  if ((await teacher('POST', '/api/auth/login', { username, password })).status !== 200) throw new Error('老師登入失敗');
  if (code) { const list = (await teacher('GET', '/api/classrooms')).data.classrooms; classroomId = list.find(x => x.code === code)?.id ?? null; }
}
if (!code) throw new Error('需要 --code(或本機用 --admin)');
console.log(`教室代碼 ${code},學生 ${N} 位,伺服器 ${HTTP}`);

// ---- 學生 ----
function wsConnect(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Origin: HTTP, ...headers } });
    const msgs = [], waiters = [];
    ws.on('message', d => { const m = JSON.parse(d); m._at = performance.now(); msgs.push(m); for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].p(m)) { waiters[i].r(m); waiters.splice(i, 1); } });
    ws.on('open', () => resolve({ ws, msgs, next: (p, ms = 10000) => new Promise((res, rej) => { const h = msgs.find(p); if (h) return res(h); const t = setTimeout(() => rej(new Error('timeout')), ms); waiters.push({ p, r: m => { clearTimeout(t); res(m); } }); }) }));
    ws.on('unexpected-response', (_q, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.on('error', reject);
  });
}

const t0 = performance.now();
const joinTimes = [], connectTimes = [];
let joinFails = 0, connFails = 0;
const students = await Promise.all(Array.from({ length: N }, async (_, i) => {
  const seat = i + 1;
  try {
    const a = performance.now();
    const r = await fetch(`${HTTP}/api/join/${code}`, { headers: { 'CF-Connecting-IP': `203.0.113.${seat}` } });
    if (!r.ok) throw new Error(`join ${r.status}`);
    await r.json(); joinTimes.push(performance.now() - a);
  } catch (e) { joinFails++; console.warn(`座號 ${seat} join 失敗:${e.message}`); }
  try {
    const a = performance.now();
    const s = await wsConnect(`${WS}/ws?code=${code}&role=student`);
    s.ws.send(enc('hello', { clientId: `load-${seat}-${Math.random().toString(36).slice(2, 7)}`, seat, name: `學生${seat}` }));
    await s.next(m => m.t === 'state');
    connectTimes.push(performance.now() - a);
    s.seat = seat;
    s.hb = setInterval(() => s.ws.readyState === 1 && s.ws.send(enc('ping')), 15000);
    return s;
  } catch (e) { connFails++; console.warn(`座號 ${seat} 連線失敗:${e.message}`); return null; }
}));
const live = students.filter(Boolean);
console.log(`加入:${live.length}/${N} 連上(${(performance.now() - t0).toFixed(0)} ms);join p50 ${pct(joinTimes, 50)?.toFixed(0)} ms、p90 ${pct(joinTimes, 90)?.toFixed(0)} ms;連線到收到狀態 p50 ${pct(connectTimes, 50)?.toFixed(0)} ms、p90 ${pct(connectTimes, 90)?.toFixed(0)} ms`);

// 進度回報(隨機徽章)
for (const s of live) s.ws.send(enc('progress', { aid: AIDS[s.seat % AIDS.length], stage: s.seat % 3, badges: [BADGES[s.seat % BADGES.length]] }));

let ok = live.length === N && joinFails === 0;
if (teacher.cookie()) {
  const t = await wsConnect(`${WS}/ws?code=${code}&role=teacher`, { Cookie: teacher.cookie() });
  const roster = await t.next(m => m.t === 'roster' && m.roster.filter(x => x.online).length === live.length && m.roster.filter(x => x.badges.length).length === live.length, 15000).catch(() => null);
  const online = roster ? roster.roster.filter(x => x.online).length : (t.msgs.filter(m => m.t === 'roster').at(-1)?.roster.filter(x => x.online).length ?? 0);
  console.log(`名冊:${online} 人在線${roster ? '、每人都有徽章' : ''}`);
  ok &&= online === N;
  // 老師指令廣播延遲(5 次)
  const lat = [];
  for (let k = 0; k < 5; k++) {
    const mode = k % 2 ? 'free' : 'follow';
    const sent = performance.now();
    t.ws.send(enc('cmd', { mode, table: { kind: 'aid', aid: AIDS[k], stage: 0 } }));
    const got = await Promise.all(live.map(s => s.next(m => m.t === 'state' && m.mode === mode && m.table.aid === AIDS[k], 10000).catch(() => null)));
    for (const m of got) if (m) lat.push(m._at - sent);
    ok &&= got.every(Boolean);
    await sleep(300);
  }
  console.log(`老師指令廣播(5 次 × ${live.length} 人):收到 ${lat.length}/${5 * live.length},延遲 p50 ${pct(lat, 50).toFixed(1)} ms、p90 ${pct(lat, 90).toFixed(1)} ms、最大 ${Math.max(...lat).toFixed(1)} ms`);
  // 存檔 → 設定版本推播
  if (classroomId) {
    const cfg = (await teacher('GET', `/api/classrooms/${classroomId}`)).data.classroom;
    const sent = performance.now();
    const put = await teacher('PUT', `/api/classrooms/${classroomId}`, { config: { ...cfg.config, title: `${cfg.config.title.slice(0, 24)}` } });
    const got = await Promise.all(live.map(s => s.next(m => m.t === 'state' && m.configVersion === put.data?.classroom?.configVersion, 10000).catch(() => null)));
    const d = got.filter(Boolean).map(m => m._at - sent);
    console.log(`存檔後設定版本推播:收到 ${d.length}/${live.length},延遲 p50 ${pct(d, 50).toFixed(1)} ms、p90 ${pct(d, 90).toFixed(1)} ms(含 HTTP 存檔)`);
    ok &&= d.length === live.length;
  }
  t.ws.close();
} else console.log('(沒有老師帳號:只測學生加入與連線)');

for (const s of live) { clearInterval(s.hb); s.ws.close(); }
console.log(ok ? '結果:通過' : '結果:未通過');
process.exit(ok ? 0 : 1);
