// 老師頁共用:作品 3D 預覽視窗、作者標籤。
import { createWorkLoader } from '../works/loader.js';
import { createViewer } from '../works/viewer.js';
import { esc } from './common.js';

const loader = createWorkLoader({ worksBase: '/files/works/' });
/** 3D 預覽視窗(用教室燈光;拖曳旋轉)。 */
export async function preview(w) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="card"><div class="row"><h3>${esc(w.title)}</h3><span class="grow"></span><button id="x">關閉</button></div><canvas></canvas><p class="hint" id="st">載入中…</p></div>`;
  document.body.appendChild(m);
  const v = createViewer(m.querySelector('canvas'), { autoRotate: true });
  const close = () => { v.dispose(); m.remove(); };
  m.querySelector('#x').onclick = close; m.onclick = e => { if (e.target === m) close(); };
  try { const o = await loader.instance(w.id, 'full'); v.setObject(o); m.querySelector('#st').textContent = `${w.tris.toLocaleString()} 面 · ${w.bbox.map(x => (x * 100).toFixed(1)).join(' × ')} 公分`; }
  catch { m.querySelector('#st').textContent = '模型載入失敗'; }
}
export const author = w => (w.isDefault ? '預設作品' : `${esc(w.classroomTitle ?? '')} ${w.seat} 號 ${esc(w.authorName ?? '')}`);
