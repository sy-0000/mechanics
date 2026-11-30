// 黑板新版(規格 v3 第 7 節):圖片處理的尺寸 / 檔案檢查、圖片網址、教室設定的圖片資料夾。
import { describe, it, expect } from 'vitest';
import { targetSize, checkFile, BOARD_IMAGE } from '../src/app/boardImage.js';
import { assetUrl } from '../src/app/boardPages.js';
import { assetBaseFor, loadClassroomConfig } from '../src/app/classroomConfig.js';
import { readFileSync } from 'node:fs';

describe('黑板圖片尺寸', () => {
  it('中區:最寬 2048,框的比例 1.5', () => {
    expect(targetSize(4000, 2000, 'center')).toEqual({ width: 2048, height: 1024 });
    expect(targetSize(3000, 3000, 'center')).toEqual({ width: 1365, height: 1365 });  // 高度受限 2048/1.5
  });
  it('右區:最寬 1536,正方形框', () => {
    expect(targetSize(3000, 1500, 'right')).toEqual({ width: 1536, height: 768 });
    expect(targetSize(1000, 4000, 'right')).toEqual({ width: 384, height: 1536 });
  });
  it('小圖不放大', () => {
    expect(targetSize(800, 600, 'center')).toEqual({ width: 800, height: 600 });
  });
  it('錯誤參數', () => {
    expect(() => targetSize(100, 100, 'left')).toThrow();
    expect(() => targetSize(0, 100, 'center')).toThrow();
  });
});

describe('黑板圖片檔案檢查', () => {
  it('類型與 2 MB 上限', () => {
    expect(checkFile({ type: 'image/png', size: 1000 })).toBeNull();
    expect(checkFile({ type: 'image/webp', size: BOARD_IMAGE.maxBytes })).toBeNull();
    expect(checkFile({ type: 'image/jpeg', size: BOARD_IMAGE.maxBytes + 1 })).toMatch(/2 MB/);
    expect(checkFile({ type: 'image/gif', size: 10 })).toMatch(/PNG/);
    expect(checkFile({ type: 'image/svg+xml', size: 10 })).toMatch(/PNG/);
    expect(checkFile({ type: 'image/png', size: 0 })).toMatch(/空/);
  });
});

describe('黑板圖片網址', () => {
  it('代號轉網址,格式錯誤回 null', () => {
    expect(assetUrl('/files/boards/cls_1/', 'brd_9f2c1a')).toBe('/files/boards/cls_1/brd_9f2c1a.webp');
    expect(assetUrl('/x/', '../secret')).toBeNull();
    expect(assetUrl('/x/', 'brd_a/b')).toBeNull();
  });
  it('設定檔資料夾的 boards/', async () => {
    expect(assetBaseFor('/samples/classroom-sample.json')).toBe('/samples/boards/');
    const sample = JSON.parse(readFileSync(new URL('../public/samples/classroom-sample.json', import.meta.url), 'utf8'));
    const r = await loadClassroomConfig({ path: '/samples/classroom-sample.json', fetchImpl: async () => ({ ok: true, json: async () => sample }) });
    expect(r.assetBase).toBe('/samples/boards/');
    expect((await loadClassroomConfig()).assetBase).toBe('/files/boards/');
  });
  it('範例設定用到的圖片都存在', () => {
    const sample = JSON.parse(readFileSync(new URL('../public/samples/classroom-sample.json', import.meta.url), 'utf8'));
    for (const p of sample.boardPages) for (const z of ['center', 'right']) {
      if (p[z]?.type === 'image') expect(() => readFileSync(new URL(`../public/samples/boards/${p[z].asset}.webp`, import.meta.url)), p[z].asset).not.toThrow();
    }
  });
});
