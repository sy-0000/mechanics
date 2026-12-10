// 學生取得教室設定(規格 v3 第 10、12 節):GET /api/join/:code。
// 只給公開欄位:場景、標題、教具、黑板、櫃子、展示組、名冊(座號與名字);不含測驗(答案)。
// 另外附上櫃子 / 展示組作品的資料(預設作品不給作者)、檔案位置,以及目前在線的座號(選座號時提示「要接手嗎?」)。
import { json, fail, clientIp } from '../lib/http.js';
import { checkRate, hitRate } from '../lib/rate.js';
import { migrateClassroom } from '../../src/net/classroomSchema.js';
import { ownedCustomAids } from './customAids.js';

const CODE_RE = /^[A-HJ-KM-NP-Z2-9]{6}$/;
export const JOIN_FAILS_PER_MIN = 20;

export async function join(req, env, rawCode) {
  const ip = clientIp(req), code = String(rawCode ?? '').toUpperCase();
  await checkRate(env.DB, `join:${ip}`, JOIN_FAILS_PER_MIN);            // 擋猜代碼:每 IP 每分鐘最多 20 次找不到
  const room = CODE_RE.test(code) ? await env.DB.prepare('SELECT id, teacher_id, code, title, config, config_version FROM classrooms WHERE code = ?').bind(code).first() : null;
  if (!room) { await hitRate(env.DB, `join:${ip}`); fail(404, 'not_found', '找不到這個教室代碼'); }
  const c = migrateClassroom(JSON.parse(room.config));
  const config = { schema: c.schema, scene: c.scene, title: c.title, aids: c.aids, boardPages: c.boardPages, cabinet: c.cabinet ?? [], showcase: c.showcase ?? [], roster: c.roster ?? [] };
  const ids = [...new Set([...config.cabinet, ...config.showcase.flat()])];
  const works = await worksFor(env, room, ids);
  const customAids = await ownedCustomAids(env, room.teacher_id, config.aids);
  let onlineSeats = [];
  try {
    const r = await env.LIVE.get(env.LIVE.idFromName(room.id)).fetch('https://live/internal', { method: 'POST', body: JSON.stringify({ type: 'online' }) });
    onlineSeats = (await r.json()).seats ?? [];
  } catch { /* 即時同步暫時不通:不影響進教室 */ }
  return json({
    classroom: { code: room.code, title: room.title, configVersion: room.config_version },
    config, works, customAids, onlineSeats,
    assetBase: `/files/boards/${room.id}/`, worksBase: '/files/works/', aidsBase: '/files/aids/', scenesBase: '/files/scenes/',
  });
}

/** 這位老師的教室的已核准作品 + 預設作品(依 id);別班作品附班級名稱,預設作品不給作者。 */
async function worksFor(env, room, ids) {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT w.id, w.title, w.seat, w.author_name, w.bbox, w.is_default, w.classroom_id, c.title AS class_title FROM works w
    LEFT JOIN classrooms c ON c.id = w.classroom_id
    WHERE w.status = 'approved' AND (w.is_default = 1 OR c.teacher_id = ?) AND w.id IN (${ids.map(() => '?').join(',')})`).bind(room.teacher_id, ...ids).all();
  return results.map(w => ({ id: w.id, title: w.title, bbox: JSON.parse(w.bbox),
    ...(w.is_default ? { isDefault: true } : { seat: w.seat, author_name: w.author_name ?? '', ...(w.classroom_id !== room.id ? { class_title: w.class_title } : {}) }) }));
}

const WORK_RE = /^wrk_[A-Za-z0-9]{1,32}$/;
/**
 * GET /api/join/:code/works?ids=wrk_a,wrk_b:老師上課時直接把「不在作品櫃 / 展示組」的已核准作品放上中央桌,
 * 學生端用這個取得那幾件的名牌資料(最多 4 件;只回這位老師的已核准作品與預設作品)。
 */
export async function joinWorks(req, env, rawCode) {
  const ip = clientIp(req), code = String(rawCode ?? '').toUpperCase();
  await checkRate(env.DB, `join:${ip}`, JOIN_FAILS_PER_MIN);
  const room = CODE_RE.test(code) ? await env.DB.prepare('SELECT id, teacher_id FROM classrooms WHERE code = ?').bind(code).first() : null;
  if (!room) { await hitRate(env.DB, `join:${ip}`); fail(404, 'not_found', '找不到這個教室代碼'); }
  const ids = [...new Set((new URL(req.url).searchParams.get('ids') ?? '').split(',').filter(x => WORK_RE.test(x)))].slice(0, 4);
  return json({ works: await worksFor(env, room, ids) });
}
