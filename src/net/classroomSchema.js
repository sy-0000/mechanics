// 教室設定 classroom.json 的驗證(規格 v3 第 5.1 節)。Worker 與前端共用:純 JS,不依賴 three / DOM。
//
// validateClassroom(cfg, { scenes }) → { ok: true, errors: [] } 或 { ok: false, errors: [{ path, msg }] }
// 規格沒寫到的限制(標題長度、題目長度、id 格式、檔案大小……)見 docs/decisions.md「教室設定驗證」。
// cabinet、showcase、quiz、roster 可以省略(視同空陣列)。
import { ALL_AIDS, RETIRED_AIDS, sanitizeName } from './protocol.js';

/** 自訂教具 id(老師上傳,docs/自訂教具規格.md)。 */
export const CUSTOM_AID_RE = /^cus_[A-Za-z0-9]{1,32}$/;

/** 自訂場景 id(老師上傳的房間,docs/自訂場景規格.md)。 */
export const CUSTOM_SCENE_RE = /^sce_[A-Za-z0-9]{1,32}$/;

export const SCHEMA_VERSION = 3;
/** 場景 id。P1 起與 src/scenes/registry.js 對照(registry 的測試檢查兩邊一致)。 */
export const KNOWN_SCENES = ['workshop'];

export const LIMITS = Object.freeze({
  bytes: 64 * 1024,          // JSON 字串大小上限
  title: 30,                 // 教室標題
  aids: 10,
  pages: [1, 20],
  pageId: 32,
  leftTitle: 20,
  points: 5,
  point: 24,
  textLines: 8,
  textLine: 40,              // 以「看得到的字」計算(去掉標記)
  cabinet: 12,
  showcase: 10,
  showcaseGroup: [1, 4],
  quiz: 30,
  question: 80,
  choices: [2, 4],
  choice: 30,
  roster: 60,
  name: 12,
});

const TOP_KEYS = ['schema', 'scene', 'title', 'aids', 'boardPages', 'cabinet', 'showcase', 'quiz', 'roster'];
const ID_RE = /^[A-Za-z0-9_-]+$/;
const WORK_RE = /^wrk_[A-Za-z0-9]{1,32}$/;
const ASSET_RE = /^brd_[A-Za-z0-9]{1,32}$/;
const CTRL_RE = /[\u0000-\u001f\u007f]/; // eslint-disable-line no-control-regex

/**
 * 黑板文字「看得到的字數」:去掉 \color{名稱}、\frac、上下標符號與大括號後,以 Unicode 字元計。
 * 例:"\\color{orange}{r_{A}} × θ" → "rA × θ" → 6。
 */
export function visibleLength(text) {
  return [...String(text).replace(/\\color\{[^{}]*\}/g, '').replace(/\\frac/g, '').replace(/[{}^_]/g, '')].length;
}

/** 大括號是否成對(標記寫錯會讓排版器吃掉後面的字)。 */
function bracesBalanced(text) {
  let d = 0;
  for (const ch of text) { if (ch === '{') d++; else if (ch === '}' && --d < 0) return false; }
  return d === 0;
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const len = s => [...s].length;

/**
 * 舊設定升級:拿掉已停用的教具(引擎、齒輪)。資料庫裡的舊教室、老師手上的舊 classroom.json 都要能打開。
 * 回傳新物件,不改原本的;不是物件時原樣回傳(交給 validateClassroom 報錯)。
 */
export function migrateClassroom(cfg) {
  if (!cfg || typeof cfg !== 'object' || !Array.isArray(cfg.aids)) return cfg;
  if (!cfg.aids.some(a => RETIRED_AIDS.includes(a))) return cfg;
  return { ...cfg, aids: cfg.aids.filter(a => !RETIRED_AIDS.includes(a)) };
}

export function validateClassroom(cfg, { scenes = KNOWN_SCENES } = {}) {
  const errors = [];
  const err = (path, msg) => errors.push({ path, msg });

  // 字串欄位:必須是字串、不可有控制字元、長度在範圍內
  const str = (v, path, max, { min = 1, visible = false } = {}) => {
    if (typeof v !== 'string') return err(path, '必須是文字'), false;
    if (CTRL_RE.test(v)) return err(path, '不可包含控制字元'), false;
    const n = visible ? visibleLength(v) : len(v.trim());
    if (n < min) return err(path, '不可空白'), false;
    if (n > max) return err(path, `最多 ${max} 字(目前 ${n} 字)`), false;
    return true;
  };
  const arr = (v, path, [min, max]) => {
    if (!Array.isArray(v)) return err(path, '必須是陣列'), false;
    if (v.length < min || v.length > max) return err(path, min === max ? `必須是 ${min} 項` : `必須是 ${min}–${max} 項(目前 ${v.length} 項)`), false;
    return true;
  };
  const unique = (list, path, what) => {
    const seen = new Set();
    list.forEach((x, i) => { if (seen.has(x)) err(`${path}[${i}]`, `${what}重複:${x}`); seen.add(x); });
  };

  if (!isObj(cfg)) return { ok: false, errors: [{ path: '', msg: '必須是 JSON 物件' }] };
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(cfg)).length;
    if (bytes > LIMITS.bytes) err('', `檔案太大(${bytes} bytes,上限 ${LIMITS.bytes})`);
  } catch { return { ok: false, errors: [{ path: '', msg: '無法轉成 JSON' }] }; }

  for (const k of Object.keys(cfg)) if (!TOP_KEYS.includes(k)) err(k, '不認得的欄位');

  if (cfg.schema !== SCHEMA_VERSION) err('schema', `必須是 ${SCHEMA_VERSION}`);
  if (!scenes.includes(cfg.scene) && !CUSTOM_SCENE_RE.test(String(cfg.scene))) err('scene', `不認得的場景:${String(cfg.scene)}`);
  str(cfg.title, 'title', LIMITS.title);

  // aids:內建教具 id 或自訂教具 cus_xxx(伺服器另外檢查是不是這位老師的),不重複,最多 10 個
  if (arr(cfg.aids, 'aids', [0, LIMITS.aids])) {
    cfg.aids.forEach((a, i) => { if (!ALL_AIDS.includes(a) && !CUSTOM_AID_RE.test(String(a))) err(`aids[${i}]`, `不認得的教具:${String(a)}`); });
    unique(cfg.aids, 'aids', '教具');
  }

  // boardPages
  if (arr(cfg.boardPages, 'boardPages', LIMITS.pages)) {
    const ids = [];
    cfg.boardPages.forEach((p, i) => {
      const at = `boardPages[${i}]`;
      if (!isObj(p)) return err(at, '必須是物件');
      for (const k of Object.keys(p)) if (!['id', 'left', 'center', 'right'].includes(k)) err(`${at}.${k}`, '不認得的欄位');
      if (str(p.id, `${at}.id`, LIMITS.pageId)) { if (!ID_RE.test(p.id)) err(`${at}.id`, '只能用英數、底線、連字號'); ids.push(p.id); }
      // 左塊(主題)必填
      if (!isObj(p.left)) err(`${at}.left`, '左塊(主題)必填');
      else {
        for (const k of Object.keys(p.left)) if (!['title', 'points'].includes(k)) err(`${at}.left.${k}`, '不認得的欄位');
        str(p.left.title, `${at}.left.title`, LIMITS.leftTitle);
        if (arr(p.left.points, `${at}.left.points`, [0, LIMITS.points])) {
          p.left.points.forEach((s, j) => str(s, `${at}.left.points[${j}]`, LIMITS.point));
        }
      }
      for (const z of ['center', 'right']) zone(p[z], `${at}.${z}`);
    });
    unique(ids, 'boardPages', '頁面 id ');
  }

  function zone(v, path) {
    if (v === null) return;
    if (v === undefined) return err(path, '必須是 null、文字或圖片');
    if (!isObj(v)) return err(path, '必須是 null、文字或圖片');
    if (v.type === 'text') {
      for (const k of Object.keys(v)) if (!['type', 'lines'].includes(k)) err(`${path}.${k}`, '不認得的欄位');
      if (arr(v.lines, `${path}.lines`, [1, LIMITS.textLines])) {
        v.lines.forEach((s, j) => {
          const p = `${path}.lines[${j}]`;
          if (str(s, p, LIMITS.textLine, { visible: true }) && !bracesBalanced(s)) err(p, '大括號 { } 沒有成對');
        });
      }
    } else if (v.type === 'image') {
      for (const k of Object.keys(v)) if (!['type', 'asset'].includes(k)) err(`${path}.${k}`, '不認得的欄位');
      if (typeof v.asset !== 'string' || !ASSET_RE.test(v.asset)) err(`${path}.asset`, '圖片代號格式錯誤(brd_xxxxxx)');
    } else err(`${path}.type`, "必須是 'text' 或 'image'");
  }

  // cabinet:作品 id,不重複,最多 12 件(是否已核准由伺服器查 D1)
  if (cfg.cabinet !== undefined && arr(cfg.cabinet, 'cabinet', [0, LIMITS.cabinet])) {
    cfg.cabinet.forEach((w, i) => { if (typeof w !== 'string' || !WORK_RE.test(w)) err(`cabinet[${i}]`, '作品代號格式錯誤(wrk_xxxxxx)'); });
    unique(cfg.cabinet, 'cabinet', '作品');
  }

  // showcase:每組 1–4 件,最多 10 組
  if (cfg.showcase !== undefined && arr(cfg.showcase, 'showcase', [0, LIMITS.showcase])) {
    cfg.showcase.forEach((g, i) => {
      if (!arr(g, `showcase[${i}]`, LIMITS.showcaseGroup)) return;
      g.forEach((w, j) => { if (typeof w !== 'string' || !WORK_RE.test(w)) err(`showcase[${i}][${j}]`, '作品代號格式錯誤(wrk_xxxxxx)'); });
      unique(g, `showcase[${i}]`, '作品');
    });
  }

  // quiz:最多 30 題;每題 2–4 個選項,answer 是索引
  if (cfg.quiz !== undefined && arr(cfg.quiz, 'quiz', [0, LIMITS.quiz])) {
    const ids = [];
    cfg.quiz.forEach((q, i) => {
      const at = `quiz[${i}]`;
      if (!isObj(q)) return err(at, '必須是物件');
      for (const k of Object.keys(q)) if (!['id', 'q', 'choices', 'answer'].includes(k)) err(`${at}.${k}`, '不認得的欄位');
      if (str(q.id, `${at}.id`, LIMITS.pageId)) { if (!ID_RE.test(q.id)) err(`${at}.id`, '只能用英數、底線、連字號'); ids.push(q.id); }
      str(q.q, `${at}.q`, LIMITS.question);
      if (arr(q.choices, `${at}.choices`, LIMITS.choices)) {
        q.choices.forEach((c, j) => str(c, `${at}.choices[${j}]`, LIMITS.choice));
        if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) err(`${at}.answer`, `必須是 0–${q.choices.length - 1} 的整數`);
      }
    });
    unique(ids, 'quiz', '題目 id ');
  }

  // roster:座號 1–60 不重複;名字可空白,≤ 12 字,不含 HTML 符號
  if (cfg.roster !== undefined && arr(cfg.roster, 'roster', [0, LIMITS.roster])) {
    const seats = [];
    cfg.roster.forEach((r, i) => {
      const at = `roster[${i}]`;
      if (!isObj(r)) return err(at, '必須是物件');
      for (const k of Object.keys(r)) if (!['seat', 'name'].includes(k)) err(`${at}.${k}`, '不認得的欄位');
      if (!Number.isInteger(r.seat) || r.seat < 1 || r.seat > LIMITS.roster) err(`${at}.seat`, `座號必須是 1–${LIMITS.roster} 的整數`);
      else seats.push(r.seat);
      if (typeof r.name !== 'string') err(`${at}.name`, '必須是文字(可空白)');
      else if (r.name !== sanitizeName(r.name)) err(`${at}.name`, `名字最多 ${LIMITS.name} 字,不可有 < > & " ' 或控制字元,前後不可有空白`);
    });
    unique(seats, 'roster', '座號');
  }

  return { ok: errors.length === 0, errors };
}
