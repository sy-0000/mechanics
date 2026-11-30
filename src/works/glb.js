// GLB 檢查(規格 v3 第 8.2、8.3 節)。純 JS(DataView / TextDecoder),Worker 與瀏覽器共用,不執行任何內容。
//   - 標頭:magic "glTF"、版本 2、長度相符;第一個 chunk 是 JSON,第二個(可省略)是 BIN
//   - 不可有外部 URI(buffers / images 的 uri;GLB 的資料必須放在 BIN chunk)
//   - 擴充:只接受白名單(extensionsUsed / extensionsRequired 有其他的就拒絕)
//   - 三角面:由 accessor 計算(有 index 用 index 數量,否則用 POSITION 數量;只算 mode 4 = TRIANGLES,
//     5 / 6(strip / fan)用 n − 2;點、線不算),乘上被節點引用的次數(同一個 mesh 放好幾次)
export const ALLOWED_EXTENSIONS = ['KHR_texture_transform', 'KHR_materials_emissive_strength', 'KHR_mesh_quantization', 'KHR_materials_unlit'];
const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

/** 回傳 { ok, error?, json?, tris, meshes, drawCalls, bytes }。error 是給人看的中文。 */
export function inspectGlb(buffer, { maxBytes = Infinity } = {}) {
  const bytes = buffer.byteLength;
  const bad = error => ({ ok: false, error, bytes });
  if (bytes > maxBytes) return bad(`檔案太大(${(bytes / 1048576).toFixed(1)} MB)`);
  if (bytes < 20) return bad('不是 GLB 檔');
  const dv = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer.byteOffset ?? 0, bytes);
  if (dv.getUint32(0, true) !== MAGIC) return bad('不是 GLB 檔');
  if (dv.getUint32(4, true) !== 2) return bad('只支援 glTF 2.0');
  if (dv.getUint32(8, true) !== bytes) return bad('GLB 檔案長度不符(檔案可能不完整)');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLen > bytes) return bad('GLB 格式錯誤');
  let json;
  try { json = JSON.parse(new TextDecoder().decode(new Uint8Array(dv.buffer, dv.byteOffset + 20, jsonLen))); } catch { return bad('GLB 的 JSON 格式錯誤'); }
  let binLen = 0;
  const binAt = 20 + jsonLen;
  if (binAt + 8 <= bytes) {
    if (dv.getUint32(binAt + 4, true) !== BIN_CHUNK) return bad('GLB 格式錯誤');
    binLen = dv.getUint32(binAt, true);
    if (binAt + 8 + binLen > bytes) return bad('GLB 格式錯誤');
  }
  // 外部 URI
  for (const b of json.buffers ?? []) if (b.uri !== undefined) return bad('模型引用了外部檔案,請匯出成單一 GLB');
  for (const im of json.images ?? []) if (im.uri !== undefined) return bad('貼圖是外部檔案,請匯出成單一 GLB(貼圖內嵌)');
  if ((json.buffers ?? []).length > 1) return bad('GLB 格式錯誤(多個 buffer)');
  if ((json.buffers?.[0]?.byteLength ?? 0) > binLen) return bad('GLB 格式錯誤(buffer 長度)');
  // 擴充
  const exts = [...new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])])];
  const unknown = exts.filter(e => !ALLOWED_EXTENSIONS.includes(e));
  if (unknown.length) return bad(`不支援的格式擴充:${unknown.join('、')}(請匯出時關閉壓縮)`);
  // 三角面
  const acc = json.accessors ?? [], meshes = json.meshes ?? [];
  const uses = new Array(meshes.length).fill(0);
  for (const n of json.nodes ?? []) if (Number.isInteger(n.mesh) && n.mesh < meshes.length) uses[n.mesh]++;
  let tris = 0, drawCalls = 0;
  for (let i = 0; i < meshes.length; i++) {
    const k = Math.max(uses[i], 0);
    for (const p of meshes[i].primitives ?? []) {
      const mode = p.mode ?? 4;
      const a = Number.isInteger(p.indices) ? acc[p.indices] : acc[p.attributes?.POSITION];
      const n = a && Number.isInteger(a.count) && a.count >= 0 ? a.count : 0;
      const t = mode === 4 ? Math.floor(n / 3) : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0;
      tris += t * k; drawCalls += k;
    }
  }
  return { ok: true, json, tris, meshes: meshes.length, drawCalls, bytes };
}

/** WebP 檔頭("RIFF" .... "WEBP")。 */
export function isWebp(buffer) {
  if (buffer.byteLength < 12) return false;
  const u = new Uint8Array(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer.byteOffset ?? 0, 12);
  return String.fromCharCode(...u.slice(0, 4)) === 'RIFF' && String.fromCharCode(...u.slice(8, 12)) === 'WEBP';
}
