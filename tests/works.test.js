// 作品排列(規格 v3 第 6.2、8.5 節)。
import { describe, it, expect } from 'vitest';
import { tableSlots, fitScale, addToTable, toggleOnTable, cabinetSlots, plateText, TABLE } from '../src/works/arrange.js';

const CAB = { width: 1.8, depth: 0.42, levels: [0.1, 0.459, 0.959, 1.409], top: 1.76 };

describe('中央桌排列', () => {
  it('1 件置中 0.55 m;2 件左右;3 件三角;4 件 2 × 2(0.32 m)', () => {
    expect(tableSlots(1)).toEqual([{ x: 0, z: 0, size: 0.55, maxH: 0.5 }]);
    expect(tableSlots(2).map(s => [s.x, s.z])).toEqual([[-0.2, 0], [0.2, 0]]);
    const t = tableSlots(3); expect(t[0].z).toBeLessThan(0); expect(t[1].z).toBeGreaterThan(0); expect(t[1].x).toBe(-t[2].x);
    expect(tableSlots(4).map(s => [s.x, s.z])).toEqual([[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]);
    for (let n = 2; n <= 4; n++) for (const s of tableSlots(n)) expect(s.size).toBe(0.32);
    expect(() => tableSlots(5)).toThrow();
  });
  it('格位都在 0.8 × 0.8 m 掛載區內,彼此不重疊', () => {
    for (let n = 1; n <= 4; n++) {
      const sl = tableSlots(n);
      for (const s of sl) { expect(Math.abs(s.x) + s.size / 2).toBeLessThanOrEqual(TABLE.area / 2 + 1e-9); expect(Math.abs(s.z) + s.size / 2).toBeLessThanOrEqual(TABLE.area / 2 + 1e-9); }
      for (let i = 0; i < sl.length; i++) for (let j = i + 1; j < sl.length; j++) {
        const a = sl[i], b = sl[j];
        expect(Math.abs(a.x - b.x) >= (a.size + b.size) / 2 - 1e-9 || Math.abs(a.z - b.z) >= (a.size + b.size) / 2 - 1e-9).toBe(true);
      }
    }
  });
  it('等比縮放:水平最大邊放進格位、高度不超過上限', () => {
    expect(fitScale([1, 0.5, 2], { size: 0.32, maxH: 0.35 })).toBeCloseTo(0.16);
    expect(fitScale([0.1, 2, 0.1], { size: 0.55, maxH: 0.5 })).toBeCloseTo(0.25);   // 很高的作品由高度決定
    expect(fitScale([0.2, 0.1, 0.2], { size: 0.32, maxH: 0.35 })).toBeCloseTo(1.6); // 小作品放大到格位
    expect(fitScale([0.5, 0.2, 0.2], { w: 0.4, d: 0.3, maxH: 1 })).toBeCloseTo(0.8);
  });
  it('上桌:最多 4 件,超過時取代最早的;重複不加;切換', () => {
    let l = [];
    for (const id of ['a', 'b', 'c', 'd']) l = addToTable(l, id);
    expect(l).toEqual(['a', 'b', 'c', 'd']);
    expect(addToTable(l, 'e')).toEqual(['b', 'c', 'd', 'e']);
    expect(addToTable(l, 'b')).toEqual(['a', 'b', 'c', 'd']);
    expect(toggleOnTable(l, 'b')).toEqual(['a', 'c', 'd']);
    expect(toggleOnTable(['a'], 'z')).toEqual(['a', 'z']);
  });
});

describe('作品櫃排列', () => {
  it('12 件:4 層 × 3 件,由上層到下層、每層左到右', () => {
    const s = cabinetSlots(12, CAB);
    expect(s.length).toBe(12);
    expect(s.slice(0, 3).every(x => x.y === 1.409)).toBe(true);
    expect(s.slice(9).every(x => x.y === 0.1)).toBe(true);
    expect(s[0].x).toBeLessThan(s[1].x); expect(s[1].x).toBeLessThan(s[2].x);
    expect(() => cabinetSlots(13, CAB)).toThrow();
  });
  it('每層件數不滿時均勻排列(5 件 = 上層 3 + 第二層 2,左右門各一)', () => {
    const s = cabinetSlots(5, CAB);
    expect(s.filter(x => x.level === 3).length).toBe(3);
    const l2 = s.filter(x => x.level === 2);
    expect(l2.length).toBe(2);
    expect(l2[0].x).toBeCloseTo(-l2[1].x);
  });
  it('作品不放在中間門框後面(門框寬 0.12 m),同層不重疊', () => {
    for (let n = 1; n <= 12; n++) {
      const s = cabinetSlots(n, CAB);
      for (const x of s) expect(Math.abs(x.x) - x.w / 2).toBeGreaterThanOrEqual(0.06 - 1e-9);
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[i].level === s[j].level) expect(Math.abs(s[i].x - s[j].x)).toBeGreaterThanOrEqual((s[i].w + s[j].w) / 2);
    }
  });
  it('格位不超過櫃子內部,高度上限低於上一層', () => {
    for (const x of cabinetSlots(12, CAB)) {
      expect(Math.abs(x.x) + x.w / 2).toBeLessThan(CAB.width / 2);
      expect(x.d).toBeLessThan(CAB.depth);
      expect(x.maxH).toBeGreaterThan(0.2);
      const above = CAB.levels[x.level + 1] ?? CAB.top;
      expect(x.y + x.maxH).toBeLessThan(above);
    }
  });
});

describe('名牌文字', () => {
  it('名稱最多 16 字;作者 = 座號 + 名字,或只有座號', () => {
    expect(plateText({ title: '一二三四五六七八九十一二三四五六七', seat: 3, author_name: '王小明' })).toEqual({ title: '一二三四五六七八九十一二三四五六', author: '3 號 王小明' });
    expect(plateText({ title: '小車', seat: 12, author_name: '' })).toEqual({ title: '小車', author: '12 號' });
    expect(plateText({ title: '  ' }).title).toBe('(未命名)');
  });
});

describe('作品檔案與資料', async () => {
  const { workUrl, toStandard } = await import('../src/works/loader.js');
  const { catalogMap, worksBaseFor } = await import('../src/app/classroomConfig.js');
  const THREE = await import('three');
  it('作品網址;id 格式錯誤回 null', () => {
    expect(workUrl('/files/works/', 'wrk_ab12', 'full')).toBe('/files/works/wrk_ab12/full.glb');
    expect(workUrl('/files/works/', 'wrk_ab12', 'lod')).toBe('/files/works/wrk_ab12/lod.glb');
    expect(workUrl('/files/works/', 'wrk_ab12', 'thumb')).toBe('/files/works/wrk_ab12/thumb.webp');
    expect(workUrl('/x/', '../etc', 'full')).toBeNull();
    expect(workUrl('/x/', 'wrk_1', 'exe')).toBeNull();
    expect(worksBaseFor('/samples/classroom-sample.json')).toBe('/samples/works/');
  });
  it('材質統一成 MeshStandardMaterial,保留顏色與貼圖', () => {
    const map = new THREE.Texture();
    const s = toStandard(new THREE.MeshPhysicalMaterial({ color: '#336699', map, roughness: 0.3 }));
    expect(s.isMeshStandardMaterial && !s.isMeshPhysicalMaterial).toBe(true);
    expect(s.color.getHexString()).toBe('336699'); expect(s.map).toBe(map); expect(s.roughness).toBeCloseTo(0.3);
    expect(toStandard(new THREE.MeshBasicMaterial({ color: '#ff0000' })).isMeshStandardMaterial).toBe(true);
    const std = new THREE.MeshStandardMaterial(); expect(toStandard(std)).toBe(std);
  });
  it('作品資料只收格式正確的 id', () => {
    const m = catalogMap([{ id: 'wrk_1', title: 'a' }, { id: '../x' }, null, { title: 'no id' }]);
    expect([...m.keys()]).toEqual(['wrk_1']);
    expect(catalogMap('nope').size).toBe(0);
  });
  it('範例作品都符合規格限制(≤ 50,000 面、精細版 ≤ 8 draw call、簡化版 ≤ 3,000 面、原檔 ≤ 5 MB)', async () => {
    const { readFileSync } = await import('node:fs');
    const cat = JSON.parse(readFileSync(new URL('../public/samples/works/catalog.json', import.meta.url), 'utf8'));
    expect(cat.length).toBeGreaterThanOrEqual(12);
    for (const w of cat) {
      expect(w.tris, w.id).toBeLessThanOrEqual(50000); expect(w.draw_calls, w.id).toBeLessThanOrEqual(8);
      expect(w.tris_lod, w.id).toBeLessThanOrEqual(3000); expect(w.bytes_full, w.id).toBeLessThanOrEqual(5 * 1024 * 1024);
      expect([...w.title].length).toBeLessThanOrEqual(16);
    }
  });
});

describe('名牌:別班與預設作品', () => {
  it('別班作品加班級名稱(最多 8 字);預設作品不寫作者', () => {
    expect(plateText({ title: '小車', seat: 3, author_name: '王小明', class_title: '七年二班機構課程甲' })).toEqual({ title: '小車', author: '七年二班機構課程 3 號 王小明' });
    expect(plateText({ title: '花瓶', seat: 3, author_name: '王小明', isDefault: true })).toEqual({ title: '花瓶', author: '' });
  });
});

describe('上傳前處理:檔案類型與單位', async () => {
  const { detectKind, unitScale } = await import('../src/works/process.js');
  const glbHead = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]).buffer;
  it('依檔頭與副檔名判斷;.gltf 與其他格式拒絕', () => {
    expect(detectKind('car.GLB', glbHead)).toBe('glb');
    expect(detectKind('anything.bin', glbHead)).toBe('glb');               // 檔頭是 glTF 就當 GLB
    expect(detectKind('part.stl', new ArrayBuffer(84))).toBe('stl');
    expect(detectKind('model.obj', new TextEncoder().encode('v 0 0 0').buffer)).toBe('obj');
    expect(() => detectKind('scene.gltf', new ArrayBuffer(8))).toThrow(/單一的 \.glb/);
    expect(() => detectKind('fake.glb', new ArrayBuffer(8))).toThrow(/不是有效/);
    expect(() => detectKind('photo.png', new ArrayBuffer(8))).toThrow(/只接受/);
  });
  it('單位:≤ 10 視為公尺;大的視為公釐;換算後太小改用公分', () => {
    expect(unitScale(0.3)).toBe(1);
    expect(unitScale(120)).toBe(0.001);      // 120 mm
    expect(unitScale(15)).toBe(0.01);        // 15 cm(15 mm 太小,改視為公分)
    expect(() => unitScale(0)).toThrow();
  });
});
