// 把教室設定(classroom.json)的黑板頁轉成粉筆排版器的內容格式。
//   左塊 → { topic: { title, points } }(固定版式)
//   中右區文字 → { lines:[{text, chalk}] };圖片由 app 載入後以 { image } 寫入;null → 空白

/** 左塊(主題)。 */
export function leftContent(left) {
  if (!left) return null;
  return { topic: { title: left.title, points: [...(left.points ?? [])] } };
}

/** 中區 / 右區的文字內容。null 或圖片 → null(圖片另外載入)。 */
export function zoneContent(part) {
  if (!part || part.type !== 'text') return null;
  return { lines: part.lines.map(text => ({ text, chalk: 'white' })) };
}

/** 依 id 找黑板頁(預設教室的頁 id = 教具 id)。 */
export function pageFor(config, id) {
  return config?.boardPages?.find(p => p.id === id) ?? null;
}

/** 黑板圖片代號 → 網址(assetBase 由教室設定來源決定,P6 起是 /files/boards/<classroomId>/)。 */
export function assetUrl(assetBase, asset) {
  if (!/^brd_[A-Za-z0-9]{1,32}$/.test(asset)) return null;
  return `${assetBase}${asset}.webp`;
}
