// ClassroomLive:每間教室一個 Durable Object(SQLite 型,Hibernation API)。規格 v3 第 13 節。
// Worker 先驗證身分(學生:教室代碼;老師:session cookie + 擁有者)才把連線轉進來,
// 用 X-Role / X-Classroom-Id / X-Config-Version 標頭告訴 DO(DO 不對外,只有 Worker 能呼叫)。
import { DurableObject } from 'cloudflare:workers';
import { decode, server, sanitizeName, sanitizeSeat, defaultState, applyCmd, MAX_MESSAGE_BYTES, RATE_LIMIT_PER_SEC, ALL_AIDS } from '../src/net/protocol.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const OFFLINE_MS = 40 * 1000;        // 超過兩次心跳沒收到 → 離線

export class ClassroomLive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS roster (
        clientId TEXT PRIMARY KEY,
        seat INTEGER,
        name TEXT NOT NULL DEFAULT '',
        aid TEXT DEFAULT '',
        stage INTEGER DEFAULT 0,
        badges TEXT DEFAULT '[]',
        lastSeen INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS answers (
        run_id TEXT NOT NULL, seat INTEGER NOT NULL, question_id TEXT NOT NULL, choice INTEGER NOT NULL, answered_at INTEGER NOT NULL,
        PRIMARY KEY (run_id, seat, question_id)
      );
    `);
    this.rate = new Map();
  }

  // ── 狀態 ──
  kvGet(k) { const r = [...this.sql.exec('SELECT v FROM kv WHERE k = ?', k)][0]; return r ? JSON.parse(r.v) : null; }
  kvSet(k, v) { this.sql.exec('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); }
  getState() { return this.kvGet('state') ?? defaultState(); }
  setState(s) { this.kvSet('state', s); }
  async touch() { await this.ctx.storage.setAlarm(Date.now() + DAY_MS); }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/internal') return this.internal(await request.json());
    const role = request.headers.get('X-Role') === 'teacher' ? 'teacher' : 'student';
    const classroomId = request.headers.get('X-Classroom-Id');
    if (!classroomId) return new Response('forbidden', { status: 403 });
    const stored = this.kvGet('classroomId');
    if (stored && stored !== classroomId) return new Response('forbidden', { status: 403 });
    if (!stored) this.kvSet('classroomId', classroomId);
    // 設定版本:取 D1 的版本與目前狀態較大者(DO 資料 24 小時無活動會清掉,重建時由 Worker 帶入)
    const cv = Number(request.headers.get('X-Config-Version')) || 1;
    const s = this.getState();
    if (cv > s.configVersion) { s.configVersion = cv; this.setState(s); }

    const [client, ws] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ws, [role]);
    ws.serializeAttachment({ role, clientId: null, seat: null });
    await this.touch();
    if (role === 'teacher') { ws.send(server.state(this.getState())); ws.send(server.roster(this.roster())); const qs = this.quizStats(); if (qs) ws.send(server.quizStats(qs)); }
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Worker 內部通知:設定版本更新、教室刪除。 */
  async internal(body) {
    if (body?.type === 'config' && Number.isInteger(body.configVersion)) {
      const s = this.getState();
      if (body.configVersion > s.configVersion) { s.configVersion = body.configVersion; s.seq = (s.seq || 0) + 1; this.setState(s); this.broadcast('all', server.state(s)); }
    } else if (body?.type === 'online') {
      const seats = new Set();
      for (const s of this.ctx.getWebSockets('student')) { const a = s.deserializeAttachment() || {}; if (a.clientId && a.seat) seats.add(a.seat); }
      return Response.json({ seats: [...seats].sort((a, b) => a - b) });
    } else if (body?.type === 'deleted') {
      for (const ws of this.ctx.getWebSockets()) { try { ws.close(4004, 'classroom deleted'); } catch { /* 已斷線 */ } }
      await this.ctx.storage.deleteAll();
    }
    return new Response('ok');
  }

  rateOk(ws) {
    const now = Date.now();
    let r = this.rate.get(ws);
    if (!r) { r = { tokens: RATE_LIMIT_PER_SEC, last: now }; this.rate.set(ws, r); }
    r.tokens = Math.min(RATE_LIMIT_PER_SEC, r.tokens + ((now - r.last) / 1000) * RATE_LIMIT_PER_SEC);
    r.last = now;
    if (r.tokens >= 1) { r.tokens -= 1; return true; }
    return false;
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) { ws.close(1009, 'too large'); return; }
    if (!this.rateOk(ws)) return;                 // 超量:靜默丟棄
    const { ok, msg } = decode(raw);
    if (!ok) return;
    const att = ws.deserializeAttachment() || {};
    await this.touch();
    if (att.role === 'teacher') return this.onTeacher(ws, msg);
    return this.onStudent(ws, att, msg);
  }

  onStudent(ws, att, msg) {
    if (msg.t === 'hello') {
      const clientId = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 32) : '';
      const seat = sanitizeSeat(msg.seat), name = sanitizeName(msg.name || '');
      if (!clientId || !seat) { ws.close(4000, 'bad hello'); return; }
      // 同一個座號已有別的連線:同一台裝置(重連)→ 換掉舊連線;別台裝置 → 問要不要接手(規格 9、10)
      const others = this.ctx.getWebSockets('student').filter(s => s !== ws && (s.deserializeAttachment() || {}).seat === seat && (s.deserializeAttachment() || {}).clientId);
      const foreign = others.filter(s => s.deserializeAttachment().clientId !== clientId);
      if (foreign.length && !msg.takeover) { ws.send(server.seatTaken(seat)); return; }
      for (const s of others) {
        const f = foreign.includes(s);
        try { s.serializeAttachment({ ...s.deserializeAttachment(), clientId: null, seat: null }); } catch { /* 已關閉 */ }   // 關閉中的舊連線不再算在名冊
        try { if (f) s.send(server.takenOver()); s.close(f ? 4005 : 4006, f ? 'taken over' : 'replaced'); } catch { /* 已斷線 */ }
      }
      this.sql.exec('DELETE FROM roster WHERE seat = ? AND clientId != ?', seat, clientId);   // 座號 = 身分:舊裝置的紀錄移除
      att.clientId = clientId; att.seat = seat;
      ws.serializeAttachment(att);
      this.sql.exec(`INSERT INTO roster (clientId, seat, name, lastSeen) VALUES (?, ?, ?, ?)
        ON CONFLICT(clientId) DO UPDATE SET seat = excluded.seat, name = excluded.name, lastSeen = excluded.lastSeen`, clientId, seat, name, Date.now());
      ws.send(server.state(this.getState()));
      // 測驗進行中:恢復這個座號在目前題目的答案,並告訴大家人數變了
      const qz = this.kvGet('quiz');
      if (qz) {
        const qid = qz.questions[qz.index].id;
        const a = [...this.sql.exec('SELECT choice FROM answers WHERE run_id = ? AND seat = ? AND question_id = ?', qz.runId, seat, qid)][0];
        if (a) ws.send(server.myAnswer(qid, a.choice));
        this.pushQuizStats();
      }
      this.pushRoster();
      return;
    }
    if (!att.clientId) return;
    if (msg.t === 'answer') { this.onAnswer(ws, att, msg); return; }
    if (msg.t === 'ping') { this.sql.exec('UPDATE roster SET lastSeen = ? WHERE clientId = ?', Date.now(), att.clientId); return; }
    if (msg.t === 'progress') {
      const badges = Array.isArray(msg.badges) ? msg.badges.slice(0, 32).map(b => String(b).slice(0, 48)) : [];
      const aid = ALL_AIDS.includes(msg.aid) ? msg.aid : '';
      this.sql.exec('UPDATE roster SET aid = ?, stage = ?, badges = ?, lastSeen = ? WHERE clientId = ?',
        aid, Number.isInteger(msg.stage) ? msg.stage : 0, JSON.stringify(badges), Date.now(), att.clientId);
      this.pushRoster();
    }
    // answer(測驗)在 P8
  }

  onTeacher(ws, msg) {
    switch (msg.t) {
      case 'cmd': {
        const { state, changed } = applyCmd(this.getState(), msg);
        if (!changed) return;
        this.setState(state);
        this.broadcast('all', server.state(state));
        break;
      }
      case 'recenter': this.broadcast('student', server.recenter()); break;
      case 'quizStart': return this.quizStart(ws, msg);
      case 'quizNext': return this.quizGo(msg.index);
      case 'quizReveal': return this.quizReveal();
      case 'quizEnd': return this.quizEnd();
      case 'kick': {
        const seat = sanitizeSeat(msg.seat); if (!seat) return;
        for (const s of this.ctx.getWebSockets('student')) {
          const a = s.deserializeAttachment() || {};
          if (a.seat === seat) { try { s.send(server.kicked()); s.close(4003, 'kicked'); } catch { /* 已斷線 */ } }
        }
        this.sql.exec('DELETE FROM roster WHERE seat = ?', seat);
        this.pushRoster();
        break;
      }
      default: break;                              // ping 等:只更新活動時間
    }
  }

  // ── 測驗(規格 9、13)──────────────────────────────
  // kv 'quiz' = { runId, questions(含答案的快照), index, open, reveal };作答先寫 DO 的 SQLite,公布答案與結束時寫進 D1。
  publicQuiz(qz) {
    if (!qz) return defaultState().quiz;
    const q = qz.questions[qz.index];
    return { runId: qz.runId, questionId: q.id, open: qz.open, reveal: qz.reveal, index: qz.index, count: qz.questions.length,
      question: { id: q.id, q: q.q, choices: q.choices }, correct: qz.reveal ? q.answer : null };
  }
  setQuiz(qz, table) {
    if (qz) this.kvSet('quiz', qz); else this.sql.exec("DELETE FROM kv WHERE k = 'quiz'");
    const s = this.getState();
    s.quiz = this.publicQuiz(qz);
    if (table) s.table = table;
    s.seq = (s.seq || 0) + 1;
    this.setState(s);
    this.broadcast('all', server.state(s));
    this.pushQuizStats();
  }
  /** 在線的座號(有座號、已打招呼的學生連線)。 */
  onlineSeats() {
    const seats = new Set();
    for (const s of this.ctx.getWebSockets('student')) { const a = s.deserializeAttachment() || {}; if (a.clientId && a.seat) seats.add(a.seat); }
    return seats;
  }
  quizStats() {
    const qz = this.kvGet('quiz'); if (!qz) return null;
    const q = qz.questions[qz.index];
    const counts = new Array(q.choices.length).fill(0);
    const rows = [...this.sql.exec('SELECT seat, choice FROM answers WHERE run_id = ? AND question_id = ?', qz.runId, q.id)];
    for (const r of rows) if (r.choice >= 0 && r.choice < counts.length) counts[r.choice]++;
    const online = this.onlineSeats();
    const total = new Set([...online, ...rows.map(r => r.seat)]).size;
    return { runId: qz.runId, questionId: q.id, index: qz.index, counts, answered: rows.length, total, open: qz.open, reveal: qz.reveal, correct: q.answer, seats: rows.map(r => r.seat).sort((a, b) => a - b) };
  }
  pushQuizStats() {
    const st = this.quizStats(); if (!st) return;
    this.broadcast('teacher', server.quizStats(st));
    this.broadcast('student', server.quizProgress({ questionId: st.questionId, answered: st.answered, total: st.total }));
  }
  async quizStart(ws, msg) {
    let qz = this.kvGet('quiz');
    if (!qz) {
      const id = this.kvGet('classroomId');
      const row = id ? await this.env.DB.prepare('SELECT config FROM classrooms WHERE id = ?').bind(id).first() : null;
      const questions = row ? (JSON.parse(row.config).quiz ?? []) : [];
      if (!questions.length) { ws.send(server.error('這間教室還沒有測驗題目')); return; }
      const runId = `qz_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await this.env.DB.prepare('INSERT INTO quiz_runs (id, classroom_id, started_at, questions) VALUES (?, ?, ?, ?)').bind(runId, id, Date.now(), JSON.stringify(questions)).run();
      qz = { runId, questions, index: 0, open: true, reveal: false };
    }
    const i = Number.isInteger(msg.index) && msg.index >= 0 && msg.index < qz.questions.length ? msg.index : qz.index;
    this.setQuiz({ ...qz, index: i, open: true, reveal: false }, { kind: 'quiz', aid: null, works: [], stage: 0 });
  }
  quizGo(index) {
    const qz = this.kvGet('quiz'); if (!qz) return;
    const i = Number.isInteger(index) ? index : qz.index + 1;
    if (i < 0 || i >= qz.questions.length) return;
    this.setQuiz({ ...qz, index: i, open: true, reveal: false });
  }
  async quizReveal() {
    const qz = this.kvGet('quiz'); if (!qz) return;
    this.setQuiz({ ...qz, open: false, reveal: true });
    await this.flushAnswers(qz, false);
  }
  async quizEnd() {
    const qz = this.kvGet('quiz'); if (!qz) return;
    await this.flushAnswers(qz, true);
    this.sql.exec('DELETE FROM answers WHERE run_id = ?', qz.runId);
    this.setQuiz(null, { kind: 'empty', aid: null, works: [], stage: 0 });
  }
  /** 作答寫進 D1(可重複寫,INSERT OR REPLACE);結束時另外記結束時間與座號 → 名字。 */
  async flushAnswers(qz, final) {
    const rows = [...this.sql.exec('SELECT seat, question_id, choice, answered_at FROM answers WHERE run_id = ?', qz.runId)];
    const db = this.env.DB, stmts = rows.map(r => db.prepare('INSERT OR REPLACE INTO quiz_answers (run_id, seat, question_id, choice, answered_at) VALUES (?, ?, ?, ?, ?)').bind(qz.runId, r.seat, r.question_id, r.choice, r.answered_at));
    if (final) {
      const names = {};
      for (const r of this.sql.exec('SELECT seat, name FROM roster WHERE seat IS NOT NULL')) if (r.name) names[r.seat] = r.name;
      stmts.push(db.prepare('UPDATE quiz_runs SET ended_at = ?, names = ? WHERE id = ?').bind(Date.now(), JSON.stringify(names), qz.runId));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  }
  onAnswer(ws, att, msg) {
    const qz = this.kvGet('quiz');
    if (!qz || !qz.open || !att.seat) return;
    const q = qz.questions[qz.index];
    if (msg.questionId !== q.id || !Number.isInteger(msg.choice) || msg.choice < 0 || msg.choice >= q.choices.length) return;
    this.sql.exec(`INSERT INTO answers (run_id, seat, question_id, choice, answered_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(run_id, seat, question_id) DO UPDATE SET choice = excluded.choice, answered_at = excluded.answered_at`, qz.runId, att.seat, q.id, msg.choice, Date.now());
    ws.send(server.myAnswer(q.id, msg.choice));
    this.pushQuizStats();
  }

  roster() {
    const now = Date.now();
    return [...this.sql.exec('SELECT * FROM roster ORDER BY seat IS NULL, seat, name')].map(r => ({
      seat: r.seat, name: r.name, aid: r.aid, stage: r.stage, badges: JSON.parse(r.badges || '[]'), online: now - r.lastSeen < OFFLINE_MS,
    }));
  }
  pushRoster() {
    try { this.broadcast('teacher', server.roster(this.roster())); } catch (e) { console.warn('roster too large', e); }   // 不讓名冊問題中斷學生的訊息處理
  }
  broadcast(role, data) {
    for (const sock of role === 'all' ? this.ctx.getWebSockets() : this.ctx.getWebSockets(role)) {
      if (role === 'all' || role === 'student') { const a = sock.deserializeAttachment() || {}; if (a.role === 'student' && !a.clientId) continue; }
      try { sock.send(data); } catch { /* 已斷線 */ }
    }
  }

  webSocketClose(ws) {
    this.rate.delete(ws);
    const att = ws.deserializeAttachment?.() || {};
    if (att.clientId) {
      this.sql.exec('UPDATE roster SET lastSeen = ? WHERE clientId = ?', Date.now() - OFFLINE_MS, att.clientId);
      this.pushRoster();
    }
  }
  webSocketError(ws) { this.rate.delete(ws); }

  /** 24 小時無活動:刪除全部即時資料(教室設定在 D1,不受影響)。 */
  async alarm() { await this.ctx.storage.deleteAll(); }
}
