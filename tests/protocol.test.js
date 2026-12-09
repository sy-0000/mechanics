import { describe, it, expect } from 'vitest';
import {
  encode, decode, sanitizeName, RateLimiter, byteLength,
  PROTOCOL_VERSION, MAX_MESSAGE_BYTES, student, teacher, defaultState, applyCmd, sanitizeSeat,
} from '../src/net/protocol.js';

describe('協定:編碼解碼', () => {
  it('round-trip', () => {
    const raw = encode('progress', { level: 'wiper', stage: 2, badges: ['a'] });
    const { ok, msg } = decode(raw);
    expect(ok).toBe(true);
    expect(msg.t).toBe('progress');
    expect(msg.v).toBe(PROTOCOL_VERSION);
    expect(msg.level).toBe('wiper');
    expect(msg.badges).toEqual(['a']);
  });

  it('拒絕壞 JSON、壞形狀、壞版本', () => {
    expect(decode('{oops').ok).toBe(false);
    expect(decode('"string"').ok).toBe(false);
    expect(decode('{"x":1}').ok).toBe(false);
    expect(decode(JSON.stringify({ t: 'ping', v: 99 })).ok).toBe(false);
    expect(decode(12345).ok).toBe(false);
  });

  it('超過 4KB 拒絕(解碼)與丟錯(編碼)', () => {
    const big = 'x'.repeat(MAX_MESSAGE_BYTES + 1);
    expect(decode(big).ok).toBe(false);
    expect(() => encode('cmd', { data: big })).toThrow();
  });
});

describe('協定:名字過濾', () => {
  it('去除 HTML、控制字元、裁 12 字', () => {
    expect(sanitizeName('<script>alert(1)</script>小明')).toBe('alert(1)小明');
    expect(sanitizeName('  小明\u0000\u001f  ')).toBe('小明');
    expect(sanitizeName('a<b>c</b>d&"\'`')).toBe('acd');
    expect(sanitizeName('一二三四五六七八九十一二三四')).toBe('一二三四五六七八九十一二');
    expect([...sanitizeName('一二三四五六七八九十一二三四')].length).toBe(12);
    expect(sanitizeName(null)).toBe('');
    expect(sanitizeName(123)).toBe('');
  });

  it('student.hello 內建過濾', () => {
    const { msg } = decode(student.hello('c1', 7, '<b>小華</b>'));
    expect(msg.name).toBe('小華');
    expect(msg.seat).toBe(7);
  });
});

describe('協定:限流(超量拒絕)', () => {
  it('每秒超過 10 則拒絕,補滿後恢復', () => {
    const rl = new RateLimiter(10);
    let t = 1000;
    let allowed = 0;
    for (let i = 0; i < 20; i++) {
      if (rl.allow(t)) allowed++;
    }
    expect(allowed).toBe(10);
    expect(rl.allow(t)).toBe(false);
    t += 1000; // 一秒後補滿
    allowed = 0;
    for (let i = 0; i < 20; i++) {
      if (rl.allow(t)) allowed++;
    }
    expect(allowed).toBe(10);
  });
});

describe('協定:上課狀態(規格 13.1)', () => {
  it('defaultState 形狀', () => {
    const s = defaultState();
    expect(s.mode).toBe('free');
    expect(s.viewpoint).toBe('seat');
    expect(s.table).toEqual({ kind: 'empty', aid: null, works: [], stage: 0 });
    expect(s.boardPage).toBeNull();
    expect(s.quiz).toEqual({ runId: null, questionId: null, open: false, reveal: false, index: 0, count: 0, question: null, correct: null });
    expect(s.configVersion).toBe(1);
    for (const k of ['advanced', 'level', 'view', 'scroll']) expect(s).not.toHaveProperty(k);
  });
  it('teacher.cmd 可編碼完整指令', () => {
    const { ok, msg } = decode(teacher.cmd({ mode: 'follow', viewpoint: 'board', table: { kind: 'aid', aid: 'clock', stage: 1 }, boardPage: 'p2', volume: 0.5, muted: false }));
    expect(ok).toBe(true);
    expect(byteLength(JSON.stringify(msg))).toBeLessThan(512);
  });
  it('座號:1–60', () => {
    expect(sanitizeSeat(1)).toBe(1); expect(sanitizeSeat(60)).toBe(60); expect(sanitizeSeat('12')).toBe(12);
    for (const v of [0, 61, 1.5, '1a', null, undefined, -3]) expect(sanitizeSeat(v)).toBeNull();
  });
});

describe('協定:applyCmd(伺服器端驗證)', () => {
  const s0 = defaultState();
  it('合法欄位套用、seq + 1;站位每次送都 viewSeq + 1', () => {
    const { state, changed } = applyCmd(s0, { mode: 'follow', viewpoint: 'board' });
    expect(changed).toBe(true);
    expect(state.mode).toBe('follow'); expect(state.viewpoint).toBe('board'); expect(state.viewSeq).toBe(1); expect(state.seq).toBe(1);
    const again = applyCmd(state, { viewpoint: 'board' }).state;
    expect(again.viewSeq).toBe(2);
    expect(applyCmd(s0, { view: 'bench' }).state.viewpoint).toBe('seat');   // 舊名
    expect(s0.seq).toBe(0);                                                 // 不改到原物件
  });
  it('不合法的值忽略', () => {
    const { state, changed } = applyCmd(s0, { mode: 'party', viewpoint: 'roof', volume: 3, muted: 'yes', boardPage: '<x>', quiz: { open: true } });
    expect(changed).toBe(false); expect(state).toEqual(s0);
  });
  it('中央桌:教具、作品(最多 4 件、去重、格式檢查)、空桌;測驗不能用 cmd 開', () => {
    expect(applyCmd(s0, { table: { kind: 'aid', aid: 'clock', stage: 2 } }).state.table).toEqual({ kind: 'aid', aid: 'clock', works: [], stage: 2 });
    expect(applyCmd(s0, { table: { kind: 'aid', aid: 'rocket' } }).changed).toBe(false);
    const w = applyCmd(s0, { table: { kind: 'works', works: ['wrk_1', 'wrk_1', 'bad', 'wrk_2', 'wrk_3', 'wrk_4', 'wrk_5'] } }).state.table;
    expect(w.works).toEqual(['wrk_1', 'wrk_2', 'wrk_3', 'wrk_4']);
    expect(applyCmd(s0, { table: { kind: 'quiz' } }).changed).toBe(false);
    expect(applyCmd({ ...s0, table: { kind: 'aid', aid: 'wiper', works: [], stage: 0 } }, { table: { kind: 'empty' } }).state.table.kind).toBe('empty');
  });
  it('黑板頁:id 或 null', () => {
    expect(applyCmd(s0, { boardPage: 'p2' }).state.boardPage).toBe('p2');
    expect(applyCmd({ ...s0, boardPage: 'p2' }, { boardPage: null }).state.boardPage).toBeNull();
  });
});

describe('站位', () => {
  it('normalizeView:舊名 bench → seat,不認得 → null', async () => {
    const { normalizeView, VIEWPOINTS } = await import('../src/net/protocol.js');
    expect(VIEWPOINTS).toEqual(['seat', 'board', 'gallery']);
    expect(normalizeView('bench')).toBe('seat');
    expect(normalizeView('gallery')).toBe('gallery');
    expect(normalizeView('roof')).toBeNull();
    expect(normalizeView(undefined)).toBeNull();
  });
  it('與工作坊 manifest 的站位一致', async () => {
    const { VIEWPOINTS } = await import('../src/net/protocol.js');
    const { manifest } = await import('../src/scenes/workshop/manifest.js');
    expect(manifest.viewpoints).toEqual(VIEWPOINTS);
  });
});

describe('伺服器訊息上限', () => {
  it('60 人名冊(每人 12 個徽章)可以編碼並被用戶端解碼;用戶端訊息仍限 4 KB', async () => {
    const { server: S, decode: D, MAX_SERVER_MESSAGE_BYTES: M, MAX_MESSAGE_BYTES: C } = await import('../src/net/protocol.js');
    const roster = Array.from({ length: 60 }, (_, i) => ({ seat: i + 1, name: '一二三四五六七八九十一二', aid: 'wiper', stage: 2, badges: Array.from({ length: 12 }, (_, k) => `gears:badge-${k}`), online: true }));
    const raw = S.roster(roster);
    expect(raw.length).toBeGreaterThan(C);
    expect(D(raw).ok).toBe(false);                 // 用預設(用戶端送來的上限)會拒絕
    expect(D(raw, M).ok).toBe(true);               // 用戶端解伺服器訊息用 64 KB 上限
  });
});
