// 老師頁「自訂教具」(docs/自訂教具規格.md):列出 / 刪除;選 GLB + rig.json → 先在瀏覽器檢查並預覽(可以轉轉看)→ 上傳。
import { api, esc } from './common.js';
import { inspectGlb } from '../works/glb.js';
import { validateRig, RIG_LIMITS as L } from '../aids/customRig.js';

export const BUILTIN_AID_NAMES = { wiper: '雨刷', crusher: '壓罐器', clock: '時鐘', bike: '腳踏車', driver: '電動起子' };

/** 老師自己的自訂教具(id → title);失敗回傳空 Map。 */
export async function fetchCustomAids() {
  const r = await api('GET', '/api/custom-aids');
  return new Map((r.ok ? r.data.aids : []).map(a => [a.id, a.title]));
}
/** 教具顯示名稱:內建 → 中文名;自訂 → 標題(加「自訂」);不認得 → id。 */
export const aidName = (id, customs) => BUILTIN_AID_NAMES[id] ?? (customs?.has(id) ? `${customs.get(id)}(自訂)` : id);

export async function customAidsView(app, { onBack }) {
  const r = await api('GET', '/api/custom-aids');
  if (!r.ok) return onBack?.(r.data?.message);
  const list = r.data.aids;
  app.innerHTML = `
    <header class="row"><button id="back">‹ 我的教室</button><h1>自訂教具</h1><span class="grow"></span><span class="hint">${list.length} / ${r.data.max} 個</span></header>
    <section class="card col">
      <h3>上傳新的自訂教具</h3>
      <p class="hint">一個 GLB 模型(≤ ${L.glbBytes / 1048576} MB、≤ ${L.tris.toLocaleString()} 面)+ 一個 rig.json(哪些零件會轉、會滑、怎麼連動)。
        範例(齒輪 + 曲柄滑塊):<a href="/samples/aids/cus_sample1/model.glb" download="sample-model.glb">model.glb</a>、<a href="/samples/aids/cus_sample1/rig.json" download="sample-rig.json">rig.json</a>;四連桿雨刷:<a href="/samples/aids/cus_sample2/model.glb" download="fourbar-model.glb">model.glb</a>、<a href="/samples/aids/cus_sample2/rig.json" download="fourbar-rig.json">rig.json</a>。</p>
      <div class="row">
        <label class="button">選 GLB 模型<input type="file" id="glb" accept=".glb,model/gltf-binary" hidden></label><span id="glbName" class="hint">還沒選</span>
        <label class="button">選 rig.json<input type="file" id="rig" accept=".json,application/json" hidden></label><span id="rigName" class="hint">還沒選</span>
      </div>
      <div id="check" class="col"></div>
      <div id="pv" hidden><canvas id="pvCanvas" style="width:100%;max-width:520px;aspect-ratio:4/3;border-radius:10px;touch-action:none;display:block"></canvas>
        <div class="row"><button id="motor">開 / 關馬達</button><span class="hint">拖曳畫面旋轉視角</span></div></div>
      <div class="row"><button class="primary" id="upload" disabled>上傳</button></div>
      <p class="err" id="err"></p>
    </section>
    <section class="card"><h3>我的自訂教具</h3>
      ${list.length ? `<table><tr><th>名稱</th><th>大小</th><th>三角面</th><th>上傳時間</th><th></th></tr>${list.map(a => `<tr data-id="${esc(a.id)}"><td>${esc(a.title)}</td><td>${(a.bytes / 1048576).toFixed(1)} MB</td><td>${a.tris.toLocaleString()}</td><td>${new Date(a.createdAt).toLocaleString('zh-TW')}</td><td><button class="danger small" data-del>刪除</button></td></tr>`).join('')}</table>
        <p class="hint">要用在教室:編輯教室 →「基本與教具」勾選。刪除後會自動從你所有教室的教具清單拿掉。</p>` : '<p class="hint">還沒有自訂教具。</p>'}
    </section>`;
  const $ = s => app.querySelector(s);
  const err = m => ($('#err').textContent = m ?? '');
  let preview = null;
  const close = () => { preview?.dispose(); preview = null; };
  $('#back').onclick = () => { close(); onBack?.(); };
  for (const tr of app.querySelectorAll('tr[data-id]')) tr.querySelector('[data-del]').onclick = async () => {
    const a = list.find(x => x.id === tr.dataset.id);
    if (!confirm(`刪除「${a.title}」?會從你所有教室的教具清單拿掉。`)) return;
    const x = await api('DELETE', `/api/custom-aids/${a.id}`);
    if (!x.ok) return err(x.data.message);
    close(); customAidsView(app, { onBack });
  };

  const S = { glb: null, glbFile: null, rigText: null, ok: false };
  $('#glb').onchange = async e => { const f = e.target.files[0]; if (!f) return; S.glbFile = f; S.glb = await f.arrayBuffer(); $('#glbName').textContent = f.name; check(); };
  $('#rig').onchange = async e => { const f = e.target.files[0]; if (!f) return; S.rigText = await f.text(); $('#rigName').textContent = f.name; check(); };

  async function check() {
    S.ok = false; $('#upload').disabled = true; err();
    const out = [];
    let gi = null, rig = null;
    if (S.glb) {
      gi = inspectGlb(S.glb, { maxBytes: L.glbBytes });
      if (!gi.ok) out.push(`模型:${gi.error}`);
      else {
        if (gi.tris > L.tris) out.push(`模型:三角面太多(${gi.tris} 面,上限 ${L.tris})`);
        if (gi.drawCalls > L.drawCalls) out.push(`模型:材質太多(${gi.drawCalls} 個,上限 ${L.drawCalls})`);
      }
    }
    if (S.rigText) { try { rig = JSON.parse(S.rigText); } catch { out.push('rig.json 不是正確的 JSON'); } }
    if (rig) { const v = validateRig(rig, gi?.ok ? gi.json : null); out.push(...v.errors.map(e => `rig.json ${e.path}:${e.msg}`)); }
    const nodes = gi?.ok ? (gi.json.nodes ?? []).map(n => n.name).filter(Boolean) : [];
    $('#check').innerHTML = (out.length ? `<ul class="err">${out.slice(0, 12).map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : (S.glb && rig ? '<p class="ok">檢查通過,可以先在下面預覽,再按「上傳」。</p>' : ''))
      + (nodes.length ? `<details><summary class="hint">模型裡的物件名稱(${nodes.length} 個,rig.json 的 node 要用這些)</summary><p class="hint">${nodes.map(esc).join('、')}</p></details>` : '');
    if (out.length || !S.glb || !rig) { $('#pv').hidden = true; close(); return; }
    S.ok = true; $('#upload').disabled = false;
    await showPreview(rig);
  }

  async function showPreview(rig) {
    close();
    $('#pv').hidden = false;
    const [{ createViewer }, { createCustomAid }] = await Promise.all([import('../works/viewer.js'), import('../aids/custom.js')]);
    const url = URL.createObjectURL(new Blob([S.glb], { type: 'model/gltf-binary' }));
    const viewer = createViewer($('#pvCanvas'), { autoRotate: false });
    const aid = await createCustomAid({ feel() {}, missionDone: () => false }, { modelUrl: url, rig });
    viewer.setObject(aid.root);
    let raf = 0, last = performance.now();
    const loop = now => { aid.update(Math.min(0.05, (now - last) / 1000)); last = now; viewer.frame(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    $('#motor').disabled = !rig.motor;
    $('#motor').onclick = () => { if (aid.debug) aid.debug.S.motor = !aid.debug.S.motor; };
    if (aid.error) err(aid.error);
    preview = { dispose() { cancelAnimationFrame(raf); aid.dispose(); viewer.dispose(); URL.revokeObjectURL(url); } };
  }

  $('#upload').onclick = async () => {
    if (!S.ok) return;
    const f = new FormData();
    f.append('model', new Blob([S.glb], { type: 'model/gltf-binary' }), S.glbFile.name);
    f.append('rig', S.rigText);
    $('#upload').disabled = true; err('上傳中…');
    const res = await fetch('/api/custom-aids', { method: 'POST', body: f, credentials: 'same-origin' });
    let data = null; try { data = await res.json(); } catch { /* 非 JSON */ }
    if (!res.ok) { $('#upload').disabled = false; return err(`${data?.message ?? '上傳失敗'}${data?.errors ? ':' + data.errors.slice(0, 5).map(e => `${e.path} ${e.msg}`).join(';') : ''}`); }
    close(); customAidsView(app, { onBack });
  };
}
