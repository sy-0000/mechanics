// 作品名牌(規格 v3 第 6.2、8.5 節):米色小卡 + 木底座,寫作品名稱與作者。
// 一組名牌畫在同一張 canvas(圖集),合併成一個 Mesh → 不論幾件都只多 1 個 draw call。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { plateText } from './arrange.js';
import { loadChalkFont } from '../scenes/workshop/chalkWriter.js';

const FONT = `"ChalkTC", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
const CW = 512, CH = 160;

/**
 * entries: [{ work, x, y, z, w, tilt }](本地座標;卡片中心;w = 卡片寬,高 = w × 0.31)。
 * 回傳 Mesh(userData.redraw() 在字型載入後重畫)。
 */
export function createPlates(entries) {
  const n = Math.max(1, entries.length), cols = 2, rows = Math.ceil(n / cols);
  const canvas = document.createElement('canvas'); canvas.width = CW * cols; canvas.height = CH * rows;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  function draw() {
    g.clearRect(0, 0, canvas.width, canvas.height);
    entries.forEach((e, i) => {
      const x0 = (i % cols) * CW, y0 = Math.floor(i / cols) * CH, { title, author } = plateText(e.work);
      g.fillStyle = '#F4EEDF'; g.fillRect(x0, y0, CW, CH);
      g.strokeStyle = 'rgba(90,76,56,0.35)'; g.lineWidth = 4; g.strokeRect(x0 + 6, y0 + 6, CW - 12, CH - 12);
      g.fillStyle = '#3B3631'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let size = 58; g.font = `${size}px ${FONT}`;
      while (g.measureText(title).width > CW - 40 && size > 30) g.font = `${(size -= 2)}px ${FONT}`;
      g.fillText(title, x0 + CW / 2, y0 + (author ? 62 : CH / 2));
      if (author) { g.fillStyle = '#6E675E'; let a = 38; g.font = `${a}px ${FONT}`; while (g.measureText(author).width > CW - 40 && a > 24) g.font = `${(a -= 2)}px ${FONT}`; g.fillText(author, x0 + CW / 2, y0 + 120); }
    });
    tex.needsUpdate = true;
  }
  draw();
  loadChalkFont().then(draw).catch(() => {});

  const cards = [], stands = [];
  entries.forEach((e, i) => {
    const w = e.w, h = w * CH / CW, tilt = e.tilt ?? 0.55;
    const card = new THREE.PlaneGeometry(w, h);
    const u0 = (i % cols) / cols, v1 = 1 - Math.floor(i / cols) / rows, u1 = u0 + 1 / cols, v0 = v1 - 1 / rows;
    const uv = card.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
    // 卡片往後仰(面向斜上方的學生),下緣離桌面 6 mm
    card.translate(0, h / 2, 0.0015).rotateX(-tilt).translate(e.x, e.y + 0.006, e.z);
    cards.push(card);
    const st = new THREE.BoxGeometry(w * 0.9, 0.008, 0.02);
    st.translate(e.x, e.y + 0.004, e.z - 0.002);
    stands.push(st);
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  const standMat = new THREE.MeshStandardMaterial({ color: '#9C8467', roughness: 0.8 });
  const group = new THREE.Group(); group.name = 'workPlates';
  if (cards.length) {
    const m = new THREE.Mesh(mergeGeometries(cards), mat); m.receiveShadow = true; group.add(m);
    const s = new THREE.Mesh(mergeGeometries(stands), standMat); s.castShadow = false; s.receiveShadow = true; group.add(s);
  }
  group.userData.dispose = () => { group.traverse(o => o.geometry?.dispose()); mat.dispose(); standMat.dispose(); tex.dispose(); };
  return group;
}
