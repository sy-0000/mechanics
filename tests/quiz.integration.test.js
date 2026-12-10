// 測驗整合測試(規格 v3 P8 驗收:20 人模擬作答;CSV 欄位正確)。需要 wrangler dev:`npm run test:integration`。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { serverUp, newTeacher, connect, enc, API } from './helpers/server.js';

const N = 20;
const QUIZ = [
  { id: 'q1', q: '雨刷是哪一種四連桿?', choices: ['雙曲柄', '曲柄搖桿', '雙搖桿', '變點'], answer: 1 },
  { id: 'q2', q: '行程 = 幾倍曲柄長?', choices: ['1 倍', '2 倍', '3 倍'], answer: 1 },
  { id: 'q3', q: '齒數 10 帶 30,力矩是幾倍?', choices: ['3', '1/3'], answer: 0 },
];

describe.skipIf(!serverUp)('測驗(20 人)', () => {
  let T, room, teacher, students = [];
  const isQuiz = m => m.t === 'state' && m.table?.kind === 'quiz';
  beforeAll(async () => {
    T = await newTeacher();
    room = (await T.post('/api/classrooms', {})).data.classroom;
    expect((await T.put(`/api/classrooms/${room.id}`, { config: { ...room.config, quiz: QUIZ } })).status).toBe(200);
    students = await Promise.all(Array.from({ length: N }, async (_, i) => {
      const s = await connect({ code: room.code }); s.seat = i + 1;
      s.send(enc('hello', { clientId: `quiz-${i + 1}`, seat: i + 1, name: `學生${i + 1}` }));
      await s.next(m => m.t === 'state'); return s;
    }));
    teacher = await connect({ code: room.code, role: 'teacher', cookie: T.cookieHeader() });
  });
  afterAll(() => { for (const s of [teacher, ...students]) s?.ws.close(); });

  it('開始測驗:中央桌切到測驗、學生收到題目(不含答案)', async () => {
    teacher.send(enc('quizStart', { index: 0 }));
    const states = await Promise.all(students.map(s => s.next(isQuiz)));
    for (const st of states) {
      expect(st.quiz).toMatchObject({ questionId: 'q1', open: true, reveal: false, index: 0, count: 3, correct: null });
      expect(st.quiz.question).toEqual({ id: 'q1', q: QUIZ[0].q, choices: QUIZ[0].choices });
    }
    expect(JSON.stringify(states[0])).not.toContain('"answer"');
  });

  it('20 人作答(可以改答案);老師即時看到「已作答 x / y」與各選項人數;學生看到人數', async () => {
    for (const s of students) s.send(enc('answer', { questionId: 'q1', choice: s.seat % 4 }));
    students[0].send(enc('answer', { questionId: 'q1', choice: 1 }));        // 1 號改答案:1 → 1(本來就是 1)
    students[3].send(enc('answer', { questionId: 'q1', choice: 1 }));        // 4 號改答案:0 → 1
    students[5].send(enc('answer', { questionId: 'q2', choice: 1 }));        // 不是目前題目:忽略
    students[6].send(enc('answer', { questionId: 'q1', choice: 9 }));        // 超出範圍:忽略(7 號維持 3)
    const st = await teacher.next(m => m.t === 'quizStats' && m.answered === N && m.counts[1] === 6, 8000);
    // seat % 4:0 → 4,8,12,16,20(5 人,4 號改成 1)→ 4;1 → 1,5,9,13,17(5)+ 4 號 = 6;2 → 5 人;3 → 5 人
    expect(st.counts).toEqual([4, 6, 5, 5]);
    expect(st.total).toBe(N);
    const p = await students[10].next(m => m.t === 'quizProgress' && m.answered === N);
    expect(p).toMatchObject({ questionId: 'q1', total: N });
    const mine = await students[3].next(m => m.t === 'myAnswer' && m.choice === 1);
    expect(mine.questionId).toBe('q1');
  });

  it('公布答案:停止作答、學生收到正確答案;之後的作答無效', async () => {
    teacher.send(enc('quizReveal'));
    const st = await students[0].next(m => isQuiz(m) && m.quiz.reveal);
    expect(st.quiz).toMatchObject({ open: false, reveal: true, correct: 1 });
    students[1].send(enc('answer', { questionId: 'q1', choice: 1 }));
    expect(await teacher.silent(m => m.t === 'quizStats' && m.counts[1] === 7, 800)).toBe(true);
  });

  it('下一題;重連的學生拿回自己的答案', async () => {
    teacher.send(enc('quizNext'));
    await Promise.all(students.map(s => s.next(m => isQuiz(m) && m.quiz.questionId === 'q2')));
    for (const s of students.slice(0, 10)) s.send(enc('answer', { questionId: 'q2', choice: s.seat % 2 }));   // 1–10 號作答,單號答對
    await teacher.next(m => m.t === 'quizStats' && m.questionId === 'q2' && m.answered === 10);
    const again = await connect({ code: room.code });
    again.send(enc('hello', { clientId: 'quiz-3', seat: 3, name: '學生3' }));
    expect(await again.next(m => m.t === 'myAnswer')).toMatchObject({ questionId: 'q2', choice: 1 });
    students[2] = Object.assign(again, { seat: 3 });
    teacher.send(enc('quizNext', { index: 2 }));
    await students[0].next(m => isQuiz(m) && m.quiz.questionId === 'q3');
    for (const s of students) s.send(enc('answer', { questionId: 'q3', choice: s.seat <= 15 ? 0 : 1 }));   // 1–15 號答對
    await teacher.next(m => m.t === 'quizStats' && m.questionId === 'q3' && m.answered === N);
  });

  it('結束測驗:中央桌清空;紀錄列表與 CSV(座號、名字、每題答案、對錯、總分)', async () => {
    teacher.send(enc('quizEnd'));
    const st = await students[0].next(m => m.t === 'state' && m.table.kind === 'empty' && !m.quiz.runId);
    expect(st.quiz.question).toBeNull();
    let runs;
    for (let i = 0; i < 20; i++) { runs = (await T.get(`/api/classrooms/${room.id}/quiz-runs`)).data.runs; if (runs[0]?.endedAt) break; await new Promise(r => setTimeout(r, 200)); }
    expect(runs[0]).toMatchObject({ questions: 3, participants: N });
    expect(runs[0].perQuestion.map(q => [q.answered, q.correct])).toEqual([[20, 6], [10, 5], [20, 15]]);
    const res = await fetch(`${API}/api/quiz/${runs[0].id}/export`, { headers: { Cookie: T.cookieHeader() } });
    expect(res.headers.get('content-type')).toMatch(/text\/csv/);
    const lines = (await res.text()).replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('座號,名字,第1題,第1題對錯,第2題,第2題對錯,第3題,第3題對錯,總分(滿分 3)');
    expect(lines).toHaveLength(1 + N);
    expect(lines[1]).toBe('1,學生1,B,○,B,○,A,○,3');           // 1 號:q1=1 ✓、q2=1 ✓、q3=0 ✓
    expect(lines[2]).toBe('2,學生2,C,×,A,×,A,○,1');
    expect(lines[20]).toBe('20,學生20,A,×,,未答,B,×,0');
    // 別的老師不能匯出
    const other = await newTeacher();
    expect((await fetch(`${API}/api/quiz/${runs[0].id}/export`, { headers: { Cookie: other.cookieHeader() } })).status).toBe(404);
    // 刪除:別的老師不行;自己的可以,刪完列表和 CSV 都沒有了
    const del = (who) => fetch(`${API}/api/quiz/${runs[0].id}`, { method: 'DELETE', headers: { Cookie: who.cookieHeader(), Origin: API } });
    expect((await del(other)).status).toBe(404);
    expect((await del(T)).status).toBe(200);
    expect((await T.get(`/api/classrooms/${room.id}/quiz-runs`)).data.runs.map(r => r.id)).not.toContain(runs[0].id);
    expect((await fetch(`${API}/api/quiz/${runs[0].id}/export`, { headers: { Cookie: T.cookieHeader() } })).status).toBe(404);
  });

  it('沒有題目的教室:開始測驗回錯誤訊息', async () => {
    const R = (await T.post('/api/classrooms', {})).data.classroom;
    const t = await connect({ code: R.code, role: 'teacher', cookie: T.cookieHeader() });
    t.send(enc('quizStart'));
    expect((await t.next(m => m.t === 'error')).reason).toMatch(/測驗題目/);
    t.ws.close();
  });
});
