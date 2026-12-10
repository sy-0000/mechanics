// 作品(規格 v3 第 8 節):學生上傳、看自己作品狀態;老師看待核准 / 作品庫、核准 / 退回 / 下架;R2 檔案輸出。
// 作品屬於上傳時的教室;同一位老師的教室可以互相展示;預設作品(is_default = 1)所有教室都能用。
import { inspectGlb, isWebp } from '../../src/works/glb.js';
import { WORK_LIMITS as L, WORK_FILES, WORK_TYPES, cleanTitle } from '../../src/works/limits.js';
import { sanitizeName, sanitizeSeat } from '../../src/net/protocol.js';
import { newId } from '../lib/crypto.js';
import { json, fail, readJson, clientIp } from '../lib/http.js';
import { checkRate, hitRate } from '../lib/rate.js';
import { checkStorage } from '../lib/storage.js';
import { requireTeacher, currentTeacher, isAdmin } from './auth.js';
import { removeWorksFromConfigs } from './classrooms.js';

const CODE_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/;
const WORK_RE = /^wrk_[A-Za-z0-9]{1,32}$/;
const YEAR = 365 * 86_400_000;
export const UPLOADS_PER_MIN = 10;
export const UPLOADS_PER_IP_PER_MIN = 20;   // 學校常整班共用一個 IP,所以比單一教室寬一點

async function classroomByCode(env, raw) {
  const code = String(raw ?? '').trim().toUpperCase();
  return CODE_RE.test(code) ? env.DB.prepare('SELECT id, teacher_id, title, config FROM classrooms WHERE code = ?').bind(code).first() : null;
}

/** 座號必須 1–60;教室有名冊時必須在名冊上(名字以名冊為準)。 */
function seatAndName(room, seatRaw, nameRaw) {
  const seat = sanitizeSeat(typeof seatRaw === 'string' ? Number(seatRaw) : seatRaw);
  if (!seat) fail(400, 'bad_seat', '座號要是 1–60');
  const roster = JSON.parse(room.config).roster ?? [];
  if (roster.length) {
    const r = roster.find(x => x.seat === seat);
    if (!r) fail(400, 'bad_seat', '這個座號不在名冊上');
    return { seat, name: r.name };
  }
  return { seat, name: sanitizeName(nameRaw ?? '') };
}

async function fileBytes(form, key, max) {
  const f = form.get(key);
  if (!f || typeof f === 'string') fail(400, 'missing_file', `缺少檔案:${key}`);
  if (f.size > max) fail(413, 'file_too_large', `${key} 太大(${(f.size / 1048576).toFixed(1)} MB)`);
  return f.arrayBuffer();
}

/** 讀 multipart 的 title / bbox / full / lod / thumb,伺服器端再檢查一次(規格 8.3):大小、GLB 標頭、三角面(由 accessor 計算)、外部 URI、擴充。管理員上傳預設作品也用。 */
export async function checkWorkForm(form) {
  const title = cleanTitle(form.get('title'));
  if (!title) fail(400, 'bad_title', '請填作品名稱(1–16 字)');
  let bbox;
  try { bbox = JSON.parse(String(form.get('bbox') ?? '')); } catch { bbox = null; }
  if (!Array.isArray(bbox) || bbox.length !== 3 || !bbox.every(v => typeof v === 'number' && isFinite(v) && v > 0 && v <= L.bboxMax)) fail(400, 'bad_bbox', '模型尺寸資料錯誤');

  const [full, lod, thumb] = [await fileBytes(form, 'full', L.fullBytes), await fileBytes(form, 'lod', L.lodBytes), await fileBytes(form, 'thumb', L.thumbBytes)];
  const fi = inspectGlb(full, { maxBytes: L.fullBytes });
  if (!fi.ok) fail(400, 'bad_model', `精細版:${fi.error}`);
  if (fi.tris > L.tris) fail(400, 'too_many_tris', `三角面太多(${fi.tris} 面,上限 ${L.tris})`);
  if (fi.drawCalls > L.drawCalls) fail(400, 'too_many_parts', `材質太多(${fi.drawCalls} 個,上限 ${L.drawCalls})`);
  const li = inspectGlb(lod, { maxBytes: L.lodBytes });
  if (!li.ok) fail(400, 'bad_model', `簡化版:${li.error}`);
  if (li.tris > L.lodTris || li.drawCalls > L.lodDrawCalls) fail(400, 'bad_lod', '簡化版超過限制');
  if (!isWebp(thumb)) fail(400, 'bad_thumb', '縮圖必須是 WebP');

  return { title, bbox, full, lod, thumb, fi };
}

export const putWorkFiles = (env, id, { full, lod, thumb }) => Promise.all([['full.glb', full], ['lod.glb', lod], ['thumb.webp', thumb]].map(([f, data]) =>
  env.FILES.put(`works/${id}/${f}`, data, { httpMetadata: { contentType: WORK_TYPES[f] } })));
export const workKeys = id => Object.values(WORK_FILES).map(f => `works/${id}/${f}`);

/** POST /api/works(multipart:code, seat, name, title, bbox, full, lod, thumb)。 */
export async function upload(req, env) {
  if (Number(req.headers.get('Content-Length') ?? 0) > L.fullBytes + L.lodBytes + L.thumbBytes + 64 * 1024) fail(413, 'too_large', '檔案太大');
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) fail(415, 'multipart_required', '需要 multipart/form-data');
  let form;
  try { form = await req.formData(); } catch { fail(400, 'bad_form', '上傳資料格式錯誤'); }
  const ip = clientIp(req);
  await checkRate(env.DB, `upload-ip:${ip}`, UPLOADS_PER_IP_PER_MIN);   // 同一個 IP 每分鐘 20 次(擋單一來源對多間教室灌檔、亂猜代碼)
  await hitRate(env.DB, `upload-ip:${ip}`);
  const room = await classroomByCode(env, form.get('code'));
  if (!room) fail(404, 'not_found', '找不到這個教室代碼');
  const code = String(form.get('code')).trim().toUpperCase();      // 只有存在的教室才記錄,避免任意代碼塞滿限流表
  await checkRate(env.DB, `upload:${code}`, UPLOADS_PER_MIN);       // 規格 12:上傳每教室代碼每分鐘 10 次
  await hitRate(env.DB, `upload:${code}`);
  const { seat, name } = seatAndName(room, form.get('seat'), form.get('name'));
  const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM works WHERE classroom_id = ? AND seat = ? AND status IN ('pending', 'approved')`).bind(room.id, seat).first();
  if (n >= L.perStudent) fail(409, 'too_many_works', `每人在這間教室最多 ${L.perStudent} 件作品(等待核准的也算)`);

  const { title, bbox, full, lod, thumb, fi } = await checkWorkForm(form);
  await checkStorage(env, full.byteLength + lod.byteLength + L.thumbBytes);
  const id = newId('wrk'), now = Date.now();
  await putWorkFiles(env, id, { full, lod, thumb });
  await env.DB.prepare(`INSERT INTO works (id, classroom_id, is_default, seat, author_name, title, status, tris, bytes_full, bytes_lod, bbox, created_at, expires_at)
    VALUES (?, ?, 0, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`).bind(id, room.id, seat, name, title, fi.tris, full.byteLength, lod.byteLength, JSON.stringify(bbox), now, now + YEAR).run();
  return json({ work: { id, title, seat, status: 'pending', tris: fi.tris, createdAt: now } }, 201);
}

/** GET /api/works/mine?code=…&seat=…:學生看自己在這間教室的作品狀態。 */
export async function mine(req, env) {
  const url = new URL(req.url), ip = clientIp(req);
  await checkRate(env.DB, `join:${ip}`, 20);
  const room = await classroomByCode(env, url.searchParams.get('code'));
  if (!room) { await hitRate(env.DB, `join:${ip}`); fail(404, 'not_found', '找不到這個教室代碼'); }
  const seat = sanitizeSeat(Number(url.searchParams.get('seat')));
  if (!seat) fail(400, 'bad_seat', '座號要是 1–60');
  const { results } = await env.DB.prepare(`SELECT id, title, status, reject_reason, created_at FROM works WHERE classroom_id = ? AND seat = ? ORDER BY created_at DESC LIMIT 20`).bind(room.id, seat).all();
  return json({ works: results.map(w => ({ id: w.id, title: w.title, status: w.status, rejectReason: w.reject_reason, createdAt: w.created_at })), max: L.perStudent });
}

const pub = (w, teacherClassrooms) => ({
  id: w.id, title: w.title, status: w.status, rejectReason: w.reject_reason, isDefault: !!w.is_default,
  seat: w.is_default ? null : w.seat, authorName: w.is_default ? null : w.author_name,
  classroomId: w.classroom_id, classroomTitle: teacherClassrooms.get(w.classroom_id) ?? null,
  tris: w.tris, bbox: JSON.parse(w.bbox), createdAt: w.created_at, approvedAt: w.approved_at,
});

/** GET /api/works?status=pending|approved|rejected|hidden&classroom=…:老師自己所有教室的作品(作品庫 approved 另含預設作品)。 */
export async function list(req, env) {
  const t = await requireTeacher(req, env);
  const url = new URL(req.url);
  const status = url.searchParams.get('status') ?? 'pending';
  if (!['pending', 'approved', 'rejected', 'hidden'].includes(status)) fail(400, 'bad_status', '狀態錯誤');
  const cls = url.searchParams.get('classroom');
  const { results: mineRooms } = await env.DB.prepare('SELECT id, title FROM classrooms WHERE teacher_id = ?').bind(t.id).all();
  const titles = new Map(mineRooms.map(r => [r.id, r.title]));
  const q = String(url.searchParams.get('q') ?? '').trim().slice(0, 20);
  const { results } = await env.DB.prepare(`SELECT w.* FROM works w LEFT JOIN classrooms c ON c.id = w.classroom_id
    WHERE w.status = ?1 AND (c.teacher_id = ?2 ${status === 'approved' ? 'OR w.is_default = 1' : ''}) AND (?3 IS NULL OR w.classroom_id = ?3)
      AND (?4 = '' OR w.title LIKE '%' || ?4 || '%' OR w.author_name LIKE '%' || ?4 || '%')
    ORDER BY w.is_default, w.created_at DESC LIMIT 300`).bind(status, t.id, cls, q).all();
  return json({ works: results.map(w => pub(w, titles)) });
}

/** 只有上傳教室的老師能核准 / 退回 / 下架(預設作品由管理員管理)。 */
async function ownWork(env, t, id) {
  const w = WORK_RE.test(id) ? await env.DB.prepare('SELECT w.* FROM works w JOIN classrooms c ON c.id = w.classroom_id WHERE w.id = ? AND c.teacher_id = ? AND w.is_default = 0').bind(id, t.id).first() : null;
  if (!w) fail(404, 'not_found', '找不到這件作品');
  return w;
}
export async function approve(req, env, id) {
  const t = await requireTeacher(req, env);
  await ownWork(env, t, id);
  await env.DB.prepare(`UPDATE works SET status = 'approved', reject_reason = NULL, approved_at = ? WHERE id = ?`).bind(Date.now(), id).run();
  return json({ ok: true, status: 'approved' });
}
export async function reject(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  await ownWork(env, t, id);
  const b = await readJson(req);
  const reason = [...String(b.reason ?? '').replace(/[<>]/g, '').trim()].slice(0, L.rejectReason).join('');
  await env.DB.prepare(`UPDATE works SET status = 'rejected', reject_reason = ? WHERE id = ?`).bind(reason || null, id).run();
  await removeWorksFromConfigs(env, ctx, [id], t.id);
  return json({ ok: true, status: 'rejected' });
}
export async function hide(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  await ownWork(env, t, id);
  await env.DB.prepare(`UPDATE works SET status = 'hidden' WHERE id = ?`).bind(id).run();
  await removeWorksFromConfigs(env, ctx, [id], t.id);
  return json({ ok: true, status: 'hidden' });
}

/**
 * GET /files/works/:id/:file(規格 12、16):
 *   已核准(含預設作品)→ 任何人,長快取(作品 id 不會重複使用,檔案不會變);
 *   其他狀態 → 只有上傳教室的老師(session)、上傳者(?code=…&seat=…)或管理員能看,不快取。
 */
export async function serveWork(req, env, id, file) {
  if (!WORK_RE.test(id) || !Object.values(WORK_FILES).includes(file)) return new Response('not found', { status: 404 });
  const w = await env.DB.prepare('SELECT w.status, w.seat, w.classroom_id, c.teacher_id, c.code FROM works w LEFT JOIN classrooms c ON c.id = w.classroom_id WHERE w.id = ?').bind(id).first();
  if (!w) return new Response('not found', { status: 404 });
  let cache = 'public, max-age=31536000, immutable';
  if (w.status !== 'approved') {
    const url = new URL(req.url);
    const t = await currentTeacher(req, env);
    const isTeacher = t && t.id === w.teacher_id;
    const isUploader = w.code && String(url.searchParams.get('code') ?? '').toUpperCase() === w.code && Number(url.searchParams.get('seat')) === w.seat;
    if (!isTeacher && !isUploader && !(await isAdmin(req, env))) return new Response('not found', { status: 404 });
    cache = 'private, no-store';
  }
  const obj = await env.FILES.get(`works/${id}/${file}`);
  if (!obj) return new Response('not found', { status: 404 });
  return new Response(obj.body, { headers: { 'Content-Type': WORK_TYPES[file], 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', ETag: obj.httpEtag } });
}

/** GET /files/boards/:classroomId/:assetId.webp:黑板圖片(公開,長快取;上傳在 P9)。 */
export async function serveBoard(req, env, cls, asset) {
  if (!/^cls_[a-z0-9]{1,32}$/.test(cls) || !/^brd_[A-Za-z0-9]{1,32}\.webp$/.test(asset)) return new Response('not found', { status: 404 });
  const obj = await env.FILES.get(`boards/${cls}/${asset}`);
  if (!obj) return new Response('not found', { status: 404 });
  return new Response(obj.body, { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', ETag: obj.httpEtag } });
}
