// 學生端入口:2D 起始頁(教室代碼、座號、名字;P6 改成選座號按鈕)→ 教室 + 教具(電腦預覽或 VR)。
// 網址參數:?code= 教室代碼;?skip=1 略過起始頁(開發 / 截圖用);?aid= 教具;?quality=high|vr|vr-baked;
//          ?view=board|gallery;?config=/xxx.json 用同源的教室設定檔(開發用);?debug=1 顯示 FPS / draw call / 三角形。
import { boot } from './boot.js';
import { resumeAudio } from './audio/sfx.js';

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

if (params.get('skip') === '1') boot({ ...opts, name: 'dev', code: (params.get('code') ?? '').toUpperCase(), seat: Number(params.get('seat')) || null, clientId });
else startPage();

function startPage() {
  const el = document.createElement('div');
  el.id = 'start';
  el.innerHTML = `
    <h1>機構教室</h1>
    <p class="sub">把一個動作,變成我們想要的動作</p>
    <label>教室代碼<input id="code" maxlength="6" placeholder="老師給的 6 碼(可空白)" autocomplete="off" style="text-transform:uppercase"></label>
    <label>座號<input id="seat" type="number" min="1" max="60" inputmode="numeric" placeholder="1–60" autocomplete="off"></label>
    <label>名字<input id="name" maxlength="12" placeholder="你的名字" autocomplete="off"></label>
    <button id="enter" disabled>進入</button>
    <p class="hint" id="hint"></p>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  $('#code').value = (params.get('code') || '').toUpperCase();
  try { $('#name').value = localStorage.getItem('wk-name') || ''; } catch { /* 無痕模式 */ }
  let xr = false;
  const seatVal = () => { const n = Number($('#seat').value); return Number.isInteger(n) && n >= 1 && n <= 60 ? n : null; };
  const refresh = () => {
    $('#enter').textContent = xr ? '進入 VR' : '用滑鼠預覽';
    $('#hint').textContent = xr ? '戴上頭盔後,用左手把 Y 鍵(或左手掌心朝上)打開選單' : '這台裝置不支援 VR,用滑鼠也能完整操作;按 Y 打開選單';
    $('#enter').disabled = !$('#name').value.trim() && !seatVal();
  };
  navigator.xr?.isSessionSupported?.('immersive-vr').then(ok => { xr = ok; refresh(); }).catch(refresh);
  $('#name').addEventListener('input', refresh); $('#seat').addEventListener('input', refresh); refresh();
  $('#enter').addEventListener('click', async () => {
    const name = $('#name').value.trim(), seat = seatVal(); if (!name && !seat) return;
    try { localStorage.setItem('wk-name', name); } catch { /* 無痕模式 */ }
    resumeAudio();
    $('#enter').disabled = true; $('#enter').textContent = '載入中…';
    const code = $('#code').value.trim().toUpperCase();
    el.remove();
    await boot({ ...opts, name, seat, code, clientId, enterXR: xr });
  });
}
