// 黑板預覽(規格 v3 第 14 節「旁邊即時預覽」):用 3D 黑板同一套粉筆排版器(ChalkZone)與字級,畫在一張 canvas 上。
// 同時回報每一區的排版結果(最小字高、是否溢出),溢出的頁不給存檔(見 docs/decisions.md P2)。
import { ChalkZone, loadChalkFont } from '../scenes/workshop/chalkWriter.js';
import { BOARD, BOARD_STYLE } from '../scenes/workshop/layout.js';
import { leftContent, zoneContent, assetUrl } from '../app/boardPages.js';

const BOARD_COLOR = '#2E3230';

export function createBoardPreview(canvas, { assetBase }) {
  const zones = Object.fromEntries(Object.entries(BOARD.zones).map(([name, z]) => [name, new ChalkZone(name, z.w, BOARD.h, BOARD_STYLE[name])]));
  const images = new Map();   // asset → ImageBitmap | 'loading' | 'error'
  let last = null, onLoad = null;
  const fontReady = loadChalkFont().then(() => last && render(last)).catch(() => {});

  function image(asset) {
    const v = images.get(asset);
    if (v && v !== 'loading') return v;
    if (!v) {
      images.set(asset, 'loading');
      const url = assetUrl(assetBase, asset);
      (url ? fetch(url).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => createImageBitmap(b)) : Promise.reject())
        .then(bmp => { images.set(asset, bmp); if (last) render(last); onLoad?.(); }, () => { images.set(asset, 'error'); if (last) render(last); });
    }
    return null;
  }
  /** 新上傳的圖片(還沒從伺服器抓):直接放進快取。 */
  function addImage(asset, bitmap) { images.set(asset, bitmap); }

  function content(part) {
    if (part?.type === 'image') {
      const im = image(part.asset);
      if (im === 'error') return { lines: [{ text: '(圖片無法載入)', chalk: 'white' }] };
      return im ? { image: im } : { lines: [{ text: '(載入圖片中…)', chalk: 'white' }] };
    }
    return zoneContent(part);
  }

  /** 畫出一頁,回傳 { left, center, right } 的 metrics(null = 空白)。 */
  function render(page) {
    last = page;
    const W = canvas.width, H = canvas.height, k = W / BOARD.w;
    const g = canvas.getContext('2d');
    g.fillStyle = BOARD_COLOR; g.fillRect(0, 0, W, H);
    const metrics = {};
    for (const [name, z] of Object.entries(BOARD.zones)) {
      const zone = zones[name];
      const c = name === 'left' ? leftContent(page.left) : content(page[name]);
      zone.render(c, 1, null);
      metrics[name] = c ? zone.metrics : null;
      g.drawImage(zone.canvas, (z.x0 + BOARD.w / 2) * k, 0, z.w * k, H);
    }
    g.strokeStyle = 'rgba(240,238,230,0.35)'; g.lineWidth = Math.max(1, W / 800);
    for (const x of [BOARD.zones.center.x0, BOARD.zones.right.x0]) { g.beginPath(); g.moveTo((x + BOARD.w / 2) * k, H * 0.03); g.lineTo((x + BOARD.w / 2) * k, H * 0.97); g.stroke(); }
    return metrics;
  }

  /** 只排版不畫(存檔前檢查每一頁)。 */
  function measure(page) {
    const out = {};
    for (const name of Object.keys(BOARD.zones)) {
      const c = name === 'left' ? leftContent(page.left) : page[name]?.type === 'image' ? null : zoneContent(page[name]);
      if (!c) { out[name] = null; continue; }
      zones[name].build(c); out[name] = zones[name].metrics;
    }
    return out;
  }
  return { render, measure, addImage, fontReady, set onImage(f) { onLoad = f; } };
}

/** metrics → 給老師看的問題清單(溢出 / 字太小)。 */
export function previewProblems(metrics) {
  const names = { left: '左塊', center: '中區', right: '右區' }, out = [];
  for (const [z, m] of Object.entries(metrics ?? {})) {
    if (!m || m.image) continue;
    if (m.overflow) out.push(`${names[z]}的字太多,放不下(最小字高 ${(m.minGlyphM * 100).toFixed(1)} cm 還是超出),請刪減或拆成兩頁`);
  }
  return out;
}
