import { describe, it, expect } from 'vitest';
import { validateRig, solveRig, grabTarget, freeParts, sanitizeNodeName } from '../src/aids/customRig.js';

const gears = () => ({
  version: 1, title: '齒輪減速',
  parts: [
    { id: 'in', node: 'Input Gear', label: '主動', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0, 0.1, 0] } },
    { id: 'out', node: 'OutputGear', label: '從動', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0.06, 0.1, 0] } },
    { id: 'rack', node: 'Rack', joint: { type: 'slide', axis: [1, 0, 0], min: -0.05, max: 0.05 } },
  ],
  links: [{ type: 'linear', from: 'in', to: 'out', ratio: -0.5 }, { type: 'linear', from: 'out', to: 'rack', ratio: 0.01 }],
  motor: { part: 'in', rpm: 30 },
  readouts: [{ part: 'in' }, { part: 'out', label: '輸出' }],
});
const crank = () => ({
  version: 1, title: '曲柄滑塊',
  parts: [
    { id: 'crank', node: 'Crank', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0, 0.1, 0] } },
    { id: 'piston', node: 'Piston', joint: { type: 'slide', axis: [1, 0, 0], min: -0.1, max: 0.1 } },
    { id: 'rod', node: 'Rod', joint: { type: 'rod' } },
  ],
  links: [{ type: 'sliderCrank', crank: 'crank', slider: 'piston', rod: 'rod', r: 0.03, l: 0.1 }],
});

describe('rig.json 驗證', () => {
  it('合法的齒輪與曲柄滑塊', () => {
    for (const r of [gears(), crank()]) { const v = validateRig(r); expect(v.errors).toEqual([]); expect(v.ok).toBe(true); }
    expect(validateRig(gears()).rig.order).toEqual(['in', 'out', 'rack']);
  });
  it('常見錯誤都有中文訊息', () => {
    const r = gears(); r.parts[1].id = 'in'; r.links.push({ type: 'linear', from: 'x', to: 'in', ratio: 0 });
    const v = validateRig(r);
    expect(v.ok).toBe(false);
    expect(v.errors.map(e => e.path)).toEqual(expect.arrayContaining(['parts[1].id', 'links[2].from', 'links[2].ratio']));
  });
  it('循環連動被擋', () => {
    const r = gears(); r.links.push({ type: 'linear', from: 'rack', to: 'in', ratio: 1 });
    expect(validateRig(r).errors.some(e => /循環/.test(e.msg))).toBe(true);
  });
  it('馬達只能裝在沒被帶動的 rotary', () => {
    const r = gears(); r.motor.part = 'out';
    expect(validateRig(r).errors[0].path).toBe('motor.part');
  });
  it('滑塊方向要和曲柄軸垂直;rod 一定要有 sliderCrank', () => {
    const r = crank(); r.parts[1].joint.axis = [0, 0, 1];
    expect(validateRig(r).ok).toBe(false);
    const r2 = crank(); r2.links[0].rod = undefined; delete r2.links[0].rod;
    expect(validateRig(r2).errors.some(e => /rod 零件/.test(e.msg))).toBe(true);
  });
  it('名稱去掉 HTML、標籤截斷', () => {
    const r = gears(); r.title = '<b>齒輪</b><script>'; r.parts[0].label = '一二三四五六七八九十';
    const v = validateRig(r);
    expect(v.rig.title).toBe('齒輪');
    expect(v.rig.parts[0].label).toBe('一二三四五六七八');
  });
  it('對照 GLB 節點:名稱(空白變底線)、找不到、巢狀', () => {
    expect(sanitizeNodeName('Input Gear.001')).toBe('Input_Gear001');
    const glb = { nodes: [{ name: 'Input Gear', children: [1] }, { name: 'OutputGear' }, { name: 'Rack' }] };
    const v = validateRig(gears(), glb);
    expect(v.errors.some(e => /不能放在另一個會動的零件底下/.test(e.msg))).toBe(true);
    const v2 = validateRig(gears(), { nodes: [{ name: 'Input_Gear' }, { name: 'OutputGear' }] });
    expect(v2.errors.some(e => /找不到節點「Rack」/.test(e.msg))).toBe(true);
    expect(validateRig(gears(), { nodes: [{ name: 'Input Gear' }, { name: 'OutputGear' }, { name: 'Rack' }] }).ok).toBe(true);
  });
});

describe('求解', () => {
  it('linear 鏈:齒輪反向減半、齒條跟著走', () => {
    const { rig } = validateRig(gears());
    const s = solveRig(rig, { in: 2 });
    expect(s.get('out').value).toBeCloseTo(-1, 12);
    expect(s.get('rack').value).toBeCloseTo(-0.01, 12);
    expect(freeParts(rig)).toEqual(['in']);
  });
  it('抓從動零件會反推到自由度', () => {
    const { rig } = validateRig(gears());
    expect(grabTarget(rig, 'out', 1)).toEqual({ id: 'in', d: -2 });
    expect(grabTarget(rig, 'rack', 0.01).d).toBeCloseTo(-2, 12);
  });
  it('曲柄滑塊:θ=0 在最遠處(0)、θ=π 行程 = 2r、連桿角', () => {
    const { rig } = validateRig(crank());
    expect(solveRig(rig, { crank: 0 }).get('piston').value).toBeCloseTo(0, 12);
    expect(solveRig(rig, { crank: Math.PI }).get('piston').value).toBeCloseTo(-0.06, 12);
    const s = solveRig(rig, { crank: Math.PI / 2 });
    expect(s.get('rod').angle).toBeCloseTo(-Math.asin(0.3), 12);
    expect(s.get('rod').pin[0]).toBeCloseTo(-0.03, 12); expect(s.get('rod').pin[1]).toBeCloseTo(0.03, 12);
    // 連桿長度不變:銷到滑塊的距離 = l
    for (let th = 0; th < 6.3; th += 0.3) {
      const t = solveRig(rig, { crank: th }), pin = [0.03 * Math.cos(th), 0.03 * Math.sin(th)], xs = 0.13 + t.get('piston').value;
      expect(Math.hypot(xs - pin[0], pin[1])).toBeCloseTo(0.1, 9);
    }
    expect(grabTarget(rig, 'piston', 0.01)).toBe(null);
  });
  it('滑動關節夾在範圍內', () => {
    const r = gears(); r.links = [{ type: 'linear', from: 'in', to: 'out', ratio: -0.5 }]; r.readouts = [];
    const { rig } = validateRig(r);
    expect(solveRig(rig, { in: 0, rack: 0.2 }).get('rack').value).toBe(0.05);
  });
});

import { validateClassroom } from '../src/net/classroomSchema.js';
import { customAidMap, aidsBaseFor } from '../src/app/classroomConfig.js';
import DEFAULT from '../src/scenes/workshop/default-classroom.json';
import { readFileSync } from 'node:fs';

describe('教室設定裡的自訂教具', () => {
  it('aids 接受 cus_xxx,不接受其他格式', () => {
    expect(validateClassroom({ ...DEFAULT, aids: ['cus_abc123', 'wiper'] }).ok).toBe(true);
    expect(validateClassroom({ ...DEFAULT, aids: ['cus_<x>'] }).ok).toBe(false);
  });
  it('catalog 清單只收格式正確的 id,標題截到 16 字', () => {
    const m = customAidMap([{ id: 'cus_a', title: '一二三四五六七八九十一二三四五六七' }, { id: 'bad', title: 'x' }, { id: 'cus_b' }]);
    expect([...m.keys()]).toEqual(['cus_a']);
    expect(m.get('cus_a').title.length).toBe(16);
    expect(aidsBaseFor('/samples/classroom-custom.json')).toBe('/samples/aids/');
  });
  it('範例 rig.json 通過驗證', () => {
    const rig = JSON.parse(readFileSync('public/samples/aids/cus_sample1/rig.json', 'utf8'));
    expect(validateRig(rig).errors).toEqual([]);
  });
});

import { isAidId, applyCmd } from '../src/net/protocol.js';
describe('同步協定接受自訂教具 id', () => {
  it('isAidId', () => {
    expect(isAidId('wiper')).toBe(true); expect(isAidId('cus_abc')).toBe(true);
    expect(isAidId('engine')).toBe(false); expect(isAidId('cus_<x>')).toBe(false);
  });
});
describe('老師把自訂教具放上中央桌', () => {
  it('applyCmd 接受 cus_ id', () => {
    const s = applyCmd({ mode: 'free', table: { kind: 'empty', aid: null, works: [], stage: 0 }, boardPage: null, view: null }, { table: { kind: 'aid', aid: 'cus_abc', stage: 0 } });
    expect(s.table?.aid ?? s.state?.table?.aid).toBe('cus_abc');
  });
});

const fourBar = (over = {}) => ({
  version: 1, title: '四連桿',
  parts: [
    { id: 'crank', node: 'Crank', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0, 0.1, 0] } },
    { id: 'rocker', node: 'Rocker', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0.1, 0.1, 0] } },
    { id: 'coupler', node: 'Coupler', joint: { type: 'rod' } },
    { id: 'arm', node: 'Arm', joint: { type: 'rotary', axis: [0, 0, 1], pivot: [0.1, 0.1, 0.02] } },
  ],
  links: [
    { type: 'fourBar', crank: 'crank', rocker: 'rocker', coupler: 'coupler', r2: 0.03, r3: 0.1, r4: 0.07, crank0: 90, ...over },
    { type: 'linear', from: 'rocker', to: 'arm', ratio: 1 },
  ],
  motor: { part: 'crank', rpm: 30 },
});

describe('四連桿(fourBar)', () => {
  it('曲柄搖桿:整圈都裝得起來、建模姿勢 = 0、連桿長度不變、下游 linear 跟著搖桿', () => {
    const v = validateRig(fourBar());
    expect(v.errors).toEqual([]);
    const rig = v.rig, L = rig.links[0];
    const s0 = solveRig(rig, { crank: 0 });
    expect(s0.ok).toBe(true);
    expect(s0.get('rocker').value).toBeCloseTo(0, 12);
    expect(s0.get('coupler').angle).toBeCloseTo(0, 12);
    let lo = Infinity, hi = -Infinity;
    for (let th = 0; th < 2 * Math.PI; th += 0.1) {
      const s = solveRig(rig, { crank: th });
      expect(s.ok).toBe(true);
      const t4 = L.rest.theta4 + s.get('rocker').value, t3 = L.rest.theta3 + s.get('coupler').angle;
      const A = [L.rest.A.x + s.get('coupler').pin[0], L.rest.A.y + s.get('coupler').pin[1]];
      const B = [L.r1 + L.r4 * Math.cos(t4), L.r4 * Math.sin(t4)];
      expect(Math.hypot(B[0] - A[0], B[1] - A[1])).toBeCloseTo(0.1, 9);                 // 連桿長
      expect(Math.atan2(B[1] - A[1], B[0] - A[0])).toBeCloseTo(Math.atan2(Math.sin(t3), Math.cos(t3)), 9);   // 連桿角
      expect(s.get('arm').value).toBeCloseTo(s.get('rocker').value, 12);
      lo = Math.min(lo, s.get('rocker').value); hi = Math.max(hi, s.get('rocker').value);
    }
    expect(hi - lo).toBeGreaterThan(0.5);                       // 搖桿有擺動
    expect(grabTarget(rig, 'rocker', 0.1)).toBe(null);           // 搖桿不能反推
    expect(grabTarget(rig, 'crank', 0.1)).toEqual({ id: 'crank', d: 0.1 });
  });
  it('非葛氏:某些曲柄角裝不起來 → ok = false', () => {
    const { rig } = validateRig(fourBar({ r2: 0.06, r3: 0.05, r4: 0.06, crank0: 60 }));
    let bad = 0;
    for (let th = 0; th < 2 * Math.PI; th += 0.1) if (!solveRig(rig, { crank: th }).ok) bad++;
    expect(bad).toBeGreaterThan(0);
  });
  it('擋錯誤:軸不平行、不同平面、缺 crank0、建模姿勢裝不起來、branch', () => {
    const a = fourBar(); a.parts[1].joint.axis = [0, 1, 0];
    expect(validateRig(a).errors.some(e => /平行/.test(e.msg))).toBe(true);
    const b = fourBar(); b.parts[1].joint.pivot = [0.1, 0.1, 0.05];
    expect(validateRig(b).errors.some(e => /同一個平面/.test(e.msg))).toBe(true);
    const c = fourBar(); delete c.links[0].crank0;
    expect(validateRig(c).errors.some(e => e.path === 'links[0].crank0')).toBe(true);
    expect(validateRig(fourBar({ r3: 0.01 })).errors.some(e => /裝不起來/.test(e.msg))).toBe(true);
    expect(validateRig(fourBar({ branch: 2 })).errors.some(e => e.path === 'links[0].branch')).toBe(true);
  });
});
