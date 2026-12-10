// 教室設定的來源。P1:預設教室,或開發用 ?config=/路徑.json(同源靜態檔,驗證不過就退回預設)。
// P6 起改成用教室代碼抓 /api/join/:code。
import { validateClassroom, migrateClassroom } from '../net/classroomSchema.js';
import { SCENE_IDS } from '../scenes/registry.js';
import DEFAULT_CLASSROOM from '../scenes/workshop/default-classroom.json';

export { DEFAULT_CLASSROOM };

/** 只接受同源的絕對路徑(/xxx.json),不接受其他網域或 //host。 */
export function isSafeConfigPath(p) {
  return typeof p === 'string' && /^\/(?!\/)[\w\-./]*\.json$/.test(p) && !p.includes('..');
}

const DEFAULT_ASSETS = '/files/boards/', DEFAULT_WORKS = '/files/works/', DEFAULT_AIDS = '/files/aids/', DEFAULT_SCENES = '/files/scenes/';
/** 開發用:設定檔資料夾的 scenes/(<id>/model.glb)。 */
export const scenesBaseFor = path => path.replace(/[^/]*$/, '') + 'scenes/';
/** 開發用:設定檔資料夾的 aids/(catalog.json + <id>/model.glb、rig.json)。 */
export const aidsBaseFor = path => path.replace(/[^/]*$/, '') + 'aids/';
/** 自訂教具資料(id → { id, title })。 */
export function customAidMap(list) {
  const m = new Map();
  for (const a of Array.isArray(list) ? list : []) if (a && /^cus_[A-Za-z0-9]{1,32}$/.test(a.id) && typeof a.title === 'string') m.set(a.id, { id: a.id, title: a.title.slice(0, 16) });
  return m;
}
/** 設定檔所在資料夾的 boards/(開發用範例:/samples/x.json → /samples/boards/)。 */
export const assetBaseFor = path => path.replace(/[^/]*$/, '') + 'boards/';
/** 開發用:設定檔資料夾的 works/(catalog.json + <id>/full.glb …)。P6 起作品資料由 /api/join 提供。 */
export const worksBaseFor = path => path.replace(/[^/]*$/, '') + 'works/';

/** 作品資料(id → { id, title, seat, author_name, bbox, … })。只收格式正確的 id。 */
export function catalogMap(list) {
  const m = new Map();
  for (const w of Array.isArray(list) ? list : []) if (w && /^wrk_[A-Za-z0-9]{1,32}$/.test(w.id)) m.set(w.id, w);
  return m;
}

/** 驗證後回傳 { config, source, errors, assetBase, worksBase, works }。任何失敗都退回預設教室,畫面一定能起來。 */
export async function loadClassroomConfig({ path, fetchImpl = globalThis.fetch } = {}) {
  const fallback = errors => ({ config: DEFAULT_CLASSROOM, source: 'default', errors, assetBase: DEFAULT_ASSETS, worksBase: DEFAULT_WORKS, works: new Map(), aidsBase: DEFAULT_AIDS, customAids: new Map(), scenesBase: DEFAULT_SCENES });
  if (!path) return fallback([]);
  if (!isSafeConfigPath(path)) return fallback([{ path: '', msg: `不接受的設定路徑:${path}` }]);
  try {
    const res = await fetchImpl(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const cfg = migrateClassroom(await res.json());
    const v = validateClassroom(cfg, { scenes: SCENE_IDS });
    if (!v.ok) return fallback(v.errors);
    const worksBase = worksBaseFor(path);
    let works = new Map();
    if ((cfg.cabinet?.length ?? 0) + (cfg.showcase?.length ?? 0) > 0) {
      try { const r = await fetchImpl(`${worksBase}catalog.json`); if (r.ok) works = catalogMap(await r.json()); } catch { /* 沒有作品資料:櫃子顯示裝飾作品 */ }
    }
    const aidsBase = aidsBaseFor(path);
    let customAids = new Map();
    if (cfg.aids.some(a => a.startsWith('cus_'))) {
      try { const r = await fetchImpl(`${aidsBase}catalog.json`); if (r.ok) customAids = customAidMap(await r.json()); } catch { /* 沒有資料:選單不顯示自訂教具 */ }
    }
    return { config: cfg, source: path, errors: [], assetBase: assetBaseFor(path), worksBase, works, aidsBase, customAids, scenesBase: scenesBaseFor(path) };
  } catch (e) {
    return fallback([{ path: '', msg: `讀取失敗:${e.message}` }]);
  }
}

/** 決定一開始載入的教具:網址指定且在清單中 → 用它;'none' → 不載入;否則清單第一個。 */
export function initialAid(config, requested) {
  if (requested === 'none') return null;
  if (requested && config.aids.includes(requested)) return requested;
  return config.aids[0] ?? null;
}

/**
 * 學生用教室代碼取得設定(GET /api/join/:code,規格 10、12)。
 * 回傳 { ok, status, message, joined };joined = { config, source:'join', classroom, assetBase, worksBase, works(Map), onlineSeats, errors }。
 */
export async function joinClassroom(code, { fetchImpl = globalThis.fetch } = {}) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!/^[A-HJ-KM-NP-Z2-9]{6}$/.test(c)) return { ok: false, status: 400, message: '教室代碼是 6 個英文字母或數字' };
  let res, data;
  try { res = await fetchImpl(`/api/join/${c}`); data = await res.json(); } catch { return { ok: false, status: 0, message: '連不上伺服器,請檢查網路' }; }
  if (!res.ok) return { ok: false, status: res.status, message: data?.message ?? (res.status === 404 ? '找不到這個教室代碼' : '暫時無法進入教室') };
  data.config = migrateClassroom(data.config);
  const v = validateClassroom(data.config, { scenes: SCENE_IDS });
  if (!v.ok) return { ok: false, status: 422, message: '教室設定有問題,請告訴老師', errors: v.errors };
  return { ok: true, status: 200, joined: {
    config: data.config, source: 'join', classroom: data.classroom, errors: [],
    assetBase: data.assetBase ?? DEFAULT_ASSETS, worksBase: data.worksBase ?? DEFAULT_WORKS,
    works: catalogMap(data.works), aidsBase: data.aidsBase ?? DEFAULT_AIDS, customAids: customAidMap(data.customAids), scenesBase: data.scenesBase ?? DEFAULT_SCENES, onlineSeats: Array.isArray(data.onlineSeats) ? data.onlineSeats : [],
  } };
}

/** 老師直接放上中央桌、但不在作品櫃 / 展示組的作品:補抓名牌資料(GET /api/join/:code/works?ids=…)。失敗回傳空陣列。 */
export async function fetchJoinWorks(code, ids, { fetchImpl = globalThis.fetch } = {}) {
  const c = String(code ?? '').trim().toUpperCase();
  const list = ids.filter(id => /^wrk_[A-Za-z0-9]{1,32}$/.test(id)).slice(0, 4);
  if (!list.length || !/^[A-HJ-KM-NP-Z2-9]{6}$/.test(c)) return [];
  try { const r = await fetchImpl(`/api/join/${c}/works?ids=${list.join(',')}`); if (!r.ok) return []; return [...catalogMap((await r.json()).works).values()]; } catch { return []; }
}
