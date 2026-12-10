// 自訂教具範例產生器(開發用,不打包):齒輪減速 + 曲柄滑塊,輸出 GLB 與 rig.json(docs/自訂教具規格.md)。
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
export { THREE };

const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1 });
function gear(r, teeth, t, color) {
  const s = new THREE.Shape(), m = r / teeth * 2, n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, k = i % 4, rr = k === 1 || k === 2 ? r + m * 0.9 : r - m * 0.9;
    i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const h = new THREE.Path(); h.absarc(0, 0, 0.006, 0, Math.PI * 2, true); s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 4 }); g.translate(0, 0, -t / 2);
  return new THREE.Mesh(g, mat(color));
}
const box = (w, h, d, color) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
const cyl = (r, h, color) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), mat(color));

export const PIV_A = [-0.1, 0.13, 0], PIV_B = [0.02, 0.13, 0], R = 0.03, L = 0.1;

export function build() {
  const root = new THREE.Group(); root.name = 'SampleAid';
  const base = new THREE.Group(); base.name = 'Base';
  const plate = box(0.36, 0.22, 0.012, '#6B4A33'); plate.position.set(0.0, 0.13, -0.02); base.add(plate);
  const foot = box(0.4, 0.02, 0.12, '#5A3A28'); foot.position.set(0, 0.01, 0.01); base.add(foot);
  const guide = box(0.12, 0.006, 0.03, '#8A8F94'); guide.position.set(0.02 + R + L - 0.02, 0.13 - 0.02, 0.032); base.add(guide);
  root.add(base);
  const a = gear(0.04, 16, 0.01, '#C08054'); a.name = 'Gear_A'; a.position.set(...PIV_A); a.position.z = 0.005; root.add(a);
  const b = gear(0.08, 32, 0.01, '#75A17B'); b.name = 'Gear_B'; b.position.set(...PIV_B); b.position.z = 0.005; b.rotation.z = Math.PI / 32; root.add(b);
  const crank = new THREE.Group(); crank.name = 'Crank';
  const arm = box(R + 0.016, 0.014, 0.006, '#DBBE62'); arm.position.set(R / 2, 0, 0); crank.add(arm);
  const pin = cyl(0.004, 0.02, '#D0D4D8'); pin.rotation.x = Math.PI / 2; pin.position.set(R, 0, 0.006); crank.add(pin);
  crank.position.set(PIV_B[0], PIV_B[1], 0.02); root.add(crank);
  const rod = box(L, 0.01, 0.005, '#DBBE62'); rod.name = 'Rod'; rod.geometry.translate(L / 2, 0, 0);
  rod.position.set(PIV_B[0] + R, PIV_B[1], 0.028); root.add(rod);
  const piston = box(0.04, 0.03, 0.025, '#4F79A6'); piston.name = 'Piston';
  piston.position.set(PIV_B[0] + R + L, PIV_B[1], 0.032); root.add(piston);
  return root;
}

export const RIG = {
  version: 1, title: '齒輪與曲柄滑塊',
  parts: [
    { id: 'a', node: 'Gear_A', label: '小齒輪', joint: { type: 'rotary', axis: [0, 0, 1], pivot: PIV_A } },
    { id: 'b', node: 'Gear_B', label: '大齒輪', joint: { type: 'rotary', axis: [0, 0, 1], pivot: PIV_B } },
    { id: 'crank', node: 'Crank', label: '曲柄', joint: { type: 'rotary', axis: [0, 0, 1], pivot: PIV_B } },
    { id: 'rod', node: 'Rod', label: '連桿', joint: { type: 'rod' } },
    { id: 'piston', node: 'Piston', label: '滑塊', joint: { type: 'slide', axis: [1, 0, 0], min: -0.07, max: 0.01 } },
  ],
  links: [
    { type: 'linear', from: 'a', to: 'b', ratio: -0.5 },
    { type: 'linear', from: 'b', to: 'crank', ratio: 1 },
    { type: 'sliderCrank', crank: 'crank', slider: 'piston', rod: 'rod', r: R, l: L },
  ],
  motor: { part: 'a', rpm: 20 },
  readouts: [{ part: 'a' }, { part: 'b' }, { part: 'piston' }],
};

export const exportGLB = root => new GLTFExporter().parseAsync(root, { binary: true });

// ---------------- 範例二:四連桿(曲柄搖桿,雨刷式)----------------
import { solve as solveFourBar } from '/src/kinematics/fourBar.js';
export const FB = { O2: [-0.06, 0.12, 0], O4: [0.04, 0.12, 0], r2: 0.03, r3: 0.1, r4: 0.07, crank0: 90 };
/** 兩點之間的桿(圓頭方條),放在世界座標。 */
function barBetween(a, b, w, t, z, color) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const g = new THREE.BoxGeometry(len + w, w, t); g.translate(len / 2, 0, 0);
  const m = new THREE.Mesh(g, mat(color));
  m.position.set(a[0], a[1], z); m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return m;
}
export function buildFourBar() {
  const { O2, O4, r2, r3, r4, crank0 } = FB, r1 = O4[0] - O2[0];
  const s = solveFourBar(r1, r2, r3, r4, crank0 * Math.PI / 180, 1);
  const A = [O2[0] + s.A.x, O2[1] + s.A.y], B = [O2[0] + s.B.x, O2[1] + s.B.y];
  const root = new THREE.Group(); root.name = 'FourBarAid';
  const base = new THREE.Group(); base.name = 'Base';
  const plate = box(0.3, 0.2, 0.012, '#6B4A33'); plate.position.set(-0.01, 0.12, -0.02); base.add(plate);
  const foot = box(0.34, 0.02, 0.1, '#5A3A28'); foot.position.set(-0.01, 0.01, 0.01); base.add(foot);
  for (const o of [O2, O4]) { const c = cyl(0.008, 0.03, '#8A8F94'); c.rotation.x = Math.PI / 2; c.position.set(o[0], o[1], 0); base.add(c); }
  root.add(base);
  const crank = barBetween(O2, A, 0.014, 0.006, 0.006, '#C08054'); crank.name = 'Crank'; root.add(crank);
  const coupler = barBetween(A, B, 0.012, 0.006, 0.014, '#DBBE62'); coupler.name = 'Coupler'; root.add(coupler);
  const rocker = barBetween(O4, B, 0.014, 0.006, 0.006, '#75A17B'); rocker.name = 'Rocker'; root.add(rocker);
  const arm = barBetween(O4, [O4[0], O4[1] + 0.13], 0.008, 0.004, 0.024, '#2E2E30'); arm.name = 'Wiper_Arm'; root.add(arm);
  return root;
}
export const RIG2 = {
  version: 1, title: '四連桿雨刷',
  parts: [
    { id: 'crank', node: 'Crank', label: '曲柄', joint: { type: 'rotary', axis: [0, 0, 1], pivot: FB.O2 } },
    { id: 'rocker', node: 'Rocker', label: '搖桿', joint: { type: 'rotary', axis: [0, 0, 1], pivot: FB.O4 } },
    { id: 'coupler', node: 'Coupler', label: '連桿', joint: { type: 'rod' } },
    { id: 'arm', node: 'Wiper_Arm', label: '雨刷', joint: { type: 'rotary', axis: [0, 0, 1], pivot: FB.O4 } },
  ],
  links: [
    { type: 'fourBar', crank: 'crank', rocker: 'rocker', coupler: 'coupler', r2: FB.r2, r3: FB.r3, r4: FB.r4, crank0: FB.crank0 },
    { type: 'linear', from: 'rocker', to: 'arm', ratio: 1 },
  ],
  motor: { part: 'crank', rpm: 30 },
  readouts: [{ part: 'crank' }, { part: 'rocker' }],
};
