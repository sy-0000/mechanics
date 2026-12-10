// 自訂場景範例 / 樣板產生器(開發用,不打包;docs/自訂場景規格.md)。
//  - buildTemplate():地板 + 保留區方塊(GUIDE_*,載入時會被拿掉)→ 老師在 Blender 打開,繞著方塊蓋房間。
//  - buildSample():一間簡單的「明亮工作室」範例房間。
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RESERVED, BOARD_WALL_Z } from '/src/scenes/customScene.js';

const mats = new Map();
// 同色同參數共用材質(GLB 裡材質少 → 載入後合併成少數 draw call)
const mat = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0, ...o })); return mats.get(k); };
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);

export function exportGLB(root) {
  return new Promise((res, rej) => new GLTFExporter().parse(root, res, rej, { binary: true }));
}

function guides(root) {
  const colors = { table: '#E07A3F', board: '#3F7FE0', cabinet: '#6FB34A' };
  for (const r of RESERVED) {
    const size = r.max.map((v, i) => v - r.min[i]);
    const m = box(...size, mat(colors[r.id] ?? '#D04A8C', { transparent: true, opacity: 0.35 }));
    m.name = `GUIDE_${r.id}`;
    m.position.set(...r.min.map((v, i) => v + size[i] / 2));
    root.add(m);
  }
}

export function buildTemplate() {
  const root = new THREE.Group(); root.name = 'SceneTemplate';
  const floor = box(8, 0.02, 8.4, mat('#B9B2A4')); floor.name = 'Floor'; floor.position.set(0, -0.01, 0.2); root.add(floor);
  const wall = box(8, 3, 0.1, mat('#E6E0D2')); wall.name = 'FrontWall'; wall.position.set(0, 1.5, BOARD_WALL_Z - 0.05); root.add(wall);
  guides(root);
  return root;
}

export function buildSample() {
  const root = new THREE.Group(); root.name = 'BrightStudio';
  const X0 = -4, X1 = 4, Z0 = BOARD_WALL_Z, Z1 = 3.72, H = 3.1;   // 後牆貼著作品櫃背板(z = 3.7)
  const W = X1 - X0, D = Z1 - Z0, zc = (Z0 + Z1) / 2;
  const wallM = mat('#EEE9DF', { roughness: 0.95 }), trimM = mat('#5E7C8A', { roughness: 0.6 });
  const floor = box(W, 0.04, D, mat('#C7A27A', { roughness: 0.7 })); floor.name = 'Floor'; floor.position.set(0, -0.02, zc); root.add(floor);
  const ceil = box(W, 0.04, D, mat('#F6F3EC')); ceil.name = 'Ceiling'; ceil.position.set(0, H + 0.02, zc); root.add(ceil);
  const front = box(W, H, 0.1, wallM); front.name = 'FrontWall'; front.position.set(0, H / 2, Z0 - 0.05); root.add(front);
  const back = box(W, H, 0.1, wallM); back.name = 'BackWall'; back.position.set(0, H / 2, Z1 + 0.05); root.add(back);
  const left = box(0.1, H, D, wallM); left.name = 'LeftWall'; left.position.set(X0 - 0.05, H / 2, zc); root.add(left);
  // 右牆:三扇大窗(窗面自發光,當作戶外天光)
  const right = new THREE.Group(); right.name = 'RightWall'; root.add(right);
  const winZ = [-2.2, 0.2, 2.6], winW = 1.8, sill = 0.8, winH = 1.7;
  const seg = (z0, z1, y0, y1) => { const m = box(0.1, y1 - y0, z1 - z0, wallM); m.position.set(X1 + 0.05, (y0 + y1) / 2, (z0 + z1) / 2); right.add(m); };
  let z = Z0;
  for (const wz of winZ) { seg(z, wz - winW / 2, 0, H); seg(wz - winW / 2, wz + winW / 2, 0, sill); seg(wz - winW / 2, wz + winW / 2, sill + winH, H); z = wz + winW / 2; }
  seg(z, Z1, 0, H);
  const sky = mat('#DDEBF5', { emissive: new THREE.Color('#DDEBF5'), emissiveIntensity: 1.4 });
  for (const wz of winZ) {
    const g = box(0.02, winH, winW, sky); g.name = 'Window'; g.position.set(X1 + 0.09, sill + winH / 2, wz); root.add(g);
    const f = box(0.06, 0.05, winW + 0.1, trimM); f.position.set(X1 - 0.01, sill, wz); root.add(f);
  }
  // 踢腳板
  const skirt = mat('#5E7C8A');
  for (const [w, d, x, zz] of [[W, 0.02, 0, Z0 + 0.01], [W, 0.02, 0, Z1 - 0.01], [0.02, D, X0 + 0.01, zc]]) { const s = box(w, 0.1, d, skirt); s.position.set(x, 0.05, zz); root.add(s); }
  // 天花燈條(自發光)
  const lamp = mat('#FFF6E4', { emissive: new THREE.Color('#FFF1D6'), emissiveIntensity: 2 });
  for (const lx of [-1.8, 1.8]) for (const lz of [-2, 0.6, 3]) { const l = box(0.25, 0.03, 1.4, lamp); l.name = 'Lamp'; l.position.set(lx, H - 0.02, lz); root.add(l); }
  // 左牆書架 + 盆栽
  const wood = mat('#8B6A4C', { roughness: 0.65 });
  const shelf = new THREE.Group(); shelf.name = 'Bookshelf'; shelf.position.set(X0 + 0.2, 0, -0.6); root.add(shelf);
  for (const y of [0.02, 0.6, 1.2, 1.8]) { const b = box(0.36, 0.03, 1.6, wood); b.position.set(0, y, 0); shelf.add(b); }
  for (const zz of [-0.79, 0.79]) { const s = box(0.36, 1.84, 0.03, wood); s.position.set(0, 0.92, zz); shelf.add(s); }
  const bookColors = ['#B4553E', '#3F6E8C', '#D9A441', '#5C8A5A', '#7A5C8C'];
  let i = 0;
  for (const y of [0.035, 0.615, 1.215]) for (let k = 0; k < 9; k++) { const h = 0.2 + ((i * 37) % 9) / 50; const b = box(0.22, h, 0.05, mat(bookColors[i++ % 5])); b.position.set(0.02, y + h / 2, -0.7 + k * 0.12 + (k > 5 ? 0.12 : 0)); shelf.add(b); }
  const pot = (x, zz, s) => {
    const g = new THREE.Group(); g.name = 'Plant'; g.position.set(x, 0, zz);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.12 * s, 0.32 * s, 16), mat('#C9744F')); p.position.y = 0.16 * s; g.add(p);
    const leaf = mat('#4E8A4B', { roughness: 0.9 });
    for (const [dx, dy, dz, r] of [[0, 0.62, 0, 0.26], [0.12, 0.5, 0.06, 0.18], [-0.1, 0.55, -0.08, 0.2]]) { const l = new THREE.Mesh(new THREE.IcosahedronGeometry(r * s, 1), leaf); l.position.set(dx * s, dy * s, dz * s); g.add(l); }
    root.add(g);
  };
  pot(X0 + 0.35, 1.0, 1.2); pot(X1 - 0.4, -3.3, 1.0); pot(-2.8, 3.3, 1.3);
  // 右後角:長桌 + 兩張椅子
  const table = new THREE.Group(); table.name = 'SideTable'; table.position.set(2.6, 0, 1.7); root.add(table);
  const top = box(0.8, 0.04, 1.6, wood); top.position.y = 0.74; table.add(top);
  for (const [dx, dz] of [[-0.35, -0.75], [0.35, -0.75], [-0.35, 0.75], [0.35, 0.75]]) { const l = box(0.04, 0.72, 0.04, trimM); l.position.set(dx, 0.36, dz); table.add(l); }
  for (const dz of [-0.4, 0.4]) { const c = box(0.4, 0.45, 0.4, mat('#E3B04B')); c.position.set(-0.65, 0.225, dz); table.add(c); }
  // 前牆兩側海報
  for (const [x, c] of [[-3.0, '#F2C46D'], [3.0, '#86B6D9']]) { const p = box(0.7, 1.0, 0.01, mat(c)); p.name = 'Poster'; p.position.set(x, 1.7, Z0 + 0.01); root.add(p); }
  return root;
}
