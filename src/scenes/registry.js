// 場景清單(規格 v3 第 4 節,最多 5 個)。manifest 是純資料,場景程式用動態 import 才載入。
import { manifest as workshop } from './workshop/manifest.js';

export const MAX_SCENES = 5;
export const SCENES = {
  workshop: { manifest: workshop, load: () => import('./workshop/index.js') },
};
export const SCENE_IDS = Object.keys(SCENES);

/** 載入場景模組;不認得的 id 丟出錯誤。 */
export async function loadScene(id) {
  const s = SCENES[id];
  if (!s) throw new Error(`unknown scene ${id}`);
  return s.load();
}
