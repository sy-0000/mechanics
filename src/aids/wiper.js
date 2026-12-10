// 示範一 雨刷(四連桿,曲柄搖桿)。
// 一面固定的擋風玻璃(布滿水滴),前面是可以移動的雨刷機構:
//   - 一個按鈕:馬達開 / 關,曲柄轉圈 → 連桿 → 搖桿帶著雨刷臂來回擺。
//   - 兩個滑桿:底座的滑塊左右移、立柱上的把手上下移,把雨刷對準玻璃還沒擦到的地方。
//   - 刷片掃過的水滴會被擦掉;整面玻璃擦乾淨 → 徽章。「下雨」按鈕重新灑水。
// 桿長固定(預設尺寸,曲柄搖桿),整組機構放大 K 倍。
import * as THREE from 'three';
import { getKit, geo, SEM, N, codePlate } from './kit.js';
import { createButton, createDisplay } from './parts.js';
import { DEG, solve, rockerLimits, searchWiperDefault } from '../kinematics/fourBar.js';
import { THRESHOLDS } from '../teach/thresholds.js';
import { sfx, motorStart, motorStop, motorSet } from '../audio/sfx.js';

const T = THRESHOLDS.wiper;
const CM = 0.01;
const K = 1.5;                                   // 機構放大倍率
const ARM = 0.155, BLADE_IN = 0.06;              // 雨刷臂長、刷片內緣(未放大)
/** 玻璃(教具座標,公尺):直立在底座後方。 */
export const GLASS = { x0: -0.19, x1: 0.23, y0: 0.2, y1: 0.42, z: -0.16 };
/** 雨刷軸心(搖桿軸)可以移動的範圍:在這個範圍內,玻璃上每一點都刷得到(見 tests/wiper.test.js)。 */
export const PIVOT_RANGE = { x: [-0.06, 0.3], y: [0.04, 0.24] };
const ZA = GLASS.z + 0.022;                      // 雨刷臂所在的平面(玻璃前面)
const SPEED = 2.2;                               // 馬達轉速(rad/s)

// 預設尺寸:依條件搜尋;找不到就用備案
export const WIPER_DIMS = searchWiperDefault(T) ?? { ...T.fallback };
const LIM0 = rockerLimits(WIPER_DIMS.d, WIPER_DIMS.a, WIPER_DIMS.b, WIPER_DIMS.c);
/** 雨刷臂相對搖桿的安裝角:讓擺動範圍置中在正上方。 */
export const ARM_OFFSET = 90 * DEG - (LIM0.theta41 + LIM0.theta42) / 2;
/** 雨刷臂的擺動範圍(弧度,0 = 水平向右)。 */
export const SWEEP = [Math.min(LIM0.theta41, LIM0.theta42) + ARM_OFFSET, Math.max(LIM0.theta41, LIM0.theta42) + ARM_OFFSET];
export const BLADE = [BLADE_IN * K, ARM * K];   // 刷片在玻璃上掃過的半徑範圍(公尺)

/** 水滴位置(玻璃座標 0–1,固定亂數):格點加抖動,整面都有。 */
export function makeDrops(cols = 16, rows = 8) {
  let seed = 13; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    out.push({ u: (i + 0.15 + rnd() * 0.7) / cols, v: (j + 0.15 + rnd() * 0.7) / rows, r: 4 + rnd() * 7, s: rnd() });
  }
  return out;
}

export async function createAid(ctx) {
  const kit = getKit();
  const root = new THREE.Group();
  const { d, a, b, c } = WIPER_DIMS;
  const S = { theta: 200 * DEG, motor: false, px: 0.05, py: 0.12, prevArm: null, wiped: 0, lastMove: -1, redraw: 0 };
  const drops = makeDrops();
  const GW = GLASS.x1 - GLASS.x0, GH = GLASS.y1 - GLASS.y0;
  drops.forEach(p => { p.x = GLASS.x0 + p.u * GW; p.y = GLASS.y0 + p.v * GH; p.wiped = false; });

  // ---------------- 靜態:底座、玻璃框、滑軌 ----------------
  const st = kit.body('wiperFrame');
  st.add(geo.box(0.72, 0.025, 0.36), { color: SEM.frame, sw: 'wood', pos: [0.02, 0.0125, -0.05] });                       // 底座
  for (const x of [GLASS.x0 - 0.012, GLASS.x1 + 0.012]) st.add(geo.box(0.022, GLASS.y1 + 0.012 - 0.025, 0.026), { color: SEM.frame, sw: 'wood', pos: [x, (GLASS.y1 + 0.012 + 0.025) / 2, GLASS.z] }); // 玻璃立柱
  st.add(geo.box(GW + 0.046, 0.016, 0.026), { color: SEM.frame, sw: 'wood', pos: [(GLASS.x0 + GLASS.x1) / 2, GLASS.y1 + 0.006, GLASS.z] });   // 上框
  st.add(geo.box(GW + 0.046, 0.016, 0.026), { color: SEM.frame, sw: 'wood', pos: [(GLASS.x0 + GLASS.x1) / 2, GLASS.y0 - 0.006, GLASS.z] });   // 下框
  const RAIL_Z = ZA + 0.12;                                                                                                   // 左右滑軌(底座上)
  st.add(geo.box(0.62, 0.012, 0.03), { color: N.steelDark, sw: 'steel', pos: [0.02, 0.031, RAIL_Z] });
  st.add(geo.box(0.6, 0.004, 0.008, 0.001), { color: N.black, sw: 'rubber', pos: [0.02, 0.038, RAIL_Z] });
  // 按鈕座 + 代號牌
  const pGo = codePlate('開 / 關', 'orange', { w: 0.05, h: 0.016, px: 144 }), pRain = codePlate('下雨', 'blue', { w: 0.04, h: 0.016, px: 112 });
  st.add(pGo.geo, { ...pGo, pos: [0.26, 0.026, 0.1], rot: [-Math.PI / 2, 0, 0] });
  st.add(pRain.geo, { ...pRain, pos: [0.34, 0.026, 0.1], rot: [-Math.PI / 2, 0, 0] });
  const pX = codePlate('← 左右 →', 'white', { w: 0.06, h: 0.016, px: 176 });
  st.add(pX.geo, { ...pX, pos: [-0.2, 0.026, RAIL_Z + 0.03], rot: [-Math.PI / 2, 0, 0] });
  root.add(st.build());

  // 玻璃(canvas 貼圖畫水滴)
  const cvs = document.createElement('canvas'); cvs.width = 768; cvs.height = Math.round(768 * GH / GW);
  const gtex = new THREE.CanvasTexture(cvs); gtex.colorSpace = THREE.SRGBColorSpace;
  const glassMat = new THREE.MeshStandardMaterial({ map: gtex, transparent: true, roughness: 0.08, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(GW, GH), glassMat);
  glass.position.set((GLASS.x0 + GLASS.x1) / 2, (GLASS.y0 + GLASS.y1) / 2, GLASS.z);
  root.add(glass);
  function drawGlass() {
    const g = cvs.getContext('2d'), W = cvs.width, H = cvs.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(205,224,232,0.2)'; g.fillRect(0, 0, W, H);
    for (const p of drops) {
      if (p.wiped) continue;
      const x = p.u * W, y = (1 - p.v) * H;
      g.fillStyle = `rgba(232,242,246,${0.4 + p.s * 0.3})`; g.beginPath(); g.ellipse(x, y, p.r, p.r * 1.15, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(110,130,140,0.4)'; g.beginPath(); g.arc(x + p.r * 0.25, y + p.r * 0.35, p.r * 0.55, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(x - p.r * 0.3, y - p.r * 0.35, p.r * 0.25, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
    gtex.needsUpdate = true;
  }
  drawGlass();

  // ---------------- 會動的機構(放大 K 倍;原點 = 搖桿軸 O4)----------------
  const mech = new THREE.Group(); mech.scale.setScalar(K); root.add(mech);
  const O2x = -d * CM;
  // 機架桿(O2–O4)+ 兩個軸承座
  const fb = kit.body('wiperBar');
  fb.add(geo.box(d * CM + 0.03, 0.022, 0.006), { color: SEM.frame, sw: 'wood', pos: [O2x / 2, 0, -0.01] });
  for (const x of [O2x, 0]) fb.add(geo.cylZ(0.014, 0.012, 24), { color: N.steelDark, sw: 'steel', pos: [x, 0, -0.004] });
  const pd = codePlate('機架', 'white', { w: 0.036, h: 0.014, px: 112 }); fb.add(pd.geo, { ...pd, pos: [O2x / 2, 0, -0.0068] });
  mech.add(fb.build());
  // 馬達(銅橘,在曲柄軸前面)
  const mb = kit.body('wiperMotor');
  mb.add(geo.cylZ(0.022, 0.045, 28), { color: SEM.input, sw: 'paint', pos: [O2x, 0, 0.058] });
  mb.add(geo.cylZ(0.023, 0.005, 28), { color: N.steelDark, sw: 'steel', pos: [O2x, 0, 0.034] });
  mech.add(mb.build());

  const crank = new THREE.Group(), coupler = new THREE.Group(), rocker = new THREE.Group(), arm = new THREE.Group();
  crank.position.set(O2x, 0, 0.024); coupler.position.z = 0.016; rocker.position.z = 0.008;
  mech.add(crank, coupler, rocker, arm);
  const W = 0.018, Tk = 0.006;
  const c1 = kit.body('crank');
  c1.add(geo.bar(a * CM, W + 0.002, Tk), { color: SEM.input, sw: 'paint' });
  const pa = codePlate('曲柄', 'orange', { w: 0.03, h: 0.012, px: 96 }); c1.add(pa.geo, { ...pa, pos: [a * CM * 0.5, 0, 0.0035] });
  crank.add(c1.build());
  const c2 = kit.body('coupler');
  c2.add(geo.bar(b * CM, W, Tk), { color: SEM.coupler, sw: 'paint' });
  const pb = codePlate('連桿', 'yellow', { w: 0.03, h: 0.012, px: 96 }); c2.add(pb.geo, { ...pb, pos: [b * CM * 0.5, 0, 0.0035] });
  coupler.add(c2.build());
  const c3 = kit.body('rocker');
  c3.add(geo.bar(c * CM, W, Tk), { color: SEM.output, sw: 'paint' });
  const pc = codePlate('搖桿', 'green', { w: 0.03, h: 0.012, px: 96 }); c3.add(pc.geo, { ...pc, pos: [c * CM * 0.5, 0, 0.0035] });
  rocker.add(c3.build());
  const ab = kit.body('wiperArm');
  ab.add(geo.cylZ(0.011, 0.012, 24), { color: SEM.output, sw: 'paint' });
  ab.add(geo.box(ARM, 0.009, 0.006, 0.002), { color: SEM.output, sw: 'paint', pos: [ARM / 2, 0, 0] });
  ab.add(geo.box(ARM - BLADE_IN + 0.004, 0.006, 0.01, 0.002), { color: N.rubber, sw: 'rubber', pos: [(ARM + BLADE_IN) / 2, 0, -0.006] });
  arm.add(ab.build());
  const pinB = kit.body('pin');
  pinB.add(geo.cylZ(0.0058, 0.006, 18), { color: N.steel, sw: 'steel' });
  pinB.add(geo.cylZ(0.0035, 0.03, 12), { color: N.steel, sw: 'steel', pos: [0, 0, -0.012] });
  const pins = pinB.instanced(4); mech.add(pins);

  // ---------------- 支架:底座滑塊 + 立柱(跟著左右移);上下把手(跟著上下移)----------------
  const colOff = O2x * K / 2;                                     // 立柱在機架桿中點下方
  const carriage = new THREE.Group(); root.add(carriage);
  const sb = kit.body('wiperSlider');
  sb.add(geo.box(0.06, 0.026, 0.05), { color: N.steelDark, sw: 'steel', pos: [0, 0.044, RAIL_Z] });           // 底座滑塊(左右把手)
  sb.add(geo.box(0.05, 0.012, 0.012), { color: N.cream, sw: 'plain', pos: [0, 0.062, RAIL_Z + 0.022] });
  const sliderX = sb.build(); carriage.add(sliderX);
  const colB = kit.body('wiperColumn'); colB.add(geo.box(0.018, 1, 0.018, 0.002).clone().translate(0, 0.5, 0), { color: N.steel, sw: 'steel' });
  const column = colB.build(); column.position.set(0, 0.057, RAIL_Z); carriage.add(column);
  const arm2 = kit.body('wiperStrut'); arm2.add(geo.box(0.014, 0.014, 1, 0.002).clone().translate(0, 0, -0.5), { color: N.steel, sw: 'steel' });
  const strut = arm2.build(); carriage.add(strut);                 // 立柱頂 → 機架桿(往後伸)
  const hb = kit.body('wiperHandleY');
  hb.add(geo.box(0.04, 0.03, 0.03), { color: N.steelDark, sw: 'steel' });
  hb.add(geo.cylZ(0.009, 0.04, 16), { color: N.rubber, sw: 'rubber', pos: [0, 0, 0.03] });
  const handleY = hb.build(); carriage.add(handleY);
  const pY = codePlate('↑ 上下 ↓', 'white', { w: 0.05, h: 0.016, px: 144 });
  const pyb = kit.body('wiperPY'); pyb.add(pY.geo, { ...pY, pos: [0, 0.028, 0.0155] }); handleY.add(pyb.build({ cast: false }));

  const slideX = new THREE.Object3D(); slideX.position.set(0, 0.044, RAIL_Z); root.add(slideX);
  const slideY = new THREE.Object3D(); slideY.rotation.z = Math.PI / 2; root.add(slideY);
  const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  sliderX.userData.grabbable = { type: 'slide', pivot: slideX, onSlide: x => { S.px = clamp(x - colOff, PIVOT_RANGE.x); S.prevArm = null; place(); } };
  handleY.userData.grabbable = { type: 'slide', pivot: slideY, onSlide: y => { S.py = clamp(y, PIVOT_RANGE.y); S.prevArm = null; place(); } };

  // ---------------- 按鈕、顯示牌 ----------------
  const go = createButton({ color: SEM.input, radius: 0.02, ctx, onPress: () => setMotor(!S.motor) });
  go.group.position.set(0.26, 0.025, 0.06); root.add(go.group);
  const rain = createButton({ color: '#4F79A6', radius: 0.016, ctx, onPress: () => { drops.forEach(p => (p.wiped = false)); S.wiped = 0; drawGlass(); sfx.snap(); } });
  rain.group.position.set(0.34, 0.025, 0.06); root.add(rain.group);
  const disp = createDisplay({ w: 0.1, h: 0.045 });
  disp.mesh.position.set(0.3, 0.075, 0.1); disp.mesh.rotation.x = -0.55; root.add(disp.mesh);

  function setMotor(on) {
    S.motor = on;
    if (on) motorStart(); else motorStop();
  }
  /** 依軸心位置擺好支架與機構。 */
  function place() {
    mech.position.set(S.px, S.py, ZA);
    carriage.position.x = S.px + colOff;
    const topY = S.py;
    column.scale.y = Math.max(0.01, topY - 0.057);
    strut.position.set(0, topY, RAIL_Z); strut.scale.z = RAIL_Z - (ZA - 0.01 * K);
    handleY.position.set(0, topY - 0.03, RAIL_Z + 0.012);
    slideY.position.set(S.px + colOff, 0, RAIL_Z + 0.03);
    S.lastMove = performance.now();
  }
  const _m4 = new THREE.Matrix4();
  let sol = null;
  function pose() {
    crank.rotation.z = S.theta;
    sol = solve(d, a, b, c, S.theta);
    if (!sol.ok) return;
    coupler.position.set(O2x + sol.A.x * CM, sol.A.y * CM, 0.016);
    coupler.rotation.z = sol.theta3;
    rocker.rotation.z = sol.theta4;
    arm.rotation.z = sol.theta4 + ARM_OFFSET;
    const P = [[O2x, 0, 0.028], [O2x + sol.A.x * CM, sol.A.y * CM, 0.02], [O2x + sol.B.x * CM, sol.B.y * CM, 0.012], [0, 0, 0.012]];
    P.forEach(([x, y, z], i) => { _m4.makeTranslation(x, y, z); pins.setMatrixAt(i, _m4); });
    pins.instanceMatrix.needsUpdate = true;
  }
  /** 刷片從 prev 擺到 cur(弧度):掃過的水滴擦掉。 */
  function wipe(prev, cur) {
    const lo = Math.min(prev, cur) - 0.01, hi = Math.max(prev, cur) + 0.01;
    let n = 0;
    for (const p of drops) {
      if (p.wiped) continue;
      const dx = p.x - S.px, dy = p.y - S.py, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
      if (r >= BLADE[0] - 0.006 && r <= BLADE[1] + 0.006 && ang >= lo && ang <= hi) { p.wiped = true; n++; }
    }
    if (n) { S.wiped += n; S.redraw = 1; }
  }
  const clean = () => S.wiped / drops.length;

  place(); pose();
  return {
    root, defaultStage: 0, stages: ['雨刷'],
    setStage() {},
    update(dt) {
      if (S.motor) { S.theta += SPEED * dt; motorSet(0.45, 0); S.lastMove = performance.now(); }
      pose();
      if (sol?.ok) {
        const cur = sol.theta4 + ARM_OFFSET;
        if (S.prevArm !== null && S.motor) wipe(S.prevArm, cur);
        S.prevArm = cur;
      }
      if (S.redraw) { S.redraw = 0; drawGlass(); }
      disp.set([`${Math.floor(clean() * 100)}%`, '玻璃擦乾淨']);
      go.update(dt); rain.update(dt);
    },
    moving: () => S.motor || performance.now() - S.lastMove < 150,
    values: () => ({ clean: Math.floor(clean() * 100), px: S.px, py: S.py }),
    snapshot: () => ({ clean: clean() }),
    dispose() { motorStop(); gtex.dispose(); glassMat.dispose(); glass.geometry.dispose(); disp.dispose(); },
    debug: { S, drops, setMotor, place, clean },
  };
}
