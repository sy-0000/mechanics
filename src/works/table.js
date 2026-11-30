// 中央桌的作品(規格 v3 第 6.2 節):1–4 件精細版,依件數排列、等比縮放、底部貼齊桌面,前方各一塊名牌。
// 每件放在一個轉盤上:射線 / 滑鼠拖曳繞垂直軸旋轉,放手後慢慢停下。
import * as THREE from 'three';
import { tableSlots, fitScale } from './arrange.js';
import { createPlates } from './plates.js';

const MAX_SPIN = 4;        // rad/s,放手後的最大轉速(避免轉太快不舒服)
const DECAY = 1.6;         // 1/s,轉速衰減

export function createWorksTable({ anchor, loader, catalog }) {
  const root = new THREE.Group(); root.name = 'tableWorks'; anchor.add(root);
  let ids = [], items = [], plates = null, token = 0;

  function clear() {
    for (const it of items) root.remove(it.base);
    items = [];
    if (plates) { root.remove(plates); plates.userData.dispose(); plates = null; }
  }

  /** 顯示這些作品(依順序)。回傳 Promise(載入完成並換上後 resolve 成實際顯示的 id)。 */
  async function show(list) {
    const my = ++token;
    const want = list.filter(id => catalog.has(id)).slice(0, 4);
    const loaded = await Promise.all(want.map(id => loader.instance(id, 'full').catch(e => { console.warn('[works] 載入失敗', id, e.message); return null; })));
    if (my !== token) return ids;                         // 期間又換了別組
    const ok = loaded.map((o, i) => o && { id: want[i], obj: o }).filter(Boolean);
    clear();
    const slots = tableSlots(ok.length);
    const plateEntries = [];
    ok.forEach(({ id, obj }, i) => {
      const s = slots[i], k = fitScale(obj.userData.bbox, s);
      const base = new THREE.Group(); base.name = `turntable:${id}`;
      base.position.set(s.x, 0, s.z); base.rotation.x = -Math.PI / 2;   // 本地 +Z = 世界向上(rotary 的轉軸)
      const spinner = new THREE.Group(); base.add(spinner);
      const holder = new THREE.Group(); holder.rotation.x = Math.PI / 2; spinner.add(holder);
      obj.scale.setScalar(k); holder.add(obj);
      const it = { id, base, spinner, obj, vel: 0, held: false, lastT: 0 };
      obj.userData.grabbable = {
        type: 'rotary', pivot: base,
        onGrab: () => { it.held = true; it.vel = 0; it.lastT = performance.now(); },
        onRotate: d => {
          spinner.rotation.z += d;
          const now = performance.now(), dt = Math.max(1, now - it.lastT) / 1000; it.lastT = now;
          it.vel = THREE.MathUtils.lerp(it.vel, THREE.MathUtils.clamp(d / dt, -MAX_SPIN, MAX_SPIN), 0.5);
        },
        onRelease: () => { it.held = false; if (performance.now() - it.lastT > 120) it.vel = 0; },
      };
      root.add(base); items.push(it);
      plateEntries.push({ work: catalog.get(id), x: s.x, y: 0, z: s.z + s.size / 2 + 0.035, w: ok.length === 1 ? 0.18 : 0.15 });
    });
    if (ok.length) { plates = createPlates(plateEntries); root.add(plates); }
    ids = ok.map(o => o.id);
    return ids;
  }

  function update(dt) {
    for (const it of items) {
      if (it.held || !it.vel) continue;
      it.spinner.rotation.z += it.vel * dt;
      it.vel *= Math.exp(-DECAY * dt);
      if (Math.abs(it.vel) < 0.02) it.vel = 0;
    }
  }

  return {
    root, show, update,
    clear() { token++; clear(); ids = []; },
    get ids() { return ids.slice(); },
    get moving() { return items.some(it => it.held || it.vel); },
    /** 量測用:桌上作品的三角面與 draw call(精細版)。 */
    stats() { return items.reduce((a, it) => ({ tris: a.tris + it.obj.userData.tris, drawCalls: a.drawCalls + it.obj.userData.drawCalls }), { tris: 0, drawCalls: 0 }); },
  };
}
