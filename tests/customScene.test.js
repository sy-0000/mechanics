// 自訂場景:id、設定驗證、保留區、單位警告、樣板 / 範例檔(docs/自訂場景規格.md)。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CUSTOM_SCENE_RE, RESERVED, SCENE_LIMITS, customSceneUrl, cleanSceneTitle, sceneWarnings, GUIDE_RE } from '../src/scenes/customScene.js';
import { validateClassroom } from '../src/net/classroomSchema.js';
import { isCustomScene } from '../src/scenes/registry.js';
import { inspectGlb } from '../src/works/glb.js';
import DEFAULT from '../src/scenes/workshop/default-classroom.json';

const glb = f => { const b = readFileSync(f); return inspectGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };

describe('自訂場景', () => {
  it('id 與網址', () => {
    expect(CUSTOM_SCENE_RE.test('sce_abc123')).toBe(true);
    expect(CUSTOM_SCENE_RE.test('sce_../x')).toBe(false);
    expect(isCustomScene('sce_abc')).toBe(true);
    expect(isCustomScene('workshop')).toBe(false);
    expect(customSceneUrl('/files/scenes/', 'sce_abc')).toBe('/files/scenes/sce_abc/model.glb');
    expect(customSceneUrl('/files/scenes/', 'workshop')).toBe(null);
  });
  it('教室設定接受 sce_ 場景,不接受亂寫的', () => {
    expect(validateClassroom({ ...DEFAULT, scene: 'sce_abc' }).ok).toBe(true);
    expect(validateClassroom({ ...DEFAULT, scene: 'mars' }).ok).toBe(false);
    expect(validateClassroom({ ...DEFAULT, scene: 'sce_' }).ok).toBe(false);
  });
  it('名稱整理', () => {
    expect(cleanSceneTitle('  我的房間 ')).toBe('我的房間');
    expect(cleanSceneTitle('\u0000')).toBe(null);
    expect([...cleanSceneTitle('一'.repeat(30))].length).toBe(SCENE_LIMITS.title);
  });
  it('保留區包含中央桌、黑板、作品櫃與三個站位,盒子大小正確', () => {
    expect(RESERVED.map(r => r.id)).toEqual(['table', 'board', 'cabinet', 'view_seat', 'view_board', 'view_gallery']);
    for (const r of RESERVED) r.min.forEach((v, i) => expect(r.max[i]).toBeGreaterThan(v));
  });
  it('單位警告:公分 → 警告;公尺 → 沒事', () => {
    const j = s => ({ meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ min: [0, 0, 0], max: [s, s * 0.4, s] }] });
    expect(sceneWarnings(j(8))).toEqual([]);
    expect(sceneWarnings(j(800))[0]).toMatch(/公分/);
    expect(sceneWarnings(j(1))[0]).toMatch(/不是公尺/);
  });
  it('樣板有 GUIDE 方塊;範例房間在上限內、沒有警告', () => {
    const t = glb('public/samples/scenes/template.glb');
    expect(t.ok).toBe(true);
    expect(t.json.nodes.filter(n => GUIDE_RE.test(n.name ?? '')).length).toBe(RESERVED.length);
    const s = glb('public/samples/scenes/sce_sample1/model.glb');
    expect(s.ok).toBe(true);
    expect(s.tris).toBeLessThan(SCENE_LIMITS.tris);
    expect(s.json.materials.length).toBeLessThanOrEqual(SCENE_LIMITS.materials);
    expect(sceneWarnings(s.json)).toEqual([]);
  });
});
