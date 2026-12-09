// 任務定義與偵測。條件只用各教具 snapshot() 的運動學數值判斷,不靠動畫;門檻都在 thresholds.js。
import { THRESHOLDS as T } from './thresholds.js';
import { classify } from '../kinematics/fourBar.js';
import { gearRatio } from '../kinematics/bicycle.js';

const angDist = (a, b) => { const d = (((a - b) % 360) + 540) % 360 - 180; return Math.abs(d); };

/**
 * MISSIONS[aidId] = [{ id, name, badge, bonus?, optional?, check(s, mem, dt) }]
 * 徽章(badge)名稱寫「學會了什麼」。
 */
export const MISSIONS = {
  wiper: [
    {
      id: 'hand-wipe', name: '手動刷乾淨', badge: { name: '雨刷工程師', desc: '知道雨刷是曲柄搖桿', icon: '刷' },
      check: s => s.glass === 'narrow' && s.coverage >= T.wiper.coverage && s.byHand,
    },
    {
      id: 'design-wiper', name: '設計雨刷', badge: { name: '葛氏偵探', desc: '會用葛氏條件設計曲柄搖桿', icon: '葛' },
      check: s => s.glass === 'wide' && s.coverage >= T.wiper.coverage && classify(s.d, s.a, s.b, s.c).type === 'crank-rocker',
    },
    {
      id: 'double-rocker', name: '雙搖桿(加分)', bonus: true, badge: { name: '雙搖桿發現者', desc: '知道最短桿當連桿會變雙搖桿', icon: '雙' },
      check: s => classify(s.d, s.a, s.b, s.c).type === 'double-rocker',
    },
  ],
  crusher: [
    {
      id: 'crush-three', name: '壓罐高手', badge: { name: '壓罐高手', desc: '知道連桿越直力越大', icon: '壓' },
      check: s => s.crushed >= T.crusher.cans,
    },
  ],
  bike: [
    {
      id: 'climb', name: '爬坡', badge: { name: '換檔高手', desc: '知道爬坡用低速檔', icon: '檔' },
      check: s => s.slope === 'climb' && gearRatio(s.front, s.rear) <= T.bike.climbMaxRatio && s.pedalRevs >= T.bike.pedalRevs,
    },
    {
      id: 'sprint', name: '平路衝刺', badge: { name: '衝刺手', desc: '知道平路用高速檔', icon: '衝' },
      check: s => s.slope === 'flat' && s.front === Math.max(...T.bike.front) && s.rear === Math.min(...T.bike.rear) && s.pedalRevs >= T.bike.pedalRevs,
    },
  ],
  clock: [
    {
      id: 'clockmaker', name: '鐘錶匠', badge: { name: '鐘錶匠', desc: '會用兩級齒輪做出 12 倍減速', icon: '鐘' },
      check: s => !!s.pair1 && !!s.pair2 && Math.abs(s.total - T.clock.total) < 1e-9 && s.hourTurns >= T.clock.hourTurns,
    },
  ],
  driver: [
    {
      id: 'watch-driver', name: '看完鎖螺絲', badge: { name: '減速機', desc: '知道減速讓馬達變有力', icon: '起' },
      check: s => s.screwDone,
    },
  ],
};

/** 所有徽章(老師頁徽章牆用)。id = `${aid}:${mission}`。 */
export const BADGES = Object.entries(MISSIONS).flatMap(([aid, list]) =>
  list.map(m => ({ id: `${aid}:${m.id}`, aid, mission: m.name, bonus: !!m.bonus, optional: !!m.optional, ...m.badge })));

export function createMissionTracker({ onComplete } = {}) {
  const done = new Set(), mem = new Map();
  function feed(aid, snap, dt) {
    const list = MISSIONS[aid]; if (!list || !snap) return [];
    const now = [];
    for (const m of list) {
      const key = `${aid}:${m.id}`;
      if (done.has(key)) continue;
      if (!mem.has(key)) mem.set(key, {});
      let ok = false;
      try { ok = !!m.check(snap, mem.get(key), dt); } catch (e) { ok = false; }
      if (ok) { done.add(key); now.push(m); onComplete?.(aid, m, key); }
    }
    return now;
  }
  return {
    feed,
    isDone: key => done.has(key),
    list: () => [...done],
    restore: keys => keys?.forEach(k => done.add(k)),
    resetMemory: aid => { for (const k of [...mem.keys()]) if (k.startsWith(`${aid}:`)) mem.delete(k); },
  };
}
