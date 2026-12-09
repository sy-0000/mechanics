// 場景 registry 與教室設定載入(規格 v3 第 4、5 節)。
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SCENES, SCENE_IDS, MAX_SCENES } from '../src/scenes/registry.js';
import { KNOWN_SCENES, validateClassroom } from '../src/net/classroomSchema.js';
import { loadClassroomConfig, initialAid, isSafeConfigPath, DEFAULT_CLASSROOM } from '../src/app/classroomConfig.js';

const sample = JSON.parse(readFileSync(new URL('../public/samples/classroom-sample.json', import.meta.url), 'utf8'));
const fakeFetch = (body, ok = true) => async () => ({ ok, status: ok ? 200 : 404, json: async () => body });

describe('場景 registry', () => {
  it('最多 5 個,id 與 manifest 一致', () => {
    expect(SCENE_IDS.length).toBeGreaterThan(0);
    expect(SCENE_IDS.length).toBeLessThanOrEqual(MAX_SCENES);
    for (const id of SCENE_IDS) expect(SCENES[id].manifest.id).toBe(id);
  });
  it('與 classroomSchema 的 KNOWN_SCENES 一致(Worker 用後者)', () => {
    expect([...SCENE_IDS].sort()).toEqual([...KNOWN_SCENES].sort());
  });
  it('工作坊 manifest 形狀', () => {
    const m = SCENES.workshop.manifest;
    expect(m.board.zones).toEqual(['left', 'center', 'right']);
    expect(m.table.maxWorks).toBe(4);
    expect(m.cabinet.maxWorks).toBe(12);
    expect(m.features).toEqual(['aids', 'works', 'quiz']);
    expect(m.viewpoints).toContain('board');
  });
});

describe('教室設定載入', () => {
  it('沒有路徑 → 預設教室', async () => {
    const r = await loadClassroomConfig();
    expect(r.config).toBe(DEFAULT_CLASSROOM);
    expect(r.source).toBe('default');
  });
  it('範例設定通過驗證並被採用', async () => {
    expect(validateClassroom(sample).errors).toEqual([]);
    const r = await loadClassroomConfig({ path: '/samples/classroom-sample.json', fetchImpl: fakeFetch(sample) });
    expect(r.source).toBe('/samples/classroom-sample.json');
    expect(r.config.aids).toEqual(['crusher', 'clock', 'wiper']);
  });
  it('舊設定裡已停用的教具(引擎、齒輪)自動略過', async () => {
    const r = await loadClassroomConfig({ path: '/old.json', fetchImpl: fakeFetch({ ...sample, aids: ['engine', 'gears', 'wiper'] }) });
    expect(r.errors).toEqual([]);
    expect(r.config.aids).toEqual(['wiper']);
  });
  it('驗證失敗、讀取失敗 → 退回預設並回報錯誤', async () => {
    const bad = await loadClassroomConfig({ path: '/x.json', fetchImpl: fakeFetch({ ...sample, scene: 'moon' }) });
    expect(bad.config).toBe(DEFAULT_CLASSROOM);
    expect(bad.errors.map(e => e.path)).toContain('scene');
    const miss = await loadClassroomConfig({ path: '/x.json', fetchImpl: fakeFetch(null, false) });
    expect(miss.config).toBe(DEFAULT_CLASSROOM);
    expect(miss.errors.length).toBe(1);
  });
  it('只接受同源路徑', async () => {
    expect(isSafeConfigPath('/samples/a.json')).toBe(true);
    for (const p of ['//evil.com/a.json', 'https://evil.com/a.json', '/../a.json', '/a.js', 'a.json']) expect(isSafeConfigPath(p), p).toBe(false);
    let called = false;
    const r = await loadClassroomConfig({ path: '//evil.com/a.json', fetchImpl: async () => { called = true; } });
    expect(called).toBe(false);
    expect(r.config).toBe(DEFAULT_CLASSROOM);
  });
  it('一開始的教具', () => {
    expect(initialAid(DEFAULT_CLASSROOM)).toBe('wiper');
    expect(initialAid(sample)).toBe('crusher');
    expect(initialAid(sample, 'clock')).toBe('clock');
    expect(initialAid(sample, 'engine')).toBe('crusher');   // 不在清單(已停用)→ 第一個
    expect(initialAid(sample, 'none')).toBeNull();
    expect(initialAid({ ...sample, aids: [] })).toBeNull();
  });
});
