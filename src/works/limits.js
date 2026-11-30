// 作品上傳限制(規格 v3 第 8.2、8.3 節)。瀏覽器(上傳前處理)與 Worker(伺服器端再檢查一次)共用。
export const WORK_LIMITS = Object.freeze({
  originalBytes: 5 * 1024 * 1024,   // 學生選的原始檔
  fullBytes: 5 * 1024 * 1024,       // 處理後的精細版
  lodBytes: 512 * 1024,             // 簡化版(規格約 0.2 MB,留餘裕)
  thumbBytes: 256 * 1024,           // 縮圖 512 × 512 WebP
  tris: 50000,
  lodTris: 3000,
  drawCalls: 8,                     // 精細版依材質合併後
  lodDrawCalls: 2,                  // 簡化版(作品櫃 12 件 ≤ 24 draw calls)
  texture: 2048,
  lodTexture: 512,
  thumb: 512,
  perStudent: 3,                    // 每位學生每間教室(等待中 + 已核准)
  title: 16,
  bboxMax: 10,                      // 公尺;處理時已換算單位
  rejectReason: 60,
});
export const WORK_FILES = Object.freeze({ full: 'full.glb', lod: 'lod.glb', thumb: 'thumb.webp' });
export const WORK_TYPES = Object.freeze({ 'full.glb': 'model/gltf-binary', 'lod.glb': 'model/gltf-binary', 'thumb.webp': 'image/webp' });

/** 作品名稱清理:去掉 HTML 與控制字元,最多 16 字。 */
export function cleanTitle(raw) {
  if (typeof raw !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return [...raw.replace(/<[^>]*>/g, '').replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').trim()].slice(0, WORK_LIMITS.title).join('');
}
