// 教室編輯器的純函式(規格 v3 第 14 節):名冊貼上、作品櫃 / 展示組格子、頁面與題目 id、錯誤分到分頁。不依賴 DOM。
import { sanitizeName, MAX_SEAT } from '../net/protocol.js';

export const CABINET_SLOTS = 12, SHOWCASE_SLOTS = 4, MAX_SHOWCASES = 10;

/**
 * 解析從 Excel / Google 試算表貼上的名冊:每行「座號 名字」(Tab、逗號或空白分隔;「1號」「01」都可以;名字可空白)。
 * 回傳 { roster(依座號排序), errors:[{ line, text, msg }] };同一座號出現兩次以後面的為準並回報。
 */
export function parseRoster(text) {
  const out = new Map(), errors = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim(); if (!line) return;
    const m = /^(\d{1,3})\s*號?[\t,,、\s]*(.*)$/.exec(line);
    if (!m) { if (i === 0 && /座號|名字|姓名/.test(line)) return; errors.push({ line: i + 1, text: line, msg: '開頭要是座號' }); return; }
    const seat = Number(m[1]);
    if (seat < 1 || seat > MAX_SEAT) { errors.push({ line: i + 1, text: line, msg: `座號要是 1–${MAX_SEAT}` }); return; }
    const name = sanitizeName(m[2].replace(/^[\t,,、\s]+/, ''));
    if (out.has(seat)) errors.push({ line: i + 1, text: line, msg: `座號 ${seat} 重複,用這一行` });
    out.set(seat, name);
  });
  return { roster: [...out].sort((a, b) => a[0] - b[0]).map(([seat, name]) => ({ seat, name })), errors };
}

/** 清單 → 固定格數的格子(空格 = null)。 */
export const toSlots = (list, n) => Array.from({ length: n }, (_, i) => list?.[i] ?? null);
/** 格子 → 清單(去掉空格;作品櫃依清單順序排列,所以空格會往前補)。 */
export const fromSlots = slots => slots.filter(Boolean);

/** 把作品放進第 k 格(同一個作品只能出現一次:原本的格子清掉;那一格原本的作品換到原位置)。回傳新格子。 */
export function placeInSlots(slots, k, id) {
  const next = [...slots], from = next.indexOf(id);
  if (k < 0 || k >= next.length) return next;
  const old = next[k];
  if (from >= 0) next[from] = old;        // 格子之間拖曳 = 交換
  next[k] = id;
  return next;
}
export const removeFromSlots = (slots, k) => slots.map((x, i) => (i === k ? null : x));

/** 下一個沒用過的 id:prefix1、prefix2…(頁面 p、題目 q)。 */
export function nextId(prefix, existing) {
  const used = new Set(existing);
  for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
}
export const newPage = id => ({ id, left: { title: '新的一頁', points: [] }, center: { type: 'text', lines: ['在這裡寫說明'] }, right: null });
export const newQuestion = id => ({ id, q: '新的題目', choices: ['選項一', '選項二', '選項三', '選項四'], answer: 0 });

/** 多行文字 → 黑板行(去掉結尾空行)。 */
export function textToLines(text) {
  const lines = String(text ?? '').split(/\r?\n/).map(l => l.replace(/\s+$/, ''));
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines;
}

/** 陣列移動(拖曳排序)。 */
export function move(list, from, to) {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [x] = next.splice(from, 1); next.splice(to, 0, x);
  return next;
}

/** 驗證錯誤依路徑分到分頁:basic / aids / board / cabinet / quiz / roster。 */
export function errorsByTab(errors) {
  const tabs = { basic: [], aids: [], board: [], cabinet: [], quiz: [], roster: [] };
  for (const e of errors ?? []) {
    const p = e.path ?? '';
    const tab = p.startsWith('aids') ? 'aids' : p.startsWith('boardPages') ? 'board' : p.startsWith('cabinet') || p.startsWith('showcase') ? 'cabinet'
      : p.startsWith('quiz') ? 'quiz' : p.startsWith('roster') ? 'roster' : 'basic';
    tabs[tab].push(e);
  }
  return tabs;
}
