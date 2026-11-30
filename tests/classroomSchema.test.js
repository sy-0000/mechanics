// 教室設定驗證(規格 v3 第 5.1 節)與預設教室 default-classroom.json。
import { describe, it, expect } from 'vitest';
import { validateClassroom, visibleLength, LIMITS } from '../src/net/classroomSchema.js';
import { ALL_AIDS } from '../src/net/protocol.js';
import { leftContent, zoneContent, pageFor } from '../src/app/boardPages.js';
import DEFAULT from '../src/scenes/workshop/default-classroom.json';

const clone = o => JSON.parse(JSON.stringify(o));
/** 改一個欄位後驗證,回傳錯誤路徑。 */
const errs = (mut, base = DEFAULT) => { const c = clone(base); mut(c); return validateClassroom(c).errors.map(e => e.path); };
const minimal = () => ({
  schema: 3, scene: 'workshop', title: '測試', aids: ['wiper'],
  boardPages: [{ id: 'p1', left: { title: '主題', points: [] }, center: null, right: null }],
});

describe('預設教室 default-classroom.json', () => {
  it('通過驗證', () => {
    const r = validateClassroom(DEFAULT);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });
  it('七個教具,每個教具一頁黑板(頁 id = 教具 id)', () => {
    expect([...DEFAULT.aids].sort()).toEqual([...ALL_AIDS].sort());
    for (const id of ALL_AIDS) {
      const p = pageFor(DEFAULT, id);
      expect(p, id).not.toBeNull();
      expect(p.left.points.length).toBeGreaterThanOrEqual(3);
      expect(p.left.points.length).toBeLessThanOrEqual(5);
      expect(p.center.type).toBe('text');
      expect(p.right).toBeNull();
    }
  });
  it('沒有即時數值佔位 {key}', () => {
    for (const p of DEFAULT.boardPages) {
      for (const line of p.center.lines) expect(line.replace(/\\color\{\w+\}/g, '')).not.toMatch(/(^|[^_^])\{[A-Za-z]\w*\}/);
    }
  });
  it('櫃子沒有選作品(顯示程式產生的裝飾作品)', () => {
    expect(DEFAULT.cabinet).toEqual([]);
  });
});

describe('validateClassroom', () => {
  it('最小設定通過;選填欄位可省略', () => {
    expect(validateClassroom(minimal())).toEqual({ ok: true, errors: [] });
  });
  it('不是物件', () => {
    expect(validateClassroom(null).ok).toBe(false);
    expect(validateClassroom([]).ok).toBe(false);
    expect(validateClassroom('x').ok).toBe(false);
  });
  it('schema、scene、未知欄位', () => {
    expect(errs(c => { c.schema = 2; })).toContain('schema');
    expect(errs(c => { c.scene = 'moon'; })).toContain('scene');
    expect(validateClassroom({ ...minimal(), scene: 'lab' }, { scenes: ['workshop', 'lab'] }).ok).toBe(true);
    expect(errs(c => { c.advanced = true; })).toContain('advanced');
  });
  it('aids:內建 id、不重複、最多 10 個', () => {
    expect(errs(c => { c.aids = ['wiper', 'rocket']; })).toContain('aids[1]');
    expect(errs(c => { c.aids = ['wiper', 'wiper']; })).toContain('aids[1]');
    expect(errs(c => { c.aids = Array(11).fill('wiper'); })).toContain('aids');
    expect(errs(c => { c.aids = []; })).toEqual([]);
  });
  it('boardPages:1–20 頁、id 不重複、左塊必填', () => {
    expect(errs(c => { c.boardPages = []; })).toContain('boardPages');
    const page = DEFAULT.boardPages[0];
    expect(errs(c => { c.boardPages = Array.from({ length: 21 }, (_, i) => ({ ...page, id: `p${i}` })); })).toContain('boardPages');
    expect(errs(c => { c.boardPages = Array.from({ length: 20 }, (_, i) => ({ ...page, id: `p${i}` })); })).toEqual([]);
    expect(errs(c => { c.boardPages[1].id = c.boardPages[0].id; })).toContain('boardPages[1]');
    expect(errs(c => { c.boardPages[0].id = 'a b'; })).toContain('boardPages[0].id');
    expect(errs(c => { delete c.boardPages[0].left; })).toContain('boardPages[0].left');
  });
  it('左塊:標題 ≤ 20 字、重點 0–5 條、每條 ≤ 24 字', () => {
    expect(errs(c => { c.boardPages[0].left.title = '字'.repeat(20); })).toEqual([]);
    expect(errs(c => { c.boardPages[0].left.title = '字'.repeat(21); })).toContain('boardPages[0].left.title');
    expect(errs(c => { c.boardPages[0].left.title = '  '; })).toContain('boardPages[0].left.title');
    expect(errs(c => { c.boardPages[0].left.points = Array(6).fill('重點'); })).toContain('boardPages[0].left.points');
    expect(errs(c => { c.boardPages[0].left.points = []; })).toEqual([]);
    expect(errs(c => { c.boardPages[0].left.points = ['字'.repeat(24)]; })).toEqual([]);
    expect(errs(c => { c.boardPages[0].left.points = ['字'.repeat(25)]; })).toContain('boardPages[0].left.points[0]');
  });
  it('中右區:文字 ≤ 8 行、每行 ≤ 40 字(不算標記);圖片;null', () => {
    const text = lines => ({ type: 'text', lines });
    expect(errs(c => { c.boardPages[0].center = text(Array(8).fill('一行')); })).toEqual([]);
    expect(errs(c => { c.boardPages[0].center = text(Array(9).fill('一行')); })).toContain('boardPages[0].center.lines');
    expect(errs(c => { c.boardPages[0].center = text([]); })).toContain('boardPages[0].center.lines');
    expect(errs(c => { c.boardPages[0].center = text(['字'.repeat(41)]); })).toContain('boardPages[0].center.lines[0]');
    // 40 個看得到的字 + 標記 → 通過
    expect(errs(c => { c.boardPages[0].center = text([`\\color{orange}{${'字'.repeat(38)}}x_{2}`]); })).toEqual([]);
    expect(errs(c => { c.boardPages[0].center = text(['F_{in']); })).toContain('boardPages[0].center.lines[0]');
    expect(errs(c => { c.boardPages[0].right = { type: 'image', asset: 'brd_9f2c1a' }; })).toEqual([]);
    expect(errs(c => { c.boardPages[0].right = { type: 'image', asset: '../x.png' }; })).toContain('boardPages[0].right.asset');
    expect(errs(c => { c.boardPages[0].right = { type: 'video' }; })).toContain('boardPages[0].right.type');
    expect(errs(c => { delete c.boardPages[0].right; })).toContain('boardPages[0].right');
    expect(errs(c => { c.boardPages[0].center = null; })).toEqual([]);
  });
  it('visibleLength 去掉標記計算', () => {
    expect(visibleLength('\\color{orange}{r_{A}} × θ')).toBe(6);
    expect(visibleLength('\\frac{a}{b}')).toBe(2);
    expect(visibleLength('x^{2}')).toBe(2);
  });
  it('cabinet ≤ 12 件、不重複、作品代號', () => {
    const w = n => Array.from({ length: n }, (_, i) => `wrk_${i}`);
    expect(errs(c => { c.cabinet = w(12); })).toEqual([]);
    expect(errs(c => { c.cabinet = w(13); })).toContain('cabinet');
    expect(errs(c => { c.cabinet = ['wrk_1', 'wrk_1']; })).toContain('cabinet[1]');
    expect(errs(c => { c.cabinet = ['work1']; })).toContain('cabinet[0]');
  });
  it('showcase:每組 1–4 件、最多 10 組', () => {
    expect(errs(c => { c.showcase = [['wrk_1', 'wrk_2'], ['wrk_3']]; })).toEqual([]);
    expect(errs(c => { c.showcase = [[]]; })).toContain('showcase[0]');
    expect(errs(c => { c.showcase = [['wrk_1', 'wrk_2', 'wrk_3', 'wrk_4', 'wrk_5']]; })).toContain('showcase[0]');
    expect(errs(c => { c.showcase = Array(11).fill(['wrk_1']); })).toContain('showcase');
  });
  it('quiz:最多 30 題、2–4 個選項、answer 是索引', () => {
    const q = (o = {}) => ({ id: 'q1', q: '雨刷是哪一種四連桿?', choices: ['雙曲柄', '曲柄搖桿', '雙搖桿', '變點'], answer: 1, ...o });
    expect(errs(c => { c.quiz = [q()]; })).toEqual([]);
    expect(errs(c => { c.quiz = Array.from({ length: 31 }, (_, i) => q({ id: `q${i}` })); })).toContain('quiz');
    expect(errs(c => { c.quiz = [q({ choices: ['只有一個'], answer: 0 })]; })).toContain('quiz[0].choices');
    expect(errs(c => { c.quiz = [q({ choices: ['a', 'b', 'c', 'd', 'e'] })]; })).toContain('quiz[0].choices');
    expect(errs(c => { c.quiz = [q({ answer: 4 })]; })).toContain('quiz[0].answer');
    expect(errs(c => { c.quiz = [q({ answer: 1.5 })]; })).toContain('quiz[0].answer');
    expect(errs(c => { c.quiz = [q(), q()]; })).toContain('quiz[1]');
  });
  it('roster:座號 1–60 不重複,名字可空白、不可有 HTML', () => {
    expect(errs(c => { c.roster = [{ seat: 1, name: '王小明' }, { seat: 2, name: '' }]; })).toEqual([]);
    expect(errs(c => { c.roster = [{ seat: 0, name: '' }]; })).toContain('roster[0].seat');
    expect(errs(c => { c.roster = [{ seat: 61, name: '' }]; })).toContain('roster[0].seat');
    expect(errs(c => { c.roster = [{ seat: 3, name: '' }, { seat: 3, name: '' }]; })).toContain('roster[1]');
    expect(errs(c => { c.roster = [{ seat: 1, name: '<b>x</b>' }]; })).toContain('roster[0].name');
    expect(errs(c => { c.roster = [{ seat: 1, name: '一二三四五六七八九十一二三' }]; })).toContain('roster[0].name');
  });
  it('控制字元與過大檔案', () => {
    expect(errs(c => { c.title = 'a\u0007b'; })).toContain('title');
    expect(errs(c => { c.title = '字'.repeat(31); })).toContain('title');
    const big = minimal(); big.junk = 'x'.repeat(LIMITS.bytes);
    expect(validateClassroom(big).errors.map(e => e.path)).toContain('');
  });
});

describe('黑板頁 → 粉筆排版內容(P0 過渡)', () => {
  it('左塊:標題 + 重點加「・」', () => {
    expect(leftContent({ title: 'T', points: ['a', 'b'] })).toEqual({ title: 'T', lines: [{ text: '・a', chalk: 'white' }, { text: '・b', chalk: 'white' }] });
  });
  it('中右區:文字轉行;null 與圖片(P2 前)為空白', () => {
    expect(zoneContent({ type: 'text', lines: ['x'] })).toEqual({ lines: [{ text: 'x', chalk: 'white' }] });
    expect(zoneContent(null)).toBeNull();
    expect(zoneContent({ type: 'image', asset: 'brd_1' })).toBeNull();
  });
});
