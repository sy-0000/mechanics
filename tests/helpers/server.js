// 整合測試共用:連到 wrangler dev(API_URL,預設 http://localhost:8787);伺服器不在時 serverUp = false(整組跳過)。
import WebSocket from 'ws';

export const API = process.env.API_URL || 'http://localhost:8787';
export const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-pw';
export let serverUp = false;
try { const r = await fetch(`${API}/api/auth/me`, { signal: AbortSignal.timeout(2000) }); serverUp = r.status === 401; } catch { serverUp = false; }

export const uid = () => Math.random().toString(36).slice(2, 8);

/** 一個「瀏覽器」:自己的 cookie、固定的假 IP(限流測試用 CF-Connecting-IP)。 */
export function client(ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  async function req(method, path, body, { headers = {}, raw = false } = {}) {
    const h = { Origin: API, 'CF-Connecting-IP': ip, ...headers };
    if (jar.size) h.Cookie = cookieHeader();
    if (body !== undefined && !raw) h['Content-Type'] ??= 'application/json';
    const res = await fetch(API + path, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (/Max-Age=0/i.test(sc) || v === '') jar.delete(k); else jar.set(k, v);
    }
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  return {
    ip, jar, cookieHeader,
    get: (p, o) => req('GET', p, undefined, o), post: (p, b, o) => req('POST', p, b ?? {}, o),
    put: (p, b, o) => req('PUT', p, b, o), del: (p, o) => req('DELETE', p, undefined, o),
  };
}

/** 管理員登入 → 產生 n 個邀請碼。 */
export async function invites(n = 1) {
  const a = client();
  const l = await a.post('/api/admin/login', { password: ADMIN_PASSWORD });
  if (l.status !== 200) throw new Error(`admin login ${l.status}`);
  const r = await a.post('/api/admin/invites', { count: n, days: 7 });
  return r.data.invites.map(i => i.code);
}

/** 註冊一位新老師並回傳已登入的 client。 */
export async function newTeacher() {
  const [code] = await invites(1);
  const c = client(); const username = `t_${uid()}`;
  const r = await c.post('/api/teachers/register', { invite: code, username, displayName: '測試老師', password: 'password123' });
  if (r.status !== 201) throw new Error(`register ${r.status} ${JSON.stringify(r.data)}`);
  return Object.assign(c, { username });
}

const V = 2;
export const enc = (t, p = {}) => JSON.stringify({ t, v: V, ...p });

/** WebSocket 連線:resolve { ws, msgs, send, next(pred), silent(pred, ms), closed };連不上時 reject 帶 HTTP 狀態碼。 */
export function connect({ code, role = 'student', cookie } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${API.replace(/^http/, 'ws')}/ws?code=${code}&role=${role}`, { headers: { Origin: API, ...(cookie ? { Cookie: cookie } : {}) } });
    const msgs = [], waiters = [];
    const closed = new Promise(res => ws.on('close', c => res(c)));
    ws.on('message', d => {
      const m = JSON.parse(d); msgs.push(m);
      for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].pred(m)) { waiters[i].resolve(m); waiters.splice(i, 1); }
    });
    ws.on('unexpected-response', (_req, res) => reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode })));
    ws.on('error', e => reject(e));
    ws.on('open', () => resolve({
      ws, msgs, closed, send: s => ws.send(s),
      next: (pred, ms = 4000) => new Promise((res, rej) => {
        const hit = msgs.find(pred); if (hit) return res(hit);
        const timer = setTimeout(() => rej(new Error('timeout waiting message')), ms);
        waiters.push({ pred, resolve: m => { clearTimeout(timer); res(m); } });
      }),
      /** 在 ms 內沒有收到符合的訊息 → true。 */
      silent: (pred, ms = 800) => new Promise(res => { const n = msgs.length; setTimeout(() => res(!msgs.slice(n).some(pred)), ms); }),
    }));
  });
}
