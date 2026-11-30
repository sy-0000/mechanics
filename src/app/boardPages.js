// 把教室設定(classroom.json)的黑板頁轉成粉筆排版器的內容格式 { title, lines:[{text, chalk}] }。
// P0 過渡用:左塊 = 標題 + 重點(每條前加「・」);中右區只處理文字,圖片在 P2 實作(先當空白)。

/** 左塊(主題)。 */
export function leftContent(left) {
  if (!left) return null;
  return { title: left.title, lines: (left.points ?? []).map(p => ({ text: `・${p}`, chalk: 'white' })) };
}

/** 中區 / 右區。null 或圖片 → null(空白)。 */
export function zoneContent(part) {
  if (!part || part.type !== 'text') return null;
  return { lines: part.lines.map(text => ({ text, chalk: 'white' })) };
}

/** 依教具 id 找黑板頁(預設教室的頁 id = 教具 id)。 */
export function pageFor(config, aidId) {
  return config?.boardPages?.find(p => p.id === aidId) ?? null;
}
