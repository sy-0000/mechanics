// 教室編輯器(規格 v3 第 14 節):分頁籤「基本與教具 / 黑板 / 作品櫃 / 測驗 / 名冊 / 匯入匯出」。
// 在本機副本(draft)上編輯,每次修改都用 classroomSchema 檢查;存檔時帶版本號(別的分頁改過會 409)。
// 黑板頁旁邊即時預覽(和 3D 黑板同一套排版),字太多放不下的頁不給存檔。
import { api, esc, downloadJson } from './common.js';
import { preview, author } from './worksUi.js';
import { createBoardPreview, previewProblems } from './boardPreview.js';
import { validateClassroom, migrateClassroom, LIMITS, visibleLength } from '../net/classroomSchema.js';
import { ALL_AIDS } from '../net/protocol.js';
import { fetchCustomAids, aidName } from './customAidsUi.js';
import { fetchCustomScenes, sceneName } from './customScenesUi.js';
import { assetUrl } from '../app/boardPages.js';
import { processBoardImage, checkFile } from '../app/boardImage.js';
import { parseRoster, toSlots, fromSlots, placeInSlots, removeFromSlots, nextId, newPage, newQuestion, textToLines, move, errorsByTab, CABINET_SLOTS, SHOWCASE_SLOTS, MAX_SHOWCASES } from './editorModel.js';

const TABS = [['basic', '基本與教具'], ['board', '黑板'], ['cabinet', '作品櫃'], ['quiz', '測驗'], ['roster', '名冊'], ['io', '匯入 / 匯出']];
const ZONE_NAMES = { left: '左塊', center: '中區', right: '右區' };
const LETTERS = ['A', 'B', 'C', 'D'];

export const EDITOR_STYLE = `
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 12px; }
  .tabs button { border-radius: 10px 10px 0 0; }
  .tabs button.active { background: #4A3324; border-color: #4A3324; color: #FFF8EC; }
  .badge[hidden] { display: none; }
  .badge { display: inline-block; min-width: 1.4em; padding: 0 6px; margin-left: 6px; border-radius: 999px; background: #C9705F; color: #fff; font-size: 0.8rem; }
  .dirty { color: #8A5A2B; }
  ol.aids { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; max-width: 520px; }
  ol.aids li { display: flex; gap: 10px; align-items: center; padding: 6px 10px; border: 2px solid #E3D5B8; border-radius: 10px; background: #FFFDF2; }
  ol.aids li.off { opacity: 0.55; }
  .handle { cursor: grab; color: #9C8467; user-select: none; }
  .board-edit { display: grid; grid-template-columns: 220px 1fr; gap: 14px; align-items: start; }
  @media (max-width: 800px) { .board-edit { grid-template-columns: 1fr; } }
  .pages { display: flex; flex-direction: column; gap: 6px; }
  .pages button.page { text-align: left; font-size: 0.95rem; }
  canvas.pv { width: 100%; aspect-ratio: 4 / 1.2; border-radius: 8px; border: 6px solid #9C7A55; display: block; }
  textarea { font: inherit; font-size: 1rem; padding: 8px 10px; border: 2px solid #C8B795; border-radius: 10px; background: #FFFDF2; color: #4A3324; width: 100%; }
  .zones { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  @media (max-width: 1000px) { .zones { grid-template-columns: 1fr; } }
  .count { font-size: 0.8rem; color: #7A5E46; } .count.over { color: #9A3B2C; font-weight: bold; }
  .lib { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; max-height: 340px; overflow-y: auto; padding: 4px; border: 2px dashed #E3D5B8; border-radius: 12px; }
  .item, .slot { border: 2px solid #E3D5B8; border-radius: 10px; background: #FFFDF2; padding: 4px; font-size: 0.8rem; position: relative; }
  .item { cursor: grab; } .item.sel, .slot.sel { outline: 3px solid #4E7A5A; }
  .item img, .slot img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; background: #EDE7DA; display: block; }
  .slots { display: grid; grid-template-columns: repeat(3, minmax(90px, 130px)); gap: 8px; }
  .slots.grp { grid-template-columns: repeat(4, minmax(80px, 120px)); }
  .slot { min-height: 110px; display: flex; flex-direction: column; justify-content: center; align-items: center; color: #B8A88C; }
  .slot.empty { border-style: dashed; } .slot.over { background: #EAF3E8; border-color: #4E7A5A; }
  .slot .x { position: absolute; top: 2px; right: 2px; padding: 0 6px; font-size: 0.8rem; }
  .slot .t { color: #4A3324; text-align: center; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .shelf { display: flex; gap: 10px; align-items: center; } .shelf > span { width: 3em; color: #7A5E46; font-size: 0.85rem; }
  .q { border: 2px solid #E3D5B8; border-radius: 12px; padding: 10px; margin-bottom: 10px; background: #FFFDF2; }
  .choice { display: flex; gap: 8px; align-items: center; margin: 4px 0; } .choice input[type=text] { flex: 1; }
  table.roster input { width: 100%; } table.roster td { padding: 4px 6px; }
`;

/** 打開教室編輯器。tab:一開始的分頁。 */
export async function editClassroom(app, id, { onBack, tab = 'basic' } = {}) {
  app.innerHTML = '<p class="hint">載入中…</p>';
  const [cr, wr, customs, scenes] = await Promise.all([api('GET', `/api/classrooms/${id}`), api('GET', '/api/works?status=approved'), fetchCustomAids(), fetchCustomScenes()]);
  if (!cr.ok) return onBack?.(cr.data.message);
  const room = cr.data.classroom;
  let draft = structuredClone(room.config), version = room.configVersion, dirty = false, current = tab, pageIdx = 0, selected = null, msg = '';
  const library = wr.data.works ?? [], byId = new Map(library.map(w => [w.id, w]));
  const assetBase = `/files/boards/${room.id}/`;
  const beforeUnload = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  addEventListener('beforeunload', beforeUnload);
  const leave = m => { if (dirty && !confirm('有修改還沒儲存,確定要離開嗎?')) return; removeEventListener('beforeunload', beforeUnload); onBack?.(m); };
  let boardPv = null;
  let slots = null;   // 作品櫃 / 展示組的格子(含還沒放作品的空展示組;重畫時保留)

  // ---------------- 外框 ----------------
  function frame() {
    app.innerHTML = `
      <header class="row"><button id="back">‹ 我的教室</button><h1>編輯:${esc(draft.title)}</h1><span class="code small">${esc(room.code)}</span>
        <span class="grow"></span><span id="status" class="hint"></span><button class="primary" id="save">儲存</button></header>
      <nav class="tabs">${TABS.map(([k, n]) => `<button data-tab="${k}" class="${k === current ? 'active' : ''}">${n}<span class="badge" data-badge="${k}" hidden></span></button>`).join('')}</nav>
      <div id="errs" class="err"></div>
      <section id="body"></section>`;
    app.querySelector('#back').onclick = () => leave();
    app.querySelector('#save').onclick = save;
    app.querySelectorAll('[data-tab]').forEach(b => (b.onclick = () => { current = b.dataset.tab; frame(); }));
    body();
    status();
  }
  /** 檢查並更新分頁上的錯誤數、狀態列。 */
  function status() {
    const v = validateClassroom(draft), byTab = errorsByTab(v.errors);
    for (const [k, list] of Object.entries(byTab)) { const b = app.querySelector(`[data-badge="${k}"]`); if (b) { b.hidden = !list.length; b.textContent = list.length; } }
    const st = app.querySelector('#status');
    if (st) st.innerHTML = msg ? esc(msg) : dirty ? '<span class="dirty">● 有修改還沒儲存</span>' : `第 ${version} 版,已儲存`;
    const errs = app.querySelector('#errs');
    if (errs) errs.innerHTML = (byTab[current === 'io' ? 'basic' : current] ?? []).slice(0, 8).map(e => `<div>${esc(friendly(e.path))}:${esc(e.msg)}</div>`).join('');
    return v;
  }
  const changed = () => { dirty = true; msg = ''; status(); };

  function friendly(path) {
    let m;
    if ((m = /^boardPages\[(\d+)\]\.?(\w+)?/.exec(path))) return `黑板第 ${+m[1] + 1} 頁 ${ZONE_NAMES[m[2]] ?? m[2] ?? ''}`.trim();
    if ((m = /^quiz\[(\d+)\]/.exec(path))) return `第 ${+m[1] + 1} 題`;
    if ((m = /^roster\[(\d+)\]/.exec(path))) return `名冊第 ${+m[1] + 1} 列`;
    if ((m = /^showcase\[(\d+)\]/.exec(path))) return `展示組 ${+m[1] + 1}`;
    return { title: '教室名稱', aids: '教具', cabinet: '作品櫃' }[path.split('[')[0]] ?? (path || '設定');
  }

  async function save() {
    const v = status();
    if (!v.ok) { msg = '還有錯誤,請先修正(分頁上的紅色數字)'; status(); return; }
    // 黑板:每一頁都排版一次,放不下的不給存
    boardPv ??= createBoardPreview(document.createElement('canvas'), { assetBase });
    await boardPv.fontReady;
    for (const [i, p] of draft.boardPages.entries()) {
      const probs = previewProblems(boardPv.measure(p));
      if (probs.length) { msg = `黑板第 ${i + 1} 頁:${probs[0]}`; current = 'board'; pageIdx = i; frame(); return; }
    }
    app.querySelector('#save').disabled = true;
    const r = await api('PUT', `/api/classrooms/${id}`, { config: draft, version });
    app.querySelector('#save').disabled = false;
    if (r.ok) { version = r.data.classroom.configVersion; dirty = false; msg = `已儲存(第 ${version} 版),上課中的學生會自動更新`; status(); app.querySelector('h1').textContent = `編輯:${draft.title}`; return; }
    if (r.status === 409 && r.data.error === 'version_conflict') {
      if (confirm('這間教室已經在別的分頁或裝置被修改。要重新載入嗎?(這裡沒存的修改會不見)')) { dirty = false; removeEventListener('beforeunload', beforeUnload); return editClassroom(app, id, { onBack, tab: current }); }
      msg = '儲存失敗:版本衝突'; status(); return;
    }
    msg = `儲存失敗:${r.data.message ?? r.status}${r.data.works ? '(' + r.data.works.join('、') + ')' : ''}`; status();
  }

  function body() {
    const el = app.querySelector('#body');
    ({ basic: basicTab, board: boardTab, cabinet: cabinetTab, quiz: quizTab, roster: rosterTab, io: ioTab })[current](el);
  }

  // ---------------- 基本與教具 ----------------
  function basicTab(el) {
    const order = [...draft.aids, ...[...ALL_AIDS, ...customs.keys()].filter(a => !draft.aids.includes(a))];
    el.innerHTML = `
      <div class="card col" style="max-width:520px"><label>教室名稱(最多 ${LIMITS.title} 字,學生起始頁看得到)<input id="title" maxlength="${LIMITS.title}" value="${esc(draft.title)}"></label>
        <label>場景<select id="scene">${[...new Set(['workshop', ...scenes.keys(), draft.scene])].map(s => `<option value="${esc(s)}" ${s === draft.scene ? 'selected' : ''}>${esc(sceneName(s, scenes))}</option>`).join('')}</select></label>
        <p class="hint">自訂場景在「我的教室 → 自訂場景」上傳。上課中換場景:自訂場景之間會直接換;和工作坊互換要學生重新整理頁面。</p></div>
      <div class="card"><h3>教具(勾選的會出現在學生選單;拖曳 ☰ 或按 ↑↓ 調整順序)</h3>
        <ol class="aids">${order.map(a => { const on = draft.aids.includes(a), i = draft.aids.indexOf(a); return `<li data-aid="${a}" class="${on ? '' : 'off'}" draggable="${on}">
          <span class="handle">☰</span><label class="inline"><input type="checkbox" ${on ? 'checked' : ''}> ${esc(aidName(a, customs))}</label><span class="grow"></span>
          ${on ? `<button class="small" data-up ${i === 0 ? 'disabled' : ''}>↑</button><button class="small" data-down ${i === draft.aids.length - 1 ? 'disabled' : ''}>↓</button>` : ''}</li>`; }).join('')}</ol>
        <p class="hint">${draft.aids.length} 個教具(最多 ${LIMITS.aids} 個)。沒有勾選任何教具時,這間教室只能看作品或測驗。自訂教具在「我的教室 → 自訂教具」上傳。</p></div>`;
    el.querySelector('#title').oninput = e => { draft.title = e.target.value; changed(); };
    el.querySelector('#scene').onchange = e => { draft.scene = e.target.value; changed(); };
    el.querySelectorAll('li[data-aid]').forEach(li => {
      const a = li.dataset.aid;
      li.querySelector('input').onchange = e => { draft.aids = e.target.checked ? [...draft.aids, a] : draft.aids.filter(x => x !== a); changed(); basicTab(el); };
      li.querySelector('[data-up]')?.addEventListener('click', () => { const i = draft.aids.indexOf(a); draft.aids = move(draft.aids, i, i - 1); changed(); basicTab(el); });
      li.querySelector('[data-down]')?.addEventListener('click', () => { const i = draft.aids.indexOf(a); draft.aids = move(draft.aids, i, i + 1); changed(); basicTab(el); });
      li.addEventListener('dragstart', e => e.dataTransfer.setData('text/aid', a));
      li.addEventListener('dragover', e => { if (draft.aids.includes(a)) e.preventDefault(); });
      li.addEventListener('drop', e => { e.preventDefault(); const from = draft.aids.indexOf(e.dataTransfer.getData('text/aid')), to = draft.aids.indexOf(a); if (from >= 0 && to >= 0) { draft.aids = move(draft.aids, from, to); changed(); basicTab(el); } });
    });
  }

  // ---------------- 黑板 ----------------
  function boardTab(el) {
    pageIdx = Math.min(pageIdx, draft.boardPages.length - 1);
    const p = draft.boardPages[pageIdx];
    const zoneForm = z => {
      const part = p[z], type = part?.type ?? 'none';
      return `<div class="card" data-zone="${z}"><h3>${ZONE_NAMES[z]}</h3>
        <div class="row">${[['text', '文字'], ['image', '圖片'], ['none', '空白']].map(([k, n]) => `<label class="inline"><input type="radio" name="t-${z}" value="${k}" ${type === k ? 'checked' : ''}> ${n}</label>`).join('')}</div>
        ${type === 'text' ? `<textarea rows="8" data-text>${esc(part.lines.join('\n'))}</textarea><div class="count" data-count></div>
          <p class="hint">最多 ${LIMITS.textLines} 行、每行 ${LIMITS.textLine} 字。標記:x^{2}、F_{in}、\\frac{a}{b}、\\color{orange}{曲柄}(orange / yellow / green / blue)</p>` : ''}
        ${type === 'image' ? `${part?.asset ? `<img alt="" src="${esc(assetUrl(assetBase, part.asset) ?? '')}" style="width:100%;border-radius:8px;background:#2E3230">` : '<p class="hint">還沒有圖片</p>'}
          <label class="button" style="margin-top:6px">上傳圖片(PNG / JPG / WebP,2 MB 以內)<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-file></label><p class="hint" data-up></p>` : ''}
      </div>`;
    };
    el.innerHTML = `<div class="board-edit">
      <aside class="card pages"><h3>頁面(${draft.boardPages.length} / ${LIMITS.pages[1]})</h3>
        ${draft.boardPages.map((x, i) => `<button class="page ${i === pageIdx ? 'active' : ''}" data-page="${i}">${i + 1}. ${esc(x.left.title || '(沒有標題)')}</button>`).join('')}
        <div class="row"><button class="small" id="up" ${pageIdx === 0 ? 'disabled' : ''}>↑</button><button class="small" id="down" ${pageIdx === draft.boardPages.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="small" id="dup">複製</button><button class="small danger" id="del" ${draft.boardPages.length <= 1 ? 'disabled' : ''}>刪除</button></div>
        <button id="add" ${draft.boardPages.length >= LIMITS.pages[1] ? 'disabled' : ''}>+ 新增一頁</button>
        <p class="hint">頁面 id 和教具相同(例如 wiper)的頁,學生選那個教具時會自動翻過去。</p></aside>
      <div>
        <canvas class="pv" id="pv" width="1600" height="480"></canvas>
        <div class="err" id="pvWarn"></div>
        <div class="card"><h3>左塊(主題)<span class="hint">頁面 id:${esc(p.id)}</span></h3>
          <label>標題(最多 ${LIMITS.leftTitle} 字)<input id="lt" maxlength="${LIMITS.leftTitle}" value="${esc(p.left.title)}"></label>
          <div class="col" style="max-width:none;margin-top:8px">${Array.from({ length: LIMITS.points }, (_, i) => `<input data-point="${i}" maxlength="${LIMITS.point}" placeholder="重點 ${i + 1}(可空白,最多 ${LIMITS.point} 字)" value="${esc(p.left.points[i] ?? '')}">`).join('')}</div></div>
        <div class="zones">${zoneForm('center')}${zoneForm('right')}</div>
      </div></div>`;
    const pv = el.querySelector('#pv');
    boardPv = createBoardPreview(pv, { assetBase });
    let t = 0;
    const redraw = () => { clearTimeout(t); t = setTimeout(() => { const m = boardPv.render(draft.boardPages[pageIdx]); el.querySelector('#pvWarn').innerHTML = previewProblems(m).map(x => `<div>${esc(x)}</div>`).join(''); }, 120); };
    boardPv.onImage = redraw;
    boardPv.fontReady.then(redraw); redraw();
    const counts = () => el.querySelectorAll('[data-zone]').forEach(box => {
      const ta = box.querySelector('[data-text]'), c = box.querySelector('[data-count]'); if (!ta) return;
      const lines = textToLines(ta.value), longest = Math.max(0, ...lines.map(visibleLength));
      c.textContent = `${lines.length} / ${LIMITS.textLines} 行,最長一行 ${longest} / ${LIMITS.textLine} 字`;
      c.classList.toggle('over', lines.length > LIMITS.textLines || longest > LIMITS.textLine);
    });
    counts();
    el.querySelectorAll('[data-page]').forEach(b => (b.onclick = () => { pageIdx = +b.dataset.page; boardTab(el); }));
    el.querySelector('#up').onclick = () => { draft.boardPages = move(draft.boardPages, pageIdx, pageIdx - 1); pageIdx--; changed(); boardTab(el); };
    el.querySelector('#down').onclick = () => { draft.boardPages = move(draft.boardPages, pageIdx, pageIdx + 1); pageIdx++; changed(); boardTab(el); };
    el.querySelector('#dup').onclick = () => { const c = structuredClone(p); c.id = nextId('p', draft.boardPages.map(x => x.id)); draft.boardPages.splice(pageIdx + 1, 0, c); pageIdx++; changed(); boardTab(el); };
    el.querySelector('#del').onclick = () => { if (!confirm(`刪除第 ${pageIdx + 1} 頁「${p.left.title}」?`)) return; draft.boardPages.splice(pageIdx, 1); changed(); boardTab(el); };
    el.querySelector('#add').onclick = () => { draft.boardPages.push(newPage(nextId('p', draft.boardPages.map(x => x.id)))); pageIdx = draft.boardPages.length - 1; changed(); boardTab(el); };
    el.querySelector('#lt').oninput = e => { p.left.title = e.target.value; changed(); redraw(); el.querySelector(`[data-page="${pageIdx}"]`).textContent = `${pageIdx + 1}. ${e.target.value || '(沒有標題)'}`; };
    el.querySelectorAll('[data-point]').forEach(inp => (inp.oninput = () => { p.left.points = [...el.querySelectorAll('[data-point]')].map(x => x.value.trim()).filter(Boolean); changed(); redraw(); }));
    el.querySelectorAll('[data-zone]').forEach(box => {
      const z = box.dataset.zone;
      box.querySelectorAll(`input[name="t-${z}"]`).forEach(r => (r.onchange = () => {
        p[z] = r.value === 'text' ? { type: 'text', lines: p[z]?.type === 'text' ? p[z].lines : ['在這裡寫說明'] } : r.value === 'image' ? { type: 'image', asset: p[z]?.type === 'image' ? p[z].asset : '' } : null;
        changed(); boardTab(el);
      }));
      const ta = box.querySelector('[data-text]');
      if (ta) ta.oninput = () => { p[z] = { type: 'text', lines: textToLines(ta.value) }; changed(); counts(); redraw(); };
      const file = box.querySelector('[data-file]');
      if (file) file.onchange = async () => {
        const f = file.files[0]; if (!f) return;
        const info = box.querySelector('[data-up]');
        const bad = checkFile(f); if (bad) { info.textContent = bad; return; }
        try {
          info.textContent = '處理中(縮到分區比例、加粉筆灰濾鏡)…';
          const { blob } = await processBoardImage(f, z);
          info.textContent = '上傳中…';
          const form = new FormData(); form.set('file', blob, 'board.webp');
          const res = await fetch(`/api/classrooms/${id}/board-assets`, { method: 'POST', body: form });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) { info.textContent = data.message ?? '上傳失敗'; return; }
          boardPv.addImage(data.asset, await createImageBitmap(blob));
          p[z] = { type: 'image', asset: data.asset }; changed(); boardTab(el);
        } catch (e) { info.textContent = e.message ?? '處理失敗'; }
      };
    });
  }

  // ---------------- 作品櫃(背包式:作品庫拖進格子;也可以點選再點格子) ----------------
  function cabinetTab(el) {
    slots ??= { cab: toSlots(draft.cabinet ?? [], CABINET_SLOTS), groups: (draft.showcase ?? []).map(g => toSlots(g, SHOWCASE_SLOTS)) };
    let { cab, groups } = slots;
    const classes = [...new Map(library.filter(w => w.classroomId).map(w => [w.classroomId, w.classroomTitle])).entries()];
    const commit = () => { slots = { cab, groups }; draft.cabinet = fromSlots(cab); draft.showcase = groups.map(fromSlots).filter(g => g.length); changed(); };
    const slotHtml = (id, where, i) => { const w = id && byId.get(id); return `<div class="slot ${id ? '' : 'empty'}" data-where="${where}" data-i="${i}" ${id ? 'draggable="true"' : ''}>
      ${id ? `${w ? `<img alt="" src="/files/works/${esc(id)}/thumb.webp">` : ''}<span class="t">${esc(w?.title ?? '(已不存在)')}</span><button class="small x" data-x>×</button>` : '<span>空</span>'}</div>`; };
    const shelf = ['上層', '第二層', '第三層', '下層'];
    el.innerHTML = `
      <div class="card"><div class="row"><h3>作品庫</h3><input id="q" placeholder="搜尋作品名稱或作者" style="flex:1;min-width:160px">
        <select id="cls" style="font-size:1rem;padding:8px;border-radius:10px"><option value="">全部(含預設作品)</option>${classes.map(([cid, t]) => `<option value="${esc(cid)}">${esc(t)}</option>`).join('')}<option value="__default">預設作品</option></select></div>
        <p class="hint">拖曳作品到下面的格子;或先點作品、再點格子。這裡有你所有教室已核准的作品和預設作品(在「我的教室」核准學生作品後就會出現)。</p>
        <div class="lib" id="lib"></div></div>
      <div class="card"><h3>作品櫃(${fromSlots(cab).length} / ${CABINET_SLOTS};學生看到的是簡化版)</h3>
        ${shelf.map((s, r) => `<div class="shelf"><span>${s}</span><div class="slots">${[0, 1, 2].map(c => slotHtml(cab[r * 3 + c], 'cab', r * 3 + c)).join('')}</div></div>`).join('')}
        <p class="hint">沒有放作品時,學生的作品櫃顯示 9 件裝飾作品。空格會往前補(櫃子依順序由上層排到下層)。</p></div>
      <div class="card"><h3>展示組(每組 1–${SHOWCASE_SLOTS} 件,上課時一鍵放上中央桌;進教室時會預先下載)</h3>
        ${groups.map((g, gi) => `<div class="row" style="margin-bottom:8px"><b>展示組 ${gi + 1}</b><div class="slots grp">${g.map((id, i) => slotHtml(id, `g${gi}`, i)).join('')}</div><button class="small danger" data-delg="${gi}">刪除這組</button></div>`).join('') || '<p class="hint">還沒有展示組。</p>'}
        <button id="addg" ${groups.length >= MAX_SHOWCASES ? 'disabled' : ''}>+ 新增展示組</button></div>`;
    const libEl = el.querySelector('#lib');
    const drawLib = () => {
      const q = el.querySelector('#q').value.trim(), cls = el.querySelector('#cls').value;
      const list = library.filter(w => (!q || w.title.includes(q) || (w.authorName ?? '').includes(q)) && (!cls || (cls === '__default' ? w.isDefault : w.classroomId === cls)));
      libEl.innerHTML = list.map(w => `<div class="item ${selected === w.id ? 'sel' : ''}" draggable="true" data-id="${esc(w.id)}"><img alt="" src="/files/works/${esc(w.id)}/thumb.webp" title="點兩下看 3D"><div class="t">${esc(w.title)}</div><div class="hint">${author(w)}</div></div>`).join('') || '<p class="hint">沒有符合的作品。</p>';
      libEl.querySelectorAll('.item').forEach(it => {
        it.onclick = () => { selected = selected === it.dataset.id ? null : it.dataset.id; drawLib(); };
        it.ondblclick = () => preview(byId.get(it.dataset.id));
        it.ondragstart = e => e.dataTransfer.setData('text/work', JSON.stringify({ id: it.dataset.id }));
      });
    };
    drawLib();
    el.querySelector('#q').oninput = drawLib; el.querySelector('#cls').onchange = drawLib;
    const slotsOf = where => (where === 'cab' ? cab : groups[+where.slice(1)]);
    const setSlots = (where, s) => { if (where === 'cab') cab = s; else groups[+where.slice(1)] = s; };
    const place = (where, i, id, from) => {
      if (from && from.where !== where) setSlots(from.where, removeFromSlots(slotsOf(from.where), from.i));   // 從別組拖過來 = 搬過來
      setSlots(where, placeInSlots(slotsOf(where), i, id));
      selected = null; commit(); cabinetTab(el);
    };
    el.querySelectorAll('.slot').forEach(s => {
      const where = s.dataset.where, i = +s.dataset.i, id = slotsOf(where)[i];
      s.ondragover = e => { e.preventDefault(); s.classList.add('over'); };
      s.ondragleave = () => s.classList.remove('over');
      s.ondrop = e => { e.preventDefault(); const d = JSON.parse(e.dataTransfer.getData('text/work') || 'null'); if (d) place(where, i, d.id, d.from); };
      if (id) s.ondragstart = e => e.dataTransfer.setData('text/work', JSON.stringify({ id, from: { where, i } }));
      s.onclick = e => {
        if (e.target.dataset.x !== undefined) { setSlots(where, removeFromSlots(slotsOf(where), i)); commit(); cabinetTab(el); return; }
        if (selected) place(where, i, selected);
      };
    });
    el.querySelectorAll('[data-delg]').forEach(b => (b.onclick = () => { groups.splice(+b.dataset.delg, 1); commit(); cabinetTab(el); }));
    el.querySelector('#addg').onclick = () => { groups.push(toSlots([], SHOWCASE_SLOTS)); slots = { cab, groups }; cabinetTab(el); };
  }

  // ---------------- 測驗 ----------------
  function quizTab(el) {
    draft.quiz ??= [];
    el.innerHTML = `<div class="card"><h3>測驗題目(${draft.quiz.length} / ${LIMITS.quiz})</h3>
      <p class="hint">選擇題,每題 2–4 個選項,點左邊的圓圈設正確答案。上課時在「上課控場」開始測驗。</p>
      ${draft.quiz.map((q, qi) => `<div class="q" data-q="${qi}"><div class="row"><b>第 ${qi + 1} 題</b><span class="grow"></span>
          <button class="small" data-up ${qi === 0 ? 'disabled' : ''}>↑</button><button class="small" data-down ${qi === draft.quiz.length - 1 ? 'disabled' : ''}>↓</button><button class="small danger" data-del>刪除</button></div>
        <textarea rows="2" maxlength="${LIMITS.question}" data-text placeholder="題目(最多 ${LIMITS.question} 字)">${esc(q.q)}</textarea>
        ${q.choices.map((c, ci) => `<div class="choice"><input type="radio" name="ans-${qi}" data-ans="${ci}" ${q.answer === ci ? 'checked' : ''} title="正確答案"><b>${LETTERS[ci]}</b>
          <input type="text" data-choice="${ci}" maxlength="${LIMITS.choice}" value="${esc(c)}"><button class="small" data-rmc="${ci}" ${q.choices.length <= 2 ? 'disabled' : ''}>×</button></div>`).join('')}
        <button class="small" data-addc ${q.choices.length >= 4 ? 'disabled' : ''}>+ 選項</button></div>`).join('') || '<p class="hint">還沒有題目。</p>'}
      <button id="addq" ${draft.quiz.length >= LIMITS.quiz ? 'disabled' : ''}>+ 新增題目</button></div>`;
    el.querySelectorAll('[data-q]').forEach(box => {
      const qi = +box.dataset.q, q = draft.quiz[qi];
      box.querySelector('[data-text]').oninput = e => { q.q = e.target.value; changed(); };
      box.querySelectorAll('[data-choice]').forEach(inp => (inp.oninput = () => { q.choices[+inp.dataset.choice] = inp.value; changed(); }));
      box.querySelectorAll('[data-ans]').forEach(r => (r.onchange = () => { q.answer = +r.dataset.ans; changed(); }));
      box.querySelectorAll('[data-rmc]').forEach(b => (b.onclick = () => { const ci = +b.dataset.rmc; q.choices.splice(ci, 1); if (q.answer >= q.choices.length || q.answer === ci) q.answer = 0; else if (q.answer > ci) q.answer--; changed(); quizTab(el); }));
      box.querySelector('[data-addc]').onclick = () => { q.choices.push(`選項${q.choices.length + 1}`); changed(); quizTab(el); };
      box.querySelector('[data-up]').onclick = () => { draft.quiz = move(draft.quiz, qi, qi - 1); changed(); quizTab(el); };
      box.querySelector('[data-down]').onclick = () => { draft.quiz = move(draft.quiz, qi, qi + 1); changed(); quizTab(el); };
      box.querySelector('[data-del]').onclick = () => { if (!confirm(`刪除第 ${qi + 1} 題?`)) return; draft.quiz.splice(qi, 1); changed(); quizTab(el); };
    });
    el.querySelector('#addq').onclick = () => { draft.quiz.push(newQuestion(nextId('q', draft.quiz.map(q => q.id)))); changed(); quizTab(el); };
  }

  // ---------------- 名冊 ----------------
  function rosterTab(el, notes = []) {
    draft.roster ??= [];
    el.innerHTML = `<div class="card"><h3>名冊(${draft.roster.length} 人)</h3>
      <p class="hint">有名冊時,學生在起始頁只能點名冊上的座號,名字照名冊;沒有名冊時學生選 1–40 號並自己輸入名字(可空白)。只留座號與名字,不收其他個資。</p>
      <table class="roster"><thead><tr><th style="width:6em">座號</th><th>名字(可空白,最多 12 字)</th><th style="width:3em"></th></tr></thead><tbody>
      ${draft.roster.map((r, i) => `<tr data-r="${i}"><td><input type="number" min="1" max="60" data-seat value="${r.seat}"></td><td><input data-name maxlength="12" value="${esc(r.name)}"></td><td><button class="small" data-del>×</button></td></tr>`).join('')}
      </tbody></table><button id="addr" style="margin-top:8px">+ 新增一列</button></div>
      <div class="card"><h3>從 Excel / 試算表貼上(兩欄:座號、名字)</h3>
        <textarea rows="6" id="paste" placeholder="1\t王小明\n2\t李小華\n3\t"></textarea>
        <div class="row" style="margin-top:6px"><button id="replace">取代整份名冊</button><button id="merge">合併(同座號以貼上的為準)</button></div>
        <div class="err">${notes.map(n => `<div>${esc(n)}</div>`).join('')}</div></div>`;
    el.querySelectorAll('[data-r]').forEach(tr => {
      const i = +tr.dataset.r;
      tr.querySelector('[data-seat]').oninput = e => { draft.roster[i].seat = Number(e.target.value); changed(); };
      tr.querySelector('[data-name]').oninput = e => { draft.roster[i].name = e.target.value; changed(); };
      tr.querySelector('[data-del]').onclick = () => { draft.roster.splice(i, 1); changed(); rosterTab(el); };
    });
    el.querySelector('#addr').onclick = () => { const used = new Set(draft.roster.map(r => r.seat)); let s = 1; while (used.has(s) && s < 60) s++; draft.roster.push({ seat: s, name: '' }); changed(); rosterTab(el); };
    const apply = merge => {
      const { roster, errors } = parseRoster(el.querySelector('#paste').value);
      if (!roster.length && !errors.length) return;
      const map = new Map(merge ? draft.roster.map(r => [r.seat, r.name]) : []);
      for (const r of roster) map.set(r.seat, r.name);
      draft.roster = [...map].sort((a, b) => a[0] - b[0]).map(([seat, name]) => ({ seat, name }));
      changed(); rosterTab(el, [`已讀入 ${roster.length} 人`, ...errors.map(e => `第 ${e.line} 行「${e.text}」:${e.msg}`)]);
    };
    el.querySelector('#replace').onclick = () => apply(false);
    el.querySelector('#merge').onclick = () => apply(true);
  }

  // ---------------- 匯入 / 匯出 ----------------
  function ioTab(el) {
    el.innerHTML = `<div class="card col" style="max-width:640px"><h3>匯出 / 匯入 classroom.json</h3>
      <p class="hint">匯出目前編輯中的內容(包含還沒儲存的修改)。匯入會取代這裡的內容,確認沒問題後再按「儲存」。</p>
      <div class="row"><button id="exp">匯出 classroom.json</button><label class="button">匯入…<input type="file" id="imp" accept=".json,application/json" hidden></label></div>
      <div class="err" id="ioerr"></div></div>`;
    el.querySelector('#exp').onclick = () => downloadJson(draft, `classroom-${room.code}.json`);
    el.querySelector('#imp').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      let cfg; try { cfg = migrateClassroom(JSON.parse(await f.text())); } catch { el.querySelector('#ioerr').textContent = '不是有效的 JSON 檔'; return; }
      const v = validateClassroom(cfg);
      if (!v.ok && !confirm(`這個檔案有 ${v.errors.length} 個問題(例如「${friendly(v.errors[0].path)}:${v.errors[0].msg}」)。還是要匯入、再手動修正嗎?`)) return;
      draft = cfg; slots = null;
      if (!Array.isArray(draft.boardPages) || !draft.boardPages.length) draft.boardPages = [newPage('p1')];
      for (const k of ['aids', 'cabinet', 'showcase', 'quiz', 'roster']) if (!Array.isArray(draft[k])) draft[k] = [];
      if (typeof draft.title !== 'string') draft.title = room.config.title;
      changed(); frame();
    };
  }

  frame();
}
