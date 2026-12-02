// 作品上傳前處理(規格 v3 第 8.1–8.3 節),全部在瀏覽器裡做,檔案只當資料讀:
//   解析(GLB / STL / OBJ)→ 檢查限制 → 換算單位 → 依材質合併網格(≤ 8 個 draw call)→ 精細版 GLB
//   → 簡化版(meshoptimizer,≤ 3,000 面,顏色烘成頂點色、單一材質)→ 512 × 512 WebP 縮圖。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { inspectGlb } from './glb.js';
import { toStandard } from './loader.js';
import { WORK_LIMITS as L } from './limits.js';

export class WorkError extends Error {}
const no = msg => { throw new WorkError(msg); };
const DEFAULT_COLOR = '#C9A77C';   // STL / 沒有材質的 OBJ:淺木色(像學生做的作品,也和作品櫃搭)

/** 判斷檔案類型(副檔名 + 檔頭)。 */
export function detectKind(name, buf) {
  const ext = String(name).toLowerCase().split('.').pop();
  const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (head.length === 4 && head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) return 'glb';
  if (ext === 'gltf') no('.gltf 的貼圖和資料是分開的檔案,請改匯出成單一的 .glb');
  if (ext === 'stl') return 'stl';
  if (ext === 'obj') return 'obj';
  if (ext === 'glb') no('不是有效的 GLB 檔');
  no('只接受 GLB、STL、OBJ 檔');
}

/** 單位換算:最大邊 > 10 視為公釐(× 0.001),太小時改用公分(× 0.01)。回傳倍率。 */
export function unitScale(maxDim) {
  if (!(maxDim > 0)) no('模型是空的');
  if (maxDim <= L.bboxMax) return 1;
  const mm = maxDim * 0.001;
  return mm >= 0.02 ? 0.001 : 0.01;
}

async function parse(kind, buf) {
  if (kind === 'glb') {
    const info = inspectGlb(buf, { maxBytes: L.originalBytes });
    if (!info.ok) no(info.error);
    if (info.tris > L.tris) no(`三角面太多(${info.tris.toLocaleString()} 面,上限 ${L.tris.toLocaleString()}),請在建模軟體減面後再傳`);
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(u => (u.startsWith('blob:') || u.startsWith('data:') ? u : 'data:application/octet-stream;base64,'));   // 不抓任何外部網址
    const gltf = await new GLTFLoader(manager).parseAsync(buf, '');
    return gltf.scene;
  }
  if (kind === 'stl') {
    const geo = new STLLoader().parse(buf);
    geo.rotateX(-Math.PI / 2);   // STL(CAD / 3D 列印)是 Z 朝上,three 是 Y 朝上
    geo.deleteAttribute('normal'); geo.computeVertexNormals();   // STL 的法向量常常是 0 或錯的,一律依三角形方向重算
    const mat = new THREE.MeshStandardMaterial({ color: DEFAULT_COLOR, roughness: 0.6, vertexColors: !!geo.hasColors });
    return new THREE.Mesh(geo, mat);
  }
  const text = new TextDecoder().decode(buf);
  const g = new OBJLoader().parse(text);
  g.traverse(o => { if (o.isMesh) o.material = [o.material].flat().map(m => (m.color && m.color.getHex() !== 0xffffff ? m : Object.assign(m, { color: new THREE.Color(DEFAULT_COLOR) }))); });
  return g;
}

const triCount = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

/** 每個網格(依材質群組拆開)套上世界座標,回傳 [{ geo, mat }]。 */
function collect(root) {
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse(o => {
    if (!o.isMesh || o.visible === false) return;
    const mats = [o.material].flat().map(toStandard);
    const base = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (o.matrixWorld.determinant() < 0) { const idx = base.index; if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); } }
    if (Array.isArray(o.material) && base.groups.length) {
      // 一個網格多個材質:依群組拆開(有 index 的共用頂點,只切 index;沒有 index 的切頂點)
      for (const gr of base.groups) {
        let part;
        if (base.index) {
          part = new THREE.BufferGeometry();
          for (const [k, a] of Object.entries(base.attributes)) part.setAttribute(k, a);
          part.setIndex(Array.from(base.index.array.slice(gr.start, gr.start + gr.count)));
        } else part = sliceNonIndexed(base, gr.start, gr.count);
        out.push({ geo: part, mat: mats[gr.materialIndex] ?? mats[0] });
      }
    } else out.push({ geo: base, mat: mats[0] });
  });
  return out;
}
function sliceNonIndexed(g, start, count) {
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, new THREE.BufferAttribute(a.array.slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize, a.normalized));
  return out;
}

/** 統一屬性(position / normal / uv / 可選 color)並建立 index,才能合併。 */
function normalize(geo, withColor) {
  const g = new THREE.BufferGeometry();
  const n = geo.attributes.position.count;
  g.setAttribute('position', geo.attributes.position);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  g.setAttribute('normal', geo.attributes.normal);
  g.setAttribute('uv', geo.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (withColor) {
    const c = geo.attributes.color;
    if (c && c.itemSize >= 3) { const arr = new Float32Array(n * 3); for (let i = 0; i < n; i++) arr.set([c.getX(i), c.getY(i), c.getZ(i)], i * 3); g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); }
    else g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  }
  g.setIndex(geo.index ? Array.from(geo.index.array) : Array.from({ length: n }, (_, i) => i));
  return g;
}

/** 依材質合併:材質超過 8 個時,面數少的那些併成一個頂點色材質(貼圖會變成單色)。 */
function mergeByMaterial(parts, warnings) {
  const groups = new Map();
  for (const p of parts) { if (!groups.has(p.mat)) groups.set(p.mat, []); groups.get(p.mat).push(p.geo); }
  let list = [...groups].map(([mat, geos]) => ({ mat, geos, tris: geos.reduce((a, g) => a + triCount(g), 0) })).sort((a, b) => b.tris - a.tris);
  if (list.length > L.drawCalls) {
    const keep = list.slice(0, L.drawCalls - 1), rest = list.slice(L.drawCalls - 1);
    const baked = rest.flatMap(({ mat, geos }) => geos.map(g => bakeColor(g, mat)));
    keep.push({ mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, name: 'merged' }), geos: baked, tris: 0 });
    warnings.push(`材質有 ${list.length} 個,較小的 ${rest.length} 個合併成一個(這些部分的貼圖會變成單色)`);
    list = keep;
  }
  const root = new THREE.Group();
  for (const { mat, geos } of list) {
    const withColor = !!mat.vertexColors;
    const g = mergeGeometries(geos.map(x => normalize(x, withColor)));
    if (!g) no('模型的網格格式無法合併');
    root.add(new THREE.Mesh(g, mat));
  }
  return root;
}

/** 把材質顏色(和貼圖在頂點 UV 的顏色)烘進頂點色。 */
function bakeColor(geo, mat, sampler = textureSampler(mat.map)) {
  const n = geo.attributes.position.count, uv = geo.attributes.uv, src = geo.attributes.color;
  const base = mat.color ?? new THREE.Color('#ffffff'), c = new THREE.Color(), arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c.copy(base);
    if (mat.vertexColors && src) c.multiply(new THREE.Color(src.getX(i), src.getY(i), src.getZ(i)));
    if (sampler && uv) c.multiply(sampler(uv.getX(i), uv.getY(i)));
    arr.set([c.r, c.g, c.b], i * 3);
  }
  const g = geo.clone(); g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
/** 貼圖取樣器:縮到 64 × 64 後依 UV 取色(線性色彩)。 */
function textureSampler(tex) {
  const img = tex?.image;
  if (!img || !(img.width > 0)) return null;
  const S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  try { g.drawImage(img, 0, 0, S, S); } catch { return null; }
  const data = g.getImageData(0, 0, S, S).data, c = new THREE.Color();
  return (u, v) => {
    const x = Math.min(S - 1, Math.max(0, Math.floor((((u % 1) + 1) % 1) * S)));
    const y = Math.min(S - 1, Math.max(0, Math.floor((tex.flipY === false ? (((v % 1) + 1) % 1) : 1 - (((v % 1) + 1) % 1)) * S)));
    const k = (y * S + x) * 4;
    return c.setRGB(data[k] / 255, data[k + 1] / 255, data[k + 2] / 255, THREE.SRGBColorSpace);
  };
}

/** 簡化版:全部烘成頂點色 → 焊接頂點 → meshoptimizer 簡化到 ≤ 3,000 面 → 單一材質。 */
async function buildLod(full) {
  await MeshoptSimplifier.ready;
  const geos = [];
  full.traverse(o => { if (o.isMesh) geos.push(bakeColor(o.geometry, o.material)); });
  const merged = mergeGeometries(geos.map(g => { const x = new THREE.BufferGeometry(); x.setAttribute('position', g.attributes.position); x.setAttribute('color', g.attributes.color); x.setIndex(g.index); return x; }));
  const welded = mergeVertices(merged, 1e-4);
  const pos = welded.attributes.position.array instanceof Float32Array ? welded.attributes.position.array : new Float32Array(welded.attributes.position.array);
  let idx = new Uint32Array(welded.index.array);
  const target = L.lodTris * 3;
  if (idx.length > target) {
    let best = idx;
    for (const err of [0.01, 0.02, 0.05, 0.1, 0.2, 0.4, 1]) {
      const [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, err, ['Prune']);
      best = out;
      if (out.length <= target) break;
    }
    if (best.length > target) best = MeshoptSimplifier.simplifySloppy?.(idx, pos, 3, null, target, 1)?.[0] ?? best.slice(0, target - (target % 3));
    idx = best;
  }
  const lod = new THREE.BufferGeometry();
  lod.setAttribute('position', welded.attributes.position); lod.setAttribute('color', welded.attributes.color);
  lod.setIndex(new THREE.BufferAttribute(idx, 1));
  const compact = mergeVertices(lod.toNonIndexed(), 1e-5);   // 去掉沒用到的頂點
  compact.computeVertexNormals();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(compact, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, name: 'lod' })));
  return root;
}

async function exportGlb(root, maxTextureSize) {
  return new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize });
}

/**
 * 處理一個檔案。onStep(text) 回報進度。回傳 { full, lod, thumb(Blob), bbox, tris, trisLod, drawCalls, warnings, preview(Object3D) }。
 * viewer = createViewer(...)(用來顯示預覽與拍縮圖)。
 */
export async function processWork(file, { viewer, onStep = () => {} } = {}) {
  if (!file) no('請選擇檔案');
  if (file.size > L.originalBytes) no(`檔案太大(${(file.size / 1048576).toFixed(1)} MB,上限 5 MB)`);
  const buf = await file.arrayBuffer();
  const kind = detectKind(file.name, buf);
  onStep('讀取模型…');
  let root;
  try { root = await parse(kind, buf); } catch (e) { if (e instanceof WorkError) throw e; no(`模型讀不出來(${e.message ?? e})`); }
  const warnings = [];
  const parts = collect(root);
  if (!parts.length) no('檔案裡沒有模型');
  const tris = Math.round(parts.reduce((a, p) => a + triCount(p.geo), 0));
  if (tris > L.tris) no(`三角面太多(${tris.toLocaleString()} 面,上限 ${L.tris.toLocaleString()}),請在建模軟體減面後再傳`);

  onStep('整理網格與材質…');
  const full = mergeByMaterial(parts, warnings);
  // 單位換算 + 原點移到底部中央
  let box = new THREE.Box3().setFromObject(full);
  const size = box.getSize(new THREE.Vector3()), k = unitScale(Math.max(size.x, size.y, size.z));
  if (k !== 1) warnings.push(k === 0.001 ? '模型單位看起來是公釐,已換算成公尺' : '模型單位看起來是公分,已換算成公尺');
  const c = box.getCenter(new THREE.Vector3());
  for (const m of full.children) { m.geometry.translate(-c.x, -box.min.y, -c.z); m.geometry.scale(k, k, k); }
  box = new THREE.Box3().setFromObject(full);
  const bbox = box.getSize(new THREE.Vector3()).toArray().map(v => Math.max(0.001, +v.toFixed(4)));
  if (Math.max(...bbox) > L.bboxMax) no('模型太大(超過 10 公尺)');
  // 貼圖:不透明的用 JPEG(檔案小),超過 2048 px 由匯出器縮小
  full.traverse(o => { if (!o.isMesh) return; for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) { const t = o.material[key]; if (t) t.userData.mimeType = o.material.transparent && key === 'map' ? 'image/png' : 'image/jpeg'; } });

  onStep('產生精細版…');
  const fullBuf = await exportGlb(full, L.texture);
  const fi = inspectGlb(fullBuf, { maxBytes: L.fullBytes });
  if (!fi.ok) no(fi.error.startsWith('檔案太大') ? `處理後的檔案還是太大(${(fullBuf.byteLength / 1048576).toFixed(1)} MB),請減少或縮小貼圖` : fi.error);

  onStep('產生簡化版…');
  const lod = await buildLod(full);
  const lodBuf = await exportGlb(lod, L.lodTexture);
  const li = inspectGlb(lodBuf, { maxBytes: L.lodBytes });
  if (!li.ok || li.tris > L.lodTris) no('簡化版產生失敗(模型可能太複雜),請先在建模軟體減面');

  onStep('拍縮圖…');
  let thumb = null;
  if (viewer) { viewer.setObject(full); thumb = await viewer.snapshot(L.thumb); }
  return {
    full: new Blob([fullBuf], { type: 'model/gltf-binary' }), lod: new Blob([lodBuf], { type: 'model/gltf-binary' }), thumb,
    bbox, tris: fi.tris, trisLod: li.tris, drawCalls: fi.drawCalls, bytesFull: fullBuf.byteLength, bytesLod: lodBuf.byteLength,
    warnings, preview: full, kind,
  };
}
