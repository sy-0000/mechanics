// 密碼雜湊(PBKDF2-SHA256,100k 次,每人 16 bytes salt)、session token、各種代碼。只用 WebCrypto。
export const PBKDF2_ITERATIONS = 100000;   // Workers 的 PBKDF2 上限也是 100k
const enc = new TextEncoder();

export const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export function randomBytes(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; }

export async function hashPassword(password, saltB64 = b64(randomBytes(16))) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: PBKDF2_ITERATIONS }, key, 256);
  return { hash: b64(bits), salt: saltB64 };
}

/** 固定時間比較(長度不同也跑完)。 */
export function safeEqual(a, b) {
  const x = enc.encode(String(a)), y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function verifyPassword(password, hash, salt) {
  const h = await hashPassword(password, salt);
  return safeEqual(h.hash, hash);
}

export async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }

/** session token(32 bytes,base64url)。資料庫只存 sha256。 */
export function newToken() { return b64(randomBytes(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

/** 不易混淆的字元:不含 0 O 1 I L(規格 11 教室代碼)。 */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomCode(len, alphabet = CODE_ALPHABET) {
  // 拒絕取樣,避免取模偏差
  const out = []; const max = 256 - (256 % alphabet.length);
  while (out.length < len) for (const b of randomBytes(len * 2)) { if (b < max && out.length < len) out.push(alphabet[b % alphabet.length]); }
  return out.join('');
}
/** 內部 id:前綴 + 10 個小寫英數。 */
export function newId(prefix) { return `${prefix}_${randomCode(10, 'abcdefghijkmnpqrstuvwxyz23456789')}`; }
