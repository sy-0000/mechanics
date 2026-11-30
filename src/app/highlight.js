// 射線 / 滑鼠指到可互動物件時「輕微提亮」(規格 v3 第 6.3 節):把物件的材質換成一份加了淡淡自發光的複本。
// 不改共用材質(教具整組共用一張圖集材質),不做動畫、不閃爍。複本共用原本的貼圖,釋放時不可 dispose 貼圖。
import * as THREE from 'three';

export const HIGHLIGHT = { color: '#FFF6E6', intensity: 0.07 };

export function createHighlighter() {
  const clones = new WeakMap();       // 原材質 → 提亮複本
  const active = new Map();           // mesh → 原材質(或材質陣列)
  const lift = m => {
    if (!m || !('emissive' in m)) return m;   // 只處理有 emissive 的材質(Standard / Lambert …)
    let c = clones.get(m);
    if (!c) {
      c = m.clone();
      c.emissive = new THREE.Color(HIGHLIGHT.color).multiplyScalar(HIGHLIGHT.intensity).add(m.emissive);
      c.userData = { ...m.userData, sharedMap: true, highlightOf: m };
      clones.set(m, c);
    }
    return c;
  };
  function meshesOf(obj) { const out = []; obj?.traverse(o => { if (o.isMesh) out.push(o); }); return out; }
  /** 把提亮的物件換成 objs(陣列,可空);不在清單的恢復原狀。 */
  function set(objs) {
    const want = new Set(objs.filter(Boolean).flatMap(meshesOf));
    for (const [mesh, orig] of active) if (!want.has(mesh)) { mesh.material = orig; active.delete(mesh); }
    for (const mesh of want) {
      if (active.has(mesh)) continue;
      active.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(lift) : lift(mesh.material);
    }
  }
  return { set, clear: () => set([]), get count() { return active.size; } };
}
