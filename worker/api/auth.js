// 管理員、邀請碼、老師註冊 / 登入 / 登出(規格 v3 第 2、12、16 節)。
import { hashPassword, verifyPassword, safeEqual, sha256, newToken, randomCode, newId } from '../lib/crypto.js';
import { json, fail, readJson, parseCookies, cookie, clientIp } from '../lib/http.js';
import { checkRate, hitRate } from '../lib/rate.js';

export const TEACHER_SESSION_DAYS = 7;
export const ADMIN_SESSION_HOURS = 12;
export const LOGIN_FAILS_PER_MIN = 10;
const DAY = 86_400_000;

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const INVITE_RE = /^[A-HJ-KM-NP-Z2-9]{8}$/;
export function cleanDisplayName(raw) {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return [...raw.replace(/<[^>]*>/g, '').replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').trim()].slice(0, 20).join('');
}
const publicTeacher = t => ({ id: t.id, username: t.username, displayName: t.display_name });

// ---------- 老師 session ----------
export async function currentTeacher(req, env) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  const row = await env.DB.prepare(`SELECT t.* FROM auth_sessions s JOIN teachers t ON t.id = s.teacher_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND t.disabled = 0`).bind(await sha256(sid), Date.now()).first();
  return row ?? null;
}
export async function requireTeacher(req, env) {
  const t = await currentTeacher(req, env);
  if (!t) fail(401, 'login_required', '請先登入');
  return t;
}
async function startSession(env, teacherId) {
  const token = newToken(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').bind(now),   // 順便清掉過期的
    env.DB.prepare('INSERT INTO auth_sessions (token_hash, teacher_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(token), teacherId, now + TEACHER_SESSION_DAYS * DAY),
  ]);
  return cookie('sid', token, TEACHER_SESSION_DAYS * 86400);
}

export async function register(req, env) {
  const ip = clientIp(req);
  await checkRate(env.DB, `register:${ip}`, LOGIN_FAILS_PER_MIN);
  const b = await readJson(req);
  const invite = String(b.invite ?? '').trim().toUpperCase();
  const username = String(b.username ?? '').trim().toLowerCase();
  const displayName = cleanDisplayName(b.displayName);
  const password = typeof b.password === 'string' ? b.password : '';
  if (!USERNAME_RE.test(username)) fail(400, 'bad_username', '帳號要 3–20 個英文小寫、數字或底線');
  if (!displayName) fail(400, 'bad_display_name', '請填顯示名稱(1–20 字)');
  if (password.length < 8 || password.length > 72) fail(400, 'bad_password', '密碼要 8–72 個字元');
  if (!INVITE_RE.test(invite)) { await hitRate(env.DB, `register:${ip}`); fail(400, 'bad_invite', '邀請碼不正確或已使用'); }
  const now = Date.now(), id = newId('tch'), { hash, salt } = await hashPassword(password);
  const valid = 'EXISTS (SELECT 1 FROM invites WHERE code = ?1 AND used_by IS NULL AND (expires_at IS NULL OR expires_at > ?2))';
  try {
    // 同一個交易:邀請碼有效才建立老師,建立成功才把邀請碼標成已使用(一次性)
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO teachers (id, username, display_name, pw_hash, pw_salt, disabled, created_at)
        SELECT ?3, ?4, ?5, ?6, ?7, 0, ?2 WHERE ${valid}`).bind(invite, now, id, username, displayName, hash, salt),
      env.DB.prepare(`UPDATE invites SET used_by = ?3, used_at = ?2 WHERE code = ?1 AND used_by IS NULL AND EXISTS (SELECT 1 FROM teachers WHERE id = ?3)`).bind(invite, now, id),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message ?? e))) fail(409, 'username_taken', '這個帳號已經有人用了');
    throw e;
  }
  const t = await env.DB.prepare('SELECT * FROM teachers WHERE id = ?').bind(id).first();
  if (!t) { await hitRate(env.DB, `register:${ip}`); fail(400, 'bad_invite', '邀請碼不正確或已使用'); }
  return json({ teacher: publicTeacher(t) }, 201, { 'Set-Cookie': await startSession(env, id) });
}

export async function login(req, env) {
  const ip = clientIp(req);
  await checkRate(env.DB, `login:${ip}`, LOGIN_FAILS_PER_MIN);
  const b = await readJson(req);
  const username = String(b.username ?? '').trim().toLowerCase(), password = typeof b.password === 'string' ? b.password : '';
  const t = USERNAME_RE.test(username) ? await env.DB.prepare('SELECT * FROM teachers WHERE username = ?').bind(username).first() : null;
  // 帳號不存在也跑一次雜湊,回應時間不洩漏帳號是否存在
  const ok = t ? await verifyPassword(password, t.pw_hash, t.pw_salt) : (await hashPassword(password), false);
  if (!ok || t.disabled) { await hitRate(env.DB, `login:${ip}`); fail(401, 'bad_login', t?.disabled && ok ? '這個帳號已停用' : '帳號或密碼錯誤'); }
  return json({ teacher: publicTeacher(t) }, 200, { 'Set-Cookie': await startSession(env, t.id) });
}

export async function logout(req, env) {
  const sid = parseCookies(req).sid;
  if (sid) await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(await sha256(sid)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('sid', '', 0) });
}

export async function me(req, env) {
  return json({ teacher: publicTeacher(await requireTeacher(req, env)) });
}

// ---------- 管理員 ----------
/** 有沒有有效的管理員 session(不丟錯;/files 用)。 */
export async function isAdmin(req, env) {
  const t = parseCookies(req).asid;
  return !!(t && await env.DB.prepare('SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?').bind(await sha256(t), Date.now()).first());
}
export async function requireAdmin(req, env) {
  if (!(await isAdmin(req, env))) fail(401, 'admin_required', '請先以管理員登入');
}

export async function adminLogin(req, env) {
  const ip = clientIp(req);
  await checkRate(env.DB, `admin:${ip}`, LOGIN_FAILS_PER_MIN);
  const b = await readJson(req);
  if (!env.ADMIN_PASSWORD) fail(503, 'admin_disabled', '尚未設定管理員密碼(wrangler secret put ADMIN_PASSWORD)');
  if (!safeEqual(String(b.password ?? ''), env.ADMIN_PASSWORD)) { await hitRate(env.DB, `admin:${ip}`); fail(401, 'bad_login', '密碼錯誤'); }
  const token = newToken(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, ?)').bind(await sha256(token), now + ADMIN_SESSION_HOURS * 3_600_000),
  ]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('asid', token, ADMIN_SESSION_HOURS * 3600) });
}
export async function adminLogout(req, env) {
  const t = parseCookies(req).asid;
  if (t) await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256(t)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('asid', '', 0) });
}

/** 產生邀請碼:{ count: 1–20, days: 1–90 或省略(不過期) }。 */
export async function createInvites(req, env) {
  await requireAdmin(req, env);
  const b = await readJson(req);
  const count = Number.isInteger(b.count) ? b.count : 1, days = b.days == null ? null : Number(b.days);
  if (count < 1 || count > 20) fail(400, 'bad_count', '一次 1–20 個');
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 90)) fail(400, 'bad_days', '有效天數 1–90');
  const now = Date.now(), expires = days ? now + days * DAY : null, codes = [];
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 5; tries++) {
      const code = randomCode(8);
      const r = await env.DB.prepare('INSERT OR IGNORE INTO invites (code, created_at, expires_at) VALUES (?, ?, ?)').bind(code, now, expires).run();
      if (r.meta.changes) { codes.push(code); break; }
    }
  }
  return json({ invites: codes.map(code => ({ code, createdAt: now, expiresAt: expires })) }, 201);
}
export async function listInvites(req, env) {
  await requireAdmin(req, env);
  const { results } = await env.DB.prepare(`SELECT i.*, t.username FROM invites i LEFT JOIN teachers t ON t.id = i.used_by ORDER BY i.created_at DESC LIMIT 200`).all();
  return json({ invites: results.map(r => ({ code: r.code, createdAt: r.created_at, expiresAt: r.expires_at, usedBy: r.username ?? null, usedAt: r.used_at })) });
}
export async function listTeachers(req, env) {
  await requireAdmin(req, env);
  const { results } = await env.DB.prepare(`SELECT t.id, t.username, t.display_name, t.disabled, t.created_at, (SELECT COUNT(*) FROM classrooms c WHERE c.teacher_id = t.id) AS classrooms FROM teachers t ORDER BY t.created_at`).all();
  return json({ teachers: results.map(r => ({ id: r.id, username: r.username, displayName: r.display_name, disabled: !!r.disabled, createdAt: r.created_at, classrooms: r.classrooms })) });
}
/** 停用 / 恢復老師:{ disabled: true|false }。停用時登出所有裝置。 */
export async function setTeacherDisabled(req, env, id) {
  await requireAdmin(req, env);
  const b = await readJson(req);
  if (typeof b.disabled !== 'boolean') fail(400, 'bad_body', 'disabled 必須是 true / false');
  const r = await env.DB.prepare('UPDATE teachers SET disabled = ? WHERE id = ?').bind(b.disabled ? 1 : 0, id).run();
  if (!r.meta.changes) fail(404, 'not_found', '找不到這位老師');
  if (b.disabled) await env.DB.prepare('DELETE FROM auth_sessions WHERE teacher_id = ?').bind(id).run();
  return json({ ok: true });
}
