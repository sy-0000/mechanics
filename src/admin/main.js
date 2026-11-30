// 管理頁(規格 v3 第 2、12 節)。P5:登入、產生邀請碼、老師清單(停用 / 恢復)。學期審查與用量統計在 P10。
import { api, esc, STYLE } from '../teacher/common.js';

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
const app = document.createElement('main'); document.body.appendChild(app);
const fmt = t => (t ? new Date(t).toLocaleString('zh-TW') : '—');

start();
async function start() { (await api('GET', '/api/admin/invites')).ok ? home() : loginView(); }

function loginView(msg = '') {
  app.innerHTML = `<h1>管理員登入</h1>
    <form class="card col" id="f"><label>管理員密碼<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="primary">登入</button><p class="err">${esc(msg)}</p></form>`;
  app.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const r = await api('POST', '/api/admin/login', Object.fromEntries(new FormData(e.target)));
    r.ok ? home() : loginView(r.data.message ?? '登入失敗');
  };
}

async function home(fresh = []) {
  const [inv, tch] = await Promise.all([api('GET', '/api/admin/invites'), api('GET', '/api/admin/teachers')]);
  if (inv.status === 401) return loginView();
  const now = Date.now();
  const status = i => (i.usedBy ? `已使用(${esc(i.usedBy)})` : i.expiresAt && i.expiresAt < now ? '已過期' : '可使用');
  app.innerHTML = `
    <header class="row"><h1>管理頁</h1><span class="grow"></span><button id="logout">登出</button></header>
    <section class="card"><h3>產生邀請碼</h3>
      <form class="row" id="gen"><label class="inline">數量 <input name="count" type="number" min="1" max="20" value="1" style="width:80px"></label>
        <label class="inline">有效天數 <input name="days" type="number" min="1" max="90" value="14" style="width:80px"></label>
        <button class="primary">產生</button></form>
      ${fresh.length ? `<p class="hint">新的邀請碼(一次性,交給老師在 /teacher 註冊):</p><div class="row">${fresh.map(i => `<span class="code small">${esc(i.code)}</span>`).join('')}</div>` : ''}
    </section>
    <section class="card"><h3>邀請碼</h3><table><thead><tr><th>代碼</th><th>建立</th><th>到期</th><th>狀態</th></tr></thead><tbody>
      ${inv.data.invites.map(i => `<tr><td><code>${esc(i.code)}</code></td><td>${fmt(i.createdAt)}</td><td>${fmt(i.expiresAt)}</td><td>${status(i)}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">還沒有邀請碼</td></tr>'}
    </tbody></table></section>
    <section class="card"><h3>老師</h3><table><thead><tr><th>帳號</th><th>顯示名稱</th><th>教室</th><th>註冊</th><th>狀態</th><th></th></tr></thead><tbody>
      ${tch.data.teachers.map(t => `<tr><td>${esc(t.username)}</td><td>${esc(t.displayName)}</td><td>${t.classrooms}</td><td>${fmt(t.createdAt)}</td>
        <td>${t.disabled ? '已停用' : '使用中'}</td><td><button class="small ${t.disabled ? '' : 'danger'}" data-id="${esc(t.id)}" data-dis="${t.disabled ? 0 : 1}">${t.disabled ? '恢復' : '停用'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="hint">還沒有老師</td></tr>'}
    </tbody></table></section>`;
  app.querySelector('#logout').onclick = async () => { await api('POST', '/api/admin/logout'); loginView(); };
  app.querySelector('#gen').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const r = await api('POST', '/api/admin/invites', { count: Number(f.get('count')), days: Number(f.get('days')) });
    home(r.ok ? r.data.invites : []);
  };
  app.querySelectorAll('[data-dis]').forEach(b => (b.onclick = async () => {
    const dis = b.dataset.dis === '1';
    if (dis && !confirm('停用這位老師?他的所有裝置會被登出,不能再登入。')) return;
    await api('POST', `/api/admin/teachers/${b.dataset.id}/disabled`, { disabled: dis });
    home();
  }));
}
