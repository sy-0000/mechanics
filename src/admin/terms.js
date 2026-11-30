// 學期(台灣學制):上學期 8/1–1/31、下學期 2/1–7/31,以民國學年表示,例如「114-1」= 114 學年度上學期。
// 以台灣時間(UTC+8)計算。Worker 與管理頁共用。
const TW = 8 * 3600_000;

/** 時間(毫秒)→ { id:'114-1', year:114, half:1, label:'114 學年度上學期' }。 */
export function termOf(ms) {
  const d = new Date(ms + TW), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1;
  const year = (m >= 8 ? y : y - 1) - 1911, half = m >= 8 || m === 1 ? 1 : 2;
  return { id: `${year}-${half}`, year, half, label: `${year} 學年度${half === 1 ? '上' : '下'}學期` };
}

/** 學期 id → [開始, 結束) 毫秒(台灣時間)。 */
export function termRange(id) {
  const m = /^(\d{2,3})-([12])$/.exec(String(id));
  if (!m) return null;
  const y = Number(m[1]) + 1911, half = Number(m[2]);
  const start = half === 1 ? Date.UTC(y, 7, 1) : Date.UTC(y + 1, 1, 1);
  const end = half === 1 ? Date.UTC(y + 1, 1, 1) : Date.UTC(y + 1, 7, 1);
  return [start - TW, end - TW];
}

export const DAY = 86_400_000;
/** 作品的實際到期日:上傳日 + 365 天,學期審查「保留一年」後延長(keep_until)。 */
export const effectiveExpiry = w => Math.max(w.expires_at ?? 0, w.keep_until ?? 0);
/** 到期狀態:'expired'(已到期,只標記不自動刪)、'soon'(30 天內)、'ok'。 */
export function expiryState(w, now = Date.now()) {
  const e = effectiveExpiry(w);
  return e <= now ? 'expired' : e - now <= 30 * DAY ? 'soon' : 'ok';
}
