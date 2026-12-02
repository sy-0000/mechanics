// 範例作品產生器(只在開發時由 scripts/make-sample-works.mjs 載入,不打包):12 件程式產生的學生作品,
// 每件輸出精細版(依材質合併,≤ 8 個 draw call)、簡化版(頂點色單一材質,≤ 3,000 面)與 512 × 512 縮圖。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const P = { // 作品顏色(學生用的壓克力顏料 / 原木;避開教具四個語意色)
  wood: '#C8A57A', dark: '#7A5A3C', red: '#B5483E', blue: '#4F79A6', cream: '#EFE6D2', gray: '#8D9196', teal: '#4E9A94', yellow: '#E2C23F', pink: '#D98BA0', black: '#2E2E30', white: '#F2F2F0', leaf: '#5E8C4E',
};

// part(geometry, color, [x,y,z], [rx,ry,rz])
const part = (geo, color, pos = [0, 0, 0], rot = [0, 0, 0]) => { geo.rotateX(rot[0]); geo.rotateY(rot[1]); geo.rotateZ(rot[2]); geo.translate(...pos); return { geo, color }; };
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
function gearShape(r, teeth) {
  const s = new THREE.Shape();
  for (let i = 0; i <= teeth * 4; i++) { const a = i / (teeth * 4) * Math.PI * 2, rr = i % 4 < 2 ? r * 1.12 : r * 0.94; i ? s.lineTo(rr * Math.cos(a), rr * Math.sin(a)) : s.moveTo(rr * Math.cos(a), rr * Math.sin(a)); }
  const h = new THREE.Path(); h.absarc(0, 0, r * 0.2, 0, Math.PI * 2, true); s.holes.push(h); return s;
}

/** 每件作品:(d = 細緻度,1 = 精細、0 = 簡化)→ parts。尺寸是「學生做的實物」大小(公尺)。 */
export const MODELS = [
  { id: 'wrk_s01', title: '橡皮筋動力車', seat: 3, author_name: '王小明', build: d => {
    const s = d ? 48 : 10, out = [part(new THREE.BoxGeometry(0.22, 0.04, 0.1, d ? 8 : 1, 1, d ? 4 : 1), P.wood, [0, 0.05, 0]), part(new THREE.BoxGeometry(0.06, 0.05, 0.08), P.red, [-0.05, 0.095, 0])];
    for (const [x, z] of [[-0.08, 0.06], [0.08, 0.06], [-0.08, -0.06], [0.08, -0.06]]) out.push(part(new THREE.CylinderGeometry(0.035, 0.035, 0.02, s), P.black, [x, 0.035, z], [Math.PI / 2, 0, 0]));
    out.push(part(new THREE.TorusGeometry(0.03, 0.004, d ? 12 : 4, s), P.yellow, [0.02, 0.09, 0], [0, Math.PI / 2, 0]));
    return out; } },
  { id: 'wrk_s02', title: '紙箱機器人', seat: 7, author_name: '陳怡君', build: d => {
    const s = d ? 40 : 8;
    return [part(new THREE.BoxGeometry(0.12, 0.14, 0.08), P.gray, [0, 0.13, 0]), part(new THREE.BoxGeometry(0.09, 0.08, 0.08), P.cream, [0, 0.25, 0]),
      part(new THREE.SphereGeometry(0.012, s, s / 2), P.blue, [-0.02, 0.26, 0.04]), part(new THREE.SphereGeometry(0.012, s, s / 2), P.blue, [0.02, 0.26, 0.04]),
      part(new THREE.CylinderGeometry(0.015, 0.015, 0.1, s), P.gray, [-0.08, 0.13, 0], [0, 0, 0.3]), part(new THREE.CylinderGeometry(0.015, 0.015, 0.1, s), P.gray, [0.08, 0.13, 0], [0, 0, -0.3]),
      part(new THREE.BoxGeometry(0.035, 0.06, 0.05), P.dark, [-0.03, 0.03, 0]), part(new THREE.BoxGeometry(0.035, 0.06, 0.05), P.dark, [0.03, 0.03, 0]),
      part(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), P.black, [0, 0.315, 0]), part(new THREE.SphereGeometry(0.01, s, s / 2), P.red, [0, 0.345, 0])]; } },
  { id: 'wrk_s03', title: '小木屋', seat: 12, author_name: '', build: d => {
    const roof = new THREE.CylinderGeometry(0.09, 0.09, 0.2, 3, d ? 6 : 1); roof.rotateZ(Math.PI / 2); roof.scale(1, 0.7, 1.15);
    return [part(new THREE.BoxGeometry(0.18, 0.12, 0.15, d ? 10 : 1, d ? 6 : 1, d ? 8 : 1), P.wood, [0, 0.06, 0]), part(roof, P.red, [0, 0.155, 0], [0, Math.PI / 2, 0]),
      part(new THREE.BoxGeometry(0.04, 0.07, 0.005), P.dark, [0, 0.035, 0.077]), part(new THREE.BoxGeometry(0.035, 0.03, 0.005), P.white, [0.05, 0.075, 0.077]),
      part(new THREE.BoxGeometry(0.025, 0.06, 0.025), P.gray, [0.05, 0.2, -0.03])]; } },
  { id: 'wrk_s04', title: '風車', seat: 5, author_name: '林志豪', build: d => {
    const s = d ? 64 : 10, out = [part(lathe([[0, 0], [0.05, 0], [0.035, 0.28], [0, 0.29]], s), P.cream, [0, 0, 0]), part(new THREE.ConeGeometry(0.045, 0.06, s), P.red, [0, 0.32, 0])];
    for (let i = 0; i < 4; i++) out.push(part(new THREE.BoxGeometry(0.02, 0.14, 0.004, 1, d ? 8 : 1), P.wood, [0, 0.27, 0.045], [0, 0, i * Math.PI / 2]));
    for (const g of out.slice(2)) { g.geo.translate(0, -0.27, -0.045); }
    out.slice(2).forEach((g, i) => { g.geo.translate(0, 0.07, 0); g.geo.rotateZ(i * Math.PI / 2); g.geo.translate(0, 0.27, 0.045); });
    out.push(part(new THREE.CylinderGeometry(0.008, 0.008, 0.03, s / 2), P.dark, [0, 0.27, 0.035], [Math.PI / 2, 0, 0]));
    return out; } },
  { id: 'wrk_s05', title: '帆船', seat: 18, author_name: '張雅婷', build: d => {
    const s = d ? 48 : 8, hull = lathe([[0, 0], [0.03, 0.005], [0.04, 0.03], [0.042, 0.045]], s); hull.scale(1, 1, 3.2);
    const sail = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.06, 0), new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(0, 0.06, 0.1)]); sail.computeVertexNormals(); sail.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0], 2));
    const sail2 = sail.clone(); sail2.scale(1, 1, -0.8);
    // 船身沿 x(側面朝學生,帆才看得到);帆是單片,材質雙面
    return [part(hull, P.blue, [0, 0, 0]), part(new THREE.CylinderGeometry(0.004, 0.004, 0.22, s / 4), P.dark, [0, 0.15, 0]), part(sail, P.white), part(sail2, P.cream), part(new THREE.BoxGeometry(0.03, 0.02, 0.05), P.wood, [0, 0.05, -0.04])].map(q => { q.geo.rotateY(Math.PI / 2); return q; }); }, double: true },
  { id: 'wrk_s06', title: '齒輪塔', seat: 21, author_name: '黃柏翰', build: d => {
    const out = [], cs = d ? 1 : 0.25;
    [[0.08, 24, P.teal], [0.06, 18, P.yellow], [0.045, 14, P.pink], [0.07, 20, P.blue], [0.05, 16, P.red]].forEach(([r, t, c], i) => {
      const g = new THREE.ExtrudeGeometry(gearShape(r, t), { depth: 0.018, bevelEnabled: !!d, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: d ? 3 : 1, curveSegments: Math.max(1, Math.round(6 * cs)) });
      out.push(part(g, c, [((i % 2) - 0.5) * 0.06, 0.03 + i * 0.045, 0], [Math.PI / 2, 0, 0]));
    });
    out.push(part(new THREE.CylinderGeometry(0.006, 0.006, 0.26, d ? 24 : 6), P.gray, [-0.03, 0.13, 0]), part(new THREE.CylinderGeometry(0.006, 0.006, 0.26, d ? 24 : 6), P.gray, [0.03, 0.13, 0]));
    out.push(part(new THREE.BoxGeometry(0.2, 0.02, 0.12), P.wood, [0, 0.01, 0]));
    return out; } },
  { id: 'wrk_s07', title: '檯燈', seat: 9, author_name: '李承恩', build: d => {
    const s = d ? 64 : 10;
    return [part(new THREE.CylinderGeometry(0.06, 0.07, 0.02, s), P.black, [0, 0.01, 0]), part(new THREE.CylinderGeometry(0.006, 0.006, 0.18, s / 2), P.gray, [0.02, 0.1, 0], [0, 0, -0.25]),
      part(new THREE.CylinderGeometry(0.006, 0.006, 0.15, s / 2), P.gray, [0.04, 0.24, 0], [0, 0, 0.9]), part(lathe([[0.012, 0], [0.05, -0.05], [0.055, -0.055]], s), P.yellow, [-0.03, 0.29, 0], [0, 0, 0.5]),
      part(new THREE.SphereGeometry(0.015, s / 2, s / 4), P.white, [-0.04, 0.26, 0])]; } },
  { id: 'wrk_s08', title: '水火箭', seat: 14, author_name: '吳宗翰', build: d => {
    const s = d ? 72 : 10, body = lathe([[0, 0], [0.035, 0.01], [0.04, 0.05], [0.04, 0.24], [0.03, 0.29], [0, 0.32]], s);
    const out = [part(body, P.white, [0, 0.03, 0]), part(new THREE.ConeGeometry(0.03, 0.06, s), P.red, [0, 0.36, 0])];
    for (let i = 0; i < 3; i++) { const f = new THREE.BoxGeometry(0.004, 0.07, 0.05); f.translate(0, 0.05, 0.055); f.rotateY(i * Math.PI * 2 / 3); out.push({ geo: f, color: P.blue }); }
    return out; } },
  { id: 'wrk_s09', title: '小椅子', seat: 2, author_name: '周佳蓉', build: d => {
    const out = [part(new THREE.BoxGeometry(0.14, 0.015, 0.14, d ? 6 : 1, 1, d ? 6 : 1), P.wood, [0, 0.12, 0]), part(new THREE.BoxGeometry(0.14, 0.12, 0.012), P.wood, [0, 0.19, -0.065])];
    for (const [x, z] of [[-0.06, -0.06], [0.06, -0.06], [-0.06, 0.06], [0.06, 0.06]]) out.push(part(new THREE.CylinderGeometry(0.007, 0.007, 0.12, d ? 24 : 6), P.dark, [x, 0.06, z]));
    out.push(part(new THREE.BoxGeometry(0.1, 0.03, 0.006), P.teal, [0, 0.21, -0.058]));
    return out; } },
  { id: 'wrk_s10', title: '陶土花瓶', seat: 25, author_name: '許庭瑋', build: d => {
    const pts = [], rows = d ? 96 : 14;
    for (let i = 0; i <= rows; i++) { const t = i / rows, y = t * 0.26; pts.push([0.035 + 0.045 * Math.sin(Math.PI * (t * 0.9 + 0.1)) + 0.01 * Math.sin(t * 25) * (d ? 1 : 0), y]); }
    pts.unshift([0, 0]);
    return [part(lathe(pts, d ? 220 : 48), P.teal), part(new THREE.TorusGeometry(0.04, 0.005, d ? 24 : 4, d ? 96 : 16), P.cream, [0, 0.255, 0], [Math.PI / 2, 0, 0])]; } },
  { id: 'wrk_s11', title: '拱橋', seat: 16, author_name: '', build: d => {
    const out = [], n = d ? 14 : 7;
    for (let i = 0; i < n; i++) { const a = Math.PI * (i + 0.5) / n; out.push(part(new THREE.BoxGeometry(0.03, 0.02, 0.06), i % 2 ? P.wood : P.dark, [-Math.cos(a) * 0.12, Math.sin(a) * 0.08, 0], [0, 0, -(Math.PI / 2 - a)])); }
    out.push(part(new THREE.BoxGeometry(0.3, 0.012, 0.07, d ? 12 : 1), P.wood, [0, 0.095, 0]));
    for (const x of [-0.13, 0.13]) out.push(part(new THREE.BoxGeometry(0.03, 0.1, 0.07), P.gray, [x, 0.05, 0]));
    return out; } },
  { id: 'wrk_s12', title: '聖誕樹', seat: 30, author_name: '蔡宜蓁', build: d => {
    const s = d ? 64 : 9, out = [part(new THREE.CylinderGeometry(0.015, 0.018, 0.05, s), P.dark, [0, 0.025, 0])];
    [[0.09, 0.1, 0.09], [0.07, 0.09, 0.16], [0.05, 0.08, 0.22]].forEach(([r, h, y]) => out.push(part(new THREE.ConeGeometry(r, h, s, d ? 4 : 1), P.leaf, [0, y, 0])));
    out.push(part(new THREE.OctahedronGeometry(0.018, d ? 2 : 0), P.yellow, [0, 0.28, 0]));
    if (d) for (let i = 0; i < 14; i++) { const a = i * 2.4, y = 0.08 + (i % 7) * 0.025, r = 0.085 - (i % 7) * 0.01; out.push(part(new THREE.SphereGeometry(0.008, 16, 8), i % 2 ? P.red : P.blue, [Math.cos(a) * r, y, Math.sin(a) * r])); }
    return out; } },
  // 以下三件是「接近面數上限(50,000)」的壓力測試作品,用來量中央桌 4 件的最壞情況
  ...[['wrk_s13', '陶碗', 27, '鄭心怡', P.pink, t => 0.04 + 0.06 * Math.sqrt(t), 0.1],
      ['wrk_s14', '花瓶二號', 28, '', P.blue, t => 0.03 + 0.03 * Math.sin(Math.PI * t * 2) ** 2 + 0.02 * t, 0.3],
      ['wrk_s15', '高腳杯', 29, '劉冠宇', P.cream, t => (t < 0.45 ? 0.012 + (t < 0.05 ? 0.05 : 0) : 0.012 + 0.07 * Math.sqrt((t - 0.45) / 0.55)), 0.24]].map(([id, title, seat, author_name, color, r, h]) => ({ id, title, seat, author_name, build: d => {
    const rows = d ? 100 : 14, pts = [[0, 0]];
    for (let i = 0; i <= rows; i++) { const t = i / rows; pts.push([r(t) + (d ? 0.0015 * Math.sin(t * 60) : 0), t * h]); }
    return [part(lathe(pts, d ? 236 : 50), color)]; } })),
];

const norm = g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); if (!n.attributes.normal) n.computeVertexNormals(); return n; };

/** 精細版:依顏色(材質)合併。 */
export function buildFull(m) {
  const byColor = new Map();
  for (const p of m.build(1)) { if (!byColor.has(p.color)) byColor.set(p.color, []); byColor.get(p.color).push(p.geo); }
  const root = new THREE.Group(); root.name = m.id;
  for (const [color, geos] of byColor) {
    const allIndexed = geos.every(g => g.index);
    const g = allIndexed ? mergeGeometries(geos.map(x => { for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k); return x; })) : mergeGeometries(geos.map(norm));
    root.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: color === P.gray ? 0.5 : 0, name: color, side: m.double ? THREE.DoubleSide : THREE.FrontSide })));
  }
  return root;
}
/** 簡化版:頂點色、單一材質(1 個 draw call)。 */
export function buildLod(m) {
  const geos = m.build(0).map(p => { const g = norm(p.geo); const c = new THREE.Color(p.color); const n = g.attributes.position.count; const col = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); return g; });
  const root = new THREE.Group(); root.name = `${m.id}-lod`;
  root.add(new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, name: 'lod', side: m.double ? THREE.DoubleSide : THREE.FrontSide })));
  return root;
}
export const triCount = root => { let t = 0; root.traverse(o => { if (o.isMesh) { const g = o.geometry; t += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return Math.round(t); };
export const drawCalls = root => { let n = 0; root.traverse(o => { if (o.isMesh) n++; }); return n; };
export const exportGLB = root => new GLTFExporter().parseAsync(root, { binary: true });

/** 縮圖:512 × 512,淺色背景、斜上方看。 */
export async function thumbnail(root, renderer) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#EDE7DA');
  scene.add(new THREE.HemisphereLight('#ffffff', '#9a8e7c', 2.2)); const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(1, 2, 1.5); scene.add(sun);
  const obj = root.clone(); scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 10); cam.position.copy(c).add(new THREE.Vector3(0.9, 0.7, 1.2).normalize().multiplyScalar(r / Math.sin(THREE.MathUtils.degToRad(17)) * 1.05)); cam.lookAt(c);
  renderer.setSize(512, 512, false); renderer.render(scene, cam);
  return new Promise(res => renderer.domElement.toBlob(res, 'image/webp', 0.85));
}
export { THREE };
