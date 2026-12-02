// 黑板圖片上傳(規格 v3 第 7、12 節):老師在瀏覽器把圖片縮到分區比例、加粉筆灰濾鏡、轉 WebP(src/app/boardImage.js)後上傳。
// 伺服器再檢查一次:擁有者、WebP 檔頭、≤ 2 MB、每間教室最多 60 張、網站總容量上限(lib/storage.js)。R2 路徑 boards/<classroomId>/<assetId>.webp。
import { isWebp } from '../../src/works/glb.js';
import { newId } from '../lib/crypto.js';
import { json, fail } from '../lib/http.js';
import { requireTeacher } from './auth.js';
import { checkStorage } from '../lib/storage.js';

export const BOARD_ASSET_MAX_BYTES = 2 * 1024 * 1024;
export const BOARD_ASSETS_PER_CLASSROOM = 60;

export async function uploadBoardAsset(req, env, id) {
  const t = await requireTeacher(req, env);
  const room = await env.DB.prepare('SELECT id FROM classrooms WHERE id = ? AND teacher_id = ?').bind(id, t.id).first();
  if (!room) fail(404, 'not_found', '找不到這間教室');
  if (Number(req.headers.get('Content-Length') ?? 0) > BOARD_ASSET_MAX_BYTES + 16 * 1024) fail(413, 'too_large', '圖片要小於 2 MB');
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) fail(415, 'multipart_required', '需要 multipart/form-data');
  let form; try { form = await req.formData(); } catch { fail(400, 'bad_form', '上傳資料格式錯誤'); }
  const f = form.get('file');
  if (!f || typeof f === 'string') fail(400, 'missing_file', '缺少圖片');
  if (f.size > BOARD_ASSET_MAX_BYTES) fail(413, 'too_large', '圖片要小於 2 MB');
  const buf = await f.arrayBuffer();
  if (!isWebp(buf)) fail(400, 'bad_image', '圖片必須先在瀏覽器轉成 WebP');
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM board_assets WHERE classroom_id = ?').bind(id).first();
  if (n >= BOARD_ASSETS_PER_CLASSROOM) fail(409, 'too_many_assets', `每間教室最多 ${BOARD_ASSETS_PER_CLASSROOM} 張黑板圖片`);
  await checkStorage(env, buf.byteLength);
  const asset = newId('brd');
  await env.FILES.put(`boards/${id}/${asset}.webp`, buf, { httpMetadata: { contentType: 'image/webp' } });
  await env.DB.prepare('INSERT INTO board_assets (id, classroom_id, bytes, created_at) VALUES (?, ?, ?, ?)').bind(asset, id, buf.byteLength, Date.now()).run();
  return json({ asset, url: `/files/boards/${id}/${asset}.webp`, bytes: buf.byteLength }, 201);
}
