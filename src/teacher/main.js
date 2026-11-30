// 老師頁(規格 v3 第 14 節)。P5 先做:登入 / 註冊、我的教室(建立、匯入、匯出、換代碼、刪除)、上課控場。
// 教室編輯器(黑板、作品櫃、測驗、名冊)、待核准作品、測驗結果在 P9。
import { decode, teacher as T, MAX_SERVER_MESSAGE_BYTES } from '../net/protocol.js';
import { BADGES } from '../teach/missions.js';
import { api, esc, downloadJson, STYLE } from './common.js';

const AID_NAMES = { wiper: '雨刷', engine: '引擎', gears: '齒輪', bike: '腳踏車', clock: '時鐘', driver: '電動起子', crusher: '壓罐機(彩蛋)' };
const MODE_NAMES = { free: '自由探索', follow: '全班跟隨', pause: '暫停(請看老師)' };
const BADGE = Object.fromEntries(BADGES.map(b => [b.id, b]));
const VIEW_NAMES = { seat: '回到座位', board: '到黑板前', gallery: '到作品櫃前' };

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
const app = document.createElement('main'); document.body.appendChild(app);
let me = null;

start();
async function start() {
  const r = await api('GET', '/api/auth/me');
  if (r.ok) { me = r.data.teacher; return home(); }
  loginView();
}

// ---------------- 登入 / 註冊 ----------------
function loginView(mode = 'login', msg = '') {
  const reg = mode === 'register';
  app.innerHTML = `
    <h1>老師登入</h1>
    <form class="card col" id="f" autocomplete="on">
      ${reg ? '<label>邀請碼<input name="invite" maxlength="8" required autocomplete="off" style="text-transform:uppercase"></label>' : ''}
      <label>帳號<input name="username" required autocomplete="username" pattern="[a-zA-Z0-9_]{3,20}" title="3–20 個英文、數字或底線"></label>
      ${reg ? '<label>顯示名稱(學生看得到)<input name="displayName" maxlength="20" required></label>' : ''}
      <label>密碼<input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <div class="row"><button class="primary">${reg ? '註冊' : '登入'}</button>
        <a href="#" id="switch">${reg ? '已經有帳號?登入' : '第一次使用?用邀請碼註冊'}</a></div>
      <p class="err" id="err">${esc(msg)}</p>
    </form>`;
  app.querySelector('#switch').onclick = e => { e.preventDefault(); loginView(reg ? 'login' : 'register'); };
  app.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    const r = await api('POST', reg ? '/api/teachers/register' : '/api/auth/login', body);
    if (!r.ok) { app.querySelector('#err').textContent = r.data?.message ?? '登入失敗'; return; }
    me = r.data.teacher; home();
  };
}

// ---------------- 我的教室 ----------------
async function home(msg = '') {
  const r = await api('GET', '/api/classrooms');
  if (r.status === 401) return loginView();
  const list = r.data.classrooms;
  app.innerHTML = `
    <header class="row"><h1>我的教室</h1><span class="grow"></span>
      <span class="hint">${esc(me.displayName)}(${esc(me.username)})</span><button id="logout">登出</button></header>
    <div class="row">
      <button class="primary" id="create" ${list.length >= r.data.max ? 'disabled' : ''}>建立教室</button>
      <label class="button">匯入 classroom.json<input type="file" id="import" accept=".json,application/json" hidden></label>
      <span class="hint">${list.length} / ${r.data.max} 間</span>
    </div>
    <p class="err" id="err">${esc(msg)}</p>
    <div class="cards">${list.map(c => `
      <div class="card classroom" data-id="${esc(c.id)}">
        <h2>${esc(c.title)}</h2>
        <div class="code" title="教室代碼(給學生輸入)">${esc(c.code)}</div>
        <p class="hint">場景:${esc(c.scene)} · 第 ${c.configVersion} 版 · ${new Date(c.updatedAt).toLocaleString('zh-TW')}</p>
        <div class="row">
          <button class="primary" data-act="live">上課</button>
          <button data-act="export">匯出</button>
          <button data-act="code">換代碼</button>
          <button class="danger" data-act="delete">刪除</button>
        </div>
      </div>`).join('') || '<p class="hint">還沒有教室。按「建立教室」會複製一份預設教室(七個教具、每個教具一頁黑板)。</p>'}
    </div>`;
  const err = m => (app.querySelector('#err').textContent = m);
  app.querySelector('#logout').onclick = async () => { await api('POST', '/api/auth/logout'); me = null; loginView(); };
  app.querySelector('#create').onclick = async () => { const x = await api('POST', '/api/classrooms', {}); x.ok ? home() : err(x.data.message); };
  app.querySelector('#import').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    let config; try { config = JSON.parse(await f.text()); } catch { return err('不是有效的 JSON 檔'); }
    const x = await api('POST', '/api/classrooms', { config });
    if (x.ok) return home();
    err(`${x.data.message}${x.data.errors ? ':' + x.data.errors.slice(0, 5).map(e => `${e.path} ${e.msg}`).join(';') : ''}`);
  };
  for (const card of app.querySelectorAll('.classroom')) {
    const id = card.dataset.id, c = list.find(x => x.id === id);
    card.onclick = async e => {
      const act = e.target.dataset?.act; if (!act) return;
      if (act === 'live') return live(id);
      if (act === 'export') { const x = await api('GET', `/api/classrooms/${id}`); if (x.ok) downloadJson(x.data.classroom.config, `classroom-${c.code}.json`); return; }
      if (act === 'code') { if (!confirm(`換掉教室代碼 ${c.code}?舊代碼會立刻失效。`)) return; const x = await api('POST', `/api/classrooms/${id}/code`); x.ok ? home() : err(x.data.message); return; }
      if (act === 'delete') { if (!confirm(`刪除「${c.title}」?這間教室的學生作品、黑板圖片與測驗紀錄會一起刪除,無法復原。`)) return; const x = await api('DELETE', `/api/classrooms/${id}`); x.ok ? home() : err(x.data.message); }
    };
  }
}

// ---------------- 上課控場 ----------------
async function live(id) {
  const r = await api('GET', `/api/classrooms/${id}`);
  if (!r.ok) return home(r.data.message);
  const room = r.data.classroom, cfg = room.config;
  let state = null, roster = [], ws = null, closedByUs = false;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  function connect() {
    ws = new WebSocket(`${proto}://${location.host}/ws?code=${encodeURIComponent(room.code)}&role=teacher`);
    ws.onmessage = ev => {
      const { ok, msg } = decode(ev.data, MAX_SERVER_MESSAGE_BYTES); if (!ok) return;
      if (msg.t === 'state') state = msg;
      if (msg.t === 'roster') roster = msg.roster;
      render();
    };
    ws.onclose = ev => { if (closedByUs) return; state = null; render(ev.code === 4004 ? '這間教室已被刪除' : '連線中斷,3 秒後重新連線…'); if (ev.code !== 4004) setTimeout(connect, 3000); };
  }
  const cmd = c => ws?.readyState === 1 && ws.send(T.cmd(c));
  const ping = setInterval(() => ws?.readyState === 1 && ws.send(T.ping()), 15000);

  function render(note = '') {
    const online = roster.filter(x => x.online).length;
    const s = state;
    const t = s?.table ?? { kind: 'empty' };
    app.innerHTML = `
      <header class="row"><button id="back">‹ 我的教室</button><h1>${esc(cfg.title)}</h1>
        <span class="code small">${esc(room.code)}</span><span class="grow"></span><span class="hint">在線 ${online} 人</span></header>
      ${!s ? `<p class="err">${esc(note || '連線中…')}</p>` : `
      <section class="card"><h3>模式</h3><div class="row">${Object.entries(MODE_NAMES).map(([m, n]) => `<button data-mode="${m}" class="${s.mode === m ? 'active' : ''}">${n}</button>`).join('')}</div>
        <p class="hint">跟隨 / 暫停時,學生的中央桌與站位由老師決定;自由模式學生可以自己選教具和作品。黑板翻頁一律全班同步。</p></section>
      <section class="card"><h3>站位(全員傳送)</h3><div class="row">${Object.entries(VIEW_NAMES).map(([v, n]) => `<button data-view="${v}" class="${s.viewpoint === v ? 'active' : ''}">${n}</button>`).join('')}
        <span class="grow"></span><button id="recenter">全員重新定位</button></div></section>
      <section class="card"><h3>中央桌</h3>
        <div class="row">${cfg.aids.map(a => `<button data-aid="${a}" class="${t.kind === 'aid' && t.aid === a ? 'active' : ''}">${AID_NAMES[a] ?? a}</button>`).join('')}
          <button data-empty class="${t.kind === 'empty' ? 'active' : ''}">空桌</button></div>
        ${(cfg.showcase ?? []).length ? `<div class="row">${cfg.showcase.map((g, i) => `<button data-show="${i}" class="${t.kind === 'works' && t.works.join() === g.join() ? 'active' : ''}">展示組 ${i + 1}(${g.length} 件)</button>`).join('')}</div>` : ''}
        <p class="hint">中央桌的變更在「跟隨 / 暫停」模式時套用到學生。</p></section>
      <section class="card"><h3>黑板</h3><div class="row">
        <button data-page="" class="${!s.boardPage ? 'active' : ''}">跟著教具</button>
        ${cfg.boardPages.map(p => `<button data-page="${esc(p.id)}" class="${s.boardPage === p.id ? 'active' : ''}">${esc(p.left.title)}</button>`).join('')}</div></section>
      <section class="card row"><label class="inline">音量 <input id="volume" type="range" min="0" max="1" step="0.05" value="${s.volume}"></label>
        <button id="mute" class="${s.muted ? 'active' : ''}">${s.muted ? '已靜音' : '靜音'}</button>
        <span class="hint">設定第 ${s.configVersion} 版</span></section>
      <section class="card"><h3>名冊</h3>
        <table><thead><tr><th>座號</th><th>名字</th><th>狀態</th><th>教具</th><th>徽章</th><th></th></tr></thead><tbody>
        ${roster.map(x => `<tr><td>${x.seat ?? '—'}</td><td>${esc(x.name)}</td><td><span class="dot ${x.online ? 'on' : 'off'}"></span>${x.online ? '上線' : '離線'}</td>
          <td>${AID_NAMES[x.aid] ?? ''}</td><td>${x.badges.map(b => `<span class="coin" title="${esc(BADGE[b]?.name ?? b)}">${esc(BADGE[b]?.icon ?? '★')}</span>`).join('')}</td>
          <td>${x.seat ? `<button class="small" data-kick="${x.seat}">移出</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="hint">還沒有學生進來。學生在起始頁輸入教室代碼 ' + esc(room.code) + '。</td></tr>'}
        </tbody></table></section>`}`;
    app.querySelector('#back').onclick = () => { closedByUs = true; clearInterval(ping); ws?.close(); home(); };
    if (!s) return;
    app.querySelectorAll('[data-mode]').forEach(b => (b.onclick = () => cmd({ mode: b.dataset.mode })));
    app.querySelectorAll('[data-view]').forEach(b => (b.onclick = () => cmd({ viewpoint: b.dataset.view })));
    app.querySelectorAll('[data-aid]').forEach(b => (b.onclick = () => cmd({ table: { kind: 'aid', aid: b.dataset.aid, stage: 0 } })));
    app.querySelectorAll('[data-show]').forEach(b => (b.onclick = () => cmd({ table: { kind: 'works', works: cfg.showcase[Number(b.dataset.show)] } })));
    app.querySelector('[data-empty]').onclick = () => cmd({ table: { kind: 'empty' } });
    app.querySelectorAll('[data-page]').forEach(b => (b.onclick = () => cmd({ boardPage: b.dataset.page || null })));
    app.querySelectorAll('[data-kick]').forEach(b => (b.onclick = () => { if (confirm(`把 ${b.dataset.kick} 號移出教室?`)) ws.send(T.kick(Number(b.dataset.kick))); }));
    app.querySelector('#recenter').onclick = () => ws.send(T.recenter());
    app.querySelector('#volume').onchange = e => cmd({ volume: Number(e.target.value) });
    app.querySelector('#mute').onclick = () => cmd({ muted: !s.muted });
  }
  render();
  connect();
}
