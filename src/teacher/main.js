// 老師頁(規格 v3 第 14 節)。P5 先做:登入 / 註冊、我的教室(建立、匯入、匯出、換代碼、刪除)、上課控場。
// 教室編輯器(黑板、作品櫃、測驗、名冊)、待核准作品、測驗結果在 P9。
import { decode, teacher as T, MAX_SERVER_MESSAGE_BYTES } from '../net/protocol.js';
const LETTERS = ['A', 'B', 'C', 'D'];
import { BADGES } from '../teach/missions.js';
import { api, esc, downloadJson, STYLE } from './common.js';
import { createWorkLoader } from '../works/loader.js';
import { createViewer } from '../works/viewer.js';

const AID_NAMES = { wiper: '雨刷', engine: '引擎', gears: '齒輪', bike: '腳踏車', clock: '時鐘', driver: '電動起子', crusher: '壓罐機(彩蛋)' };
const MODE_NAMES = { free: '自由探索', follow: '全班跟隨', pause: '暫停(請看老師)' };
const BADGE = Object.fromEntries(BADGES.map(b => [b.id, b]));
const VIEW_NAMES = { seat: '回到座位', board: '到黑板前', gallery: '到作品櫃前' };

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE + `
  .works { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
  .work { border: 2px solid #E3D5B8; border-radius: 12px; padding: 8px; background: #FFFDF2; display: flex; flex-direction: column; gap: 4px; }
  .work.on { border-color: #4E7A5A; background: #F1F7EF; }
  .work img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; background: #EDE7DA; cursor: zoom-in; }
  .modal { position: fixed; inset: 0; background: rgba(40,30,20,.55); display: flex; align-items: center; justify-content: center; z-index: 20; }
  .modal .card { width: min(560px, 94vw); }
  .modal canvas { width: 100%; aspect-ratio: 1; border-radius: 10px; touch-action: none; display: block; }
` }));
const loader = createWorkLoader({ worksBase: '/files/works/' });
/** 3D 預覽視窗(用教室燈光;拖曳旋轉)。 */
async function preview(w) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card"><div class="row"><h3>${esc(w.title)}</h3><span class="grow"></span><button id="x">關閉</button></div><canvas></canvas><p class="hint" id="st">載入中…</p></div>`;
  document.body.appendChild(m);
  const v = createViewer(m.querySelector('canvas'), { autoRotate: true });
  const close = () => { v.dispose(); m.remove(); };
  m.querySelector('#x').onclick = close; m.onclick = e => { if (e.target === m) close(); };
  try { const o = await loader.instance(w.id, 'full'); v.setObject(o); m.querySelector('#st').textContent = `${w.tris.toLocaleString()} 面 · ${w.bbox.map(x => (x * 100).toFixed(1)).join(' × ')} 公分`; }
  catch { m.querySelector('#st').textContent = '模型載入失敗'; }
}
const author = w => (w.isDefault ? '預設作品' : `${esc(w.classroomTitle ?? '')} ${w.seat} 號 ${esc(w.authorName ?? '')}`);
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
    <section class="card" id="pending" hidden></section>
    <div class="cards">${list.map(c => `
      <div class="card classroom" data-id="${esc(c.id)}">
        <h2>${esc(c.title)}</h2>
        <div class="code" title="教室代碼(給學生輸入)">${esc(c.code)}</div>
        <p class="hint">場景:${esc(c.scene)} · 第 ${c.configVersion} 版 · ${new Date(c.updatedAt).toLocaleString('zh-TW')}</p>
        <div class="row">
          <button class="primary" data-act="live">上課</button>
          <button data-act="cabinet">作品櫃</button>
          <button data-act="quiz">測驗結果</button>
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
  pendingSection();
  for (const card of app.querySelectorAll('.classroom')) {
    const id = card.dataset.id, c = list.find(x => x.id === id);
    card.onclick = async e => {
      const act = e.target.dataset?.act; if (!act) return;
      if (act === 'live') return live(id);
      if (act === 'cabinet') return cabinetView(id);
      if (act === 'quiz') return quizResults(id);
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
  let state = null, roster = [], ws = null, closedByUs = false, stats = null, note2 = '';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  function connect() {
    ws = new WebSocket(`${proto}://${location.host}/ws?code=${encodeURIComponent(room.code)}&role=teacher`);
    ws.onmessage = ev => {
      const { ok, msg } = decode(ev.data, MAX_SERVER_MESSAGE_BYTES); if (!ok) return;
      if (msg.t === 'state') state = msg;
      if (msg.t === 'roster') roster = msg.roster;
      if (msg.t === 'quizStats') stats = msg;
      if (msg.t === 'error') note2 = msg.reason;
      if (msg.t === 'state' && !msg.quiz?.runId) stats = null;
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
      ${quizPanel(s)}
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
    app.querySelectorAll('[data-quiz]').forEach(b => (b.onclick = () => {
      const a = b.dataset.quiz; note2 = '';
      if (a === 'start') ws.send(T.quizStart(Number(b.dataset.i ?? 0)));
      if (a === 'go') ws.send(T.quizNext(Number(b.dataset.i)));
      if (a === 'next') ws.send(T.quizNext());
      if (a === 'reveal') ws.send(T.quizReveal());
      if (a === 'end' && confirm('結束測驗?結果會存起來,可以在「測驗結果」匯出。')) ws.send(T.quizEnd());
    }));
    app.querySelector('[data-quiz-results]')?.addEventListener('click', () => { closedByUs = true; clearInterval(ping); ws?.close(); quizResults(id); });
  }
  /** 測驗控制(規格 9):開始 / 第 n 題 / 公布答案 / 下一題 / 結束;即時人數與各選項人數。 */
  function quizPanel(s) {
    const qs = cfg.quiz ?? [];
    if (!qs.length) return '<section class="card"><h3>測驗</h3><p class="hint">這間教室還沒有題目(可以用匯入 classroom.json 加入 quiz;題目編輯器在之後的版本)。</p></section>';
    const q = s.quiz;
    if (!q?.runId) return `<section class="card"><h3>測驗(${qs.length} 題)</h3><div class="row">
      <button class="primary" data-quiz="start" data-i="0">開始測驗</button>${qs.map((x, i) => `<button class="small" data-quiz="start" data-i="${i}" title="${esc(x.q)}">從第 ${i + 1} 題</button>`).join('')}
      <span class="grow"></span><button class="small" data-quiz-results>測驗結果</button></div><p class="err">${esc(note2)}</p></section>`;
    const st = stats?.questionId === q.questionId ? stats : null, max = Math.max(1, ...(st?.counts ?? [0]));
    return `<section class="card"><h3>測驗中:第 ${q.index + 1} / ${q.count} 題 ${q.reveal ? '(已公布答案)' : q.open ? '(作答中)' : ''}</h3>
      <p style="font-size:1.15rem;margin:6px 0">${esc(q.question.q)}</p>
      <div class="col" style="max-width:none;gap:6px">${q.question.choices.map((c, i) => `<div class="row" style="gap:8px">
        <b style="width:1.5em">${LETTERS[i]}</b><span style="width:12em">${esc(c)}${q.reveal && q.correct === i ? ' ✓' : ''}</span>
        <span style="display:inline-block;height:18px;border-radius:4px;background:${q.reveal && q.correct === i ? '#4E7A5A' : '#C8B795'};width:${((st?.counts[i] ?? 0) / max) * 260}px"></span><span>${st?.counts[i] ?? 0} 人</span></div>`).join('')}</div>
      <p class="hint">已作答 ${st?.answered ?? 0} / ${st?.total ?? 0}</p>
      <div class="row">${q.reveal ? '' : '<button class="primary" data-quiz="reveal">公布答案</button>'}
        ${q.index + 1 < q.count ? '<button data-quiz="next">下一題</button>' : ''}
        ${Array.from({ length: q.count }, (_, i) => `<button class="small ${i === q.index ? 'active' : ''}" data-quiz="go" data-i="${i}">${i + 1}</button>`).join('')}
        <span class="grow"></span><button class="danger" data-quiz="end">結束測驗</button></div></section>`;
  }
  render();
  connect();
}

// ---------------- 測驗結果(每次測驗的統計與 CSV) ----------------
async function quizResults(id) {
  const [cr, rr] = await Promise.all([api('GET', `/api/classrooms/${id}`), api('GET', `/api/classrooms/${id}/quiz-runs`)]);
  if (!cr.ok) return home(cr.data.message);
  const runs = rr.data.runs ?? [];
  app.innerHTML = `<header class="row"><button id="back">‹ 我的教室</button><h1>測驗結果:${esc(cr.data.classroom.config.title)}</h1></header>
    ${runs.map(r => `<section class="card"><div class="row"><h3>${new Date(r.startedAt).toLocaleString('zh-TW')}</h3><span class="hint">${r.endedAt ? '' : '(未結束)'}</span><span class="grow"></span>
      <a class="button" href="/api/quiz/${esc(r.id)}/export" download>匯出 CSV</a></div>
      <p class="hint">${r.questions} 題 · ${r.participants} 人作答 · 平均 ${r.average ?? '—'} 分</p>
      <table><thead><tr><th>題目</th><th>作答</th><th>答對</th><th>答對率</th></tr></thead><tbody>
      ${r.perQuestion.map((q, i) => `<tr><td>${i + 1}. ${esc(q.q)}</td><td>${q.answered}</td><td>${q.correct}</td><td>${q.answered ? Math.round((q.correct / q.answered) * 100) + '%' : '—'}</td></tr>`).join('')}
      </tbody></table></section>`).join('') || '<p class="hint">還沒有測驗紀錄。</p>'}`;
  app.querySelector('#back').onclick = () => home();
}


// ---------------- 待核准作品(規格 8.4) ----------------
async function pendingSection() {
  const box = app.querySelector('#pending'); if (!box) return;
  const r = await api('GET', '/api/works?status=pending');
  const list = r.data.works ?? [];
  box.hidden = !list.length;
  if (!list.length) return;
  box.innerHTML = `<h3>待核准作品(${list.length})</h3><div class="works">${list.map(w => `
    <div class="work" data-id="${esc(w.id)}"><img alt="" src="/files/works/${esc(w.id)}/thumb.webp" data-act="view" title="3D 預覽">
      <b>${esc(w.title)}</b><span class="hint">${author(w)}</span>
      <div class="row"><button class="small primary" data-act="approve">核准</button><button class="small" data-act="reject">退回</button></div></div>`).join('')}</div>`;
  box.onclick = async e => {
    const card = e.target.closest('.work'), act = e.target.dataset.act; if (!card || !act) return;
    const w = list.find(x => x.id === card.dataset.id);
    if (act === 'view') return preview(w);
    if (act === 'approve') await api('POST', `/api/works/${w.id}/approve`);
    if (act === 'reject') { const reason = prompt(`退回「${w.title}」的原因(學生看得到,最多 60 字)`, ''); if (reason === null) return; await api('POST', `/api/works/${w.id}/reject`, { reason }); }
    pendingSection();
  };
}

// ---------------- 作品櫃(P9 改成背包式編輯器;先用勾選)----------------
async function cabinetView(id, msg = '') {
  const [cr, wr] = await Promise.all([api('GET', `/api/classrooms/${id}`), api('GET', '/api/works?status=approved')]);
  if (!cr.ok) return home(cr.data.message);
  const room = cr.data.classroom, cfg = room.config, works = wr.data.works ?? [];
  const on = new Set(cfg.cabinet ?? []);
  app.innerHTML = `
    <header class="row"><button id="back">‹ 我的教室</button><h1>作品櫃:${esc(cfg.title)}</h1><span class="grow"></span><span class="hint" id="count"></span></header>
    <p class="hint">勾選要放在作品櫃的作品(最多 12 件,依勾選順序由上層排到下層)。可以選你所有教室已核准的作品和預設作品。沒有選作品時,櫃子顯示 9 件裝飾作品。</p>
    <div class="row"><button class="primary" id="save">儲存</button><span class="err" id="err">${esc(msg)}</span></div>
    <div class="works" id="lib">${works.map(w => `
      <div class="work ${on.has(w.id) ? 'on' : ''}" data-id="${esc(w.id)}"><img alt="" src="/files/works/${esc(w.id)}/thumb.webp" data-act="view" title="3D 預覽">
        <b>${esc(w.title)}</b><span class="hint">${author(w)}</span>
        <div class="row"><label class="inline"><input type="checkbox" data-act="toggle" ${on.has(w.id) ? 'checked' : ''}> 放在櫃子</label>
        ${w.isDefault ? '' : '<button class="small danger" data-act="hide">下架</button>'}</div></div>`).join('') || '<p class="hint">還沒有已核准的作品。學生在 /upload 上傳,你在「我的教室」核准之後就會出現在這裡。</p>'}</div>`;
  const order = [...(cfg.cabinet ?? [])];
  const count = () => (app.querySelector('#count').textContent = `${order.length} / 12 件`);
  count();
  app.querySelector('#back').onclick = () => home();
  app.querySelector('#lib').onclick = async e => {
    const card = e.target.closest('.work'), act = e.target.dataset.act; if (!card || !act) return;
    const w = works.find(x => x.id === card.dataset.id);
    if (act === 'view') return preview(w);
    if (act === 'toggle') {
      if (e.target.checked) { if (order.length >= 12) { e.target.checked = false; app.querySelector('#err').textContent = '作品櫃最多 12 件'; return; } order.push(w.id); }
      else order.splice(order.indexOf(w.id), 1);
      card.classList.toggle('on', e.target.checked); count();
    }
    if (act === 'hide') {
      if (!confirm(`下架「${w.title}」?它會從你所有教室的作品櫃拿掉,學生也看不到(檔案保留)。`)) return;
      await api('POST', `/api/works/${w.id}/hide`); cabinetView(id, '已下架');
    }
  };
  app.querySelector('#save').onclick = async () => {
    const showcase = (cfg.showcase ?? []).map(g => g.filter(x => works.some(w => w.id === x))).filter(g => g.length);
    const x = await api('PUT', `/api/classrooms/${id}`, { config: { ...cfg, cabinet: order, showcase }, version: room.configVersion });
    if (x.ok) return cabinetView(id, '已儲存,上課中的學生會自動更新');
    app.querySelector('#err').textContent = x.data.message ?? '儲存失敗';
  };
}
