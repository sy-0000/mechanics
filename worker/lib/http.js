// HTTP 小工具:JSON 回應、錯誤、cookie、讀 JSON body、同源檢查。
export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message ?? code); this.status = status; this.code = code; this.extra = extra; }
}
export const fail = (status, code, message, extra) => { throw new HttpError(status, code, message, extra); };

const SECURITY_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" };

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...headers } });
}
export function errorResponse(e) {
  if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...(e.extra ?? {}) }, e.status);
  console.error(e);
  return json({ error: 'internal', message: '伺服器發生錯誤' }, 500);
}

export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.get('Cookie') ?? '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { /* 格式壞掉的 cookie 當作沒有,不要讓整個請求變成 500 */ }
  }
  return out;
}

/** HttpOnly + Secure + SameSite=Strict(規格 12)。maxAge 秒;0 = 刪除。 */
export function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

const MAX_JSON = 96 * 1024;
/** 讀 JSON body:必須是 application/json(擋掉表單式 CSRF)、≤ 96 KB。 */
export async function readJson(req) {
  if (!(req.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) fail(415, 'json_required', '需要 JSON');
  const len = Number(req.headers.get('Content-Length') ?? 0);
  if (len > MAX_JSON) fail(413, 'too_large', '資料太大');
  const text = await req.text();
  if (text.length > MAX_JSON) fail(413, 'too_large', '資料太大');
  try { const v = JSON.parse(text); if (v === null || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; } catch { fail(400, 'bad_json', 'JSON 格式錯誤'); }
}

/** 會改資料的請求:有 Origin 時必須同源(搭配 SameSite=Strict 防 CSRF)。 */
export function checkOrigin(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  const origin = req.headers.get('Origin');
  if (origin && origin !== new URL(req.url).origin) fail(403, 'bad_origin', '來源不符');
}

export const clientIp = req => req.headers.get('CF-Connecting-IP') ?? 'local';
