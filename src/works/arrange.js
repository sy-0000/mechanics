// 作品排列(規格 v3 第 6.2、8.5 節)。純數學,不依賴 three;座標單位公尺。
//   中央桌:掛載區 0.8 × 0.8 m(本地 +Z 朝學生),1 件置中、2 件左右、3 件三角、4 件 2 × 2。
//   作品櫃:4 層 × 3 件,依清單順序由上層到下層、每層由左到右均勻排列。

export const TABLE = Object.freeze({
  area: 0.8,
  single: 0.55,       // 1 件時的格位(水平最大邊)
  multi: 0.32,        // 2–4 件時的格位
  maxH: { 1: 0.5, n: 0.35 },   // 高度上限(和教具一樣不超過 0.5 m;多件時矮一點,不擋後排)
  maxWorks: 4,
});

/** 中央桌 n 件(1–4)的格位:[{ x, z, size, maxH }]。順序 = 上桌順序。 */
export function tableSlots(n) {
  const s = TABLE.multi, h = TABLE.maxH.n;
  switch (n) {
    case 0: return [];
    case 1: return [{ x: 0, z: 0, size: TABLE.single, maxH: TABLE.maxH[1] }];
    case 2: return [{ x: -0.2, z: 0, size: s, maxH: h }, { x: 0.2, z: 0, size: s, maxH: h }];
    case 3: return [{ x: 0, z: -0.17, size: s, maxH: h }, { x: -0.2, z: 0.17, size: s, maxH: h }, { x: 0.2, z: 0.17, size: s, maxH: h }];
    case 4: return [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].map(([x, z]) => ({ x, z, size: s, maxH: h }));
    default: throw new Error(`table holds 0–${TABLE.maxWorks} works, got ${n}`);
  }
}

/**
 * 等比縮放倍率:水平(x、z 較大者)放進 size、寬深各自放進 w/d(有給時)、高度放進 maxH。
 * bbox = [x, y, z](公尺,作品原始尺寸)。
 */
export function fitScale(bbox, { size = Infinity, w = size, d = size, maxH = Infinity }) {
  const [x, y, z] = bbox.map(v => Math.max(v, 1e-6));
  return Math.min(size / Math.max(x, z), w / x, d / z, maxH / y);
}

/** 新增一件到桌上(最多 4 件,超過時取代最早的);已在桌上就不變。回傳新陣列。 */
export function addToTable(list, id, max = TABLE.maxWorks) {
  if (list.includes(id)) return list.slice();
  const next = [...list, id];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** 切換(選單用):在桌上就拿下來,不在就加上去。 */
export function toggleOnTable(list, id, max = TABLE.maxWorks) {
  return list.includes(id) ? list.filter(x => x !== id) : addToTable(list, id, max);
}

/**
 * 作品櫃格位。cab = { width, depth, levels:[層板上緣高度(由下而上)], top:櫃內頂高, perLevel, gap }。
 * 櫃子是兩扇玻璃門,正中間有門框(gap 寬,預設 0.12 m),作品不放在門框後面:
 * 每層的作品分到左右兩扇門內,各自均勻排列(3 件時上下層輪流「左 2 右 1 / 左 1 右 2」,整體平衡)。
 * 回傳 [{ x, y, z, w, d, maxH, level }],本地座標(原點在櫃底中央,+Z = 正面),同一層由左到右。
 */
export function cabinetSlots(n, cab) {
  const per = cab.perLevel ?? 3, levels = cab.levels;
  const max = per * levels.length;
  if (n > max) throw new Error(`cabinet holds ≤ ${max} works`);
  const order = [...levels.keys()].reverse();        // 上層 → 下層
  const out = [];
  const inner = cab.width - 2 * (cab.side ?? 0.025), gap = cab.gap ?? 0.12, pane = (inner - gap) / 2;
  for (let k = 0; k < order.length && out.length < n; k++) {
    const li = order[k], count = Math.min(per, n - out.length);
    const y = levels[li];
    const ceil = li + 1 < levels.length ? levels[li + 1] : cab.top;
    const leftN = count === 1 ? 0 : k % 2 === 0 ? Math.ceil(count / 2) : Math.floor(count / 2);
    const panes = count === 1 ? [[0, 1, inner]] : [[-1, leftN, pane], [1, count - leftN, pane]];
    for (const [side, m, wSpan] of panes) {
      const x0 = side === 0 ? -inner / 2 : side < 0 ? -inner / 2 : gap / 2;
      const cell = wSpan / Math.max(1, m);
      for (let i = 0; i < m; i++) {
        // 只有一件時放在右門正中央(避開中間門框)
        const x = side === 0 ? gap / 2 + pane / 2 : x0 + cell * (i + 0.5);
        out.push({ x, y, z: -0.02, w: Math.min(side === 0 ? pane : cell, pane) - 0.06, d: cab.depth - 0.12, maxH: ceil - y - 0.06, level: li });
      }
    }
  }
  return out;
}

/** 名牌文字:作品名稱 ≤ 16 字;作者 =「座號 號 名字」或只有座號;別班的作品前面加班級名稱(最多 8 字);預設作品不寫作者。 */
export function plateText(work) {
  const title = [...String(work.title ?? '').trim()].slice(0, 16).join('') || '(未命名)';
  if (work.isDefault) return { title, author: '' };
  const name = String(work.author_name ?? '').trim();
  const seat = Number.isInteger(work.seat) ? `${work.seat} 號` : '';
  const cls = [...String(work.class_title ?? '').trim()].slice(0, 8).join('');
  return { title, author: [cls, seat, name].filter(Boolean).join(' ') };
}
