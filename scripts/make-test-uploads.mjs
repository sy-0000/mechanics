// 產生「學生上傳」測試檔(test-uploads/),給老師 / 開發者在 /upload 實際試傳。
// 純 Node,不需要瀏覽器:node scripts/make-test-uploads.mjs
//   01–04:合格的作品(GLB 有顏色、STL 沒顏色且單位是公釐、OBJ)
//   05:面數超過 50,000 → 應該被擋下(測試錯誤訊息)
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = 'test-uploads';
mkdirSync(OUT, { recursive: true });

// ---------- 幾何(全部用三角形清單 [[x,y,z]×3],平面法線)----------
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];
function box(w, h, d, [cx, cy, cz] = [0, 0, 0]) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const p = (x, y, z) => [x, y, z];
  return [
    ...quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)), // 前 +z
    ...quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)), // 後
    ...quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)), // 右
    ...quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)), // 左
    ...quad(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)), // 上
    ...quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)), // 下
  ];
}
/** 沿 y 軸的旋轉體:輪廓 [[r, y], …] 由下到上,seg 等分。 */
function lathe(profile, seg, [cx, cy, cz] = [0, 0, 0]) {
  const t = [];
  const pt = (r, y, a) => [cx + r * Math.cos(a), cy + y, cz - r * Math.sin(a)];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    for (let j = 0; j < profile.length - 1; j++) {
      const [r0, y0] = profile[j], [r1, y1] = profile[j + 1];
      const A = pt(r0, y0, a0), B = pt(r0, y0, a1), C = pt(r1, y1, a1), D = pt(r1, y1, a0);
      if (r0 > 0) t.push([A, B, C]);
      if (r1 > 0) t.push([A, C, D]);
    }
  }
  return t;
}
const cylinder = (r, h, seg, c = [0, 0, 0]) => lathe([[0, -h / 2], [r, -h / 2], [r, h / 2], [0, h / 2]], seg, c);
/** 齒輪(xz 平面輪廓,沿 y 擠出 h)。 */
function gear(r, teeth, h, [cx, cy, cz] = [0, 0, 0]) {
  const n = teeth * 4, ring = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, rr = i % 4 < 2 ? r * 1.12 : r * 0.92; ring.push([rr * Math.cos(a), rr * Math.sin(a)]); }
  const t = [], y0 = cy - h / 2, y1 = cy + h / 2, P = ([x, z], y) => [cx + x, y, cz - z], O0 = [cx, y0, cz], O1 = [cx, y1, cz];
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    t.push([O1, P(a, y1), P(b, y1)], [O0, P(b, y0), P(a, y0)], ...quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1)));
  }
  return t;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const faceNormal = ([a, b, c]) => norm(cross(sub(b, a), sub(c, a)));

// ---------- GLB 寫入(每個顏色一個 primitive + 一個材質)----------
const hex = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2).concat(1); // sRGB → linear
function writeGlb(file, parts) {
  const bins = [], json = { asset: { version: '2.0', generator: 'make-test-uploads' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'work' }], meshes: [{ primitives: [] }], materials: [], accessors: [], bufferViews: [], buffers: [] };
  let offset = 0;
  const addView = (arr, target) => { const buf = Buffer.from(arr.buffer); bins.push(buf); json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target }); offset += buf.length; return json.bufferViews.length - 1; };
  for (const { tris, color, rough = 0.7, metal = 0 } of parts) {
    const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9);
    tris.forEach((tri, i) => { const n = faceNormal(tri); tri.forEach((v, k) => { pos.set(v, i * 9 + k * 3); nor.set(n, i * 9 + k * 3); }); });
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
    const pv = addView(pos, 34962), nv = addView(nor, 34962);
    json.accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }, { bufferView: nv, componentType: 5126, count: nor.length / 3, type: 'VEC3' });
    json.materials.push({ pbrMetallicRoughness: { baseColorFactor: hex(color), metallicFactor: metal, roughnessFactor: rough } });
    json.meshes[0].primitives.push({ attributes: { POSITION: json.accessors.length - 2, NORMAL: json.accessors.length - 1 }, material: json.materials.length - 1 });
  }
  const bin = Buffer.concat(bins); json.buffers.push({ byteLength: bin.length });
  const pad = (b, ch) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, ch)]);
  const jb = pad(Buffer.from(JSON.stringify(json)), 0x20), bb = pad(bin, 0);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jb.length + 8 + bb.length, 8);
  const ch = (b, type) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]); };
  const out = Buffer.concat([header, ch(jb, 0x4e4f534a), ch(bb, 0x004e4942)]);
  writeFileSync(`${OUT}/${file}`, out);
  return { file, tris: parts.reduce((s, p) => s + p.tris.length, 0), bytes: out.length };
}
function writeStl(file, trisYUp, scale = 1) {
  const tris = trisYUp.map(t => t.map(([x, y, z]) => [x, -z, y]));   // STL 慣例是 Z 朝上(3D 列印軟體)
  const b = Buffer.alloc(84 + tris.length * 50); b.write('test-upload', 0); b.writeUInt32LE(tris.length, 80);
  tris.forEach((tri, i) => { const o = 84 + i * 50; faceNormal(tri).forEach((v, k) => b.writeFloatLE(v, o + k * 4)); tri.forEach((p, j) => p.forEach((v, k) => b.writeFloatLE(v * scale, o + 12 + j * 12 + k * 4))); });
  writeFileSync(`${OUT}/${file}`, b);
  return { file, tris: tris.length, bytes: b.length };
}
function writeObj(file, tris) {
  const lines = ['# test-upload OBJ'], vs = [];
  tris.forEach(tri => tri.forEach(p => vs.push(`v ${p.map(x => x.toFixed(4)).join(' ')}`)));
  lines.push(...vs, ...tris.map((_, i) => `f ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`));
  const s = lines.join('\n') + '\n'; writeFileSync(`${OUT}/${file}`, s);
  return { file, tris: tris.length, bytes: Buffer.byteLength(s) };
}

// ---------- 作品(尺寸單位:公尺,底部在 y = 0)----------
const C = { wood: '#C8A57A', dark: '#7A5A3C', red: '#B5483E', blue: '#4F79A6', cream: '#EFE6D2', yellow: '#E2C23F', gray: '#8D9196', leaf: '#5E8C4E' };
const res = [];

// 01 小木凳:椅面 + 四腳 + 橫檔
const legs = [[-0.1, -0.07], [0.1, -0.07], [-0.1, 0.07], [0.1, 0.07]].flatMap(([x, z]) => box(0.025, 0.2, 0.025, [x, 0.1, z]));
res.push(writeGlb('01-小木凳.glb', [
  { tris: box(0.26, 0.025, 0.18, [0, 0.2125, 0]), color: C.wood },
  { tris: [...legs, ...box(0.2, 0.015, 0.015, [0, 0.07, -0.07]), ...box(0.2, 0.015, 0.015, [0, 0.07, 0.07])], color: C.dark },
]));

// 02 陀螺:圓錐身體 + 頂部握柄 + 彩色圈
res.push(writeGlb('02-陀螺.glb', [
  { tris: lathe([[0, 0], [0.01, 0.005], [0.05, 0.045], [0.055, 0.055], [0, 0.06]], 48), color: C.red },
  { tris: cylinder(0.056, 0.008, 48, [0, 0.05, 0]), color: C.yellow },
  { tris: cylinder(0.008, 0.05, 24, [0, 0.085, 0]), color: C.wood },
]));

// 03 齒輪組(STL,單位公釐:檔案裡的數字是 mm,上傳頁應自動換成公尺)
const gearTris = [...gear(0.04, 20, 0.01, [0, 0.005, 0]), ...gear(0.02, 10, 0.01, [0.066, 0.005, 0]), ...cylinder(0.006, 0.03, 16, [0, 0.015, 0]), ...cylinder(0.006, 0.03, 16, [0.066, 0.015, 0])];
res.push(writeStl('03-齒輪組-公釐.stl', gearTris, 1000));

// 04 小房子(OBJ,沒有顏色)
const roof = []; { const w = 0.16, d = 0.14, y0 = 0.12, y1 = 0.2; const A = [-w / 2 - 0.01, y0, d / 2 + 0.01], B = [w / 2 + 0.01, y0, d / 2 + 0.01], Cc = [w / 2 + 0.01, y0, -d / 2 - 0.01], D = [-w / 2 - 0.01, y0, -d / 2 - 0.01], E = [-w / 2 - 0.01, y1, 0], F = [w / 2 + 0.01, y1, 0];
  roof.push(...quad(A, B, F, E), ...quad(Cc, D, E, F), [B, Cc, F], [D, A, E], ...quad(D, Cc, B, A)); }
res.push(writeObj('04-小房子.obj', [...box(0.16, 0.12, 0.14, [0, 0.06, 0]), ...roof, ...box(0.03, 0.06, 0.005, [0, 0.03, 0.0725])]));

// 05 面數太多(約 6 萬面的波浪地形,用索引存以縮小檔案)→ 應該被拒絕
{ const N = 175, pos = new Float32Array((N + 1) ** 2 * 3), idx = new Uint32Array(N * N * 6);
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) pos.set([i / N * 0.3 - 0.15, 0.02 + 0.01 * Math.sin(i / 6) * Math.cos(j / 6), j / N * 0.3 - 0.15], (i * (N + 1) + j) * 3);
  let k = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + 1, c = a + N + 2, d = a + N + 1; idx.set([a, b, c, a, c, d], k); k += 6; }
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: hex(C.leaf) } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: [-0.15, 0.01, -0.15], max: [0.15, 0.03, 0.15] }, { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength }], buffers: [{ byteLength: pos.byteLength + idx.byteLength }] };
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]), jb = Buffer.from(JSON.stringify(json)), jp = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]);
  const ch = (b, t) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(t, 4); return Buffer.concat([h, b]); };
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jp.length + 8 + bin.length, 8);
  const out = Buffer.concat([head, ch(jp, 0x4e4f534a), ch(bin, 0x004e4942)]);
  writeFileSync(`${OUT}/05-面數太多-應被拒絕.glb`, out); res.push({ file: '05-面數太多-應被拒絕.glb', tris: idx.length / 3, bytes: out.length }); }

for (const r of res) console.log(r.file.padEnd(24), `${r.tris.toLocaleString()} 面`, `${(r.bytes / 1024).toFixed(0)} KB`);
