// 學生端入口:2D 起始頁(教室代碼 → 座號 → 名字)→ 教室 + 教具(電腦預覽或 VR)。
// 網址參數:?code= 教室代碼;?skip=1 略過起始頁(開發 / 截圖用);?aid= 教具;?quality=high|vr|vr-baked;
//          ?view=board|gallery;?config=/xxx.json 用同源的教室設定檔(開發用);?debug=1 顯示 FPS / draw call / 三角形。
import { boot } from './boot.js';
import { resumeAudio } from './audio/sfx.js';
import { joinClassroom } from './app/classroomConfig.js';

const params = new URLSearchParams(location.search);
const opts = {
  quality: ['vr', 'vr-baked'].includes(params.get('quality')) ? params.get('quality') : 'high',
  debug: params.get('debug') === '1',
  aid: params.get('aid') ?? undefined,
  view: params.get('view') ?? undefined,
  cam: params.get('cam') ?? undefined,
  configPath: params.get('config') ?? undefined,
};
let clientId = null;
try { clientId = localStorage.getItem('wk-cid') || `c${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem('wk-cid', clientId); } catch { clientId = `c${Math.random().toString(36).slice(2, 10)}`; }


// ---------------- 裝置記住身分 {code, seat, name}(localStorage,讀寫包 try/catch) ----------------
const ID_KEY = 'mk-identity';
function loadIdentity() { try { const v = JSON.parse(localStorage.getItem(ID_KEY) || 'null'); return v && typeof v.code === 'string' && Number.isInteger(v.seat) ? v : null; } catch { return null; } }
function saveIdentity(v) { try { localStorage.setItem(ID_KEY, JSON.stringify(v)); } catch { /* 無痕模式:這次不記 */ } }
function forgetIdentity() { try { localStorage.removeItem(ID_KEY); } catch { /* 無痕模式 */ } }

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ESC[c]);

/**
 * 起始頁(規格 10):輸入教室代碼 → 點座號(有名單時附名字;別台裝置在用的座號標「使用中」,點了問要不要接手)
 * →(沒名單時)輸入名字 → 進入。上次的身分記在這台裝置,下次只要按「進入」。沒有代碼 = 單機模式。
 */
function startPage() {
  const el = document.createElement('div'); el.id = 'start'; document.body.appendChild(el);
  let xr = false;
  const ready = navigator.xr?.isSessionSupported?.('immersive-vr').then(ok => (xr = ok)).catch(() => {}) ?? Promise.resolve();
  const enterLabel = () => (xr ? '進入 VR' : '用滑鼠預覽');
  const hint = () => (xr ? '戴上頭盔後,用左手把 Y 鍵(或左手掌心朝上)打開選單' : '這台裝置不支援 VR,用滑鼠也能完整操作;按 Y 打開選單');

  async function go(p) {
    resumeAudio();
    el.innerHTML = '<p class="sub">載入中…</p>';
    el.remove();
    await boot({ ...opts, clientId, enterXR: xr, ...p });
  }

  // 1. 上次的身分
  const saved = loadIdentity();
  const prefill = (params.get('code') || '').toUpperCase();
  if (saved && (!prefill || prefill === saved.code)) welcome(saved); else codeStep(prefill);

  async function welcome(id) {
    el.innerHTML = '<p class="sub">確認教室中…</p>';
    const r = await joinClassroom(id.code);
    if (!r.ok) { if (r.status === 404) forgetIdentity(); return codeStep(id.code, r.status === 404 ? '上次的教室代碼已經不能用了,請輸入新的代碼' : r.message); }
    const j = r.joined, name = rosterName(j, id.seat) ?? id.name;
    await ready;
    el.innerHTML = `
      <h1>機構教室</h1>
      <p class="sub">歡迎回來</p>
      <div class="who"><b>${esc(j.classroom.title)}</b><span>教室代碼 ${esc(j.classroom.code)}</span><span class="seatbig">${id.seat} 號 ${esc(name ?? '')}</span></div>
      <button id="enter">${enterLabel()}</button>
      <a href="#" id="change">換教室或座號</a>
      <p class="hint">${hint()}</p>`;
    el.querySelector('#change').onclick = e => { e.preventDefault(); codeStep(id.code); };
    el.querySelector('#enter').onclick = () => enter(j, id.seat, name ?? '');
  }

  // 2. 教室代碼
  function codeStep(code = '', msg = '') {
    el.innerHTML = `
      <h1>機構教室</h1>
      <p class="sub">把一個動作,變成我們想要的動作</p>
      <form id="f" class="col">
        <label>教室代碼<input id="code" maxlength="6" placeholder="老師給的 6 碼" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(code)}"></label>
        <button id="next">下一步</button>
      </form>
      <p class="err" id="err">${esc(msg)}</p>
      <a href="#" id="solo">沒有代碼,單機練習</a>`;
    const input = el.querySelector('#code');
    input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    el.querySelector('#solo').onclick = async e => { e.preventDefault(); await ready; go({ name: '', code: '' }); };
    el.querySelector('#f').onsubmit = async e => {
      e.preventDefault();
      const btn = el.querySelector('#next'); btn.disabled = true; btn.textContent = '查詢中…';
      const r = await joinClassroom(input.value);
      if (!r.ok) { btn.disabled = false; btn.textContent = '下一步'; el.querySelector('#err').textContent = r.message; return; }
      seatStep(r.joined);
    };
    input.focus();
  }

  // 3. 座號
  function seatStep(j, showAll = false) {
    const roster = j.config.roster ?? [];
    const seats = roster.length ? roster.map(r => r.seat).sort((a, b) => a - b) : Array.from({ length: showAll ? 60 : 40 }, (_, i) => i + 1);
    const online = new Set(j.onlineSeats);
    el.innerHTML = `
      <h1>${esc(j.classroom.title)}</h1>
      <p class="sub">點你的座號</p>
      <div class="seats">${seats.map(n => `<button class="seat${online.has(n) ? ' busy' : ''}" data-seat="${n}"><b>${n}</b>${roster.length ? `<span>${esc(rosterName(j, n) || ' ')}</span>` : ''}${online.has(n) ? '<i>使用中</i>' : ''}</button>`).join('')}</div>
      ${!roster.length && !showAll ? '<a href="#" id="more">座號超過 40</a>' : ''}
      <a href="#" id="back">‹ 換教室代碼</a>`;
    el.querySelector('#back').onclick = e => { e.preventDefault(); codeStep(j.classroom.code); };
    el.querySelector('#more')?.addEventListener('click', e => { e.preventDefault(); seatStep(j, true); });
    el.querySelectorAll('[data-seat]').forEach(b => (b.onclick = () => {
      const n = Number(b.dataset.seat);
      let takeover = false;
      if (online.has(n)) { if (!confirm(`${n} 號正在另一台裝置使用。要在這台接手嗎?(那台會離開教室)`)) return; takeover = true; }
      if (roster.length) enter(j, n, rosterName(j, n) ?? '', takeover); else nameStep(j, n, takeover);
    }));
  }

  // 4. 名字(沒有名單時;可以空白)
  async function nameStep(j, seat, takeover) {
    const last = loadIdentity();
    await ready;
    el.innerHTML = `
      <h1>${seat} 號</h1>
      <form id="f" class="col">
        <label>名字(可以空白)<input id="name" maxlength="12" placeholder="你的名字" autocomplete="off" value="${esc(last?.code === j.classroom.code && last.seat === seat ? last.name : '')}"></label>
        <button>${enterLabel()}</button>
      </form>
      <a href="#" id="back">‹ 換座號</a>
      <p class="hint">${hint()}</p>`;
    el.querySelector('#back').onclick = e => { e.preventDefault(); seatStep(j); };
    el.querySelector('#f').onsubmit = e => { e.preventDefault(); enter(j, seat, el.querySelector('#name').value.trim(), takeover); };
  }

  async function enter(j, seat, name, takeover = false) {
    await ready;
    saveIdentity({ code: j.classroom.code, seat, name });
    go({ code: j.classroom.code, seat, name, takeover, joined: j });
  }
}

function rosterName(j, seat) { const r = (j.config.roster ?? []).find(x => x.seat === seat); return r ? r.name : null; }

// 啟動(放在最後:上面的常數都初始化之後)
if (params.get('skip') === '1') boot({ ...opts, name: 'dev', code: (params.get('code') ?? '').toUpperCase(), seat: Number(params.get('seat')) || null, clientId });
else startPage();
