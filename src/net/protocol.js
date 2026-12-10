// 即時同步的訊息協定(規格 v3 第 13 節)。Worker(ClassroomLive)與前端共用。純 JS,無相依。

export const PROTOCOL_VERSION = 2;
export const MAX_MESSAGE_BYTES = 4096;            // 用戶端 → 伺服器(學生、老師送出的訊息)
export const MAX_SERVER_MESSAGE_BYTES = 65536;    // 伺服器 → 用戶端(60 人的名冊含徽章會超過 4 KB)
export const MAX_NAME_LEN = 12;
export const MAX_SEAT = 60;
export const RATE_LIMIT_PER_SEC = 10;
export const HEARTBEAT_MS = 15000;

/** 五個示範教具(依上課順序)。 */
export const LEVELS = ['wiper', 'crusher', 'clock', 'bike', 'driver'];   // 示範一到五(選單順序)
/** 已停用的教具(舊的教室設定、徽章可能還有):讀取時略過。 */
export const RETIRED_AIDS = ['engine', 'gears'];
export const BONUS_LEVEL = 'crusher';
export const ALL_AIDS = [...LEVELS];
/** 內建教具或自訂教具(cus_xxx,老師上傳)的 id。 */
export const isAidId = id => ALL_AIDS.includes(id) || /^cus_[A-Za-z0-9]{1,32}$/.test(String(id ?? ''));

export const MODES = ['free', 'follow', 'pause'];
/** 站位(規格 v3 第 4.1 節)。舊名 bench = seat。 */
export const VIEWPOINTS = ['seat', 'board', 'gallery'];
/** 中央桌模式(規格 v3 第 6.1 節)。 */
export const TABLE_KINDS = ['empty', 'aid', 'works', 'quiz'];

const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const WORK_RE = /^wrk_[A-Za-z0-9]{1,32}$/;

/** 站位名稱正規化:舊名 bench → seat;不認得的回傳 null。 */
export function normalizeView(v) { if (v === 'bench') return 'seat'; return VIEWPOINTS.includes(v) ? v : null; }

/** 名字清理:去除 HTML 與控制字元,最長 12 字 */
export function sanitizeName(raw) {
  if (typeof raw !== 'string') return '';
  const noTags = raw.replace(/<[^>]*>/g, '').replace(/[<>&"'`]/g, '');
  // eslint-disable-next-line no-control-regex
  const noCtrl = noTags.replace(/[\u0000-\u001f\u007f]/g, '');
  return [...noCtrl.trim()].slice(0, MAX_NAME_LEN).join('');
}

/** 座號:1–60 的整數,其他回傳 null。 */
export function sanitizeSeat(v) {
  const n = typeof v === 'string' && /^\d{1,2}$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= 1 && n <= MAX_SEAT ? n : null;
}

/** 編碼:加上 t 與 v,回傳 JSON 字串;超過上限(預設 4 KB)丟出錯誤 */
export function encode(t, payload = {}, max = MAX_MESSAGE_BYTES) {
  const s = JSON.stringify({ t, v: PROTOCOL_VERSION, ...payload });
  if (byteLength(s) > max) throw new Error('message too large');
  return s;
}

/** 解碼:回傳 {ok, msg} 或 {ok:false, error}。過大(預設 4 KB;用戶端解伺服器訊息用 MAX_SERVER_MESSAGE_BYTES)或非 JSON 都拒絕。 */
export function decode(raw, max = MAX_MESSAGE_BYTES) {
  if (typeof raw !== 'string') return { ok: false, error: 'not a string' };
  if (byteLength(raw) > max) return { ok: false, error: 'too large' };
  let msg;
  try { msg = JSON.parse(raw); } catch { return { ok: false, error: 'bad json' }; }
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return { ok: false, error: 'bad shape' };
  if (msg.v !== PROTOCOL_VERSION) return { ok: false, error: 'bad version' };
  return { ok: true, msg };
}

export function byteLength(s) { return new TextEncoder().encode(s).length; }

/** 簡單令牌桶:每秒 RATE_LIMIT_PER_SEC 則 */
export class RateLimiter {
  constructor(perSec = RATE_LIMIT_PER_SEC) { this.perSec = perSec; this.tokens = perSec; this.last = 0; }
  /** now 毫秒。回傳 true = 允許 */
  allow(now) {
    const dt = Math.max(0, now - this.last) / 1000;
    this.last = now;
    this.tokens = Math.min(this.perSec, this.tokens + dt * this.perSec);
    if (this.tokens >= 1) { this.tokens -= 1; return true; }
    return false;
  }
}

/** 上課狀態(規格 13.1)。 */
export function defaultState() {
  return {
    mode: 'free',
    viewpoint: 'seat', viewSeq: 0,
    table: { kind: 'empty', aid: null, works: [], stage: 0 },
    boardPage: null,                  // null = 跟著教具(教具有同名頁就翻過去)
    // 測驗(規格 13.1;P8 另外帶目前題目 question(不含答案)與公布後的正確答案 correct)
    quiz: { runId: null, questionId: null, open: false, reveal: false, index: 0, count: 0, question: null, correct: null },
    configVersion: 1,
    volume: 0.8, muted: false,
    seq: 0,
  };
}

/**
 * 套用老師的 cmd(純函式,伺服器用;不合法的欄位直接忽略)。回傳 { state, changed }。
 * 可改的欄位:mode、viewpoint(每次送都 viewSeq + 1,重複按同一站位也會傳送)、table、boardPage、volume、muted。
 * quiz 由專用訊息(P8)處理,這裡不能改。
 */
export function applyCmd(prev, msg) {
  const s = structuredClone(prev);
  let changed = false;
  if (MODES.includes(msg.mode)) { s.mode = msg.mode; changed = true; }
  const vp = normalizeView(msg.viewpoint ?? msg.view);
  if (vp) { s.viewpoint = vp; s.viewSeq = (s.viewSeq || 0) + 1; changed = true; }
  if (msg.table && typeof msg.table === 'object' && TABLE_KINDS.includes(msg.table.kind) && msg.table.kind !== 'quiz') {
    const t = msg.table;
    if (t.kind === 'aid' && isAidId(t.aid)) {
      s.table = { kind: 'aid', aid: t.aid, works: [], stage: Number.isInteger(t.stage) && t.stage >= 0 && t.stage <= 20 ? t.stage : 0 };
      changed = true;
    } else if (t.kind === 'works' && Array.isArray(t.works)) {
      const works = [...new Set(t.works.filter(w => typeof w === 'string' && WORK_RE.test(w)))].slice(0, 4);
      s.table = { kind: 'works', aid: null, works, stage: 0 };
      changed = true;
    } else if (t.kind === 'empty') {
      s.table = { kind: 'empty', aid: null, works: [], stage: 0 };
      changed = true;
    }
  }
  if ('boardPage' in msg && (msg.boardPage === null || (typeof msg.boardPage === 'string' && ID_RE.test(msg.boardPage)))) { s.boardPage = msg.boardPage; changed = true; }
  if (typeof msg.volume === 'number' && msg.volume >= 0 && msg.volume <= 1) { s.volume = msg.volume; changed = true; }
  if (typeof msg.muted === 'boolean') { s.muted = msg.muted; changed = true; }
  if (changed) s.seq = (s.seq || 0) + 1;
  return { state: s, changed };
}

// ── 訊息建構 ───────────────────────────────────────────
export const student = {
  /** 測驗作答(只有作答開放中、題目相符時有效;可以改答案)。 */
  answer: (questionId, choice) => encode('answer', { questionId, choice }),
  /** takeover = true:這個座號已在別台裝置上線時,接手(舊裝置會被斷線)。 */
  hello: (clientId, seat, name, takeover = false) => encode('hello', { clientId, seat, name: sanitizeName(name), takeover: !!takeover }),
  progress: (aid, stage, badges) => encode('progress', { aid, stage, badges }),
  ping: () => encode('ping'),
};

export const teacher = {
  cmd: (cmd) => encode('cmd', cmd),
  /** 測驗(規格 9):開始(第 index 題)、跳到某題 / 下一題、公布答案(同時停止作答)、結束。 */
  quizStart: (index = 0) => encode('quizStart', { index }),
  quizNext: (index) => encode('quizNext', index === undefined ? {} : { index }),
  quizReveal: () => encode('quizReveal'),
  quizEnd: () => encode('quizEnd'),
  recenter: () => encode('recenter'),
  kick: (seat) => encode('kick', { seat }),
  ping: () => encode('ping'),
};

const S = MAX_SERVER_MESSAGE_BYTES;
export const server = {
  state: (s) => encode('state', s, S),
  roster: (list) => encode('roster', { roster: list }, S),
  error: (reason) => encode('error', { reason }, S),
  recenter: () => encode('recenter', {}, S),
  kicked: () => encode('kicked', {}, S),
  /** 這個座號已有另一台裝置在線:問學生要不要接手。 */
  seatTaken: (seat) => encode('seatTaken', { seat }, S),
  /** 這台裝置的座號被另一台接手了(之後不要自動重連)。 */
  takenOver: () => encode('takenOver', {}, S),
  /** 給老師:目前題目各選項人數。 */
  quizStats: (st) => encode('quizStats', st, S),
  /** 給學生:目前題目已作答人數(黑板右區「已作答 x / y」)。 */
  quizProgress: (p) => encode('quizProgress', p, S),
  /** 給學生:自己在目前題目的答案(重連時恢復選項牌)。 */
  myAnswer: (questionId, choice) => encode('myAnswer', { questionId, choice }, S),
};
