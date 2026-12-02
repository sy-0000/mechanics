// 測驗計分與 CSV(規格 v3 第 9 節)。
import { describe, it, expect } from 'vitest';
import { scoreRun, toCsv } from '../worker/api/quiz.js';

const questions = [
  { id: 'q1', q: '雨刷是哪一種四連桿?', choices: ['雙曲柄', '曲柄搖桿', '雙搖桿', '變點'], answer: 1 },
  { id: 'q2', q: '行程 = ? × 曲柄長', choices: ['1', '2'], answer: 1 },
];
const answers = [
  { seat: 2, question_id: 'q1', choice: 1 }, { seat: 2, question_id: 'q2', choice: 1 },
  { seat: 1, question_id: 'q1', choice: 0 },
  { seat: 7, question_id: 'q2', choice: 1 }, { seat: 7, question_id: 'zz', choice: 0 },   // 已刪除的題目忽略
];
const roster = [{ seat: 1, name: '王小明' }, { seat: 2, name: '' }, { seat: 3, name: '=HYPERLINK("x")' }];

describe('測驗計分', () => {
  const s = scoreRun({ questions, answers, names: { 2: '李小華', 7: '林志豪' }, roster });
  it('每人每題答案、對錯、總分;名冊上沒作答的也列出;名字:快照優先,再用名冊', () => {
    expect(s.seats.map(x => [x.seat, x.name, x.answers, x.correct, x.score])).toEqual([
      [1, '王小明', [0, null], [false, null], 0],
      [2, '李小華', [1, 1], [true, true], 2],
      [3, '=HYPERLINK("x")', [null, null], [null, null], 0],
      [7, '林志豪', [null, 1], [null, true], 1],
    ]);
  });
  it('CSV:BOM、欄位(座號、名字、每題答案與對錯、總分)、防公式注入、引號跳脫', () => {
    const csv = toCsv(s);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('座號,名字,第1題,第1題對錯,第2題,第2題對錯,總分(滿分 2)');
    expect(lines[1]).toBe('1,王小明,A,×,,未答,0');
    expect(lines[2]).toBe('2,李小華,B,○,B,○,2');
    expect(lines[3]).toBe(`3,"'=HYPERLINK(""x"")",,未答,,未答,0`);
    expect(lines[4]).toBe('7,林志豪,,未答,B,○,1');
  });
});
