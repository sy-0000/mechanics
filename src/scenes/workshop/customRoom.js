// 載入老師的自訂房間 GLB(docs/自訂場景規格.md)。不抓任何外部檔案;GUIDE* 節點拿掉;材質換成 Standard、開陰影。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toStandard } from '../../works/loader.js';
import { GUIDE_RE, RESERVED } from '../customScene.js';

const EMPTY = 'data:application/octet-stream;base64,';

export async function loadCustomRoom(url) {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(u => (u === url || u.startsWith('blob:') || u.startsWith('data:') ? u : EMPTY));
  const gltf = await new GLTFLoader(manager).loadAsync(url);
  const room = gltf.scene; room.name = 'customRoom';
  const drop = [];
  room.traverse(o => { if (o !== room && GUIDE_RE.test(o.name)) drop.push(o); });
  drop.forEach(o => o.parent?.remove(o));
  room.traverse(o => {
    if (o.isLight || o.isCamera) { o.visible = false; return; }
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(toStandard) : toStandard(o.material);
    for (const m of [o.material].flat()) {
      for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].colorSpace = THREE.SRGBColorSpace;
      m.envMapIntensity = 1;
    }
    o.castShadow = !o.material.transparent; o.receiveShadow = true;
    o.userData.customRoom = true; o.userData.dynamic = true;
  });
  room.userData.dynamic = true;   // 不併進工作坊的靜態批次
  const overlaps = reservedOverlaps(room);
  const out = mergeByMaterial(room);
  out.userData.overlaps = overlaps;
  return out;
}

/**
 * 哪些物件擋到保留區(用包圍盒粗估,老師頁顯示警告):回傳 [{ node, zone }]。
 * 貼地的薄物件(地板、地毯,頂端低於 3 cm)與重疊小於 3 cm 的不算。
 */
export function reservedOverlaps(room) {
  room.updateMatrixWorld(true);
  const out = [], box = new THREE.Box3(), z = new THREE.Box3();
  room.traverse(o => {
    if (!o.isMesh) return;
    box.setFromObject(o);
    if (box.max.y < 0.03) return;
    for (const r of RESERVED) {
      z.min.fromArray(r.min); z.max.fromArray(r.max);
      const i = box.clone().intersect(z);
      if (i.isEmpty()) continue;
      const d = i.getSize(new THREE.Vector3());
      if (Math.min(d.x, d.y, d.z) < 0.03) continue;
      out.push({ node: o.name || o.parent?.name || '(沒有名字)', zone: r.name });
    }
  });
  return out;
}

/**
 * 同一個材質的網格合併成一個(房間是靜態的):draw call 數 ≈ 材質數。
 * 屬性組不同(有沒有 uv / 頂點色)的分開合併;合併失敗就保留原樣。
 */
export function mergeByMaterial(room) {
  room.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(room.matrixWorld).invert();
  const buckets = new Map();
  room.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || o.morphTargetInfluences) return;
    const attrs = Object.keys(o.geometry.attributes).filter(k => ['position', 'normal', 'uv', 'color'].includes(k)).sort().join(',');
    const key = `${o.material.uuid}|${attrs}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(o);
  });
  const out = new THREE.Group(); out.name = room.name; out.userData.dynamic = true;
  const bucketed = new Set([...buckets.values()].flat()), keep = [];
  room.traverse(o => { if (o.isMesh && !bucketed.has(o)) keep.push(o); });
  for (const list of buckets.values()) {
    const mat = list[0].material;
    if (list.length === 1) { keep.push(list[0]); continue; }
    const geos = list.map(o => {
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone());
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      g.morphAttributes = {};
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach(g => g.dispose());
    if (!merged) { keep.push(...list); continue; }
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = !mat.transparent; m.receiveShadow = true;
    Object.assign(m.userData, { customRoom: true, dynamic: true });
    out.add(m);
  }
  for (const o of keep) { o.updateMatrixWorld(true); const c = o.clone(false); c.matrix.multiplyMatrices(inv, o.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale); out.add(c); }
  return out;
}

/** 載入失敗時的備用房間:灰色地板 + 前牆,教室功能都能用。 */
export function fallbackRoom() {
  const g = new THREE.Group(); g.name = 'customRoom:fallback'; g.userData.dynamic = true;
  const mat = new THREE.MeshStandardMaterial({ color: '#9C9688', roughness: 0.9 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 9), mat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
  g.add(wall0(g));
  g.traverse(o => { if (o.isMesh) Object.assign(o.userData, { customRoom: true, dynamic: true }); });
  return g;
}
function wall0() {
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(8, 3.2), new THREE.MeshStandardMaterial({ color: '#C9C2B2', roughness: 0.95 }));
  wall.position.set(0, 1.6, -3.8); wall.receiveShadow = true;
  return wall;
}
