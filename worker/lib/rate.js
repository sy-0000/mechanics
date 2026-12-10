// 固定視窗限流(D1 表 rate_limits)。登入失敗每 IP 每分鐘 10 次;上傳每教室代碼每分鐘 10 次、每 IP 每分鐘 20 次(P7)。
import { fail } from './http.js';
export const WINDOW_MS = 60_000;
export const CLEANUP_CHANCE = 0.02;

/** 目前視窗已用次數 ≥ limit 時丟 429。 */
export async function checkRate(db, key, limit, now = Date.now()) {
  const w = now - (now % WINDOW_MS);
  const row = await db.prepare('SELECT window_start, count FROM rate_limits WHERE key = ?').bind(key).first();
  if (row && row.window_start === w && row.count >= limit) fail(429, 'rate_limited', '嘗試太多次,請一分鐘後再試', { retryAfter: Math.ceil((w + WINDOW_MS - now) / 1000) });
}
/** 計一次。 */
export async function hitRate(db, key, now = Date.now()) {
  const w = now - (now % WINDOW_MS);
  await db.prepare(`INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2`).bind(key, w).run();
  // 偶爾清掉過期的視窗,表不會無限長大
  if (Math.random() < CLEANUP_CHANCE) await db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(w).run();
}
