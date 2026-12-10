// 示範三 時鐘(示意輪系)。中央驅動齒輪(銅橘,馬達)同時帶動三個 120° 分布的齒輪:秒(小)、分(中)、時(大)。
// 每個從動齒輪上有自己的指針與刻度圈;顯示牌即時顯示四個齒輪的轉速(rpm)。
// 齒數是示意比例(見 kinematics/clock.js):齒數越多轉越慢。中央齒輪也可以用手轉。
import * as THREE from 'three';
import { getKit, geo, SEM, N, codePlate, pitchR } from './kit.js';
import { createButton, createDisplay } from './parts.js';
import { meshAngle } from '../kinematics/gears.js';
import { CLOCK_M as M, CLOCK_TEETH as ZT, CLOCK_DIRS, clockDistances } from '../kinematics/clock.js';
import { THRESHOLDS } from '../teach/thresholds.js';
import { sfx, motorStart, motorStop, motorSet } from '../audio/sfx.js';

const T = THRESHOLDS.clock;
const DEG = Math.PI / 180;
const C = new THREE.Vector2(0, 0.22);              // 中央軸
const Z0 = -0.05, ZG = Z0 + 0.014, ZH = Z0 + 0.026; // 機板、齒輪面、指針面
const SAT = ['second', 'minute', 'hour'];
const NAME = { center: '中心', second: '秒', minute: '分', hour: '時' };
const HAND = { second: 0.06, minute: 0.06, hour: 0.07 };
const DIST = clockDistances();
const POS = Object.fromEntries(SAT.map(k => [k, new THREE.Vector2(C.x + DIST[k] / 1000 * Math.cos(CLOCK_DIRS[k] * DEG), C.y + DIST[k] / 1000 * Math.sin(CLOCK_DIRS[k] * DEG))]));
const tipR = z => pitchR(M, z) + M / 1000;

export async function createAid(ctx) {
  const kit = getKit();
  const root = new THREE.Group();
  const S = { th: 0, motor: false, hourAcc: 0, lastMove: 0, rpm: { center: 0, second: 0, minute: 0, hour: 0 }, ang: {} };

  // ---------------- 靜態:底座、立板、刻度圈、軸 ----------------
  const st = kit.body('clockPlate');
  const PL = { x0: -0.2, x1: 0.15, y0: 0.07, y1: 0.31 };
  const plate = new THREE.Shape(), r = 0.02;
  plate.moveTo(PL.x0 + r, PL.y0); plate.lineTo(PL.x1 - r, PL.y0); plate.quadraticCurveTo(PL.x1, PL.y0, PL.x1, PL.y0 + r); plate.lineTo(PL.x1, PL.y1 - r);
  plate.quadraticCurveTo(PL.x1, PL.y1, PL.x1 - r, PL.y1); plate.lineTo(PL.x0 + r, PL.y1); plate.quadraticCurveTo(PL.x0, PL.y1, PL.x0, PL.y1 - r); plate.lineTo(PL.x0, PL.y0 + r);
  plate.quadraticCurveTo(PL.x0, PL.y0, PL.x0 + r, PL.y0);
  st.add(geo.extrude(plate, 0.012, 0.002, 8), { color: SEM.frame, sw: 'wood', pos: [0, 0, Z0 - 0.006] });
  st.add(geo.box(0.4, 0.024, 0.14), { color: SEM.frame, sw: 'wood', pos: [-0.025, 0.012, Z0 + 0.02] });
  for (const x of [-0.15, 0.1]) st.add(geo.box(0.03, PL.y0 - 0.02, 0.03), { color: SEM.frame, sw: 'wood', pos: [x, (PL.y0 + 0.024) / 2, Z0 - 0.006] });
  for (const k of SAT) {                                          // 每個從動輪外圍的刻度圈(12 格)
    const p = POS[k], R = tipR(ZT[k]) + 0.006;
    st.add(geo.ring(R + 0.007, R, 0.003, 48), { color: N.cream, sw: 'plain', pos: [p.x, p.y, Z0 + 0.0015] });
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; st.add(geo.box(0.0025, i % 3 ? 0.005 : 0.007, 0.002, 0.0005), { color: N.black, sw: 'rubber', pos: [p.x + Math.sin(a) * (R + 0.0035), p.y + Math.cos(a) * (R + 0.0035), Z0 + 0.0035], rot: [0, 0, -a] }); }
    st.add(geo.cylZ(0.0035, 0.03, 12), { color: N.steel, sw: 'steel', pos: [p.x, p.y, Z0 + 0.012] });
  }
  st.add(geo.cylZ(0.0035, 0.03, 12), { color: N.steel, sw: 'steel', pos: [C.x, C.y, Z0 + 0.012] });
  st.add(geo.cylZ(0.022, 0.03, 24), { color: SEM.input, sw: 'paint', pos: [C.x, C.y, Z0 - 0.026] });   // 背後的馬達
  root.add(st.build());

  // ---------------- 齒輪 + 指針 ----------------
  const groups = {};
  function gearBody(key, z, color, chalk) {
    const b = kit.body(`clock-${key}`);
    b.add(geo.gear(M, z, 0.006, 0.003), { color, sw: 'paint', pos: [0, 0, ZG] });
    b.add(geo.cylZ(0.007, ZH - ZG + 0.004, 16), { color, sw: 'paint', pos: [0, 0, (ZG + ZH) / 2] });
    const p = codePlate(NAME[key], chalk, { w: 0.02, h: 0.014, px: 80 });
    b.add(p.geo, { ...p, pos: [0, -Math.max(pitchR(M, z) * 0.62, 0.0115), ZG + 0.0035] });
    if (key !== 'center') {                                       // 指針(朝 +Y 為 12 點)
      const L = HAND[key];
      b.add(geo.box(0.005, L, 0.0025, 0.001), { color: N.black, sw: 'rubber', pos: [0, L / 2 - 0.008, ZH] });
      b.add(geo.cylZ(0.006, 0.004, 16), { color: N.black, sw: 'rubber', pos: [0, 0, ZH] });
    }
    const g = new THREE.Group(); const m = b.build(); g.add(m); root.add(g);
    return { g, m };
  }
  const center = gearBody('center', ZT.center, SEM.input, 'orange');
  center.g.position.set(C.x, C.y, 0); groups.center = center.g;
  for (const k of SAT) { const o = gearBody(k, ZT[k], SEM.output, 'green'); o.g.position.set(POS[k].x, POS[k].y, 0); groups[k] = o.g; }
  center.m.userData.grabbable = { type: 'rotary', pivot: center.g, onRotate: d => { if (!S.motor) turn(d); } };
  center.m.userData.grabPoint = new THREE.Vector3(pitchR(M, ZT.center) * 0.7, 0, ZG);

  function pose() {
    S.ang.center = S.th; groups.center.rotation.z = S.th;
    for (const k of SAT) {
      const dir = CLOCK_DIRS[k] * DEG;
      const a = dir + meshAngle(ZT.center, ZT[k], S.th - dir);
      if (k === 'hour' && S.ang.hour !== undefined) S.hourAcc += Math.abs(a - S.ang.hour) / (2 * Math.PI);
      S.ang[k] = a; groups[k].rotation.z = a;
    }
  }
  let acc = 0;
  function turn(d) { S.th += d; acc += d; S.lastMove = performance.now(); pose(); }

  // ---------------- 馬達按鈕 + 轉速顯示牌 ----------------
  const go = createButton({ color: SEM.input, radius: 0.018, ctx, onPress: () => { S.motor = !S.motor; S.motor ? motorStart() : motorStop(); } });
  go.group.position.set(0.12, 0.024, Z0 + 0.06); root.add(go.group);
  const disp = createDisplay({ w: 0.15, h: 0.05 });
  disp.mesh.position.set(-0.04, 0.06, Z0 + 0.088); disp.mesh.rotation.x = -0.6; root.add(disp.mesh);

  pose();
  return {
    root, defaultStage: 0, stages: ['時鐘'],
    update(dt) {
      if (S.motor) { turn(T.motorRpm / 60 * 2 * Math.PI * dt); motorSet(0.5, 0); }
      // 轉速(rpm):用這一幀中央齒輪轉過的角度推算,再做平滑
      if (dt > 0) {
        const wc = acc / dt / (2 * Math.PI) * 60; acc = 0;
        const k = 1 - Math.exp(-dt * 4);
        S.rpm.center += (wc - S.rpm.center) * k;
        for (const s of SAT) S.rpm[s] = -S.rpm.center * ZT.center / ZT[s];
      }
      const f = v => Math.abs(v) < 0.05 ? '0' : Math.abs(v).toFixed(1);
      disp.set([`中心 ${f(S.rpm.center)} rpm`, `秒 ${f(S.rpm.second)}  分 ${f(S.rpm.minute)}  時 ${f(S.rpm.hour)}`]);
      go.update(dt);
    },
    moving: () => S.motor || performance.now() - S.lastMove < 150,
    values: () => ({ ...Object.fromEntries(Object.entries(S.rpm).map(([k, v]) => [k, +Math.abs(v).toFixed(1)])), teeth: ZT }),
    snapshot: () => ({ hourTurns: S.hourAcc, motor: S.motor }),
    dispose() { motorStop(); disp.dispose(); },
    debug: { S, turn },
  };
}
