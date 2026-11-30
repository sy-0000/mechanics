// 教室 CRUD(規格 v3 第 5、12 節)。老師只能看到、改到自己的教室;別人的教室一律回 404(不洩漏是否存在)。
import DEFAULT_CLASSROOM from '../../src/scenes/workshop/default-classroom.json';
import { validateClassroom } from '../../src/net/classroomSchema.js';
import { randomCode, newId } from '../lib/crypto.js';
import { json, fail, readJson } from '../lib/http.js';
import { requireTeacher } from './auth.js';

export const MAX_CLASSROOMS = 10;

const summary = r => ({ id: r.id, code: r.code, scene: r.scene, title: r.title, configVersion: r.config_version, createdAt: r.created_at, updatedAt: r.updated_at });

async function own(env, teacher, id) {
  const r = await env.DB.prepare('SELECT * FROM classrooms WHERE id = ? AND teacher_id = ?').bind(id, teacher.id).first();
  if (!r) fail(404, 'not_found', '找不到這間教室');
  return r;
}

/** 驗證設定 + 櫃子 / 展示組的作品都必須是已核准(規格 8.4)。 */
async function checkConfig(env, cfg) {
  const v = validateClassroom(cfg);
  if (!v.ok) fail(400, 'invalid_config', '教室設定有錯', { errors: v.errors });
  const ids = [...new Set([...(cfg.cabinet ?? []), ...(cfg.showcase ?? []).flat()])];
  if (ids.length) {
    const { results } = await env.DB.prepare(`SELECT id FROM works WHERE status = 'approved' AND id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
    const ok = new Set(results.map(r => r.id)), bad = ids.filter(id => !ok.has(id));
    if (bad.length) fail(400, 'works_not_approved', '有作品不存在或還沒核准', { works: bad });
  }
}

/** 產生不重複的 6 碼教室代碼。 */
async function freshCode(env) {
  for (let i = 0; i < 10; i++) {
    const code = randomCode(6);
    if (!(await env.DB.prepare('SELECT 1 FROM classrooms WHERE code = ?').bind(code).first())) return code;
  }
  fail(503, 'code_exhausted', '暫時無法產生教室代碼,請再試一次');
}

/** 通知這間教室的 ClassroomLive(設定改了 / 教室刪了)。 */
export function notifyLive(env, ctx, classroomId, body) {
  const stub = env.LIVE.get(env.LIVE.idFromName(classroomId));
  const p = stub.fetch('https://live/internal', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }).catch(e => console.warn('notify failed', e));
  ctx?.waitUntil?.(p);
  return p;
}

export async function list(req, env) {
  const t = await requireTeacher(req, env);
  const { results } = await env.DB.prepare('SELECT * FROM classrooms WHERE teacher_id = ? ORDER BY updated_at DESC').bind(t.id).all();
  return json({ classrooms: results.map(summary), max: MAX_CLASSROOMS });
}

/** 建立:{ config? }(省略 = 複製預設教室;「複製」= 前端送現有教室的設定)。 */
export async function create(req, env) {
  const t = await requireTeacher(req, env);
  const b = await readJson(req);
  const cfg = b.config ?? structuredClone(DEFAULT_CLASSROOM);
  await checkConfig(env, cfg);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM classrooms WHERE teacher_id = ?').bind(t.id).first();
  if (n >= MAX_CLASSROOMS) fail(409, 'too_many_classrooms', `每位老師最多 ${MAX_CLASSROOMS} 間教室`);
  const id = newId('cls'), code = await freshCode(env), now = Date.now();
  await env.DB.prepare(`INSERT INTO classrooms (id, teacher_id, code, scene, title, config, config_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`)
    .bind(id, t.id, code, cfg.scene, cfg.title, JSON.stringify(cfg), now, now).run();
  return json({ classroom: { ...summary({ id, code, scene: cfg.scene, title: cfg.title, config_version: 1, created_at: now, updated_at: now }), config: cfg } }, 201);
}

export async function get(req, env, id) {
  const t = await requireTeacher(req, env);
  const r = await own(env, t, id);
  return json({ classroom: { ...summary(r), config: JSON.parse(r.config) } });
}

/** 儲存:{ config, version? }。帶 version 時必須等於目前版本(兩個分頁同時編輯不會互相覆蓋)。 */
export async function update(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  const r = await own(env, t, id);
  const b = await readJson(req);
  if (b.version !== undefined && b.version !== r.config_version) fail(409, 'version_conflict', '這間教室已經在別的地方被修改,請重新載入', { version: r.config_version });
  await checkConfig(env, b.config);
  const now = Date.now(), version = r.config_version + 1;
  const res = await env.DB.prepare(`UPDATE classrooms SET config = ?, scene = ?, title = ?, config_version = ?, updated_at = ? WHERE id = ? AND config_version = ?`)
    .bind(JSON.stringify(b.config), b.config.scene, b.config.title, version, now, id, r.config_version).run();
  if (!res.meta.changes) fail(409, 'version_conflict', '這間教室已經在別的地方被修改,請重新載入');
  notifyLive(env, ctx, id, { type: 'config', configVersion: version });
  return json({ classroom: { ...summary({ ...r, scene: b.config.scene, title: b.config.title, config_version: version, updated_at: now }), config: b.config } });
}

/** 刪除:還有學生作品(以這間教室上傳)時拒絕,作品要先處理(作品是全站共用的)。 */
export async function remove(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  await own(env, t, id);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM works WHERE classroom_id = ?').bind(id).first();
  if (n > 0) fail(409, 'has_works', `這間教室還有 ${n} 件學生作品,不能刪除`, { works: n });
  // 黑板圖片(R2 + 資料表)、測驗紀錄一起刪
  const { results: assets } = await env.DB.prepare('SELECT id FROM board_assets WHERE classroom_id = ?').bind(id).all();
  if (assets.length) await env.FILES.delete(assets.map(a => `boards/${id}/${a.id}.webp`));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM quiz_answers WHERE run_id IN (SELECT id FROM quiz_runs WHERE classroom_id = ?)').bind(id),
    env.DB.prepare('DELETE FROM quiz_runs WHERE classroom_id = ?').bind(id),
    env.DB.prepare('DELETE FROM board_assets WHERE classroom_id = ?').bind(id),
    env.DB.prepare('DELETE FROM classrooms WHERE id = ?').bind(id),
  ]);
  notifyLive(env, ctx, id, { type: 'deleted' });
  return json({ ok: true });
}

/** 重新產生教室代碼(舊代碼立刻失效;已在線上的學生不受影響)。 */
export async function newCode(req, env, id) {
  const t = await requireTeacher(req, env);
  await own(env, t, id);
  const code = await freshCode(env), now = Date.now();
  await env.DB.prepare('UPDATE classrooms SET code = ?, updated_at = ? WHERE id = ?').bind(code, now, id).run();
  return json({ code });
}
