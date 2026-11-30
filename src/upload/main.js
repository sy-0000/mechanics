// 作品上傳頁 /upload(規格 v3 第 8.1 節,電腦或手機):
// 教室代碼 → 選座號(有名冊附名字)→ 作品名稱 + 檔案 → 瀏覽器內處理(檢查、合併、簡化版、縮圖)→ 用教室燈光預覽 → 送出。
// 同一頁看得到自己作品的狀態(等待核准 / 已核准 / 退回原因)。
import { api, esc, STYLE } from '../teacher/common.js';
import { joinClassroom } from '../app/classroomConfig.js';
import { processWork, WorkError } from '../works/process.js';
import { createViewer } from '../works/viewer.js';
import { WORK_LIMITS as L, cleanTitle } from '../works/limits.js';

document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE + `
  .seats { display: grid; grid-template-columns: repeat(auto-fit, 64px); gap: 8px; justify-content: start; }
  .seat { padding: 8px 2px; display: flex; flex-direction: column; align-items: center; font-size: 1.2rem; }
  .seat span { font-size: 0.75rem; color: #7A5E46; max-width: 60px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  canvas.preview { width: 100%; max-width: 420px; aspect-ratio: 1; border-radius: 12px; border: 2px solid #E3D5B8; touch-action: none; display: block; }
  .works { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
  .work { border: 2px solid #E3D5B8; border-radius: 12px; padding: 8px; background: #FFFDF2; }
  .work img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; background: #EDE7DA; }
  .chip { display: inline-block; font-size: 0.85rem; padding: 2px 8px; border-radius: 999px; margin-top: 4px; }
  .chip.pending { background: #F3E6C8; } .chip.approved { background: #D8E8D6; } .chip.rejected { background: #F3D6CF; } .chip.hidden { background: #E5E0D8; }
  .info li { margin-left: 1.2em; }
  .warn { color: #8A5A2B; }
` }));
const app = document.createElement('main'); document.body.appendChild(app);
const STATUS = { pending: '等待老師核准', approved: '已核准', rejected: '退回', hidden: '老師已下架' };

// 和起始頁共用「這台裝置記住的身分」
const ID_KEY = 'mk-identity';
const loadId = () => { try { const v = JSON.parse(localStorage.getItem(ID_KEY) || 'null'); return v && typeof v.code === 'string' && Number.isInteger(v.seat) ? v : null; } catch { return null; } };
const saveId = v => { try { localStorage.setItem(ID_KEY, JSON.stringify(v)); } catch { /* 無痕模式 */ } };

const params = new URLSearchParams(location.search);
start();
async function start() {
  const id = loadId(), code = (params.get('code') || id?.code || '').toUpperCase();
  if (id && (!params.get('code') || params.get('code').toUpperCase() === id.code)) {
    const r = await joinClassroom(id.code);
    if (r.ok) return main(r.joined, id.seat, rosterName(r.joined, id.seat) ?? id.name);
  }
  codeStep(code);
}
const rosterName = (j, seat) => (j.config.roster ?? []).find(x => x.seat === seat)?.name ?? null;

function codeStep(code = '', msg = '') {
  app.innerHTML = `<h1>上傳作品</h1>
    <form class="card col" id="f"><label>教室代碼<input id="code" maxlength="6" value="${esc(code)}" autocomplete="off" style="text-transform:uppercase;letter-spacing:.2em;font-size:1.4rem"></label>
    <button class="primary">下一步</button><p class="err">${esc(msg)}</p></form>`;
  app.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const r = await joinClassroom(app.querySelector('#code').value);
    if (!r.ok) return codeStep(app.querySelector('#code').value, r.message);
    seatStep(r.joined);
  };
}

function seatStep(j) {
  const roster = j.config.roster ?? [];
  const seats = roster.length ? roster.map(r => r.seat).sort((a, b) => a - b) : Array.from({ length: 60 }, (_, i) => i + 1);
  app.innerHTML = `<h1>${esc(j.classroom.title)}</h1><p class="hint">點你的座號</p>
    <div class="card seats">${seats.map(n => `<button class="seat" data-seat="${n}"><b>${n}</b>${roster.length ? `<span>${esc(rosterName(j, n) || ' ')}</span>` : ''}</button>`).join('')}</div>
    <a href="#" id="back">‹ 換教室代碼</a>`;
  app.querySelector('#back').onclick = e => { e.preventDefault(); codeStep(j.classroom.code); };
  app.querySelectorAll('[data-seat]').forEach(b => (b.onclick = () => {
    const n = Number(b.dataset.seat), name = roster.length ? rosterName(j, n) ?? '' : (prompt('你的名字(可以空白)', '') ?? '').trim();
    saveId({ code: j.classroom.code, seat: n, name });
    main(j, n, name);
  }));
}

async function main(j, seat, name) {
  const code = j.classroom.code;
  app.innerHTML = `
    <header class="row"><h1>上傳作品</h1><span class="grow"></span><span class="hint">${esc(j.classroom.title)} · ${seat} 號 ${esc(name ?? '')}</span><a href="#" id="change">換人</a></header>
    <section class="card"><h3>我的作品</h3><div class="works" id="mine"><p class="hint">載入中…</p></div></section>
    <section class="card" id="form"></section>`;
  app.querySelector('#change').onclick = e => { e.preventDefault(); seatStep(j); };
  const mine = await api('GET', `/api/works/mine?code=${code}&seat=${seat}`);
  const list = mine.data.works ?? [];
  const used = list.filter(w => w.status === 'pending' || w.status === 'approved').length;
  app.querySelector('#mine').innerHTML = list.map(w => `<div class="work"><img alt="" src="/files/works/${esc(w.id)}/thumb.webp?code=${code}&seat=${seat}"><b>${esc(w.title)}</b><br>
    <span class="chip ${esc(w.status)}">${STATUS[w.status] ?? esc(w.status)}</span>${w.rejectReason ? `<p class="hint">原因:${esc(w.rejectReason)}</p>` : ''}</div>`).join('') || '<p class="hint">還沒有上傳過作品。</p>';
  uploadForm(j, seat, name, used);
}

function uploadForm(j, seat, name, used) {
  const box = app.querySelector('#form');
  if (used >= L.perStudent) { box.innerHTML = `<h3>上傳新作品</h3><p class="hint">每人在這間教室最多 ${L.perStudent} 件作品(等待核准的也算)。被退回的作品不算,可以重新上傳。</p>`; return; }
  box.innerHTML = `<h3>上傳新作品 <span class="hint">(還可以傳 ${L.perStudent - used} 件)</span></h3>
    <form id="f" class="col" style="max-width:none">
      <label>作品名稱(最多 ${L.title} 字)<input name="title" maxlength="${L.title}" required></label>
      <label>3D 檔案(GLB、STL、OBJ,5 MB 以內)<input type="file" name="file" accept=".glb,.stl,.obj,model/gltf-binary" required></label>
      <div class="row"><button class="primary" id="go">檢查並預覽</button><span class="hint" id="step"></span></div>
      <p class="err" id="err"></p>
    </form>
    <div id="result" hidden>
      <canvas class="preview" id="cv"></canvas>
      <ul class="info" id="info"></ul>
      <div class="row"><button class="primary" id="send">送出給老師核准</button><button id="again">重新選檔</button></div>
      <p class="err" id="err2"></p>
    </div>`;
  const $ = s => box.querySelector(s);
  let viewer = null, result = null;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const title = cleanTitle($('[name=title]').value), file = $('[name=file]').files[0];
    $('#err').textContent = '';
    if (!title) { $('#err').textContent = '請填作品名稱'; return; }
    $('#go').disabled = true;
    try {
      $('#result').hidden = false;
      viewer ??= createViewer($('#cv'), { autoRotate: true });
      result = await processWork(file, { viewer, onStep: t => ($('#step').textContent = t) });
      result.title = title;
      viewer.setObject(result.preview);
      $('#step').textContent = '';
      $('#info').innerHTML = [
        `三角面 ${result.tris.toLocaleString()}(上限 ${L.tris.toLocaleString()}),材質 ${result.drawCalls} 個`,
        `精細版 ${(result.bytesFull / 1048576).toFixed(2)} MB;作品櫃用的簡化版 ${result.trisLod.toLocaleString()} 面、${(result.bytesLod / 1024).toFixed(0)} KB`,
        `尺寸 ${result.bbox.map(v => (v * 100).toFixed(1)).join(' × ')} 公分`,
        ...result.warnings.map(w => `<span class="warn">${esc(w)}</span>`),
      ].map(x => `<li>${x}</li>`).join('');
    } catch (err) {
      $('#result').hidden = true;
      $('#err').textContent = err instanceof WorkError ? err.message : `處理失敗:${err.message ?? err}`;
      $('#step').textContent = '';
    } finally { $('#go').disabled = false; }
  };
  $('#again').onclick = () => { $('#result').hidden = true; result = null; $('[name=file]').value = ''; };
  $('#send').onclick = async () => {
    if (!result) return;
    $('#send').disabled = true; $('#err2').textContent = '上傳中…';
    const f = new FormData();
    f.set('code', j.classroom.code); f.set('seat', String(seat)); f.set('name', name ?? ''); f.set('title', result.title); f.set('bbox', JSON.stringify(result.bbox));
    f.set('full', result.full, 'full.glb'); f.set('lod', result.lod, 'lod.glb'); f.set('thumb', result.thumb, 'thumb.webp');
    let r;
    try { r = await fetch('/api/works', { method: 'POST', body: f }); } catch { r = null; }
    const data = r ? await r.json().catch(() => ({})) : { message: '連不上伺服器' };
    if (!r?.ok) { $('#send').disabled = false; $('#err2').textContent = data.message ?? '上傳失敗'; return; }
    viewer?.dispose(); viewer = null;
    main(j, seat, name);
  };
}
