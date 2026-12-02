// 管理頁(規格 v3 第 2、8.6、12 節)。分頁:作品審查(學期審查、預設作品)、用量統計、邀請碼與老師。
import { api, esc, STYLE } from '../teacher/common.js';
import { preview } from '../teacher/worksUi.js';
import { termOf, DAY } from './terms.js';

const EXTRA = `
  main { max-width: 1200px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; }
  .tabs button { border-radius: 10px 10px 0 0; }
  .tabs button.active { background: #4A3324; border-color: #4A3324; color: #FFF8EC; }
  .badge[hidden] { display: none; }
  .badge { display: inline-block; min-width: 1.4em; padding: 0 6px; margin-left: 6px; border-radius: 999px; background: #C9705F; color: #fff; font-size: 0.8rem; text-align: center; }
  select { font-size: 1rem; padding: 7px 10px; border: 2px solid #C8B795; border-radius: 10px; background: #FFFDF2; color: #4A3324; }
  .filters label { font-size: 0.85rem; }
  .banner { background: #FFF1E0; border: 2px solid #E0A96D; border-radius: 12px; padding: 10px 14px; margin-bottom: 12px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .bulk { position: sticky; top: 0; z-index: 5; background: #FEFDF5; padding: 8px 0; border-bottom: 2px solid #E3D5B8; }
  .wtable td { vertical-align: middle; }
  .wtable th { white-space: nowrap; }
  .wtable img { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; background: #EDE7DA; cursor: zoom-in; display: block; }
  .wtable tr.sel { background: #F6EEDC; }
  .chip { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 0.8rem; border: 1px solid #C8B795; white-space: nowrap; }
  .chip.pending { background: #FFF6D8; } .chip.approved { background: #E6F1E3; border-color: #9DBF98; }
  .chip.rejected, .chip.hidden { background: #F1ECE4; color: #7A5E46; }
  .chip.default { background: #E4ECF6; border-color: #8FA8C8; }
  .chip.soon { background: #FFE6C7; border-color: #E0A96D; color: #8A4B10; }
  .chip.expired { background: #F8D9D2; border-color: #C9705F; color: #9A3B2C; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
  .tile { background: #FFFDF2; border: 2px solid #E3D5B8; border-radius: 12px; padding: 10px 14px; }
  .tile b { display: block; font-size: 1.7rem; font-variant-numeric: tabular-nums; }
  .tile span { color: #7A5E46; font-size: 0.9rem; }
  .meter { height: 14px; border-radius: 7px; background: #EDE7DA; overflow: hidden; margin: 6px 0; }
  .meter i { display: block; height: 100%; background: #4E7A5A; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .modal { position: fixed; inset: 0; background: rgba(40,30,20,.55); display: flex; align-items: center; justify-content: center; z-index: 20; }
  .modal .card { width: min(560px, 94vw); }
  .modal canvas { width: 100%; aspect-ratio: 1; border-radius: 10px; touch-action: none; display: block; }
  @media (max-width: 700px) { .wtable .opt { display: none; } .wtable td, .wtable th { padding: 6px 4px; } .wtable img { width: 44px; height: 44px; } }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE + EXTRA }));
const app = document.createElement('main'); document.body.appendChild(app);
const fmt = t => (t ? new Date(t).toLocaleString('zh-TW') : '—');
const day = t => (t ? new Date(t).toLocaleDateString('zh-TW') : '—');
const mb = b => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2)} GB` : `${(b / 1048576).toFixed(1)} MB`);
const STATUS = { pending: '等待核准', approved: '已核准', rejected: '已退回', hidden: '已下架' };
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 無痕模式 */ } } };

let tab = store.get('admin.tab') ?? 'works';
const filters = { term: '', teacher: '', classroom: '', status: '', expiry: '', kind: '', q: '' };
const selected = new Set();
let body;

start();
async function start() { (await api('GET', '/api/admin/invites')).ok ? shell() : loginView(); }

function loginView(msg = '') {
  app.innerHTML = `<h1>管理員登入</h1>
    <form class="card col" id="f"><label>管理員密碼<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="primary">登入</button><p class="err">${esc(msg)}</p></form>`;
  app.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const r = await api('POST', '/api/admin/login', Object.fromEntries(new FormData(e.target)));
    r.ok ? shell() : loginView(r.data.message ?? '登入失敗');
  };
}

function shell() {
  app.innerHTML = `<header class="row"><h1>管理頁</h1><span class="grow"></span><button id="logout">登出</button></header>
    <nav class="tabs">
      <button data-tab="works">作品審查<span class="badge" id="remind" hidden></span></button>
      <button data-tab="usage">用量統計</button>
      <button data-tab="people">邀請碼與老師</button>
    </nav><div id="body"></div>`;
  body = app.querySelector('#body');
  app.querySelector('#logout').onclick = async () => { await api('POST', '/api/admin/logout'); loginView(); };
  app.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => go(b.dataset.tab)));
  go(tab);
}
function go(t) {
  tab = t; store.set('admin.tab', t);
  app.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  ({ works: worksTab, usage: usageTab, people: peopleTab })[t]();
}
const guard = r => { if (r.status === 401) { loginView('登入已過期,請重新登入'); return false; } return true; };

// ---------------------------------------------------------------- 作品審查
async function worksTab(msg = '') {
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
  const r = await api('GET', `/api/admin/works${qs ? '?' + qs : ''}`);
  if (!guard(r)) return;
  const { works, reminder, filters: opt, truncated } = r.data;
  const ids = new Set(works.map(w => w.id));
  for (const id of [...selected]) if (!ids.has(id)) selected.delete(id);
  const badge = app.querySelector('#remind');
  badge.hidden = !(reminder.soon + reminder.expired); badge.textContent = reminder.soon + reminder.expired;

  const sel = (name, label, options) => `<label>${label}<select name="${name}">${options.map(([v, t]) => `<option value="${esc(v)}" ${filters[name] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const rooms = opt.classrooms.filter(c => !filters.teacher || c.teacherId === filters.teacher);
  const tName = Object.fromEntries(opt.teachers.map(t => [t.id, t.displayName]));
  const expiryChip = w => w.expiry === 'expired' ? '<span class="chip expired">已到期</span>' : w.expiry === 'soon' ? `<span class="chip soon">${Math.max(1, Math.ceil((w.effectiveExpiry - Date.now()) / DAY))} 天後到期</span>` : '';
  body.innerHTML = `
    ${reminder.soon + reminder.expired ? `<div class="banner">⏰ <span><b>${reminder.soon}</b> 件作品 30 天內到期,<b>${reminder.expired}</b> 件已到期(到期不會自動刪除,請勾選「保留一年」或「刪除」)</span>
      <span class="grow"></span><button class="small" data-quick="soon">只看快到期</button><button class="small" data-quick="expired">只看已到期</button></div>` : ''}
    <section class="card">
      <form class="row filters" id="flt">
        ${sel('term', '學期(上傳時間)', [['', '全部學期'], ...opt.terms.map(t => [t.id, t.label])])}
        ${sel('teacher', '老師', [['', '全部老師'], ...opt.teachers.map(t => [t.id, `${t.displayName}(${t.username})`])])}
        ${sel('classroom', '教室', [['', '全部教室'], ...rooms.map(c => [c.id, `${c.title}${filters.teacher ? '' : `・${tName[c.teacherId] ?? ''}`}`])])}
        ${sel('status', '狀態', [['', '全部狀態'], ...Object.entries(STATUS)])}
        ${sel('expiry', '到期', [['', '不限'], ['soon', '30 天內到期'], ['expired', '已到期']])}
        ${sel('kind', '類型', [['', '全部'], ['class', '學生作品'], ['default', '預設作品']])}
        <label>搜尋<input name="q" value="${esc(filters.q)}" placeholder="作品或作者" style="width:140px"></label>
        <button class="small" type="button" id="reset">清除篩選</button>
      </form>
    </section>
    <div class="row bulk">
      <label class="inline"><input type="checkbox" id="all" ${works.length && works.every(w => selected.has(w.id)) ? 'checked' : ''}> 全選</label>
      <span id="count">已選 ${selected.size} 件</span><span class="grow"></span>
      <button data-bulk="keep">保留一年</button><button data-bulk="default">設為預設</button><button data-bulk="undefault">取消預設</button><button class="danger" data-bulk="delete">刪除</button>
    </div>
    <p class="hint" id="msg" style="margin:8px 0">${esc(msg) || `共 ${works.length} 件${truncated ? '(只顯示前 500 件,請縮小篩選)' : ''}`}</p>
    <section class="card" style="padding:4px 8px"><table class="wtable"><thead><tr><th></th><th></th><th>作品</th><th>作者 / 教室</th><th class="opt">老師</th><th class="opt">上傳</th><th>到期</th><th class="opt num">大小</th></tr></thead><tbody>
      ${works.map(w => `<tr data-id="${w.id}" class="${selected.has(w.id) ? 'sel' : ''}">
        <td><input type="checkbox" data-pick="${w.id}" ${selected.has(w.id) ? 'checked' : ''} aria-label="選取 ${esc(w.title)}"></td>
        <td><img loading="lazy" src="/files/works/${w.id}/thumb.webp" alt="" data-preview="${w.id}"></td>
        <td><b>${esc(w.title)}</b><br><span class="chip ${w.status}">${STATUS[w.status]}</span>${w.isDefault ? ' <span class="chip default">預設</span>' : ''}</td>
        <td>${w.isDefault && !w.classroomId ? '<span class="hint">管理員上傳</span>' : `${w.seat ? `${w.seat} 號 ${esc(w.authorName ?? '')}` : ''}<br><span class="hint">${esc(w.classroomTitle ?? '(教室已刪除)')}</span>`}</td>
        <td class="opt">${esc(w.teacherName ?? '—')}</td>
        <td class="opt">${day(w.createdAt)}<br><span class="hint">${termOf(w.createdAt).label}</span></td>
        <td>${day(w.effectiveExpiry)}${w.keepUntil ? ' <span class="hint">(已保留)</span>' : ''}<br>${expiryChip(w)}</td>
        <td class="opt num">${mb(w.bytes)}</td></tr>`).join('') || '<tr><td colspan="8" class="hint">沒有符合條件的作品</td></tr>'}
    </tbody></table></section>
    <section class="card"><h3>上傳預設作品</h3>
      <p class="hint">預設作品所有教室都能放進作品櫃,不顯示作者。格式和學生上傳相同(GLB / STL / OBJ,5 MB、50,000 面以內)。也可以在上面勾選已核准的學生作品「設為預設」。</p>
      <form class="row" id="up"><input name="title" placeholder="作品名稱" maxlength="16" required style="width:180px"><input name="file" type="file" accept=".glb,.stl,.obj" required>
        <button class="primary">上傳</button><span class="hint" id="upst"></span></form>
      <canvas id="snap" width="512" height="512" style="position:absolute;left:-9999px;width:256px;height:256px"></canvas>
    </section>`;

  const flt = body.querySelector('#flt');
  flt.onchange = e => { const f = new FormData(flt); for (const k of Object.keys(filters)) filters[k] = String(f.get(k) ?? ''); if (e.target.name === 'teacher') filters.classroom = ''; worksTab(); };
  flt.onsubmit = e => { e.preventDefault(); flt.onchange({ target: {} }); };
  body.querySelector('#reset').onclick = () => { for (const k of Object.keys(filters)) filters[k] = ''; worksTab(); };
  body.querySelectorAll('[data-quick]').forEach(b => (b.onclick = () => { filters.expiry = b.dataset.quick; worksTab(); }));
  const count = () => { body.querySelector('#count').textContent = `已選 ${selected.size} 件`; };
  body.querySelectorAll('[data-pick]').forEach(c => (c.onchange = () => { c.checked ? selected.add(c.dataset.pick) : selected.delete(c.dataset.pick); c.closest('tr').classList.toggle('sel', c.checked); count(); }));
  body.querySelector('#all').onchange = e => { body.querySelectorAll('[data-pick]').forEach(c => { c.checked = e.target.checked; c.onchange(); }); };
  body.querySelectorAll('[data-preview]').forEach(img => (img.onclick = () => preview(works.find(w => w.id === img.dataset.preview))));
  body.querySelectorAll('[data-bulk]').forEach(b => (b.onclick = () => bulk(b.dataset.bulk, works)));
  body.querySelector('#up').onsubmit = uploadDefault;
}

async function bulk(action, works) {
  const pick = works.filter(w => selected.has(w.id));
  if (!pick.length) return note('請先勾選作品');
  if (action === 'keep') {
    const r = await api('POST', '/api/admin/works/review', { keep: pick.map(w => w.id) });
    if (!guard(r)) return;
    selected.clear();
    return worksTab(r.ok ? `已保留 ${r.data.kept} 件,到期日延到 ${day(r.data.keepUntil)}` : r.data.message);
  }
  if (action === 'delete') {
    const used = pick.filter(w => w.isDefault).length;
    if (!confirm(`刪除 ${pick.length} 件作品?\n\n檔案會刪除,並從${used ? '所有' : '老師的'}教室的作品櫃與展示組拿掉。${used ? `\n其中 ${used} 件是預設作品,會從所有教室移除。` : ''}\n這個動作無法復原。`)) return;
    const r = await api('POST', '/api/admin/works/review', { delete: pick.map(w => w.id) });
    if (!guard(r)) return;
    selected.clear();
    return worksTab(r.ok ? `已刪除 ${r.data.deleted} 件,更新了 ${r.data.configsUpdated} 間教室的設定` : r.data.message);
  }
  const on = action === 'default';
  const todo = pick.filter(w => w.isDefault !== on);
  let ok = 0, cfg = 0; const errs = [];
  for (const w of todo) {
    const r = await api('POST', `/api/admin/works/${w.id}/default`, { isDefault: on });
    if (!guard(r)) return;
    if (r.ok) { ok++; cfg += r.data.configsUpdated; } else errs.push(`${w.title}:${r.data.message}`);
  }
  selected.clear();
  worksTab([`${on ? '設為預設' : '取消預設'} ${ok} 件${cfg ? `,從 ${cfg} 間教室拿掉` : ''}`, ...errs].join(';'));
}
function note(t) { const m = body.querySelector('#msg'); if (m) m.textContent = t; }

async function uploadDefault(e) {
  e.preventDefault();
  const f = new FormData(e.target), st = body.querySelector('#upst'), btn = e.target.querySelector('button');
  const title = String(f.get('title') ?? '').trim(), file = f.get('file');
  if (!title || !file?.size) return (st.textContent = '請填名稱並選檔案');
  btn.disabled = true;
  let viewer;
  try {
    const [{ processWork }, { createViewer }] = await Promise.all([import('../works/process.js'), import('../works/viewer.js')]);   // 只有上傳時才載入 three.js
    viewer = createViewer(body.querySelector('#snap'));
    const res = await processWork(file, { viewer, onStep: t => (st.textContent = t) });
    st.textContent = '上傳中…';
    const fd = new FormData();
    fd.set('title', title); fd.set('bbox', JSON.stringify(res.bbox));
    fd.set('full', res.full, 'full.glb'); fd.set('lod', res.lod, 'lod.glb'); fd.set('thumb', res.thumb, 'thumb.webp');
    const r = await fetch('/api/admin/works', { method: 'POST', body: fd, credentials: 'same-origin' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.message ?? '上傳失敗');
    worksTab(`已上傳預設作品「${data.work.title}」(${data.work.tris.toLocaleString()} 面)`);
  } catch (err) {
    st.textContent = err.message ?? String(err); btn.disabled = false;
  } finally { viewer?.dispose(); }
}

// ---------------------------------------------------------------- 用量統計
async function usageTab(msg = '') {
  const r = await api('GET', '/api/admin/usage');
  if (!guard(r)) return;
  const u = r.data, pct = Math.min(100, u.r2.ratio * 100);
  body.innerHTML = `
    <div class="tiles">
      <div class="tile"><span>老師</span><b>${u.teachers.active}</b><span>使用中(共 ${u.teachers.total} 位)</span></div>
      <div class="tile"><span>教室</span><b>${u.classrooms}</b><span>近 30 天有修改 ${u.last30Days.activeClassrooms} 間</span></div>
      <div class="tile"><span>作品</span><b>${u.works.total}</b><span>已核准 ${u.works.approved}・待核准 ${u.works.pending}</span></div>
      <div class="tile"><span>預設作品</span><b>${u.works.defaults}</b><span>退回 ${u.works.rejected}・下架 ${u.works.hidden}</span></div>
      <div class="tile"><span>近 30 天上傳</span><b>${u.last30Days.uploads}</b><span>件作品</span></div>
      <div class="tile"><span>測驗</span><b>${u.quiz.runs}</b><span>場・${u.quiz.answers.toLocaleString()} 筆作答(近 30 天 ${u.last30Days.quizRuns} 場)</span></div>
    </div>
    <section class="card" style="margin-top:12px"><h3>檔案儲存(R2)</h3>
      <div class="row"><b>${mb(u.r2.total)}</b><span class="hint">/ 免費額度 ${mb(u.r2.freeBytes)}(${pct.toFixed(1)}%)</span></div>
      <div class="meter" role="meter" aria-valuenow="${pct.toFixed(1)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(pct, 0.5)}%;${pct > 80 ? 'background:#C9705F' : ''}"></i></div>
      <p class="hint">作品 ${mb(u.r2.works)}・黑板圖片 ${mb(u.r2.boards)}・共 ${u.r2.objects} 個檔案。下載流量不收費。</p>
      <p class="hint">上傳上限 ${mb(u.storage.limit)}:目前估計 ${mb(u.storage.used)}${u.storage.used >= u.storage.limit ? '<b style="color:#C9705F">,已滿,老師與學生暫時不能上傳</b>' : ''}。到上限後拒絕新上傳,其他功能照常。</p>
    </section>
    <section class="card"><h3>沒用到的檔案</h3>
      <p>黑板圖片沒有用在任何黑板頁:<b>${u.unused.boardAssets}</b> 張(${mb(u.unused.boardAssetBytes)})・沒有資料的殘留檔案:<b>${u.unused.orphanObjects}</b> 個(${mb(u.unused.orphanBytes)})</p>
      <p class="hint">上傳不到一天的圖片不算(老師可能還沒按儲存)。</p>
      <div class="row" style="margin-top:8px"><button id="clean" ${u.unused.boardAssets + u.unused.orphanObjects ? '' : 'disabled'}>清理</button><span class="hint" id="msg">${esc(msg)}</span></div>
    </section>
    <section class="card"><h3>各老師用量</h3><table><thead><tr><th>老師</th><th class="num">教室</th><th class="num">作品</th><th class="num">檔案</th><th class="num">測驗場次</th></tr></thead><tbody>
      ${u.perTeacher.map(t => `<tr><td>${esc(t.displayName)} <span class="hint">${esc(t.username)}${t.disabled ? '・已停用' : ''}</span></td><td class="num">${t.classrooms}</td><td class="num">${t.works}</td><td class="num">${mb(t.bytes)}</td><td class="num">${t.quizRuns}</td></tr>`).join('') || '<tr><td colspan="5" class="hint">還沒有老師</td></tr>'}
    </tbody></table><p class="hint" style="margin-top:6px">統計時間 ${fmt(u.now)}</p></section>`;
  body.querySelector('#clean').onclick = async () => {
    if (!confirm('刪除沒用到的黑板圖片與殘留檔案?無法復原。')) return;
    const c = await api('POST', '/api/admin/cleanup');
    if (!guard(c)) return;
    usageTab(c.ok ? `已刪除 ${c.data.boardAssets} 張圖片、${c.data.orphanObjects} 個殘留檔案,釋出 ${mb(c.data.bytes)}` : c.data.message);
  };
}

// ---------------------------------------------------------------- 邀請碼與老師
async function peopleTab(fresh = []) {
  const [inv, tch] = await Promise.all([api('GET', '/api/admin/invites'), api('GET', '/api/admin/teachers')]);
  if (!guard(inv)) return;
  const now = Date.now();
  const status = i => (i.usedBy ? `已使用(${esc(i.usedBy)})` : i.expiresAt && i.expiresAt < now ? '已過期' : '可使用');
  body.innerHTML = `
    <section class="card"><h3>產生邀請碼</h3>
      <form class="row" id="gen"><label class="inline">數量 <input name="count" type="number" min="1" max="20" value="1" style="width:80px"></label>
        <label class="inline">有效天數 <input name="days" type="number" min="1" max="90" value="14" style="width:80px"></label>
        <button class="primary">產生</button></form>
      ${fresh.length ? `<p class="hint">新的邀請碼(一次性,交給老師在 /teacher 註冊):</p><div class="row">${fresh.map(i => `<span class="code small">${esc(i.code)}</span>`).join('')}</div>` : ''}
    </section>
    <section class="card"><h3>老師</h3><table><thead><tr><th>帳號</th><th>顯示名稱</th><th>教室</th><th>註冊</th><th>狀態</th><th></th></tr></thead><tbody>
      ${tch.data.teachers.map(t => `<tr><td>${esc(t.username)}</td><td>${esc(t.displayName)}</td><td>${t.classrooms}</td><td>${fmt(t.createdAt)}</td>
        <td>${t.disabled ? '已停用' : '使用中'}</td><td><button class="small ${t.disabled ? '' : 'danger'}" data-id="${esc(t.id)}" data-dis="${t.disabled ? 0 : 1}">${t.disabled ? '恢復' : '停用'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="hint">還沒有老師</td></tr>'}
    </tbody></table></section>
    <section class="card"><h3>邀請碼</h3><table><thead><tr><th>代碼</th><th>建立</th><th>到期</th><th>狀態</th></tr></thead><tbody>
      ${inv.data.invites.map(i => `<tr><td><code>${esc(i.code)}</code></td><td>${fmt(i.createdAt)}</td><td>${fmt(i.expiresAt)}</td><td>${status(i)}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">還沒有邀請碼</td></tr>'}
    </tbody></table></section>`;
  body.querySelector('#gen').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const r = await api('POST', '/api/admin/invites', { count: Number(f.get('count')), days: Number(f.get('days')) });
    peopleTab(r.ok ? r.data.invites : []);
  };
  body.querySelectorAll('[data-dis]').forEach(b => (b.onclick = async () => {
    const dis = b.dataset.dis === '1';
    if (dis && !confirm('停用這位老師?這位老師的所有裝置會被登出,不能再登入。')) return;
    await api('POST', `/api/admin/teachers/${b.dataset.id}/disabled`, { disabled: dis });
    peopleTab();
  }));
}
