// 教室設定的來源。P1:預設教室,或開發用 ?config=/路徑.json(同源靜態檔,驗證不過就退回預設)。
// P6 起改成用教室代碼抓 /api/join/:code。
import { validateClassroom } from '../net/classroomSchema.js';
import { SCENE_IDS } from '../scenes/registry.js';
import DEFAULT_CLASSROOM from '../scenes/workshop/default-classroom.json';

export { DEFAULT_CLASSROOM };

/** 只接受同源的絕對路徑(/xxx.json),不接受其他網域或 //host。 */
export function isSafeConfigPath(p) {
  return typeof p === 'string' && /^\/(?!\/)[\w\-./]*\.json$/.test(p) && !p.includes('..');
}

/** 驗證後回傳 { config, source, errors }。任何失敗都退回預設教室,畫面一定能起來。 */
export async function loadClassroomConfig({ path, fetchImpl = globalThis.fetch } = {}) {
  if (!path) return { config: DEFAULT_CLASSROOM, source: 'default', errors: [] };
  if (!isSafeConfigPath(path)) return { config: DEFAULT_CLASSROOM, source: 'default', errors: [{ path: '', msg: `不接受的設定路徑:${path}` }] };
  try {
    const res = await fetchImpl(path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const cfg = await res.json();
    const v = validateClassroom(cfg, { scenes: SCENE_IDS });
    if (!v.ok) return { config: DEFAULT_CLASSROOM, source: 'default', errors: v.errors };
    return { config: cfg, source: path, errors: [] };
  } catch (e) {
    return { config: DEFAULT_CLASSROOM, source: 'default', errors: [{ path: '', msg: `讀取失敗:${e.message}` }] };
  }
}

/** 決定一開始載入的教具:網址指定且在清單中 → 用它;'none' → 不載入;否則清單第一個。 */
export function initialAid(config, requested) {
  if (requested === 'none') return null;
  if (requested && config.aids.includes(requested)) return requested;
  return config.aids[0] ?? null;
}
