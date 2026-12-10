// 老師自訂場景(docs/自訂場景規格.md):上傳房間 GLB、列出、刪除;檔案輸出。
// 只有自己的教室能用;刪除時把用到它的教室改回工作坊,並通知上課中的學生。
import { inspectGlb } from '../../src/works/glb.js';
import { SCENE_LIMITS as L, CUSTOM_SCENE_RE, cleanSceneTitle, sceneWarnings } from '../../src/scenes/customScene.js';
import { newId } from '../lib/crypto.js';
import { json, fail } from '../lib/http.js';
import { checkStorage } from '../lib/storage.js';
import { requireTeacher } from './auth.js';
import { notifyLive } from './classrooms.js';

const pub = r => ({ id: r.id, title: r.title, bytes: r.bytes, tris: r.tris, createdAt: r.created_at });

/** POST /api/custom-scenes(multipart:model = GLB、title = 名稱)。 */
export async function upload(req, env) {
  const t = await requireTeacher(req, env);
  if (Number(req.headers.get('Content-Length') ?? 0) > L.glbBytes + 64 * 1024) fail(413, 'too_large', `模型要小於 ${L.glbBytes / 1048576} MB`);
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) fail(415, 'multipart_required', '需要 multipart/form-data');
  let form; try { form = await req.formData(); } catch { fail(400, 'bad_form', '上傳資料格式錯誤'); }
  const title = cleanSceneTitle(form.get('title'));
  if (!title) fail(400, 'bad_title', '請填場景名稱');
  const f = form.get('model');
  if (!f || typeof f === 'string') fail(400, 'missing_file', '缺少模型(GLB)');
  if (f.size > L.glbBytes) fail(413, 'too_large', `模型要小於 ${L.glbBytes / 1048576} MB`);
  const glb = await f.arrayBuffer();
  const gi = inspectGlb(glb, { maxBytes: L.glbBytes });
  if (!gi.ok) fail(400, 'bad_model', gi.error);
  if (gi.tris > L.tris) fail(400, 'too_many_tris', `三角面太多(${gi.tris} 面,上限 ${L.tris})`);
  const mats = (gi.json.materials ?? []).length;
  if (mats > L.materials) fail(400, 'too_many_materials', `材質太多(${mats} 個,上限 ${L.materials}):同樣顏色的物件請共用材質`);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM custom_scenes WHERE teacher_id = ?').bind(t.id).first();
  if (n >= L.perTeacher) fail(409, 'too_many_scenes', `每位老師最多 ${L.perTeacher} 個自訂場景`);
  await checkStorage(env, glb.byteLength);
  const id = newId('sce'), now = Date.now();
  await env.FILES.put(`scenes/${id}/model.glb`, glb, { httpMetadata: { contentType: 'model/gltf-binary' } });
  await env.DB.prepare('INSERT INTO custom_scenes (id, teacher_id, title, bytes, tris, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, t.id, title, glb.byteLength, gi.tris, now).run();
  return json({ scene: { id, title, bytes: glb.byteLength, tris: gi.tris, createdAt: now }, warnings: sceneWarnings(gi.json) }, 201);
}

/** GET /api/custom-scenes:自己的自訂場景。 */
export async function list(req, env) {
  const t = await requireTeacher(req, env);
  const { results } = await env.DB.prepare('SELECT * FROM custom_scenes WHERE teacher_id = ? ORDER BY created_at DESC').bind(t.id).all();
  return json({ scenes: results.map(pub), max: L.perTeacher });
}

/** DELETE /api/custom-scenes/:id:刪檔、刪資料;用到它的教室改回工作坊。 */
export async function remove(req, env, id, ctx) {
  const t = await requireTeacher(req, env);
  const r = CUSTOM_SCENE_RE.test(id) ? await env.DB.prepare('SELECT id FROM custom_scenes WHERE id = ? AND teacher_id = ?').bind(id, t.id).first() : null;
  if (!r) fail(404, 'not_found', '找不到這個自訂場景');
  await env.FILES.delete(`scenes/${id}/model.glb`);
  await env.DB.prepare('DELETE FROM custom_scenes WHERE id = ?').bind(id).run();
  const { results } = await env.DB.prepare('SELECT id, config, config_version FROM classrooms WHERE teacher_id = ? AND scene = ?').bind(t.id, id).all();
  for (const c of results) {
    const cfg = { ...JSON.parse(c.config), scene: 'workshop' };
    const res = await env.DB.prepare('UPDATE classrooms SET config = ?, scene = ?, config_version = config_version + 1, updated_at = ? WHERE id = ? AND config_version = ?')
      .bind(JSON.stringify(cfg), 'workshop', Date.now(), c.id, c.config_version).run();
    if (res.meta.changes) notifyLive(env, ctx, c.id, { type: 'config', configVersion: c.config_version + 1 });
  }
  return json({ ok: true, reset: results.length });
}

/** 教室設定的 sce_ 場景必須是這位老師的。 */
export async function ownsScene(env, teacherId, id) {
  if (!CUSTOM_SCENE_RE.test(id)) return false;
  return !!(await env.DB.prepare('SELECT id FROM custom_scenes WHERE id = ? AND teacher_id = ?').bind(id, teacherId).first());
}

/** GET /files/scenes/:id/model.glb:公開(id 隨機;模型不會被覆寫 → 長快取)。 */
export async function serveScene(req, env, id, file) {
  if (!CUSTOM_SCENE_RE.test(id) || file !== 'model.glb') return new Response('not found', { status: 404 });
  const obj = await env.FILES.get(`scenes/${id}/model.glb`);
  if (!obj) return new Response('not found', { status: 404 });
  return new Response(obj.body, { headers: { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', ETag: obj.httpEtag } });
}
