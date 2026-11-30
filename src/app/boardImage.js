// 黑板圖片的上傳前處理(規格 v3 第 7 節):PNG / JPG / WebP ≤ 2 MB → 縮到符合分區比例(中區最寬 2048 px、
// 右區 1536 px)→ 加一層淡淡的粉筆灰濾鏡 → WebP。老師頁(P9)上傳前呼叫;場景只負責顯示。
// targetSize / checkFile 是純函式(有單元測試);processBoardImage 需要瀏覽器(canvas)。

export const BOARD_IMAGE = Object.freeze({
  maxBytes: 2 * 1024 * 1024,
  types: ['image/png', 'image/jpeg', 'image/webp'],
  // 分區寬 ÷ 高(黑板高 1.2 m:中區 1.8 m、右區 1.2 m)
  aspect: { center: 1.8 / 1.2, right: 1.2 / 1.2 },
  maxWidth: { center: 2048, right: 1536 },
  quality: 0.85,
});

/** 檢查檔案類型與大小。回傳 null(可以)或錯誤訊息。 */
export function checkFile({ type, size }) {
  if (!BOARD_IMAGE.types.includes(type)) return '只接受 PNG、JPG、WebP';
  if (!(size > 0)) return '檔案是空的';
  if (size > BOARD_IMAGE.maxBytes) return '圖片要小於 2 MB';
  return null;
}

/** 縮放後尺寸:等比放進「分區比例、最寬 maxWidth」的框,不放大。 */
export function targetSize(w, h, zone) {
  const a = BOARD_IMAGE.aspect[zone], maxW = BOARD_IMAGE.maxWidth[zone];
  if (!a || !(w > 0) || !(h > 0)) throw new Error('bad size or zone');
  const boxW = maxW, boxH = maxW / a;
  const k = Math.min(1, boxW / w, boxH / h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** 粉筆灰濾鏡:略降對比、蒙一層粉筆灰、加細小粉塵顆粒與邊緣淡出(像貼在黑板上、被擦過幾次)。 */
export function chalkFilter(g, width, height, seed = 1) {
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 >>> 0) / 4294967296);
  g.save();
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = 'rgba(214,212,204,0.10)'; g.fillRect(0, 0, width, height);
  const n = Math.round(width * height / 900);
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(235,233,225,${0.05 + rnd() * 0.12})`; g.fillRect(rnd() * width, rnd() * height, 1 + rnd() * 2, 1 + rnd() * 1.5); }
  for (let i = 0; i < 6; i++) {  // 幾道很淡的板擦掃痕
    g.fillStyle = `rgba(225,223,215,${0.03 + rnd() * 0.04})`;
    g.beginPath(); g.ellipse(rnd() * width, rnd() * height, width * (0.2 + rnd() * 0.3), height * (0.04 + rnd() * 0.06), (rnd() - 0.5) * 0.2, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'destination-out';  // 邊緣淡出(只擦四邊的窄條,中間不動)
  const e = Math.min(width, height) * 0.035;
  const fade = (x0, y0, x1, y1, x, y, w, h) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,0.65)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, w, h); };
  fade(0, 0, e, 0, 0, 0, e, height); fade(width, 0, width - e, 0, width - e, 0, e, height);
  fade(0, 0, 0, e, 0, 0, width, e); fade(0, height, 0, height - e, 0, height - e, width, e);
  g.restore();
}

/** 瀏覽器內處理:回傳 { blob(WebP), width, height }。錯誤時丟出含中文訊息的 Error。 */
export async function processBoardImage(file, zone) {
  const bad = checkFile(file); if (bad) throw new Error(bad);
  const bmp = await createImageBitmap(file);
  const { width, height } = targetSize(bmp.width, bmp.height, zone);
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = 'contrast(0.9) saturate(0.85)';
  g.drawImage(bmp, 0, 0, width, height);
  g.filter = 'none';
  bmp.close?.();
  chalkFilter(g, width, height, file.size);
  const blob = c.convertToBlob ? await c.convertToBlob({ type: 'image/webp', quality: BOARD_IMAGE.quality })
    : await new Promise(res => c.toBlob(res, 'image/webp', BOARD_IMAGE.quality));
  if (!blob) throw new Error('這個瀏覽器無法轉成 WebP');
  return { blob, width, height };
}
