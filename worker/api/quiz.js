// 測驗結果(規格 v3 第 9、12 節):每間教室的測驗紀錄列表、CSV 匯出(座號、名字、每題答案、對錯、總分)。
import { json, fail } from '../lib/http.js';
import { requireTeacher } from './auth.js';

const RUN_RE = /^qz_[a-f0-9]{16}$/;
const LETTERS = ['A', 'B', 'C', 'D'];

async function runOf(env, t, runId) {
  const r = RUN_RE.test(runId) ? await env.DB.prepare(`SELECT q.*, c.config, c.title AS class_title FROM quiz_runs q JOIN classrooms c ON c.id = q.classroom_id WHERE q.id = ? AND c.teacher_id = ?`).bind(runId, t.id).first() : null;
  if (!r) fail(404, 'not_found', '找不到這次測驗');
  return r;
}

/** 計分:回傳 { questions, seats:[{ seat, name, answers:[choice|null], correct:[bool|null], score }] }。 */
export function scoreRun({ questions, answers, names = {}, roster = [] }) {
  const qi = new Map(questions.map((q, i) => [q.id, i]));
  const bySeat = new Map();
  const row = seat => { if (!bySeat.has(seat)) bySeat.set(seat, { seat, name: '', answers: questions.map(() => null), correct: questions.map(() => null), score: 0 }); return bySeat.get(seat); };
  for (const r of roster) row(r.seat);                         // 名冊上沒作答的也列出來
  for (const a of answers) { const i = qi.get(a.question_id); if (i === undefined) continue; const x = row(a.seat); x.answers[i] = a.choice; x.correct[i] = a.choice === questions[i].answer; }
  for (const x of bySeat.values()) {
    x.score = x.correct.filter(Boolean).length;
    x.name = roster.find(r => r.seat === x.seat)?.name || names[x.seat] || '';   // 名冊有名字就以名冊為準,沒有才用學生自己填的
  }
  return { questions, seats: [...bySeat.values()].sort((a, b) => a.seat - b.seat) };
}

/** CSV 欄位:座號, 名字, 第1題, 第1題對錯, …, 總分。Excel 用 UTF-8 BOM;防 CSV 公式注入。 */
export function toCsv({ questions, seats }) {
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['座號', '名字', ...questions.flatMap((q, i) => [`第${i + 1}題`, `第${i + 1}題對錯`]), `總分(滿分 ${questions.length})`];
  const lines = [head, ...seats.map(x => [x.seat, x.name, ...x.answers.flatMap((a, i) => [a === null ? '' : LETTERS[a], x.correct[i] === null ? '未答' : x.correct[i] ? '○' : '×']), x.score])];
  return '﻿' + lines.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n';
}

async function load(env, r) {
  const { results } = await env.DB.prepare('SELECT seat, question_id, choice FROM quiz_answers WHERE run_id = ?').bind(r.id).all();
  return scoreRun({ questions: JSON.parse(r.questions), answers: results, names: JSON.parse(r.names ?? '{}'), roster: JSON.parse(r.config).roster ?? [] });
}

/** GET /api/quiz/:runId/export */
export async function exportCsv(req, env, runId) {
  const t = await requireTeacher(req, env);
  const r = await runOf(env, t, runId);
  const d = new Date(r.started_at + 8 * 3600_000).toISOString().slice(0, 16).replace(/[-:T]/g, '');   // 台灣時間 yyyymmddhhmm
  return new Response(toCsv(await load(env, r)), { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename="quiz-${d}.csv"; filename*=UTF-8''${encodeURIComponent(`測驗-${r.class_title}-${d}.csv`)}`,
  } });
}

/** GET /api/classrooms/:id/quiz-runs:這間教室的測驗紀錄(最新在前)與統計。 */
export async function listRuns(req, env, classroomId) {
  const t = await requireTeacher(req, env);
  const c = await env.DB.prepare('SELECT id FROM classrooms WHERE id = ? AND teacher_id = ?').bind(classroomId, t.id).first();
  if (!c) fail(404, 'not_found', '找不到這間教室');
  const { results } = await env.DB.prepare('SELECT q.*, c.config FROM quiz_runs q JOIN classrooms c ON c.id = q.classroom_id WHERE q.classroom_id = ? ORDER BY q.started_at DESC LIMIT 50').bind(classroomId).all();
  const runs = [];
  for (const r of results) {
    const s = await load(env, r);
    const answered = s.seats.filter(x => x.answers.some(a => a !== null));
    runs.push({
      id: r.id, startedAt: r.started_at, endedAt: r.ended_at, questions: s.questions.length, participants: answered.length,
      average: answered.length ? +(answered.reduce((a, x) => a + x.score, 0) / answered.length).toFixed(2) : null,
      perQuestion: s.questions.map((q, i) => { const n = answered.filter(x => x.answers[i] !== null); return { q: q.q, answered: n.length, correct: n.filter(x => x.correct[i]).length }; }),
    });
  }
  return json({ runs });
}

/** DELETE /api/quiz/:runId:刪除一次測驗紀錄(作答一起刪)。只能刪自己教室、已經結束的測驗(進行中的要先結束)。 */
export async function deleteRun(req, env, runId) {
  const t = await requireTeacher(req, env);
  const r = RUN_RE.test(runId) ? await env.DB.prepare('SELECT q.id, q.ended_at FROM quiz_runs q JOIN classrooms c ON c.id = q.classroom_id WHERE q.id = ? AND c.teacher_id = ?').bind(runId, t.id).first() : null;
  if (!r) fail(404, 'not_found', '找不到這次測驗');
  if (!r.ended_at) fail(409, 'quiz_running', '這次測驗還沒結束,請先在上課頁按「結束測驗」');
  await env.DB.batch([env.DB.prepare('DELETE FROM quiz_answers WHERE run_id = ?').bind(runId), env.DB.prepare('DELETE FROM quiz_runs WHERE id = ?').bind(runId)]);
  return json({ ok: true });
}
