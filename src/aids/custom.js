// 自訂教具執行:讀老師上傳的 model.glb + rig.json(規格 docs/自訂教具規格.md),做成和內建教具同樣介面的教具。
//  - 會動的零件各包一層「關節群組」(放在 GLB 場景座標裡),轉 / 滑只改群組,不改模型本身。
//  - 學生可以抓自由度零件與 linear 帶動的零件(反推);有馬達就自動放開 / 關按鈕;readouts 放顯示牌。
//  - 有錯(節點找不到、rig 格式錯)時不丟例外,桌上改顯示錯誤牌,老師預覽時看得到原因。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toStandard } from '../works/loader.js';
import { validateRig, solveRig, grabTarget, freeParts, sanitizeNodeName, crankFrame, rodRest, linkTargets, RIG_LIMITS } from './customRig.js';
import { createButton, createDisplay } from './parts.js';
import { SEM } from './kit.js';
import { sfx, motorStart, motorStop, motorSet } from '../audio/sfx.js';

const EMPTY = 'data:application/octet-stream;base64,';
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

/** 檔案網址:aidsBase + id + '/model.glb' | '/rig.json'。 */
export function customAidUrl(aidsBase, id, file) {
  if (!/^cus_[A-Za-z0-9]{1,32}$/.test(id) || !['model.glb', 'rig.json'].includes(file)) return null;
  return `${aidsBase}${id}/${file}`;
}

async function loadGlb(url) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(u => (u === url || u.startsWith('blob:') || u.startsWith('data:') ? u : EMPTY));   // 不抓任何外部檔案
  return new GLTFLoader(manager).loadAsync(url);
}

/**
 * src:{ modelUrl, rig }(rig 是 rig.json 的物件)或 { modelUrl, rigUrl }。
 * 預覽(老師頁)時 modelUrl 可以是 blob: 網址。
 */
export async function createCustomAid(ctx, src) {
  const root = new THREE.Group();
  const fail = msg => errorAid(root, msg);
  let rigRaw = src.rig;
  try { if (!rigRaw) { const r = await fetch(src.rigUrl); if (!r.ok) throw new Error(`HTTP ${r.status}`); rigRaw = await r.json(); } } catch (e) { return fail(`rig.json 讀取失敗:${e.message}`); }
  let gltf;
  try { gltf = await loadGlb(src.modelUrl); } catch (e) { return fail(`模型讀取失敗:${e.message}`); }
  const v = validateRig(rigRaw, gltf.parser.json);
  if (!v.ok) return fail(v.errors.slice(0, 3).map(e => `${e.path} ${e.msg}`).join('\n'));
  const rig = v.rig;

  // ---------------- 模型:材質統一、原點移到底部中央、太大就縮小 ----------------
  const model = gltf.scene;
  model.traverse(o => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(toStandard) : toStandard(o.material);
    for (const m of [o.material].flat()) for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].colorSpace = THREE.SRGBColorSpace;
    o.castShadow = o.receiveShadow = true;
  });
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const scale = Math.min(1, RIG_LIMITS.bbox / Math.max(size.x, size.z, size.y, 1e-6));
  const wrap = new THREE.Group(); wrap.scale.setScalar(scale);
  model.position.set(-c.x, -box.min.y, -c.z);
  wrap.add(model); root.add(wrap);
  model.updateMatrixWorld(true);

  // ---------------- 關節群組 ----------------
  const parts = new Map(rig.parts.map(p => [p.id, p]));
  const joints = new Map();     // id → { group, part, rest: {pos, quat} }
  const byName = new Map(); model.traverse(o => { if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
  const rodLink = id => rig.links.find(k => k.type !== 'linear' && linkTargets(k).includes(id));
  for (const p of rig.parts) {
    const node = byName.get(sanitizeNodeName(p.node));
    if (!node) return fail(`找不到節點 ${p.node}`);
    const g = new THREE.Group(); g.name = `joint:${p.id}`;
    if (p.joint.type === 'rotary') g.position.fromArray(p.joint.pivot);
    if (p.joint.type === 'rod') g.position.fromArray(rodRest(rig, rodLink(p.id)));   // 連桿:群組放在建模姿勢的曲柄銷位置
    model.add(g); g.updateMatrixWorld(true);
    g.attach(node);                                    // 保持世界姿勢,改掛到關節群組下
    joints.set(p.id, { group: g, part: p, rest: g.position.clone() });
  }

  // ---------------- 狀態與擺姿 ----------------
  const free = Object.fromEntries(freeParts(rig).map(id => [id, 0]));
  const S = { motor: false, lastMove: 0, values: new Map(), prev: new Map(), rate: new Map() };
  const _q = new THREE.Quaternion(), _a = new THREE.Vector3();
  function pose() {
    const sol = solveRig(rig, free);
    if (!sol.ok) return false;                         // 四連桿裝不起來:不更新姿勢
    for (const [id, j] of joints) {
      const s = sol.get(id), t = j.part.joint;
      if (t.type === 'rotary') j.group.quaternion.setFromAxisAngle(_a.fromArray(t.axis), s.value);
      else if (t.type === 'slide') j.group.position.copy(j.rest).addScaledVector(_a.fromArray(t.axis), s.value);
      else {
        const f = crankFrame(rig, rodLink(id));
        j.group.position.copy(j.rest).addScaledVector(_a.fromArray(f.u), s.pin[0]).addScaledVector(_a.fromArray(f.v), s.pin[1]);
        j.group.quaternion.setFromAxisAngle(_a.fromArray(f.n), s.angle);
      }
      S.values.set(id, s.value);
    }
    return true;
  }
  function jam() { if (performance.now() - (S.jamAt ?? 0) > 300) { S.jamAt = performance.now(); sfx.jam(); ctx.feel('jam'); } }

  // ---------------- 互動 ----------------
  function nudge(id, d) {
    const t = grabTarget(rig, id, d); if (!t) return;
    if (S.motor && t.id === rig.motor?.part) return;               // 馬達在轉時不能用手轉同一根
    const p = parts.get(t.id), before = free[t.id];
    free[t.id] += t.d;
    if (p.joint.min !== undefined) {
      free[t.id] = Math.min(p.joint.max, Math.max(p.joint.min, free[t.id]));
      if (free[t.id] === before && t.d !== 0) { sfx.limit(); ctx.feel('limit'); }
    }
    S.lastMove = performance.now();
    if (!pose()) { free[t.id] = before; jam(); }       // 轉到裝不起來的位置:卡住
  }
  for (const [id, j] of joints) {
    if (!grabTarget(rig, id, 1)) continue;                          // 滑塊、連桿:不能直接抓
    const t = j.part.joint, h = new THREE.Object3D(); h.name = `grab:${id}`;
    model.add(h);
    if (t.type === 'rotary') {
      h.position.fromArray(t.pivot); h.quaternion.setFromUnitVectors(Z, _a.fromArray(t.axis).clone());
      j.group.userData.grabbable = { type: 'rotary', pivot: h, onRotate: d => nudge(id, d) };
    } else {
      h.position.copy(j.rest); h.quaternion.setFromUnitVectors(X, _a.fromArray(t.axis).clone());
      j.group.userData.grabbable = { type: 'slide', pivot: h, onSlide: (x, dx) => nudge(id, dx) };
    }
    const b = new THREE.Box3().setFromObject(j.group);
    if (!b.isEmpty()) j.group.userData.grabPoint = j.group.worldToLocal(b.getCenter(new THREE.Vector3()));
  }

  // ---------------- 馬達按鈕、顯示牌(放在模型右前方)----------------
  const fx = size.x * scale / 2 + 0.05, fz = size.z * scale / 2 + 0.04;
  let btn = null, disp = null;
  if (rig.motor) {
    btn = createButton({ color: SEM.input, radius: 0.018, ctx, onPress: () => { S.motor = !S.motor; S.motor ? motorStart() : motorStop(); } });
    btn.group.position.set(fx, 0, fz); root.add(btn.group);
  }
  if (rig.readouts.length) {
    disp = createDisplay({ w: 0.15, h: 0.05 });
    disp.mesh.position.set(rig.motor ? fx - 0.13 : fx - 0.08, 0.05, fz + 0.03); disp.mesh.rotation.x = -0.6; root.add(disp.mesh);
  }
  const readText = () => {
    const f = r => {
      const p = parts.get(r.part), v = p.joint.type === 'rotary' ? Math.abs(S.rate.get(r.part) ?? 0) / (2 * Math.PI) * 60 : (S.values.get(r.part) ?? 0) * 1000;
      return p.joint.type === 'rotary' ? `${r.label} ${v < 0.05 ? '0' : v.toFixed(1)} rpm` : `${r.label} ${v.toFixed(0)} mm`;
    };
    const lines = rig.readouts.map(f);
    return [lines[0], lines.slice(1).join('  ')].filter(Boolean);
  };

  pose();
  return {
    root, defaultStage: 0, stages: [rig.title],
    update(dt) {
      if (S.motor) {
        const k = rig.motor.part, before = free[k];
        free[k] += rig.motor.rpm / 60 * 2 * Math.PI * dt; S.lastMove = performance.now();
        if (pose()) motorSet(0.5, 0); else { free[k] = before; motorSet(0.15, 1); jam(); }   // 馬達卡住(非葛氏):停在原地
      }
      if (dt > 0) for (const [id, v] of S.values) {
        const k = 1 - Math.exp(-dt * 4), r = ((v - (S.prev.get(id) ?? v)) / dt);
        S.rate.set(id, (S.rate.get(id) ?? 0) + (r - (S.rate.get(id) ?? 0)) * k); S.prev.set(id, v);
      }
      disp?.set(readText());
      btn?.update(dt);
    },
    moving: () => S.motor || performance.now() - S.lastMove < 150,
    values: () => Object.fromEntries([...S.values].map(([k, v]) => [k, +v.toFixed(3)])),
    snapshot: () => ({}),
    dispose() { motorStop(); disp?.dispose(); },
    debug: { rig, free, S, nudge, pose },
  };
}

/** 錯誤牌:老師預覽或教室裡都看得到哪裡錯。 */
function errorAid(root, msg) {
  console.warn('[custom aid]', msg);
  const d = createDisplay({ w: 0.36, h: 0.14, bg: '#3A2420', fg: '#F2D9C4' });
  d.mesh.position.set(0, 0.1, 0); d.mesh.rotation.x = -0.3; root.add(d.mesh);
  d.set(['自訂教具有錯誤', ...msg.split('\n').map(s => s.slice(0, 40))]);
  return { root, defaultStage: 0, stages: ['錯誤'], error: msg, update() {}, moving: () => false, values: () => ({}), snapshot: () => ({}), dispose() { d.dispose(); } };
}
