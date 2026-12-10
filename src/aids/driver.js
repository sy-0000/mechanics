// 示範五 電動起子減速機(剖面示意)。上面是馬達與 10 齒小齒輪(銅橘),中間軸 50 齒 + 12 齒(黃),
// 最下面 48 齒輸出輪 + 輸出軸 + 起子頭(綠)。外殼深棕半透明剖面。真實產品多用行星齒輪,這裡是簡化示意。
// 操作(都在學生自己的教具上):
//   長按「鎖入」:馬達正轉,螺絲往下鎖,整支起子(含起子頭)跟著螺絲頭往下;放開就停。
//   長按「退出」:馬達反轉,螺絲往上退,起子跟著往上。
//   「下一顆」:目前這顆真的鎖到底(螺絲頭貼平木板)才換下一顆;螺絲長度隨機(短 / 中 / 長)。
//   綠鈕「開始」:30 秒挑戰,計算鎖好幾顆。
import * as THREE from 'three';
import { getKit, geo, SEM, N, codePlate } from './kit.js';
import { createButton, createDisplay, createGameTimer, createHoldButton } from './parts.js';
import { meshAngle } from '../kinematics/gears.js';
import { THRESHOLDS } from '../teach/thresholds.js';
import { sfx, motorStart, motorStop, motorSet } from '../audio/sfx.js';

const T = THRESHOLDS.driver;
const M = 1.6, A = (M * 60) / 2000;              // 中心距 48 mm
const AX = -0.06, Z0 = -0.05, SLOW = 4;          // 齒輪畫面放慢 4 倍(數字仍是真實轉速)
const [[z1, z2], [z3, z4]] = T.stages;
const RATIO = (z2 / z1) * (z4 / z3);
const H_MOTOR = 0.29, H1 = 0.235, H2 = 0.2;      // 起子組(rig)內的高度
const BIT = 0.1;                                 // 起子頭尖端在 rig 內的高度
const WOOD = 0.06;                               // 木板上緣
const HEAD = 0.003;                              // 螺絲頭厚
const HOLES = 8, PITCH = 0.026;                  // 木板上的螺絲位置
const ROT_PER_M = 2 * Math.PI / 0.004;           // 螺紋:每 4 mm 一圈(示意)

export async function createAid(ctx) {
  const kit = getKit();
  const root = new THREE.Group();
  const S = { dir: 0, spin: 0, thM: 0, lastMove: 0, hole: 0, cur: null, plankX: 0, lastStall: 0, bump: 0 };
  const flat = g => g.clone().rotateX(-Math.PI / 2);

  // ---------------- 靜態:工作台、立柱、長條座 ----------------
  const st = kit.body('driverFrame');
  st.add(geo.box(0.36, 0.02, 0.2), { color: '#CDBB9E', sw: 'wood', pos: [0.03, 0.01, Z0 + 0.01] });                 // 工作台(淺木,非語意色)
  st.add(geo.box(0.03, H_MOTOR + 0.1, 0.03), { color: SEM.frame, sw: 'wood', pos: [AX - 0.1, (H_MOTOR + 0.1) / 2 + 0.02, Z0 - 0.06] });   // 立柱(起子沿著它上下滑)
  st.add(geo.box(0.29, 0.006, 0.012), { color: N.steelDark, sw: 'steel', pos: [AX, 0.023, Z0 + 0.034] });          // 木板滑軌
  st.add(geo.box(0.29, 0.006, 0.012), { color: N.steelDark, sw: 'steel', pos: [AX, 0.023, Z0 - 0.034] });
  const pNote = codePlate('行星齒輪的簡化示意', 'white', { w: 0.11, h: 0.016, px: 288 }); st.add(pNote.geo, { ...pNote, pos: [-0.08, 0.0205, Z0 + 0.09], rot: [-Math.PI / 2, 0, 0] });

  // ---------------- 起子組(馬達 + 兩級齒輪 + 輸出軸 + 起子頭):整組跟著螺絲頭上下 ----------------
  const rig = new THREE.Group(); rig.position.set(AX, 0, Z0); root.add(rig);
  const shellMat = new THREE.MeshStandardMaterial({ color: SEM.frame, transparent: true, opacity: 0.32, roughness: 0.5, side: THREE.DoubleSide, depthWrite: false });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.07, H_MOTOR - H2 + 0.06, 40, 1, true, Math.PI / 2, Math.PI), shellMat);
  shell.position.set(A / 2, (H_MOTOR + H2) / 2, 0); shell.renderOrder = 3; rig.add(shell);
  const rb = kit.body('driverRig');                                                                             // 不轉的部分:滑套 + 橫臂
  rb.add(geo.box(0.05, 0.03, 0.05), { color: SEM.frame, sw: 'wood', pos: [-0.1, H_MOTOR + 0.03, -0.06] });
  rb.add(geo.box(0.1, 0.016, 0.02), { color: SEM.frame, sw: 'wood', pos: [-0.05, H_MOTOR + 0.03, -0.035] });
  rig.add(rb.build());
  const motor = new THREE.Group(); rig.add(motor);
  const bm = kit.body('motorShaft');
  bm.add(geo.cylY(0.026, 0.06, 28), { color: SEM.input, sw: 'paint', pos: [0, H_MOTOR + 0.03, 0] });                 // 馬達
  bm.add(geo.cylY(0.004, 0.06, 10), { color: N.steel, sw: 'steel', pos: [0, H1 + 0.02, 0] });
  bm.add(flat(geo.gear(M, z1, 0.008, 0.002)), { color: SEM.input, sw: 'paint', pos: [0, H1, 0] });
  const p1 = codePlate('10', 'orange', { w: 0.02, h: 0.012, px: 64 }); bm.add(p1.geo, { ...p1, pos: [0, H_MOTOR + 0.03, 0.0262] });
  motor.add(bm.build());
  const inter = new THREE.Group(); inter.position.set(A, 0, 0); rig.add(inter);
  const bi = kit.body('interShaft');
  bi.add(flat(geo.gear(M, z2, 0.008, 0.002)), { color: SEM.coupler, sw: 'paint', pos: [0, H1, 0] });
  bi.add(flat(geo.gear(M, z3, 0.008, 0.002)), { color: SEM.coupler, sw: 'paint', pos: [0, H2, 0] });
  bi.add(geo.cylY(0.0035, H1 - H2 + 0.02, 10), { color: N.steel, sw: 'steel', pos: [0, (H1 + H2) / 2, 0] });
  inter.add(bi.build());
  const out = new THREE.Group(); rig.add(out);
  const bo = kit.body('outputShaft');
  bo.add(flat(geo.gear(M, z4, 0.008, 0.002)), { color: SEM.output, sw: 'paint', pos: [0, H2, 0] });
  bo.add(geo.cylY(0.006, H2 - BIT - 0.025, 14), { color: SEM.output, sw: 'paint', pos: [0, (H2 + BIT + 0.025) / 2, 0] });
  bo.add(geo.cylY(0.0035, 0.022, 6), { color: N.steel, sw: 'steel', pos: [0, BIT + 0.014, 0] });                    // 起子頭(十字)
  bo.add(geo.box(0.009, 0.006, 0.002, 0.0005), { color: N.steel, sw: 'steel', pos: [0, BIT + 0.003, 0] });
  bo.add(geo.box(0.002, 0.006, 0.009, 0.0005), { color: N.steel, sw: 'steel', pos: [0, BIT + 0.003, 0] });
  out.add(bo.build());

  // ---------------- 木板(沿 X 滑,每換一顆移一格)+ 螺絲 ----------------
  const plank = new THREE.Group(); plank.position.set(AX, 0, Z0); root.add(plank);
  const pk = kit.body('plank');
  const PL = HOLES * PITCH + 0.03;
  pk.add(geo.box(PL, WOOD - 0.026, 0.06), { color: '#D8C7A8', sw: 'wood', pos: [PL / 2 - 0.015, 0.026 + (WOOD - 0.026) / 2, 0] });
  for (let i = 0; i < HOLES; i++) pk.add(geo.cylY(0.0032, 0.0012, 12), { color: '#5B4A3A', sw: 'wood', pos: [i * PITCH, WOOD + 0.0002, 0] });
  plank.add(pk.build());
  // 三種長度的螺絲樣板(長度 = 螺紋部分),用 clone 共用幾何
  const templates = T.screwLens.map((len, k) => {
    const b = kit.body(`screw${k}`);
    b.add(geo.cylY(0.0075, HEAD, 20), { color: N.steel, sw: 'steel', pos: [0, -HEAD / 2, 0] });                   // 原點 = 螺絲頭頂面
    b.add(geo.box(0.008, 0.0012, 0.0016, 0.0003), { color: N.steelDark, sw: 'steel', pos: [0, 0.0001, 0] });
    b.add(geo.box(0.0016, 0.0012, 0.008, 0.0003), { color: N.steelDark, sw: 'steel', pos: [0, 0.0001, 0] });
    b.add(geo.cylY(0.0028, len, 10, 0.0012), { color: N.steel, sw: 'steel', pos: [0, -HEAD - len / 2, 0] });
    const n = Math.round(len / 0.0035);
    for (let i = 0; i < n; i++) b.add(geo.torus(0.0034, 0.0007, 10, 4), { color: N.steel, sw: 'steel', pos: [0, -HEAD - 0.003 - i * 0.0035, 0], rot: [Math.PI / 2 + 0.12, 0, 0] });
    return b.build();
  });
  const screws = [];
  /** 換下一顆:木板移一格(滿了就清空、木板回到頭),放一顆隨機長度的新螺絲,起子跳回螺絲頭上。 */
  function newScrew(first = false) {
    if (!first) S.hole++;
    if (S.hole >= HOLES) { S.hole = 0; for (const s of screws) plank.remove(s.mesh); screws.length = 0; }
    const k = Math.floor(Math.random() * T.screwLens.length);
    const mesh = templates[k].clone(); mesh.position.set(S.hole * PITCH, 0, 0); plank.add(mesh);
    S.cur = { len: T.screwLens[k], k, depth: 0, rot: 0, mesh };
    screws.push(S.cur);
    S.lastMove = performance.now();
  }
  const headY = c => WOOD + HEAD + c.len - c.depth;
  const fullyIn = () => S.cur && S.cur.depth >= S.cur.len - 1e-6;

  // ---------------- 按鈕:鎖入 / 退出(長按)、下一顆、開始 + 顯示牌、轉速 / 力矩長條圖 ----------------
  const holdIn = createHoldButton({ color: '#3E6E8E', ctx, label: '鎖入(長按)', chalk: 'blue', onChange: v => setDir(v ? 1 : holdOut.held ? -1 : 0) }, st, [0.0, 0.02, Z0 + 0.065]);
  const holdOut = createHoldButton({ color: N.steelDark, ctx, label: '退出(長按)', onChange: v => setDir(v ? -1 : holdIn.held ? 1 : 0) }, st, [0.06, 0.02, Z0 + 0.065]);
  root.add(holdIn.group, holdOut.group);
  const nextBtn = createButton({ color: N.cream, radius: 0.015, ctx, onPress: () => next() });
  nextBtn.group.position.set(0.12, 0.02, Z0 + 0.065); root.add(nextBtn.group);
  const pn = codePlate('下一顆', 'white', { w: 0.036, h: 0.014, px: 112 }); st.add(pn.geo, { ...pn, pos: [0.12, 0.0208, Z0 + 0.099], rot: [-Math.PI / 2, 0, 0] });
  const game = createGameTimer({ seconds: T.gameSeconds });
  const startBtn = createButton({ color: SEM.output, radius: 0.015, ctx, onPress: () => game.start() });
  startBtn.group.position.set(0.18, 0.02, Z0 + 0.065); root.add(startBtn.group);
  const ps = codePlate('開始', 'green', { w: 0.03, h: 0.014, px: 96 }); st.add(ps.geo, { ...ps, pos: [0.18, 0.0208, Z0 + 0.099], rot: [-Math.PI / 2, 0, 0] });
  const disp = createDisplay({ w: 0.1, h: 0.045 });
  disp.mesh.position.set(0.17, 0.205, Z0 - 0.06); disp.mesh.rotation.x = -0.15; root.add(disp.mesh);
  st.add(geo.box(0.012, 0.17, 0.012), { color: SEM.frame, sw: 'wood', pos: [0.17, 0.105, Z0 - 0.068] });
  // 長條圖:減速齒輪「用轉速換力矩」。左組 = 轉速(馬達高、輸出只剩 1/20),右組 = 力矩(馬達小、輸出 ×20)。
  // 橘 = 馬達、綠 = 輸出(語意色)。鎖到底卡住時轉速歸零、力矩最大。
  const BAR_X = [0.046, 0.062, 0.106, 0.122], BAR_H = 0.09, BAR_Z = Z0 - 0.07, BAR_Y = 0.08;   // 長條站在比木板高的小平台上(才不會被木板擋住)
  st.add(geo.box(0.096, BAR_Y - 0.02, 0.04), { color: SEM.frame, sw: 'wood', pos: [0.084, 0.02 + (BAR_Y - 0.02) / 2, BAR_Z + 0.005] });
  const bars = BAR_X.map((x, i) => {
    const b = kit.body(`bar${i}`); b.add(geo.box(0.013, 1, 0.012, 0.002).clone().translate(0, 0.5, 0), { color: i % 2 ? SEM.output : SEM.input, sw: 'paint' });
    const m = b.build({ cast: false }); m.position.set(x, BAR_Y, BAR_Z); m.scale.y = 0.002; root.add(m); return m;
  });
  // 立著的標示牌(面向學生):組名 + 倍數,底下一張「橘 馬達 / 綠 輸出」
  const plates = [[`轉速 ÷${RATIO}`, 'white', 0.059], [`力矩 ×${RATIO}`, 'white', 0.109]];
  for (const [t, c, x] of plates) { const pl = codePlate(t, c, { w: 0.044, h: 0.012, px: 152 }); st.add(pl.geo, { ...pl, pos: [x, BAR_Y - 0.0075, BAR_Z + 0.0255] }); }
  const pm = codePlate('馬達', 'orange', { w: 0.024, h: 0.011, px: 80 }), po = codePlate('輸出', 'green', { w: 0.024, h: 0.011, px: 80 });
  st.add(pm.geo, { ...pm, pos: [0.071, BAR_Y + 0.0005, BAR_Z + 0.016], rot: [-Math.PI / 2, 0, 0] }); st.add(po.geo, { ...po, pos: [0.097, BAR_Y + 0.0005, BAR_Z + 0.016], rot: [-Math.PI / 2, 0, 0] });
  const BV = { speed: 0, torque: 0 };
  root.add(st.build());

  function setDir(d) {
    if (d === S.dir) return;
    S.dir = d; d ? motorStart() : motorStop();
  }
  function next() {
    if (!fullyIn()) { sfx.limit(); ctx.feel('limit'); S.bump = 0.25; return; }   // 還沒鎖到底:不能換
    sfx.snap(); newScrew();
  }

  function pose(dt = 1 / 60) {
    const thI = meshAngle(z1, z2, S.thM);
    const thO = meshAngle(z3, z4, thI - Math.PI) + Math.PI;      // 第二級:輸出輪在中間軸的 −X 方向(與馬達同軸)
    motor.rotation.y = S.thM; inter.rotation.y = thI; out.rotation.y = thO;
    const c = S.cur;
    if (c) { c.mesh.position.y = headY(c); c.mesh.rotation.y = c.rot; }
    S.plankX = THREE.MathUtils.damp(S.plankX, -S.hole * PITCH, 10, dt);
    plank.position.x = AX + S.plankX;
    const target = c ? headY(c) - BIT : 0;
    rig.position.y = THREE.MathUtils.damp(rig.position.y, target, Math.abs(rig.position.y - target) > 0.003 ? 12 : 60, dt);
  }
  newScrew(true);
  rig.position.y = headY(S.cur) - BIT;
  pose();

  return {
    root, defaultStage: 0, stages: ['減速機'],
    update(dt) {
      S.spin = THREE.MathUtils.damp(S.spin, S.dir ? 1 : 0, 10, dt);
      const c = S.cur;
      if (S.dir && c) {
        const before = c.depth;
        c.depth = THREE.MathUtils.clamp(c.depth + S.dir * T.screwSpeed * S.spin * dt, 0, c.len);
        const moved = c.depth - before;
        c.rot -= moved * ROT_PER_M;                          // 正轉(由上往下看順時針)= 鎖入
        S.thM -= moved * ROT_PER_M * RATIO / SLOW;           // 馬達轉得比輸出快 RATIO 倍
        if (moved === 0) {                                   // 到底(或已全退出):馬達卡住
          motorSet(0.2, 1);
          if (performance.now() - S.lastStall > 600) { S.lastStall = performance.now(); if (S.dir > 0) { sfx.snap(); ctx.feel('lock'); } else sfx.limit(); }
        } else motorSet(0.4 + 0.5 * S.spin, c.depth > c.len * 0.6 ? 0.4 : 0.1);
        if (S.dir > 0 && !c.counted && c.depth >= c.len) { c.counted = true; game.hit(); }   // 第一次鎖到底:算一顆
        S.lastMove = performance.now();
      }
      pose(dt);
      if (S.bump > 0) { S.bump -= dt; nextBtn.group.position.x = 0.12 + Math.sin(S.bump * 90) * 0.0015; } else nextBtn.group.position.x = 0.12;
      // 阻力:空轉小、螺絲鎖進後段變大、鎖到底(或退到頂)卡住 = 最大(轉速 0)
      const stalled = !!(S.dir && c && (S.dir > 0 ? c.depth >= c.len : c.depth <= 0));
      const resist = stalled ? 1 : c && c.depth > c.len * 0.6 ? 0.6 : 0.25;
      BV.speed = THREE.MathUtils.damp(BV.speed, S.dir && !stalled ? S.spin * (1 - 0.35 * resist) : 0, 8, dt);
      BV.torque = THREE.MathUtils.damp(BV.torque, S.dir ? S.spin * resist : 0, 8, dt);
      const bh = v => Math.max(0.002, BAR_H * v);
      bars[0].scale.y = bh(BV.speed);                   // 馬達轉速:高
      bars[1].scale.y = bh(BV.speed / RATIO);           // 輸出轉速:只剩 1/20
      bars[2].scale.y = bh(BV.torque / RATIO);          // 馬達力矩:小
      bars[3].scale.y = bh(BV.torque);                  // 輸出力矩:×20
      game.update(dt);
      disp.set(game.G.running || game.G.last != null ? game.lines('顆', 0) : [fullyIn() ? '鎖好了' : `${Math.round((c?.depth ?? 0) / (c?.len ?? 1) * 100)}%`, fullyIn() ? '按「下一顆」' : '長按「鎖入」']);
      holdIn.update(); holdOut.update(); nextBtn.update(dt); startBtn.update(dt);
    },
    moving: () => S.spin > 0.01 || performance.now() - S.lastMove < 300,
    values: () => ({ bars: bars.map(b => +b.scale.y.toFixed(3)), motor: Math.round(T.motorRpm * S.spin), out: Math.round((T.motorRpm / RATIO) * S.spin), len: Math.round((S.cur?.len ?? 0) * 1000) }),
    snapshot: () => ({ best: game.G.best, screwIn: fullyIn() }),
    dispose() { motorStop(); disp.dispose(); },
    debug: { S, setDir, next, game, fullyIn, holdIn, holdOut },
  };
}
