import { describe, it, expect } from 'vitest';
import { parseCookies, json } from '../worker/lib/http.js';

describe('worker/lib/http', () => {
  it('格式壞掉的 cookie 不會丟錯,其他 cookie 照常讀取', () => {
    const req = new Request('https://x/', { headers: { Cookie: 'bad=%E0%A4%A; sid=abc%20d' } });
    expect(parseCookies(req)).toEqual({ sid: 'abc d' });
  });
  it('JSON 回應帶防嵌入標頭', () => {
    const r = json({ ok: true });
    expect(r.headers.get('X-Frame-Options')).toBe('DENY');
    expect(r.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  });
});
