// 老師頁教室編輯器的純函式(規格 v3 第 14 節)。
import { describe, it, expect } from 'vitest';
import { parseRoster, toSlots, fromSlots, placeInSlots, removeFromSlots, nextId, textToLines, move, errorsByTab } from '../src/teacher/editorModel.js';

describe('名冊貼上(Excel 兩欄)', () => {
  it('Tab、逗號、空白分隔;「1號」「01」;名字可空白;標題列略過;依座號排序', () => {
    const r = parseRoster('座號\t姓名\n3\t王小明\n01,李小華\n2號 張雅婷\n5\n');
    expect(r.roster).toEqual([{ seat: 1, name: '李小華' }, { seat: 2, name: '張雅婷' }, { seat: 3, name: '王小明' }, { seat: 5, name: '' }]);
    expect(r.errors).toEqual([]);
  });
  it('錯誤:不是座號開頭、超出 1–60、重複(以後面為準);名字去掉 HTML、最多 12 字', () => {
    const r = parseRoster('王小明 3\n61 太多\n7 甲\n7 <b>乙</b>\n8 一二三四五六七八九十一二三');
    expect(r.errors.map(e => [e.line, e.msg])).toEqual([[1, '開頭要是座號'], [2, '座號要是 1–60'], [4, '座號 7 重複,用這一行']]);
    expect(r.roster).toEqual([{ seat: 7, name: '乙' }, { seat: 8, name: '一二三四五六七八九十一二' }]);
  });
});

describe('作品櫃 / 展示組格子', () => {
  it('清單 ↔ 格子;放進空格;格子之間拖曳 = 交換;移除;存檔時空格往前補', () => {
    let s = toSlots(['wrk_a', 'wrk_b'], 12);
    expect(s.slice(0, 3)).toEqual(['wrk_a', 'wrk_b', null]);
    s = placeInSlots(s, 5, 'wrk_c');
    expect(fromSlots(s)).toEqual(['wrk_a', 'wrk_b', 'wrk_c']);
    s = placeInSlots(s, 0, 'wrk_c');                     // 拖到第 0 格:和 a 交換
    expect(s[0]).toBe('wrk_c'); expect(s[5]).toBe('wrk_a');
    s = placeInSlots(s, 1, 'wrk_d');                     // 放到有作品的格子(從作品庫來):取代
    expect(fromSlots(s)).toEqual(['wrk_c', 'wrk_d', 'wrk_a']);
    expect(fromSlots(removeFromSlots(s, 1))).toEqual(['wrk_c', 'wrk_a']);
    expect(placeInSlots(s, 12, 'x')).toEqual(s);
  });
});

describe('其他', () => {
  it('nextId、textToLines、move、錯誤分到分頁', () => {
    expect(nextId('p', ['p1', 'p3'])).toBe('p2');
    expect(nextId('q', [])).toBe('q1');
    expect(textToLines('一\n二\n\n')).toEqual(['一', '二']);
    expect(move(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
    const t = errorsByTab([{ path: 'title' }, { path: 'aids[0]' }, { path: 'boardPages[1].left.title' }, { path: 'showcase[0]' }, { path: 'quiz[2].answer' }, { path: 'roster[0].seat' }]);
    expect(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.length]))).toEqual({ basic: 1, aids: 1, board: 1, cabinet: 1, quiz: 1, roster: 1 });
  });
});
