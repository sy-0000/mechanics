// 示範一 雨刷:軸心可移動範圍要能刷到整面玻璃(否則「整面玻璃擦乾淨」拿不到)。
import { describe, it, expect } from 'vitest';
import { GLASS, PIVOT_RANGE, SWEEP, BLADE, makeDrops } from '../src/aids/wiper.js';

describe('雨刷:整面玻璃都刷得到', () => {
  it('每一顆水滴都有某個軸心位置能掃到', () => {
    const drops = makeDrops();
    expect(drops.length).toBeGreaterThan(100);
    const miss = drops.filter(p => {
      const x = GLASS.x0 + p.u * (GLASS.x1 - GLASS.x0), y = GLASS.y0 + p.v * (GLASS.y1 - GLASS.y0);
      for (let px = PIVOT_RANGE.x[0]; px <= PIVOT_RANGE.x[1] + 1e-9; px += 0.005)
        for (let py = PIVOT_RANGE.y[0]; py <= PIVOT_RANGE.y[1] + 1e-9; py += 0.005) {
          const r = Math.hypot(x - px, y - py), a = Math.atan2(y - py, x - px);
          if (r >= BLADE[0] && r <= BLADE[1] && a >= SWEEP[0] && a <= SWEEP[1]) return false;
        }
      return true;
    });
    expect(miss).toEqual([]);
  });
});
