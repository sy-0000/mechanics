// 老師自訂教具(docs/自訂教具規格.md):上傳 GLB + rig.json、列出、刪除;檔案輸出。
// 只有自己的教室能用;刪除時從自己所有教室的教具清單移除並通知上課中的學生。
import { inspectGlb } from '../../src/works/glb.js';
import { validateRig, RIG_LIMITS as L } from '../../src/aids/customRig.js';
import { CUSTOM_AID_RE } from '../../src/net/classroomSchema.js';
import { newId } from '../lib/crypto.js';
import { json, fail } from '../lib/http.js';
import { checkStorage } from '../lib/storage.js';
import { requireTeacher } from './auth.js';
import { notifyLive } from './classrooms.js';

const pub = r => ({ id: r.id, title: r.title, bytes: r.bytes, tris: r.tris, createdAt: r.created_at });

/** POST /api/custom-aids(multipart:model = GLB、rig = rig.json 文字)。 */
export async function upload(req, env) {
  const t = await requireTeacher(req, env);
  if (Number(req.headers.get('Content-Length') ?? 0) > L.glbBytes + 128 * 1024) fail(413, 'too_large', `模型要小於 ${L.glbBytes / 1048576} MB`);
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) fail(415, 'multipart_required', '需要 multipart/form-data');
  let form; try { form = await req.formData(); } catch { fail(400, 'bad_form', '上傳資料格式錯誤'); }
  const f = form.get('model');
  if (!f || typeof f === 'string') fail(400, 'missing_file', '缺少模型(GLB)');
  if (f.size > L.glbBytes) fail(413, 'too_large', `模型要小於 ${L.glbBytes / 1048576} MB`);
  const glb = await f.arrayBuffer();
  const gi = inspectGlb(glb, { maxBytes: L.glbBytes });
  if (!gi.ok) fail(400, 'bad_model', gi.error);
  if (gi.tris > L.tris) fail(400, 'too_many_tris', `三角面太多(${gi.tris} 面,上限 ${L.tris})`);
  if (gi.drawCalls > L.drawCalls) fail(400, 'too_many_parts', `材質太多(${gi.drawCalls} 個,上限 ${L.drawCalls})`);
  let raw;
  try { raw = JSON.parse(String(form.get('rig') ?? '')); } catch { fail(400, 'bad_rig', 'rig.json 不是正確的 JSON'); }
  const v = validateRig(raw, gi.json);
  if (!v.ok) fail(400, 'bad_rig', 'rig.json 有錯', { errors: v.errors });
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM custom_aids WHERE teacher_id = ?').bind(t.id).first();
  if (n >= L.perTeacher) fail(409, 'too_many_aids', `每位老師最多 ${L.perTeacher} 個自訂教具`);
  await checkStorage(env, glb.byteLength);
  const id = newId('cus'), now = Date.now();
  await env.FILES.put(`aids/${id}/model.glb`, glb, { httpMetadata: { contentType: 'model/gltf-binary' } });
  const rig = { ...raw, title: v.rig.title };
  await env.DB.prepare('INSERT INTO custom_aids (id, teacher_id, title, rig, bytes, tris, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, t.id, v.rig.title, JSON.stringify(rig), glb.byteLength, gi.tris, now).run();
  return json({ aid: { id, title: v.rig.title, bytes: glb.byteLength, tris: gi.tris, createdAt: now } }, 201);
}

/** GET /api/custom-aids:自己的自訂教具。 */
export async function list(req, env) {
  const t = await requireTeacher(req, env);
  const { results } = await env.DB.prepare('SELECT * FROM custom_aids WHERE teacher_id = ? ORDER BY created_at DESC').bind(t.id).all();
  return json({ aids: results.map(pub), max: L.perTeacher });
}

/** DELETE /api/custom-aids/:id:刪檔、刪資料、從自己的教室清單移除。 */
export async function remove(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  const r = CUSTOM_AID_RE.test(id) ? await env.DB.prepare('SELECT id FROM custom_aids WHERE id = ? AND teacher_id = ?').bind(id, t.id).first() : null;
  if (!r) fail(404, 'not_found', '找不到這個自訂教具');
  await env.FILES.delete(`aids/${id}/model.glb`);
  await env.DB.prepare('DELETE FROM custom_aids WHERE id = ?').bind(id).run();
  const { results } = await env.DB.prepare('SELECT id, config, config_version FROM classrooms WHERE teacher_id = ?').bind(t.id).all();
  for (const c of results) {
    const cfg = JSON.parse(c.config);
    if (!(cfg.aids ?? []).includes(id)) continue;
    cfg.aids = cfg.aids.filter(a => a !== id);
    const res = await env.DB.prepare('UPDATE classrooms SET config = ?, config_version = config_version + 1, updated_at = ? WHERE id = ? AND config_version = ?')
      .bind(JSON.stringify(cfg), Date.now(), c.id, c.config_version).run();
    if (res.meta.changes) notifyLive(env, ctx, c.id, { type: 'config', configVersion: c.config_version + 1 });
  }
  return json({ ok: true });
}

/** 教室設定裡的 cus_ id 必須都是這位老師的;回傳 [{ id, title }]。 */
export async function ownedCustomAids(env, teacherId, ids) {
  const list = [...new Set(ids.filter(a => CUSTOM_AID_RE.test(a)))];
  if (!list.length) return [];
  const { results } = await env.DB.prepare(`SELECT id, title FROM custom_aids WHERE teacher_id = ? AND id IN (${list.map(() => '?').join(',')})`).bind(teacherId, ...list).all();
  return results.map(r => ({ id: r.id, title: r.title }));
}

/**
 * GET /files/aids/:id/model.glb | rig.json:公開(id 是隨機的,只會出現在使用它的教室設定裡)。
 * 模型不會被覆寫(改模型 = 刪掉重傳,新 id)→ 長快取;rig.json 短快取。
 */
export async function serveAid(req, env, id, file) {
  if (!CUSTOM_AID_RE.test(id) || !['model.glb', 'rig.json'].includes(file)) return new Response('not found', { status: 404 });
  const r = await env.DB.prepare('SELECT rig FROM custom_aids WHERE id = ?').bind(id).first();
  if (!r) return new Response('not found', { status: 404 });
  if (file === 'rig.json') return new Response(r.rig, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-Content-Type-Options': 'nosniff' } });
  const obj = await env.FILES.get(`aids/${id}/model.glb`);
  if (!obj) return new Response('not found', { status: 404 });
  return new Response(obj.body, { headers: { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', ETag: obj.httpEtag } });
}
