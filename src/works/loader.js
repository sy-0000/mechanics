// 作品載入(規格 v3 第 8 節):GLB 只當資料讀。
//  - 只允許載入作品本身的網址;GLB 裡若引用外部 URI(圖片、bin),一律改成空資料不去抓(上傳與伺服器端也會擋)。
//  - 材質統一成 MeshStandardMaterial(保留顏色與貼圖),套教室環境貼圖(scene.environment)。
//  - 同一個檔案只下載、解析一次(Promise 快取);顯示時 clone(共用幾何與材質)。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const EMPTY = 'data:application/octet-stream;base64,';

/** 作品檔案網址:worksBase + id + '/full.glb' | '/lod.glb' | '/thumb.webp'。 */
export function workUrl(worksBase, id, kind) {
  if (!/^wrk_[A-Za-z0-9]{1,32}$/.test(id)) return null;
  const file = { full: 'full.glb', lod: 'lod.glb', thumb: 'thumb.webp' }[kind];
  return file ? `${worksBase}${id}/${file}` : null;
}

/** 把任何材質轉成 MeshStandardMaterial(保留常用欄位)。 */
export function toStandard(m) {
  if (m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) return m;
  const s = new THREE.MeshStandardMaterial({
    name: m.name, color: m.color?.clone() ?? new THREE.Color('#ffffff'), map: m.map ?? null,
    normalMap: m.normalMap ?? null, roughnessMap: m.roughnessMap ?? null, metalnessMap: m.metalnessMap ?? null,
    aoMap: m.aoMap ?? null, emissive: m.emissive?.clone() ?? new THREE.Color(0), emissiveMap: m.emissiveMap ?? null,
    roughness: m.roughness ?? 0.7, metalness: m.metalness ?? 0, transparent: m.transparent, opacity: m.opacity ?? 1,
    alphaTest: m.alphaTest ?? 0, side: m.side, vertexColors: m.vertexColors,
  });
  m.dispose();
  return s;
}

export function createWorkLoader({ worksBase = '/files/works/', maxTexture = 2048 } = {}) {
  const cache = new Map();   // url → Promise<{ scene, tris, drawCalls }>
  function loaderFor(url) {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(u => (u === url || u.startsWith('blob:') || u.startsWith('data:') ? u : EMPTY));
    return new GLTFLoader(manager);
  }
  function prepare(gltf) {
    const root = gltf.scene;
    let tris = 0, drawCalls = 0;
    root.traverse(o => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map(toStandard) : toStandard(o.material);
      for (const m of [o.material].flat()) {
        for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].colorSpace = THREE.SRGBColorSpace;
        m.envMapIntensity = 1;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
          const t = m[k]; const im = t?.image;
          if (im && Math.max(im.width, im.height) > maxTexture) console.warn('[works] 貼圖超過', maxTexture, 'px');
        }
      }
      const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3;
      tris += n; drawCalls += Array.isArray(o.material) ? o.material.length : 1;
      o.castShadow = true; o.receiveShadow = true;
    });
    // 原點移到包圍盒底部中央(放到桌面 / 層板上用)
    const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    root.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
    wrap.add(root);
    wrap.userData.bbox = box.getSize(new THREE.Vector3()).toArray();
    return { scene: wrap, tris: Math.round(tris), drawCalls };
  }
  /** 下載並解析(快取)。kind = 'full' | 'lod'。 */
  function load(id, kind) {
    const url = workUrl(worksBase, id, kind);
    if (!url) return Promise.reject(new Error(`bad work id ${id}`));
    if (!cache.has(url)) {
      const p = loaderFor(url).loadAsync(url).then(prepare);
      p.catch(() => cache.delete(url));
      cache.set(url, p);
    }
    return cache.get(url);
  }
  /** 取得一份可放進場景的複本(共用幾何、材質)。 */
  async function instance(id, kind) {
    const t = await load(id, kind);
    const o = t.scene.clone(true);
    o.userData = { ...t.scene.userData, workId: id, kind, tris: t.tris, drawCalls: t.drawCalls };
    return o;
  }
  /** 依序在背景下載(規格 8.5:先櫃子的簡化版,再展示組的精細版)。錯誤不中斷。 */
  async function preload(list) {
    for (const [id, kind] of list) { try { await load(id, kind); } catch (e) { console.warn('[works] 預先下載失敗', id, kind, e.message); } }
  }
  return { load, instance, preload, url: (id, kind) => workUrl(worksBase, id, kind), get cached() { return cache.size; } };
}
