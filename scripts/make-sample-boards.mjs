// 產生範例教室的黑板圖片(public/samples/boards/*.webp):在瀏覽器畫兩張講義圖,經過 processBoardImage(和老師上傳同一套處理)。
// 用法:BASE=http://localhost:5173/ node scripts/make-sample-boards.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const BASE = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${BASE}teacher.html`, { waitUntil: 'domcontentloaded' });
const out = await page.evaluate(async () => {
  const { processBoardImage } = await import('/src/app/boardImage.js');
  const gear = (g, x, y, r, z, col) => {
    g.beginPath();
    for (let i = 0; i <= z * 4; i++) { const a = i / (z * 4) * Math.PI * 2, rr = (i % 4 < 2) ? r + r * 0.12 : r - r * 0.06; g.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
    g.closePath(); g.fillStyle = col; g.fill(); g.strokeStyle = '#333'; g.lineWidth = 3; g.stroke();
    g.beginPath(); g.arc(x, y, r * 0.15, 0, 7); g.fillStyle = '#eee'; g.fill(); g.stroke();
  };
  const paper = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#FBF8F0'; g.fillRect(0, 0, w, h); return [c, g]; };
  const toFile = c => new Promise(res => c.toBlob(b => res(new File([b], 'x.png', { type: 'image/png' })), 'image/png'));
  // 1. 寬圖:兩級齒輪講義(中區)
  const [c1, g1] = paper(2400, 1500);
  g1.fillStyle = '#333'; g1.font = 'bold 90px sans-serif'; g1.fillText('Gear train', 90, 150);
  gear(g1, 600, 820, 170, 10, '#8FA7C4'); gear(g1, 1050, 820, 340, 20, '#C9C9C9'); gear(g1, 1700, 640, 200, 12, '#B9A0C9');
  g1.fillStyle = '#333'; g1.font = '70px sans-serif'; g1.fillText('A: 10', 480, 1280); g1.fillText('B: 20', 960, 1280); g1.fillText('C: 12', 1600, 1000);
  g1.strokeStyle = '#555'; g1.lineWidth = 6; g1.setLineDash([24, 16]); g1.beginPath(); g1.moveTo(90, 820); g1.lineTo(2300, 820); g1.stroke();
  // 2. 方圖:時鐘面(右區)
  const [c2, g2] = paper(1600, 1600);
  g2.beginPath(); g2.arc(800, 800, 640, 0, 7); g2.fillStyle = '#fff'; g2.fill(); g2.strokeStyle = '#333'; g2.lineWidth = 18; g2.stroke();
  g2.fillStyle = '#333'; g2.font = 'bold 130px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
  for (let i = 1; i <= 12; i++) { const a = i / 12 * Math.PI * 2 - Math.PI / 2; g2.fillText(String(i), 800 + 520 * Math.cos(a), 800 + 520 * Math.sin(a)); }
  g2.lineCap = 'round'; g2.strokeStyle = '#3B5E8C'; g2.lineWidth = 30; g2.beginPath(); g2.moveTo(800, 800); g2.lineTo(800, 330); g2.stroke();
  g2.strokeStyle = '#8C3B4A'; g2.lineWidth = 44; g2.beginPath(); g2.moveTo(800, 800); g2.lineTo(1080, 950); g2.stroke();
  const res = {};
  for (const [name, c, zone] of [['brd_gearsheet', c1, 'center'], ['brd_clockface', c2, 'right']]) {
    const file = await toFile(c);
    const { blob, width, height } = await processBoardImage(file, zone);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ''; for (const b of buf) s += String.fromCharCode(b);
    res[name] = { b64: btoa(s), width, height, type: blob.type, inBytes: file.size };
  }
  return res;
});
for (const [name, r] of Object.entries(out)) {
  const buf = Buffer.from(r.b64, 'base64');
  writeFileSync(`public/samples/boards/${name}.webp`, buf);
  console.log(name, r.type, `${r.width}×${r.height}`, `${(r.inBytes / 1024).toFixed(0)} KB → ${(buf.length / 1024).toFixed(0)} KB`);
}
await browser.close();
