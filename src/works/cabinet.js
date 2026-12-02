// 作品櫃(規格 v3 第 8.5 節):櫃子上的作品一律顯示簡化版,4 層 × 3 件,每件前方一塊小名牌。
// 教室設定沒有選作品時,顯示場景自帶的 9 件裝飾作品(setDecor(true))。
import * as THREE from 'three';
import { cabinetSlots, fitScale } from './arrange.js';
import { createPlates } from './plates.js';

export function createWorksCabinet({ anchor, loader, catalog, setDecor, onPick }) {
  const root = new THREE.Group(); root.name = 'cabinetWorks'; anchor.add(root);
  const cab = anchor.userData;     // { width, depth, shelves(層板上緣), top }
  let items = [], plates = null, token = 0;

  function clear() {
    for (const it of items) root.remove(it.obj);
    items = [];
    if (plates) { root.remove(plates); plates.userData.dispose(); plates = null; }
  }

  async function show(list) {
    const my = ++token;
    const want = list.filter(id => catalog.has(id)).slice(0, 12);
    if (!want.length) { clear(); setDecor(true); return []; }
    const loaded = await Promise.all(want.map(id => loader.instance(id, 'lod').catch(e => { console.warn('[works] 載入失敗', id, e.message); return null; })));
    if (my !== token) return items.map(i => i.id);
    const ok = loaded.map((o, i) => o && { id: want[i], obj: o }).filter(Boolean);
    clear();
    setDecor(ok.length === 0);
    const slots = cabinetSlots(ok.length, { width: cab.width, depth: cab.depth, levels: cab.shelves, top: cab.top });
    const plateEntries = [];
    ok.forEach(({ id, obj }, i) => {
      const s = slots[i];
      obj.scale.setScalar(fitScale(obj.userData.bbox, { w: s.w, d: s.d, maxH: s.maxH }));
      obj.position.set(s.x, s.y, s.z);
      obj.rotation.y = (i % 3 - 1) * -0.18;                // 稍微轉向櫃子中央,比較自然
      obj.traverse(o => { if (o.isMesh) o.castShadow = false; });   // 櫃內不投影(省 draw call)
      obj.userData.touchable = { onTouch: () => onPick?.(id), noPoke: true };
      root.add(obj); items.push({ id, obj });
      plateEntries.push({ work: catalog.get(id), x: s.x, y: s.y, z: cab.depth / 2 - 0.06, w: 0.12, tilt: 0.35 });
    });
    if (ok.length) { plates = createPlates(plateEntries); root.add(plates); }
    return ok.map(o => o.id);
  }

  return {
    root, show,
    get ids() { return items.map(i => i.id); },
    stats() { return items.reduce((a, it) => ({ tris: a.tris + it.obj.userData.tris, drawCalls: a.drawCalls + it.obj.userData.drawCalls }), { tris: 0, drawCalls: 0 }); },
  };
}
