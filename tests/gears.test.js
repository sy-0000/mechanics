import { describe, it, expect } from 'vitest';
import {
  pitchDiameter, centerDistance, speedRatio, torqueRatio,
  gearProfile, meshAngle, transformPolygon, overlapAreaEstimate,
  toothArea, trainSpeedRatio, backlashAngle, pitchRadius,
} from '../src/kinematics/gears.js';
import { CLOCK_TEETH, CLOCK_DIRS, CLOCK_M, clockSpeeds, clockDistances } from '../src/kinematics/clock.js';

describe('齒輪基本公式', () => {
  it('d = m z;a = m(zA+zB)/2', () => {
    expect(pitchDiameter(2, 30)).toBe(60);
    expect(centerDistance(2, 10, 30)).toBe(40);
  });
  it('轉速比與力矩比互為倒數(τω 相等)', () => {
    expect(speedRatio(10, 30)).toBeCloseTo(1 / 3, 12);
    expect(torqueRatio(10, 30)).toBeCloseTo(3, 12);
    expect(speedRatio(10, 30) * torqueRatio(10, 30)).toBeCloseTo(1, 12);
  });
});

describe('齒形不相交(隨機角度)', () => {
  const m = 2.2;
  const pairs = [
    [10, 40], [15, 30], [20, 30], [10, 30], [15, 45], [12, 48],
  ];
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;

  it('相交面積 < 齒面積的 0.1%', () => {
    for (const [zA, zB] of pairs) {
      const a = centerDistance(m, zA, zB);
      const profA = gearProfile(m, zA);
      const profB = gearProfile(m, zB);
      const tArea = Math.min(toothArea(m, zA), toothArea(m, zB));
      for (let i = 0; i < 25; i++) {
        const thetaA = rand() * 2 * Math.PI;
        const thetaB = meshAngle(zA, zB, thetaA);
        const A = transformPolygon(profA, thetaA, 0, 0);
        const B = transformPolygon(profB, thetaB, a, 0);
        const overlap = overlapAreaEstimate(A, B) + overlapAreaEstimate(B, A);
        expect(overlap).toBeLessThan(0.001 * tArea);
      }
    }
  });
});

describe('時鐘(中央驅動 + 三個 120° 從動輪)', () => {
  it('從動輪轉速 = −中央 × z中 / z從(小齒輪快、大齒輪慢)', () => {
    const v = clockSpeeds(12);
    expect(v.second).toBeCloseTo(-36, 12);
    expect(v.minute).toBeCloseTo(-12, 12);
    expect(v.hour).toBeCloseTo(-6, 12);
    expect(Math.abs(v.second)).toBeGreaterThan(Math.abs(v.minute));
    expect(Math.abs(v.minute)).toBeGreaterThan(Math.abs(v.hour));
  });
  it('三個從動輪間隔 120°', () => {
    const a = Object.values(CLOCK_DIRS).sort((x, y) => x - y);
    expect(a[1] - a[0]).toBe(120); expect(a[2] - a[1]).toBe(120);
  });
  it('三個從動輪彼此不相碰(齒頂圓不重疊)', () => {
    const d = clockDistances(), ra = k => (CLOCK_M * CLOCK_TEETH[k]) / 2 + CLOCK_M;
    const pos = k => [d[k] * Math.cos(CLOCK_DIRS[k] * Math.PI / 180), d[k] * Math.sin(CLOCK_DIRS[k] * Math.PI / 180)];
    const ks = ['second', 'minute', 'hour'];
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const [p, q] = [pos(ks[i]), pos(ks[j])];
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(ra(ks[i]) + ra(ks[j]) + 2);
    }
  });
});

describe('輪系與背隙', () => {
  it('兩級減速總比 = 各級相乘', () => {
    expect(trainSpeedRatio([
      { driver: 10, driven: 40 },
      { driver: 12, driven: 36 },
    ])).toBeCloseTo((10 / 40) * (12 / 36), 12);
  });

  it('背隙角 = 圓周背隙 ÷ 節圓半徑', () => {
    expect(backlashAngle(2, 30, 0.3)).toBeCloseTo(0.3 / pitchRadius(2, 30), 12);
  });
});
