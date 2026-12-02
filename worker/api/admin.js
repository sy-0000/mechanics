// 管理頁 API(規格 v3 第 2、8.6、12 節,P10):學期審查(保留一年 / 刪除)、預設作品、用量統計、清理沒用到的檔案。
import { termOf, termRange, DAY } from '../../src/admin/terms.js';
import { newId } from '../lib/crypto.js';
import { json, fail, readJson } from '../lib/http.js';
import { requireAdmin } from './auth.js';
import { removeWorksFromConfigs } from './classrooms.js';
import { checkWorkForm, putWorkFiles, workKeys } from './works.js';
import { WORK_LIMITS as L } from '../../src/works/limits.js';
import { checkStorage, storageLimit, storageUsed } from '../lib/storage.js';

const WORK_RE = /^wrk_[A-Za-z0-9]{1,32}$/;
const YEAR = 365 * DAY;
export const REVIEW_MAX = 300;          // 一次批次最多幾件
export const ASSET_GRACE = DAY;         // 黑板圖片上傳後一天內不算「沒用到」(老師可能還沒按儲存)
export const R2_FREE_BYTES = 10 * 1024 ** 3;
const EFF = 'MAX(w.expires_at, COALESCE(w.keep_until, 0))';

/** GET /api/admin/works?term=114-1&teacher=…&classroom=…&status=…&expiry=soon|expired&kind=default|class&q=… */
export async function listWorks(req, env) {
  await requireAdmin(req, env);
  const p = new URL(req.url).searchParams, now = Date.now();
  const where = [], args = [];
  const term = p.get('term');
  if (term) { const r = termRange(term); if (!r) fail(400, 'bad_term', '學期格式錯誤(例:114-1)'); where.push('w.created_at >= ? AND w.created_at < ?'); args.push(...r); }
  if (p.get('teacher')) { where.push('c.teacher_id = ?'); args.push(p.get('teacher')); }
  if (p.get('classroom')) { where.push('w.classroom_id = ?'); args.push(p.get('classroom')); }
  const status = p.get('status');
  if (status) { if (!['pending', 'approved', 'rejected', 'hidden'].includes(status)) fail(400, 'bad_status', '狀態錯誤'); where.push('w.status = ?'); args.push(status); }
  const expiry = p.get('expiry');
  if (expiry === 'expired') { where.push(`${EFF} <= ?`); args.push(now); }
  else if (expiry === 'soon') { where.push(`${EFF} > ? AND ${EFF} <= ?`); args.push(now, now + 30 * DAY); }
  else if (expiry) fail(400, 'bad_expiry', '到期篩選錯誤');
  if (p.get('kind') === 'default') where.push('w.is_default = 1');
  else if (p.get('kind') === 'class') where.push('w.is_default = 0');
  const q = String(p.get('q') ?? '').trim().slice(0, 20);
  if (q) { where.push(`(w.title LIKE '%' || ? || '%' OR w.author_name LIKE '%' || ? || '%')`); args.push(q, q); }

  const { results } = await env.DB.prepare(`SELECT w.*, c.title AS classroom_title, c.teacher_id, t.display_name AS teacher_name, t.username
    FROM works w LEFT JOIN classrooms c ON c.id = w.classroom_id LEFT JOIN teachers t ON t.id = c.teacher_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${EFF}, w.created_at LIMIT 500`).bind(...args).all();
  const works = results.map(w => {
    const eff = Math.max(w.expires_at, w.keep_until ?? 0);
    return {
      id: w.id, title: w.title, status: w.status, rejectReason: w.reject_reason, isDefault: !!w.is_default,
      seat: w.seat || null, authorName: w.author_name, classroomId: w.classroom_id, classroomTitle: w.classroom_title,
      teacherId: w.teacher_id, teacherName: w.teacher_name, teacherUsername: w.username,
      tris: w.tris, bbox: JSON.parse(w.bbox), bytes: w.bytes_full + w.bytes_lod, createdAt: w.created_at, term: termOf(w.created_at).id,
      expiresAt: w.expires_at, keepUntil: w.keep_until, effectiveExpiry: eff,
      expiry: eff <= now ? 'expired' : eff - now <= 30 * DAY ? 'soon' : 'ok',
    };
  });

  // 篩選選項與提醒(不受篩選影響)
  const [{ results: all }, { results: teachers }, { results: rooms }] = await Promise.all([
    env.DB.prepare(`SELECT created_at, ${EFF.replace(/w\./g, '')} AS eff FROM works`).all(),
    env.DB.prepare('SELECT id, username, display_name FROM teachers ORDER BY created_at').all(),
    env.DB.prepare('SELECT c.id, c.title, c.teacher_id FROM classrooms c ORDER BY c.created_at').all(),
  ]);
  const terms = [...new Set([termOf(now).id, ...all.map(w => termOf(w.created_at).id)])].sort().reverse()
    .map(id => ({ id, label: termOf(termRange(id)[0]).label }));
  return json({
    works, now, truncated: results.length === 500,
    reminder: { soon: all.filter(w => w.eff > now && w.eff - now <= 30 * DAY).length, expired: all.filter(w => w.eff <= now).length },
    filters: {
      terms,
      teachers: teachers.map(t => ({ id: t.id, username: t.username, displayName: t.display_name })),
      classrooms: rooms.map(r => ({ id: r.id, title: r.title, teacherId: r.teacher_id })),
    },
  });
}

const ids = (v, what) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > REVIEW_MAX || !v.every(x => typeof x === 'string' && WORK_RE.test(x))) fail(400, 'bad_ids', `${what}:最多 ${REVIEW_MAX} 件,作品代號格式要正確`);
  return [...new Set(v)];
};
const inList = a => a.map(() => '?').join(',');
/** D1 一個查詢最多 100 個參數:分批跑。fn(part) 回傳 D1 結果;回傳所有結果。 */
async function chunked(arr, fn, size = 90) { const out = []; for (let i = 0; i < arr.length; i += size) out.push(await fn(arr.slice(i, i + size))); return out; }

/** 刪除作品:R2 檔案、D1 資料列,並從所有教室的櫃子 / 展示組拿掉(規格 8.6)。回傳 { deleted, configsUpdated }。 */
export async function deleteWorks(env, ctx, workIds) {
  if (!workIds.length) return { deleted: 0, configsUpdated: 0 };
  const found = (await chunked(workIds, part => env.DB.prepare(`SELECT id FROM works WHERE id IN (${inList(part)})`).bind(...part).all())).flatMap(r => r.results.map(x => x.id));
  if (!found.length) return { deleted: 0, configsUpdated: 0 };
  const keys = found.flatMap(workKeys);
  for (let i = 0; i < keys.length; i += 1000) await env.FILES.delete(keys.slice(i, i + 1000));
  await chunked(found, part => env.DB.prepare(`DELETE FROM works WHERE id IN (${inList(part)})`).bind(...part).run());
  const configsUpdated = await removeWorksFromConfigs(env, ctx, found, null);   // 所有教室(預設作品可能在任何教室)
  return { deleted: found.length, configsUpdated };
}

/** POST /api/admin/works/review { keep: [ids], delete: [ids] }:保留一年(從今天起算,不會縮短)/ 刪除。 */
export async function review(req, env, _id, ctx) {
  await requireAdmin(req, env);
  const b = await readJson(req);
  const keep = ids(b.keep, '保留'), del = ids(b.delete, '刪除');
  if (keep.some(id => del.includes(id))) fail(400, 'conflict', '同一件作品不能同時保留和刪除');
  if (!keep.length && !del.length) fail(400, 'empty', '沒有選作品');
  const now = Date.now();
  let kept = 0;
  if (keep.length) {
    const rs = await chunked(keep, part => env.DB.prepare(`UPDATE works SET keep_until = MAX(?, COALESCE(keep_until, 0)) WHERE id IN (${inList(part)})`).bind(now + YEAR, ...part).run());
    kept = rs.reduce((n, r) => n + r.meta.changes, 0);
  }
  const d = await deleteWorks(env, ctx, del);
  return json({ ok: true, kept, keepUntil: now + YEAR, ...d });
}

/** POST /api/admin/works/:id/default { isDefault }:把已核准的作品設為預設(所有教室能用、不顯示作者)/ 取消。 */
export async function setDefault(req, env, id, ctx) {
  await requireAdmin(req, env);
  const b = await readJson(req);
  if (typeof b.isDefault !== 'boolean') fail(400, 'bad_body', 'isDefault 必須是 true / false');
  const w = WORK_RE.test(id) ? await env.DB.prepare('SELECT w.*, c.teacher_id FROM works w LEFT JOIN classrooms c ON c.id = w.classroom_id WHERE w.id = ?').bind(id).first() : null;
  if (!w) fail(404, 'not_found', '找不到這件作品');
  if (b.isDefault && w.status !== 'approved') fail(409, 'not_approved', '只有已核准的作品能設為預設');
  if (!b.isDefault && !w.classroom_id) fail(409, 'no_owner', '這件預設作品沒有所屬教室(管理員上傳或教室已刪除),取消預設請改用刪除');
  await env.DB.prepare('UPDATE works SET is_default = ? WHERE id = ?').bind(b.isDefault ? 1 : 0, id).run();
  // 取消預設:其他老師的教室不能再用,從他們的櫃子拿掉;上傳教室的老師可以繼續用
  const configsUpdated = !b.isDefault && w.is_default ? await removeWorksFromConfigs(env, ctx, [id], null, { exceptTeacher: w.teacher_id }) : 0;
  return json({ ok: true, isDefault: b.isDefault, configsUpdated });
}

/** POST /api/admin/works(multipart:title, bbox, full, lod, thumb):管理員上傳預設作品(直接核准,沒有所屬教室)。 */
export async function uploadDefault(req, env) {
  await requireAdmin(req, env);
  if (Number(req.headers.get('Content-Length') ?? 0) > L.fullBytes + L.lodBytes + L.thumbBytes + 64 * 1024) fail(413, 'too_large', '檔案太大');
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) fail(415, 'multipart_required', '需要 multipart/form-data');
  let form; try { form = await req.formData(); } catch { fail(400, 'bad_form', '上傳資料格式錯誤'); }
  const { title, bbox, full, lod, thumb, fi } = await checkWorkForm(form);
  await checkStorage(env, full.byteLength + lod.byteLength + L.thumbBytes);
  const id = newId('wrk'), now = Date.now();
  await putWorkFiles(env, id, { full, lod, thumb });
  await env.DB.prepare(`INSERT INTO works (id, classroom_id, is_default, seat, author_name, title, status, tris, bytes_full, bytes_lod, bbox, created_at, approved_at, expires_at)
    VALUES (?, NULL, 1, 0, NULL, ?, 'approved', ?, ?, ?, ?, ?, ?, ?)`).bind(id, title, fi.tris, full.byteLength, lod.byteLength, JSON.stringify(bbox), now, now, now + YEAR).run();
  return json({ work: { id, title, isDefault: true, status: 'approved', tris: fi.tris } }, 201);
}

/** 列出 R2 某個前綴下的所有物件(分頁)。 */
async function listR2(env, prefix) {
  const out = [];
  let cursor;
  do {
    const r = await env.FILES.list({ prefix, cursor, limit: 1000 });
    out.push(...r.objects.map(o => ({ key: o.key, size: o.size, uploaded: new Date(o.uploaded).getTime() })));
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return out;
}

/** 找出沒用到的檔案:① 黑板圖片沒有出現在所屬教室的設定裡(上傳超過一天);② R2 裡沒有對應資料列的作品 / 黑板檔案。 */
async function findUnused(env, now = Date.now()) {
  const [{ results: assets }, { results: rooms }, { results: works }, worksR2, boardsR2] = await Promise.all([
    env.DB.prepare('SELECT id, classroom_id, bytes, created_at FROM board_assets').all(),
    env.DB.prepare('SELECT id, config FROM classrooms').all(),
    env.DB.prepare('SELECT id FROM works').all(),
    listR2(env, 'works/'), listR2(env, 'boards/'),
  ]);
  const cfg = new Map(rooms.map(r => [r.id, r.config]));
  const grace = env.ASSET_GRACE_MS !== undefined ? Number(env.ASSET_GRACE_MS) : ASSET_GRACE;   // 整合測試設成 3 秒
  const unusedAssets = assets.filter(a => now - a.created_at > grace && !(cfg.get(a.classroom_id) ?? '').includes(`"${a.id}"`));
  const workIds = new Set(works.map(w => w.id)), assetKeys = new Set(assets.map(a => `boards/${a.classroom_id}/${a.id}.webp`));
  // 上傳時先寫 R2 再寫 D1:剛上傳的檔案也給同樣的寬限時間,避免清理撞上進行中的上傳
  const orphanObjects = [...worksR2.filter(o => !workIds.has(o.key.split('/')[1])), ...boardsR2.filter(o => !assetKeys.has(o.key))].filter(o => now - o.uploaded > grace);
  return { unusedAssets, orphanObjects, worksR2, boardsR2 };
}

/** GET /api/admin/usage:全站用量。 */
export async function usage(req, env) {
  await requireAdmin(req, env);
  const now = Date.now(), month = now - 30 * DAY;
  const one = sql => env.DB.prepare(sql).first();
  const [teachers, classrooms, works, quiz, recent, perTeacher, u, used] = await Promise.all([
    one('SELECT COUNT(*) AS total, SUM(disabled = 0) AS active FROM teachers'),
    one('SELECT COUNT(*) AS total FROM classrooms'),
    env.DB.prepare(`SELECT status, is_default, COUNT(*) AS n, SUM(bytes_full + bytes_lod) AS bytes FROM works GROUP BY status, is_default`).all(),
    one('SELECT (SELECT COUNT(*) FROM quiz_runs) AS runs, (SELECT COUNT(*) FROM quiz_answers) AS answers'),
    env.DB.prepare(`SELECT (SELECT COUNT(*) FROM works WHERE created_at >= ?1) AS uploads, (SELECT COUNT(*) FROM quiz_runs WHERE started_at >= ?1) AS quizRuns,
      (SELECT COUNT(*) FROM classrooms WHERE updated_at >= ?1) AS activeClassrooms`).bind(month).first(),
    env.DB.prepare(`SELECT t.id, t.username, t.display_name, t.disabled,
        (SELECT COUNT(*) FROM classrooms c WHERE c.teacher_id = t.id) AS classrooms,
        (SELECT COUNT(*) FROM works w JOIN classrooms c ON c.id = w.classroom_id WHERE c.teacher_id = t.id AND w.is_default = 0) AS works,
        (SELECT COALESCE(SUM(w.bytes_full + w.bytes_lod), 0) FROM works w JOIN classrooms c ON c.id = w.classroom_id WHERE c.teacher_id = t.id AND w.is_default = 0) AS workBytes,
        (SELECT COALESCE(SUM(b.bytes), 0) FROM board_assets b JOIN classrooms c ON c.id = b.classroom_id WHERE c.teacher_id = t.id) AS boardBytes,
        (SELECT COUNT(*) FROM quiz_runs q JOIN classrooms c ON c.id = q.classroom_id WHERE c.teacher_id = t.id) AS quizRuns
      FROM teachers t ORDER BY t.created_at`).all(),
    findUnused(env, now),
    storageUsed(env.DB),
  ]);
  const byStatus = { pending: 0, approved: 0, rejected: 0, hidden: 0 };
  let defaults = 0;
  for (const r of works.results) { byStatus[r.status] = (byStatus[r.status] ?? 0) + r.n; if (r.is_default) defaults += r.n; }
  const sum = a => a.reduce((s, o) => s + o.size, 0);
  const r2 = { works: sum(u.worksR2), boards: sum(u.boardsR2), objects: u.worksR2.length + u.boardsR2.length };
  r2.total = r2.works + r2.boards;
  return json({
    now,
    teachers: { total: teachers.total, active: teachers.active ?? 0 },
    classrooms: classrooms.total,
    works: { ...byStatus, total: Object.values(byStatus).reduce((a, b) => a + b, 0), defaults },
    quiz,
    last30Days: recent,
    r2: { ...r2, freeBytes: R2_FREE_BYTES, ratio: r2.total / R2_FREE_BYTES },
    storage: { used, limit: storageLimit(env) },
    unused: {
      boardAssets: u.unusedAssets.length, boardAssetBytes: u.unusedAssets.reduce((s, a) => s + a.bytes, 0),
      orphanObjects: u.orphanObjects.length, orphanBytes: sum(u.orphanObjects),
    },
    perTeacher: perTeacher.results.map(t => ({ id: t.id, username: t.username, displayName: t.display_name, disabled: !!t.disabled,
      classrooms: t.classrooms, works: t.works, bytes: t.workBytes + t.boardBytes, quizRuns: t.quizRuns })),
  });
}

/** POST /api/admin/cleanup:刪除沒用到的黑板圖片(D1 + R2)與沒有資料列的 R2 檔案。 */
export async function cleanup(req, env) {
  await requireAdmin(req, env);
  const u = await findUnused(env);
  const keys = [...u.unusedAssets.map(a => `boards/${a.classroom_id}/${a.id}.webp`), ...u.orphanObjects.map(o => o.key)];
  for (let i = 0; i < keys.length; i += 1000) await env.FILES.delete(keys.slice(i, i + 1000));
  const aids = u.unusedAssets.map(a => a.id);
  await chunked(aids, part => env.DB.prepare(`DELETE FROM board_assets WHERE id IN (${inList(part)})`).bind(...part).run());
  return json({ ok: true, boardAssets: aids.length, orphanObjects: u.orphanObjects.length, bytes: u.unusedAssets.reduce((s, a) => s + a.bytes, 0) + u.orphanObjects.reduce((s, o) => s + o.size, 0) });
}
