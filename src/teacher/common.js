// 老師頁與管理頁共用:API 呼叫、HTML 跳脫、下載 JSON、樣式。
export async function api(method, path, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  try {
    const res = await fetch(path, opts);
    let data = null; try { data = await res.json(); } catch { /* 非 JSON */ }
    return { ok: res.ok, status: res.status, data: data ?? {} };
  } catch {
    return { ok: false, status: 0, data: { message: '連不上伺服器' } };
  }
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 放進 innerHTML 的文字一律先跳脫(名冊名字、教室標題都是使用者輸入)。 */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

export function downloadJson(obj, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const STYLE = `
  @font-face { font-family: "WorkshopTC"; src: url("${import.meta.env.BASE_URL}fonts/noto-tc-subset.woff2") format("woff2"); }
  * { margin: 0; box-sizing: border-box; font-family: "WorkshopTC", "Noto Sans TC", system-ui, sans-serif; }
  body { background: #FEFDF5; color: #4A3324; padding: 16px; font-size: 17px; }
  main { max-width: 1100px; margin: 0 auto; }
  h1 { font-size: 1.5rem; } h2 { font-size: 1.2rem; margin-bottom: 6px; } h3 { font-size: 1.05rem; margin-bottom: 8px; }
  header { margin-bottom: 14px; }
  .card { background: #FFFDF2; border: 2px solid #E3D5B8; border-radius: 14px; padding: 14px 16px; margin-bottom: 12px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-top: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .col { display: flex; flex-direction: column; gap: 12px; max-width: 420px; }
  .grow { flex: 1; }
  label { display: flex; flex-direction: column; gap: 4px; font-size: 0.95rem; }
  label.inline { flex-direction: row; align-items: center; gap: 8px; }
  button, .button { font-size: 1.05rem; padding: 9px 16px; border-radius: 10px; border: 2px solid #C8B795;
           background: #FFF8EC; color: #4A3324; cursor: pointer; display: inline-block; }
  button:disabled { opacity: 0.5; cursor: default; }
  button.small { font-size: 0.9rem; padding: 4px 10px; }
  button.primary { background: #8B5E3C; border-color: #8B5E3C; color: #FFF8EC; }
  button.active { background: #4E7A5A; border-color: #4E7A5A; color: #FFF8EC; }
  button.danger { background: #FFF1EE; border-color: #C9705F; color: #9A3B2C; }
  input { font-size: 1.05rem; padding: 9px 12px; border: 2px solid #C8B795; border-radius: 10px; background: #FFFDF2; color: #4A3324; }
  .code { font: 700 2rem/1.2 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing: 0.15em; margin: 6px 0; color: #6B4A2E; }
  .code.small { font-size: 1.2rem; padding: 2px 10px; border: 2px dashed #C8B795; border-radius: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 1rem; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid #E3D5B8; }
  .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
  .on { background: #4E7A5A; } .off { background: #C8B795; }
  .coin { display: inline-block; background: #B8923E; color: #3B2A10; border-radius: 50%; width: 30px; height: 30px; line-height: 30px; text-align: center; margin: 1px; font-size: 0.9rem; }
  .hint { color: #7A5E46; font-size: 0.92rem; }
  .err { color: #9A3B2C; min-height: 1.2em; }
  a { color: #8B5E3C; }
`;
