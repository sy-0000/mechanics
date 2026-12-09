// 任務定義與偵測。條件只用各教具 snapshot() 的運動學數值判斷,不靠動畫;門檻都在 thresholds.js。
import { THRESHOLDS as T } from './thresholds.js';
import { gearRatio } from '../kinematics/bicycle.js';


/**
 * MISSIONS[aidId] = [{ id, name, badge, bonus?, optional?, check(s, mem, dt) }]
 * 徽章(badge)名稱寫「學會了什麼」。
 */
export const MISSIONS = {
  wiper: [
    {
      id: 'clean-glass', name: '整面玻璃擦乾淨', badge: { name: '雨刷達人', desc: '會移動雨刷,把整面玻璃擦乾淨', icon: '刷' },
      check: s => s.clean >= T.wiper.clean,
    },
  ],
  crusher: [
    {
      id: 'crush-12', name: '30 秒壓扁 12 個', badge: { name: '壓罐高手', desc: '知道連桿越直力越大,30 秒壓扁 12 個', icon: '壓' },
      check: s => s.best >= T.crusher.gameGoal,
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
