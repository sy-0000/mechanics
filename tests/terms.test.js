// 學期與作品到期(規格 v3 第 8.6 節)。
import { describe, it, expect } from 'vitest';
import { termOf, termRange, effectiveExpiry, expiryState, DAY } from '../src/admin/terms.js';

const tw = (y, m, d, h = 12) => Date.UTC(y, m - 1, d, h) - 8 * 3600_000;   // 台灣時間

describe('學期', () => {
  it('上學期 8/1–1/31、下學期 2/1–7/31(民國學年)', () => {
    expect(termOf(tw(2025, 8, 1, 0)).id).toBe('114-1');
    expect(termOf(tw(2025, 12, 31)).id).toBe('114-1');
    expect(termOf(tw(2026, 1, 31, 23)).id).toBe('114-1');
    expect(termOf(tw(2026, 2, 1, 0)).id).toBe('114-2');
    expect(termOf(tw(2026, 7, 31, 23)).id).toBe('114-2');
    expect(termOf(tw(2026, 8, 1, 0))).toEqual({ id: '115-1', year: 115, half: 1, label: '115 學年度上學期' });
  });
  it('台灣時間的跨日:UTC 7/31 16:00 已經是台灣 8/1', () => {
    expect(termOf(Date.UTC(2026, 6, 31, 16, 30)).id).toBe('115-1');
  });
  it('學期範圍與 termOf 一致', () => {
    const [a, b] = termRange('114-2');
    expect(termOf(a).id).toBe('114-2'); expect(termOf(b - 1).id).toBe('114-2'); expect(termOf(b).id).toBe('115-1');
    expect(termRange('abc')).toBeNull();
  });
});

describe('作品到期', () => {
  const now = tw(2026, 11, 30);
  it('實際到期日 = max(上傳 + 365 天, 保留到期)', () => {
    expect(effectiveExpiry({ expires_at: 100, keep_until: null })).toBe(100);
    expect(effectiveExpiry({ expires_at: 100, keep_until: 300 })).toBe(300);
  });
  it('已到期 / 30 天內 / 正常', () => {
    expect(expiryState({ expires_at: now - 1 }, now)).toBe('expired');
    expect(expiryState({ expires_at: now + 29 * DAY }, now)).toBe('soon');
    expect(expiryState({ expires_at: now + 31 * DAY }, now)).toBe('ok');
    expect(expiryState({ expires_at: now - DAY, keep_until: now + 200 * DAY }, now)).toBe('ok');
  });
});
