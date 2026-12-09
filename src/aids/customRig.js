// 自訂教具的機構描述(rig.json)— 驗證與求解。純 JS,瀏覽器與 Worker 共用,不依賴 three。
// 格式說明見 docs/自訂教具規格.md。
//
// 座標:GLB 場景座標(公尺,Y 朝上)。角度:rig.json 用「度」,執行時用弧度。
// 每個會動的零件(part)有一個關節(joint):
//   rotary:繞 axis(過 pivot)轉;值 = 角度(弧度,右手定則)
//   slide :沿 axis 移動;值 = 位移(公尺)
//   rod   :連桿(只能由 sliderCrank 帶動),值由曲柄算出
// 連動(links):
//   linear     :to = from × ratio + offset(齒輪 rad→rad、齒條 rad→m、皮帶…)
//   sliderCrank:曲柄(rotary)→ 滑塊(slide)+ 連桿(rod,可省略)。建模姿勢:曲柄指向滑塊(θ = 0,滑塊在最遠處)
//   fourBar    :曲柄(rotary)→ 搖桿(rotary)+ 連桿(rod,可省略)。機架 = 兩根轉軸的距離;建模姿勢的曲柄角 = crank0(度,從曲柄軸指向搖桿軸的方向量)
//               轉到裝不起來的角度(非葛氏、死點外)會卡住:solveRig 回傳 ok = false
// 沒有被任何連動帶動的零件 = 自由度(學生可以直接轉 / 拉,馬達也只能裝在這種零件上)。

export const RIG_LIMITS = Object.freeze({
  parts: 24, links: 32, readouts: 6, title: 16, label: 8, node: 64,
  pivot: 2, slide: 1, ratio: 1000, rpm: 600,
  glbBytes: 8 * 1024 * 1024, tris: 100000, drawCalls: 24, bbox: 0.8,
  perTeacher: 20,
});
const ID_RE = /^[A-Za-z0-9_-]{1,24}$/;
const DEG = Math.PI / 180;
import { solve as solveFourBar } from '../kinematics/fourBar.js';

/** 和 three.js PropertyBinding.sanitizeNodeName 一樣(GLTFLoader 載入後的節點名)。 */
export const sanitizeNodeName = n => String(n).replace(/\s/g, '_').replace(/[[\].:/]/g, '');

const num = v => typeof v === 'number' && Number.isFinite(v);
const vec3 = v => Array.isArray(v) && v.length === 3 && v.every(num);
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const clean = (s, n) => [...String(s ?? '').replace(/<[^>]*>/g, '').replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').trim()].slice(0, n).join('');

/**
 * 驗證 rig.json。glb(選填):{ nodes: [{ name, children }] }(GLB 的 JSON)→ 檢查節點存在、會動的零件不互相巢狀。
 * 回傳 { ok, errors: [{ path, msg }], rig }(rig 是清理過的版本:標題、標籤去掉 HTML)。
 */
export function validateRig(raw, glb = null) {
  const errors = [], err = (path, msg) => errors.push({ path, msg });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: [{ path: '', msg: 'rig.json 必須是物件' }], rig: null };
  if (raw.version !== 1) err('version', 'version 必須是 1');
  const title = clean(raw.title, RIG_LIMITS.title);
  if (!title) err('title', `請填名稱(1–${RIG_LIMITS.title} 字)`);
  const parts = Array.isArray(raw.parts) ? raw.parts : (err('parts', 'parts 必須是陣列'), []);
  if (parts.length < 1 || parts.length > RIG_LIMITS.parts) err('parts', `零件 1–${RIG_LIMITS.parts} 個`);
  const links = raw.links === undefined ? [] : Array.isArray(raw.links) ? raw.links : (err('links', 'links 必須是陣列'), []);
  if (links.length > RIG_LIMITS.links) err('links', `連動最多 ${RIG_LIMITS.links} 個`);

  const byId = new Map(), nodesUsed = new Set();
  const outParts = parts.map((p, i) => {
    const at = `parts[${i}]`;
    if (!p || typeof p !== 'object') { err(at, '格式錯誤'); return null; }
    if (!ID_RE.test(p.id ?? '')) err(`${at}.id`, 'id 只能用英數字、_、-(1–24 字)');
    else if (byId.has(p.id)) err(`${at}.id`, `id 重複:${p.id}`);
    if (typeof p.node !== 'string' || !p.node || p.node.length > RIG_LIMITS.node) err(`${at}.node`, '要填 GLB 裡的節點(物件)名稱');
    else if (nodesUsed.has(sanitizeNodeName(p.node))) err(`${at}.node`, `節點重複使用:${p.node}`);
    else nodesUsed.add(sanitizeNodeName(p.node));
    const j = p.joint ?? {};
    const out = { id: p.id, node: p.node, label: clean(p.label ?? p.id, RIG_LIMITS.label), joint: { type: j.type } };
    if (j.type === 'rotary' || j.type === 'slide') {
      if (!vec3(j.axis) || Math.hypot(...j.axis) < 1e-6) err(`${at}.joint.axis`, 'axis 要是 [x, y, z] 且不能是 0');
      else out.joint.axis = norm(j.axis);
    }
    if (j.type === 'rotary') {
      if (!vec3(j.pivot) || j.pivot.some(v => Math.abs(v) > RIG_LIMITS.pivot)) err(`${at}.joint.pivot`, `pivot 要是 [x, y, z](公尺,±${RIG_LIMITS.pivot} 內)`);
      else out.joint.pivot = j.pivot.slice();
      if (j.min !== undefined || j.max !== undefined) {
        if (!num(j.min) || !num(j.max) || j.min >= j.max) err(`${at}.joint`, 'min / max(度)要一起填,而且 min < max');
        else { out.joint.min = j.min * DEG; out.joint.max = j.max * DEG; }
      }
    } else if (j.type === 'slide') {
      if (!num(j.min) || !num(j.max) || j.min >= j.max || Math.abs(j.min) > RIG_LIMITS.slide || Math.abs(j.max) > RIG_LIMITS.slide) err(`${at}.joint`, `滑動要填 min < max(公尺,±${RIG_LIMITS.slide} 內)`);
      else { out.joint.min = j.min; out.joint.max = j.max; }
    } else if (j.type !== 'rod') err(`${at}.joint.type`, 'joint.type 只能是 rotary、slide、rod');
    if (ID_RE.test(p.id ?? '') && !byId.has(p.id)) byId.set(p.id, out);
    return out;
  }).filter(Boolean);

  // 連動
  const driver = new Map();      // 被帶動的零件 id → link
  const setDriver = (id, l, path) => { if (driver.has(id)) err(path, `${id} 已經被別的連動帶動了(一個零件只能有一個來源)`); else driver.set(id, l); };
  const outLinks = links.map((l, i) => {
    const at = `links[${i}]`;
    if (!l || typeof l !== 'object') { err(at, '格式錯誤'); return null; }
    if (l.type === 'linear') {
      const a = byId.get(l.from), b = byId.get(l.to);
      if (!a) err(`${at}.from`, `找不到零件:${l.from}`);
      if (!b) err(`${at}.to`, `找不到零件:${l.to}`);
      if (a && b && (a.joint.type === 'rod' || b.joint.type === 'rod')) err(at, 'linear 不能用在 rod');
      if (l.from === l.to) err(at, '不能自己帶動自己');
      if (!num(l.ratio) || l.ratio === 0 || Math.abs(l.ratio) > RIG_LIMITS.ratio) err(`${at}.ratio`, `ratio 要是非 0 數字(±${RIG_LIMITS.ratio} 內)`);
      if (l.offset !== undefined && !num(l.offset)) err(`${at}.offset`, 'offset 要是數字');
      const o = { type: 'linear', from: l.from, to: l.to, ratio: l.ratio, offset: l.offset ?? 0 };
      if (b) setDriver(l.to, o, `${at}.to`);
      return o;
    }
    if (l.type === 'sliderCrank') {
      const c = byId.get(l.crank), s = byId.get(l.slider), r = l.rod === undefined ? null : byId.get(l.rod);
      if (!c || c.joint.type !== 'rotary') err(`${at}.crank`, 'crank 要是 rotary 零件');
      if (!s || s.joint.type !== 'slide') err(`${at}.slider`, 'slider 要是 slide 零件');
      if (l.rod !== undefined && (!r || r.joint.type !== 'rod')) err(`${at}.rod`, 'rod 要是 rod 零件');
      if (!num(l.r) || l.r <= 0 || !num(l.l) || l.l <= l.r) err(at, '曲柄長 r、連桿長 l(公尺)要 0 < r < l');
      if (c?.joint.axis && s?.joint.axis && Math.abs(dot(c.joint.axis, s.joint.axis)) > 1e-3) err(at, '滑塊的 axis 要和曲柄的 axis 垂直');
      const o = { type: 'sliderCrank', crank: l.crank, slider: l.slider, rod: l.rod ?? null, r: l.r, l: l.l };
      if (s) setDriver(l.slider, o, `${at}.slider`);
      if (r) setDriver(l.rod, o, `${at}.rod`);
      return o;
    }
    if (l.type === 'fourBar') {
      const c = byId.get(l.crank), k = byId.get(l.rocker), r = l.coupler === undefined ? null : byId.get(l.coupler);
      if (!c || c.joint.type !== 'rotary') err(`${at}.crank`, 'crank 要是 rotary 零件');
      if (!k || k.joint.type !== 'rotary') err(`${at}.rocker`, 'rocker 要是 rotary 零件');
      if (l.coupler !== undefined && (!r || r.joint.type !== 'rod')) err(`${at}.coupler`, 'coupler 要是 rod 零件');
      if (![l.r2, l.r3, l.r4].every(v => num(v) && v > 0)) err(at, '曲柄 r2、連桿 r3、搖桿 r4(公尺)都要大於 0');
      if (!num(l.crank0)) err(`${at}.crank0`, 'crank0 要填建模姿勢的曲柄角(度)');
      if (l.branch !== undefined && l.branch !== 1 && l.branch !== -1) err(`${at}.branch`, 'branch 只能是 1 或 -1');
      const o = { type: 'fourBar', crank: l.crank, rocker: l.rocker, coupler: l.coupler ?? null, r2: l.r2, r3: l.r3, r4: l.r4, crank0: (l.crank0 ?? 0) * DEG, branch: l.branch ?? 1 };
      if (c?.joint.axis && k?.joint.axis && c.joint.pivot && k.joint.pivot && !errors.length) {
        const n = c.joint.axis, g = sub(k.joint.pivot, c.joint.pivot), r1 = Math.hypot(...g);
        if (Math.abs(dot(n, k.joint.axis)) < 0.999) err(at, '曲柄和搖桿的 axis 要平行');
        else if (r1 < 1e-4) err(at, '曲柄軸和搖桿軸不能在同一點');
        else if (Math.abs(dot(g, n)) > Math.max(0.001, r1 * 0.01)) err(at, '曲柄軸和搖桿軸要在同一個平面上(兩軸連線要和 axis 垂直)');
        else {
          const u = norm(g), v = cross(n, u);
          const rest = solveFourBar(r1, o.r2, o.r3, o.r4, o.crank0, o.branch);
          if (!rest.ok) err(at, '建模姿勢裝不起來:檢查 r2、r3、r4 和 crank0');
          else Object.assign(o, { r1, n, u, v, rest });
        }
      }
      if (k) setDriver(l.rocker, o, `${at}.rocker`);
      if (r) setDriver(l.coupler, o, `${at}.coupler`);
      return o;
    }
    err(`${at}.type`, 'type 只能是 linear、sliderCrank、fourBar');
    return null;
  }).filter(Boolean);
  for (const p of outParts) if (p.joint.type === 'rod' && !driver.has(p.id)) err(`parts`, `rod 零件 ${p.id} 要由 sliderCrank 或 fourBar 帶動`);

  // 不能有循環
  const order = [];
  if (!errors.length) {
    const state = new Map();
    const visit = id => {
      if (state.get(id) === 2) return true;
      if (state.get(id) === 1) return false;
      state.set(id, 1);
      const l = driver.get(id);
      const src = l ? (l.type === 'linear' ? l.from : l.crank) : null;   // sliderCrank / fourBar 的來源都是 crank
      if (src && !visit(src)) return false;
      state.set(id, 2); order.push(id); return true;
    };
    for (const p of outParts) if (!visit(p.id)) { err('links', `連動形成循環(${p.id})`); break; }
  }

  // 馬達、顯示
  let motor = null;
  if (raw.motor !== undefined) {
    const p = byId.get(raw.motor?.part);
    if (!p || p.joint.type !== 'rotary' || driver.has(p.id)) err('motor.part', 'motor.part 要是沒有被帶動的 rotary 零件');
    if (!num(raw.motor?.rpm) || raw.motor.rpm === 0 || Math.abs(raw.motor.rpm) > RIG_LIMITS.rpm) err('motor.rpm', `rpm 要是非 0 數字(±${RIG_LIMITS.rpm} 內)`);
    motor = { part: raw.motor?.part, rpm: raw.motor?.rpm };
  }
  const readouts = raw.readouts === undefined ? [] : Array.isArray(raw.readouts) ? raw.readouts : (err('readouts', 'readouts 必須是陣列'), []);
  if (readouts.length > RIG_LIMITS.readouts) err('readouts', `顯示最多 ${RIG_LIMITS.readouts} 個`);
  const outReadouts = readouts.map((r, i) => {
    const p = byId.get(r?.part);
    if (!p || p.joint.type === 'rod') err(`readouts[${i}].part`, '要是 rotary 或 slide 零件');
    return { part: r?.part, label: clean(r?.label ?? p?.label ?? r?.part, RIG_LIMITS.label) };
  });

  // 對照 GLB 節點
  if (glb && !errors.length) checkNodes(outParts, glb, err);

  const rig = { version: 1, title, parts: outParts, links: outLinks, motor, readouts: outReadouts, order };
  return { ok: errors.length === 0, errors, rig: errors.length ? null : rig };
}

function checkNodes(parts, glb, err) {
  const nodes = glb.nodes ?? [];
  const idx = new Map();
  nodes.forEach((n, i) => { if (n.name !== undefined) idx.set(sanitizeNodeName(n.name), i); });
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach(c => { if (Number.isInteger(c) && c < nodes.length) parent[c] = i; }));
  const moving = new Map();
  parts.forEach((p, i) => {
    const k = idx.get(sanitizeNodeName(p.node));
    if (k === undefined) err(`parts[${i}].node`, `GLB 裡找不到節點「${p.node}」`);
    else moving.set(k, p.id);
  });
  for (const [k, id] of moving) {
    for (let a = parent[k], guard = 0; a >= 0 && guard < 1000; a = parent[a], guard++) {
      if (moving.has(a)) { err('parts', `會動的零件不能放在另一個會動的零件底下(${id} 在 ${moving.get(a)} 裡面);請在 Blender 取消父子關係`); break; }
    }
  }
}

/** 這個連動帶動哪些零件。 */
export const linkTargets = l => l.type === 'linear' ? [l.to] : l.type === 'sliderCrank' ? [l.slider, l.rod].filter(Boolean) : [l.rocker, l.coupler].filter(Boolean);
/** 零件 id → 帶動它的連動。 */
const drivenBy = rig => { const m = new Map(); for (const l of rig.links) for (const t of linkTargets(l)) m.set(t, l); return m; };

/** 自由度:沒有被帶動的零件 id。 */
export function freeParts(rig) {
  const driven = drivenBy(rig);
  return rig.parts.filter(p => !driven.has(p.id)).map(p => p.id);
}

/** 把值限制在關節範圍內(rotary 沒填 min / max 就不限)。 */
export function clampJoint(part, v) {
  const j = part.joint;
  if (j.min === undefined) return v;
  return Math.min(j.max, Math.max(j.min, v));
}

/**
 * 求解:free = { 自由度 id: 值 } → 每個零件的姿勢值。
 * 回傳 Map id → { value }(rotary 弧度、slide 公尺);rod 另有 { angle, pin: [du, dv] }(相對建模姿勢,單位公尺 / 弧度)。
 * 四連桿裝不起來時 map.ok = false(呼叫端要退回上一個值:卡住)。
 */
export function solveRig(rig, free) {
  const byId = new Map(rig.parts.map(p => [p.id, p]));
  const linkTo = drivenBy(rig);
  const out = new Map(); out.ok = true;
  for (const id of rig.order) {
    const l = linkTo.get(id), p = byId.get(id);
    if (!l) { out.set(id, { value: clampJoint(p, free[id] ?? 0) }); continue; }
    if (l.type === 'linear') { out.set(id, { value: out.get(l.from).value * l.ratio + l.offset }); continue; }
    const th = out.get(l.crank).value;
    if (l.type === 'sliderCrank') {
      const s = Math.sin(th), c = Math.cos(th);
      if (id === l.slider) out.set(id, { value: l.r * c + Math.sqrt(Math.max(0, l.l * l.l - l.r * l.r * s * s)) - (l.r + l.l) });
      else out.set(id, { value: 0, angle: -Math.asin((l.r * s) / l.l), pin: [l.r * (c - 1), l.r * s] });
      continue;
    }
    // fourBar:θ2 = 建模角 + 曲柄轉過的角度
    const f = solveFourBar(l.r1, l.r2, l.r3, l.r4, l.crank0 + th, l.branch);
    if (!f.ok) { out.ok = false; out.set(id, id === l.rocker ? { value: 0 } : { value: 0, angle: 0, pin: [0, 0] }); continue; }
    if (id === l.rocker) out.set(id, { value: unwrap(f.theta4 - l.rest.theta4) });
    else out.set(id, { value: 0, angle: unwrap(f.theta3 - l.rest.theta3), pin: [f.A.x - l.rest.A.x, f.A.y - l.rest.A.y] });
  }
  return out;
}
const unwrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * 抓住某個零件、轉 / 拉了 d(rotary 弧度、slide 公尺)→ 換算成要加在哪個自由度、加多少。
 * linear 連動鏈可以反推(除以 ratio 的乘積);滑塊、連桿(sliderCrank)不能直接抓 → null。
 */
export function grabTarget(rig, id, d) {
  const linkTo = drivenBy(rig);
  let cur = id, k = 1;
  for (let guard = 0; guard < 100; guard++) {
    const l = linkTo.get(cur);
    if (!l) return { id: cur, d: d / k };
    if (l.type !== 'linear') return null;   // 滑塊、搖桿、連桿:不能反推
    k *= l.ratio; cur = l.from;
  }
  return null;
}

/** 曲柄平面的座標軸:sliderCrank u = 滑塊方向;fourBar u = 曲柄軸指向搖桿軸。v = n × u(曲柄正轉時往 +v)。 */
export function crankFrame(rig, link) {
  if (link.type === 'fourBar') return { n: link.n, u: link.u, v: link.v };
  const byId = new Map(rig.parts.map(p => [p.id, p]));
  const n = byId.get(link.crank).joint.axis, u = byId.get(link.slider).joint.axis;
  return { n, u, v: cross(n, u) };
}

/** 連桿(rod)在建模姿勢的銷位置(曲柄端,GLB 座標)。 */
export function rodRest(rig, link) {
  const c = rig.parts.find(p => p.id === link.crank).joint.pivot, f = crankFrame(rig, link);
  const [du, dv] = link.type === 'fourBar' ? [link.rest.A.x, link.rest.A.y] : [link.r, 0];
  return [0, 1, 2].map(i => c[i] + f.u[i] * du + f.v[i] * dv);
}
