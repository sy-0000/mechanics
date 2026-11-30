// 工作坊場景:對外只暴露 manifest 與 createScene()。教室設定只透過 anchors 放東西。
import { createClassroom } from './classroom.js';
import DEFAULT_CLASSROOM from './default-classroom.json';
export { manifest } from './manifest.js';
export { DEFAULT_CLASSROOM };

/**
 * 建立場景。回傳教室 API(views、menu、board、update、render、dispose…),另外加上規格的三個錨點:
 * anchors.table(中央桌教具 / 作品掛載區)、anchors.board(黑板板面)、anchors.cabinet(作品櫃)。
 */
export async function createScene({ renderer, scene, camera, options = {} }) {
  const room = createClassroom({ renderer, scene, camera, options });
  const a = room.anchors;
  a.table = a.teachingAid;
  a.board = a.boardSurface;
  return room;
}
