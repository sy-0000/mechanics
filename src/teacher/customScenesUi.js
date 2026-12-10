// 老師頁「自訂場景」(docs/自訂場景規格.md):列出 / 刪除;選房間 GLB → 先在瀏覽器檢查並預覽(標出保留區)→ 上傳。
import { api, esc } from './common.js';
import { inspectGlb } from '../works/glb.js';
import { SCENE_LIMITS as L, sceneWarnings, cleanSceneTitle } from '../scenes/customScene.js';

/** 老師自己的自訂場景(id → title);失敗回傳空 Map。 */
export async function fetchCustomScenes() {
  const r = await api('GET', '/api/custom-scenes');
  return new Map((r.ok ? r.data.scenes : []).map(s => [s.id, s.title]));
}
/** 場景顯示名稱。 */
export const sceneName = (id, customs) => (id === 'workshop' ? '生活科技工作坊' : customs?.has(id) ? `${customs.get(id)}(自訂)` : id);

export async function customScenesView(app, { onBack }) {
  const r = await api('GET', '/api/custom-scenes');
  if (!r.ok) return onBack?.(r.data?.message);
  const list = r.data.scenes;
  app.innerHTML = `
    <header class="row"><button id="back">‹ 我的教室</button><h1>自訂場景</h1><span class="grow"></span><span class="hint">${list.length} / ${r.data.max} 個</span></header>
    <section class="card col">
      <h3>上傳新的場景(房間)</h3>
      <p class="hint">一個 GLB 房間模型(≤ ${L.glbBytes / 1048576} MB、≤ ${L.tris.toLocaleString()} 面、≤ ${L.materials} 個材質),單位公尺、地板在高度 0、學生面向 −Z(黑板那面)。
        中央桌、黑板、作品櫃和站位由系統放在固定位置,房間要繞著它們蓋:先下載
        <a href="/samples/scenes/template.glb" download="scene-template.glb">樣板 template.glb</a>(彩色方塊 = 保留區,名稱 GUIDE_ 開頭的物件上傳後會自動拿掉),
        範例房間:<a href="/samples/scenes/sce_sample1/model.glb" download="sample-room.glb">sample-room.glb</a>。</p>
      <div class="row">
        <label>名稱<input id="title" maxlength="${L.title}" placeholder="例如:明亮工作室"></label>
        <label class="button">選 GLB 模型<input type="file" id="glb" accept=".glb,model/gltf-binary" hidden></label><span id="glbName" class="hint">還沒選</span>
      </div>
      <div id="check" class="col"></div>
      <div id="pv" hidden><canvas id="pvCanvas" style="width:100%;max-width:640px;aspect-ratio:16/10;border-radius:10px;touch-action:none;display:block"></canvas>
        <p class="hint">彩色半透明方塊 = 保留區(橘:中央桌、藍:黑板、綠:作品櫃、粉紅:站位),上課時不會顯示。預覽切掉 2.2 m 以上(天花板),拖曳畫面旋轉視角。</p></div>
      <div class="row"><button class="primary" id="upload" disabled>上傳</button></div>
      <p class="err" id="err"></p>
    </section>
    <section class="card"><h3>我的自訂場景</h3>
      ${list.length ? `<table><tr><th>名稱</th><th>大小</th><th>三角面</th><th>上傳時間</th><th></th></tr>${list.map(s => `<tr data-id="${esc(s.id)}"><td>${esc(s.title)}</td><td>${(s.bytes / 1048576).toFixed(1)} MB</td><td>${s.tris.toLocaleString()}</td><td>${new Date(s.createdAt).toLocaleString('zh-TW')}</td><td><button class="danger small" data-del>刪除</button></td></tr>`).join('')}</table>
        <p class="hint">要用在教室:編輯教室 →「基本與教具」選場景。刪除後,用到它的教室會改回「生活科技工作坊」。</p>` : '<p class="hint">還沒有自訂場景。</p>'}
    </section>`;
  const $ = s => app.querySelector(s);
  const err = m => ($('#err').textContent = m ?? '');
  let preview = null;
  const close = () => { preview?.dispose(); preview = null; };
  $('#back').onclick = () => { close(); onBack?.(); };
  for (const tr of app.querySelectorAll('tr[data-id]')) tr.querySelector('[data-del]').onclick = async () => {
    const s = list.find(x => x.id === tr.dataset.id);
    if (!confirm(`刪除「${s.title}」?用到它的教室會改回「生活科技工作坊」。`)) return;
    const x = await api('DELETE', `/api/custom-scenes/${s.id}`);
    if (!x.ok) return err(x.data.message);
    close(); customScenesView(app, { onBack });
  };

  const S = { glb: null, file: null, ok: false };
  const ready = () => { $('#upload').disabled = !(S.ok && cleanSceneTitle($('#title').value)); };
  $('#title').oninput = ready;
  $('#glb').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    S.file = f; S.glb = await f.arrayBuffer(); $('#glbName').textContent = f.name;
    if (!$('#title').value) $('#title').value = f.name.replace(/\.glb$/i, '').slice(0, L.title);
    check();
  };

  async function check() {
    S.ok = false; ready(); err();
    const out = [];
    const gi = inspectGlb(S.glb, { maxBytes: L.glbBytes });
    if (!gi.ok) out.push(gi.error);
    else {
      if (gi.tris > L.tris) out.push(`三角面太多(${gi.tris} 面,上限 ${L.tris})`);
      const mats = (gi.json.materials ?? []).length;
      if (mats > L.materials) out.push(`材質太多(${mats} 個,上限 ${L.materials}):同樣顏色的物件請共用材質`);
    }
    const warns = gi.ok ? sceneWarnings(gi.json) : [];
    const render = (overlaps = []) => {
      const w = [...warns, ...overlaps.slice(0, 8).map(o => `「${o.node}」擋到${o.zone}的位置`)];
      $('#check').innerHTML = out.length ? `<ul class="err">${out.map(m => `<li>${esc(m)}</li>`).join('')}</ul>`
        : `<p class="ok">檢查通過(${gi.tris.toLocaleString()} 面),可以上傳。</p>${w.length ? `<ul class="hint">${w.map(m => `<li>⚠ ${esc(m)}</li>`).join('')}</ul><p class="hint">有警告也可以上傳,但上課時物件可能會擋住桌子、黑板或學生。</p>` : ''}`;
    };
    render();
    if (out.length) { $('#pv').hidden = true; close(); return; }
    S.ok = true; ready();
    try { render(await showPreview()); } catch (e) { err(`預覽失敗:${e.message}`); }
  }

  async function showPreview() {
    close();
    $('#pv').hidden = false;
    const [THREE, { createViewer }, { loadCustomRoom }, { RESERVED }] = await Promise.all([import('three'), import('../works/viewer.js'), import('../scenes/workshop/customRoom.js'), import('../scenes/customScene.js')]);
    const url = URL.createObjectURL(new Blob([S.glb], { type: 'model/gltf-binary' }));
    const viewer = createViewer($('#pvCanvas'), { autoRotate: false });
    const room = await loadCustomRoom(url);
    // 剖面:切掉 2.2 m 以上(天花板、牆的上半),從上面看得到房間裡面和保留區
    viewer.renderer.localClippingEnabled = true;
    const cut = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 2.2)];
    room.traverse(o => { if (o.isMesh) for (const m of [o.material].flat()) { m.clippingPlanes = cut; m.side = THREE.DoubleSide; } });
    const g = new THREE.Group(); g.add(room);
    const colors = { table: '#E07A3F', board: '#3F7FE0', cabinet: '#6FB34A' };
    for (const r of RESERVED) {
      const size = r.max.map((v, i) => v - r.min[i]);
      const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: colors[r.id] ?? '#D04A8C', transparent: true, opacity: 0.4, depthWrite: false }));
      m.position.set(...r.min.map((v, i) => v + size[i] / 2)); g.add(m);
    }
    viewer.setObject(g);
    let raf = 0;
    const loop = () => { viewer.frame(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    preview = { dispose() { cancelAnimationFrame(raf); viewer.dispose(); URL.revokeObjectURL(url); } };
    return room.userData.overlaps ?? [];
  }

  $('#upload').onclick = async () => {
    const title = cleanSceneTitle($('#title').value);
    if (!S.ok || !title) return;
    const f = new FormData();
    f.append('model', new Blob([S.glb], { type: 'model/gltf-binary' }), S.file.name);
    f.append('title', title);
    $('#upload').disabled = true; err('上傳中…');
    const res = await fetch('/api/custom-scenes', { method: 'POST', body: f, credentials: 'same-origin' });
    let data = null; try { data = await res.json(); } catch { /* 非 JSON */ }
    if (!res.ok) { $('#upload').disabled = false; return err(data?.message ?? '上傳失敗'); }
    close(); customScenesView(app, { onBack });
  };
}
