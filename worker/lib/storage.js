// 檔案總容量上限(R2 免費額度 10 GB,留 1 GB 給殘留檔案與誤差)。超過就拒絕新的上傳,其他功能照常。
// 用 D1 記錄的大小估算(不必每次上傳都列出 R2):作品 = 精細版 + 簡化版 + 縮圖(縮圖沒記大小,用上限估),黑板圖片照實記。
// 環境變數 STORAGE_LIMIT_BYTES 可以覆蓋(整合測試用)。
import { WORK_LIMITS as L } from '../../src/works/limits.js';
import { fail } from './http.js';

export const STORAGE_LIMIT_BYTES = 9 * 1024 ** 3;

export const storageLimit = env => env.STORAGE_LIMIT_BYTES !== undefined ? Number(env.STORAGE_LIMIT_BYTES) : STORAGE_LIMIT_BYTES;

/** 目前已用的估計位元組數。 */
export async function storageUsed(db) {
  const r = await db.prepare(`SELECT
      (SELECT COALESCE(SUM(bytes_full + bytes_lod), 0) + COUNT(*) * ?1 FROM works) AS works,
      (SELECT COALESCE(SUM(bytes), 0) FROM board_assets) AS boards,
      (SELECT COALESCE(SUM(bytes), 0) FROM custom_aids) AS aids,
      (SELECT COALESCE(SUM(bytes), 0) FROM custom_scenes) AS scenes`).bind(L.thumbBytes).first();
  return r.works + r.boards + r.aids + (r.scenes ?? 0);
}

/** 加上這次要上傳的 incoming 位元組後若超過上限,丟 507。 */
export async function checkStorage(env, incoming) {
  const limit = storageLimit(env), used = await storageUsed(env.DB);
  if (used + incoming > limit) fail(507, 'storage_full', '網站的檔案空間已滿,暫時不能上傳,請聯絡管理員', { used, limit });
}
