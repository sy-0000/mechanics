// GLB 檢查(規格 v3 第 8.2、8.3 節):伺服器與瀏覽器共用。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { inspectGlb, isWebp } from '../src/works/glb.js';
import { makeGlb } from './helpers/glb.js';

const tri = (extra = {}) => ({
  asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
  bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }], ...extra,
});
const BIN = new Uint8Array(36);

describe('GLB 檢查', () => {
  it('最小的三角形通過:1 面、1 個 draw call', () => {
    const r = inspectGlb(makeGlb(tri(), BIN));
    expect(r).toMatchObject({ ok: true, tris: 1, drawCalls: 1 });
  });
  it('範例作品(GLTFExporter 輸出)全部通過,面數與 catalog 一致', () => {
    const cat = JSON.parse(readFileSync(new URL('../public/samples/works/catalog.json', import.meta.url), 'utf8'));
    for (const w of cat) {
      const f = readFileSync(new URL(`../public/samples/works/${w.id}/full.glb`, import.meta.url));
      const r = inspectGlb(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength));
      expect(r.ok, `${w.id} ${r.error}`).toBe(true);
      expect(r.tris, w.id).toBe(w.tris);
      expect(r.drawCalls, w.id).toBe(w.draw_calls);
    }
  });
  it('索引、strip、同一個 mesh 被引用兩次、點與線不算', () => {
    const j = tri({ nodes: [{ mesh: 0 }, { mesh: 0 }, { mesh: 1 }, { mesh: 2 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }, { primitives: [{ attributes: { POSITION: 0 }, mode: 5 }] }, { primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 0, componentType: 5125, count: 9, type: 'SCALAR' }] });
    expect(inspectGlb(makeGlb(j, BIN)).tris).toBe(3 * 2 + 1);
  });
  it('拒絕:不是 GLB、版本、長度不符、JSON 壞掉', () => {
    expect(inspectGlb(new TextEncoder().encode('solid cube\nendsolid').buffer).ok).toBe(false);
    const g = new Uint8Array(makeGlb(tri(), BIN));
    const v1 = g.slice(); new DataView(v1.buffer).setUint32(4, 1, true); expect(inspectGlb(v1.buffer).error).toMatch(/2\.0/);
    expect(inspectGlb(g.slice(0, g.length - 4).buffer).error).toMatch(/長度/);
    const broken = g.slice(); broken[20] = 0x5d; expect(inspectGlb(broken.buffer).ok).toBe(false);
  });
  it('拒絕外部 URI(buffer、貼圖)', () => {
    expect(inspectGlb(makeGlb(tri({ buffers: [{ byteLength: 36, uri: 'mesh.bin' }] }), BIN)).error).toMatch(/外部/);
    expect(inspectGlb(makeGlb(tri({ images: [{ uri: 'https://evil.example/x.png' }] }), BIN)).error).toMatch(/外部/);
    expect(inspectGlb(makeGlb(tri({ images: [{ uri: 'data:image/png;base64,AAAA' }] }), BIN)).ok).toBe(false);
  });
  it('拒絕白名單以外的擴充(例如 Draco 壓縮);白名單內的通過', () => {
    expect(inspectGlb(makeGlb(tri({ extensionsUsed: ['KHR_draco_mesh_compression'], extensionsRequired: ['KHR_draco_mesh_compression'] }), BIN)).error).toMatch(/KHR_draco/);
    expect(inspectGlb(makeGlb(tri({ extensionsUsed: ['KHR_texture_transform'] }), BIN)).ok).toBe(true);
  });
  it('大小上限', () => {
    expect(inspectGlb(makeGlb(tri(), BIN), { maxBytes: 10 }).error).toMatch(/太大/);
  });
  it('WebP 檔頭', () => {
    const w = readFileSync(new URL('../public/samples/works/wrk_s01/thumb.webp', import.meta.url));
    expect(isWebp(w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength))).toBe(true);
    expect(isWebp(new TextEncoder().encode('RIFF0000WAVEfmt ').buffer)).toBe(false);
  });
});
