// 學生取得教室設定(規格 v3 第 10、12 節):GET /api/join/:code。
// 只給公開欄位:場景、標題、教具、黑板、櫃子、展示組、名冊(座號與名字);不含測驗(答案)。
// 另外附上櫃子 / 展示組作品的資料(預設作品不給作者)、檔案位置,以及目前在線的座號(選座號時提示「要接手嗎?」)。
import { json, fail, clientIp } from '../lib/http.js';
import { checkRate, hitRate } from '../lib/rate.js';

const CODE_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/;
export const JOIN_FAILS_PER_MIN = 20;

export async function join(req, env, rawCode) {
  const ip = clientIp(req), code = String(rawCode ?? '').toUpperCase();
  await checkRate(env.DB, `join:${ip}`, JOIN_FAILS_PER_MIN);            // 擋猜代碼:每 IP 每分鐘最多 20 次找不到
  const room = CODE_RE.test(code) ? await env.DB.prepare('SELECT id, code, title, config, config_version FROM classrooms WHERE code = ?').bind(code).first() : null;
  if (!room) { await hitRate(env.DB, `join:${ip}`); fail(404, 'not_found', '找不到這個教室代碼'); }
  const c = JSON.parse(room.config);
  const config = { schema: c.schema, scene: c.scene, title: c.title, aids: c.aids, boardPages: c.boardPages, cabinet: c.cabinet ?? [], showcase: c.showcase ?? [], roster: c.roster ?? [] };
  const ids = [...new Set([...config.cabinet, ...config.showcase.flat()])];
  let works = [];
  if (ids.length) {
    const { results } = await env.DB.prepare(`SELECT id, title, seat, author_name, bbox, is_default FROM works
      WHERE status = 'approved' AND (is_default = 1 OR classroom_id = ?) AND id IN (${ids.map(() => '?').join(',')})`).bind(room.id, ...ids).all();
    works = results.map(w => ({ id: w.id, title: w.title, bbox: JSON.parse(w.bbox), ...(w.is_default ? { isDefault: true } : { seat: w.seat, author_name: w.author_name ?? '' }) }));
  }
  let onlineSeats = [];
  try {
    const r = await env.LIVE.get(env.LIVE.idFromName(room.id)).fetch('https://live/internal', { method: 'POST', body: JSON.stringify({ type: 'online' }) });
    onlineSeats = (await r.json()).seats ?? [];
  } catch { /* 即時同步暫時不通:不影響進教室 */ }
  return json({
    classroom: { code: room.code, title: room.title, configVersion: room.config_version },
    config, works, onlineSeats,
    assetBase: `/files/boards/${room.id}/`, worksBase: '/files/works/',
  });
}
