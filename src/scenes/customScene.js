// 老師自訂場景(docs/自訂場景規格.md):純資料,不依賴 three。Worker、老師頁、前端共用。
// 自訂場景 = 一個 GLB 房間,取代工作坊的「外殼」(牆、地板、家具、裝飾)。
// 中央桌(教具)、黑板、作品櫃、三個站位仍由程式放在固定位置(工作坊的座標),房間要繞著它們蓋。
import { WORKBENCH, BOARD, CABINET, VIEWPOINTS } from './workshop/layout.js';

export const CUSTOM_SCENE_RE = /^sce_[A-Za-z0-9]{1,32}$/;

export const SCENE_LIMITS = Object.freeze({
  glbBytes: 25 * 1024 * 1024,
  tris: 200_000,
  materials: 40,             // 載入時同材質合併 → draw call 約等於材質數
  perTeacher: 5,
  title: 16,
});

/** 名稱以 GUIDE 開頭的節點(樣板的保留區方塊)載入時會被拿掉,老師可以直接在樣板上蓋房間。 */
export const GUIDE_RE = /^GUIDE/i;

/**
 * 保留區(公尺,原點 = 學生站立處地面,學生面向 −Z):房間的物件不要擋到這些盒子。
 * min / max 是軸對齊盒子的兩個角。樣板 GLB 與老師頁說明用同一份資料。
 */
const [bx, , bz] = WORKBENCH.center;
export const RESERVED = Object.freeze([
  { id: 'table', name: '中央桌與教具', min: [bx - 0.85, 0, bz - 0.5], max: [bx + 0.85, 1.75, bz + 0.5] },
  { id: 'board', name: '黑板', min: [BOARD.center[0] - BOARD.w / 2 - 0.1, BOARD.center[1] - BOARD.h / 2 - 0.15, BOARD.center[2] - 0.04], max: [BOARD.center[0] + BOARD.w / 2 + 0.1, BOARD.center[1] + BOARD.h / 2 + 0.1, BOARD.center[2] + 0.12] },
  { id: 'cabinet', name: '作品櫃', min: [CABINET.x0 - 0.02, 0, CABINET.z - CABINET.depth - 0.02], max: [CABINET.x1 + 0.02, CABINET.h + 0.02, CABINET.z] },
  ...Object.entries(VIEWPOINTS).map(([id, v]) => ({ id: `view_${id}`, name: { seat: '座位站位', board: '黑板前站位', gallery: '作品櫃前站位' }[id], min: [v.position[0] - 0.35, 0, v.position[2] - 0.35], max: [v.position[0] + 0.35, 1.9, v.position[2] + 0.35] })),
]);
/** 黑板掛的牆面 z(房間的前牆內側要在這裡)。 */
export const BOARD_WALL_Z = BOARD.center[2] - 0.04;

/** 檔案網址:scenesBase + id + '/model.glb'。 */
export function customSceneUrl(scenesBase, id) {
  return CUSTOM_SCENE_RE.test(id) ? `${scenesBase}${id}/model.glb` : null;
}

/** 整理標題:去掉控制字元、頭尾空白,最多 16 字;空白回傳 null。 */
export function cleanSceneTitle(raw) {
  const s = [...String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, SCENE_LIMITS.title).join(''); // eslint-disable-line no-control-regex
  return s || null;
}

/**
 * 粗略檢查單位與位置(只看 POSITION accessor 的 min/max 與節點縮放,不展開整棵樹的變換):
 * 回傳警告字串陣列(不擋上傳,老師頁顯示)。
 */
export function sceneWarnings(json) {
  const w = [];
  let ext = 0;
  for (const m of json.meshes ?? []) for (const p of m.primitives ?? []) {
    const a = json.accessors?.[p.attributes?.POSITION];
    if (a?.min && a?.max) ext = Math.max(ext, ...a.max.map((v, i) => Math.abs(v - a.min[i])));
  }
  const scale = Math.max(1, ...(json.nodes ?? []).map(n => Math.max(...(n.scale ?? [1, 1, 1]).map(Math.abs))));
  if (ext * scale > 200) w.push(`模型很大(約 ${Math.round(ext * scale)} 單位),單位可能是公分:請用公尺匯出`);
  if (ext * scale > 0 && ext * scale < 2) w.push('模型很小(不到 2 單位),單位可能不是公尺');
  return w;
}
