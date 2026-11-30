// 測試用:組 GLB 檔(json 物件 + bin 位元組)。
/** 組一個 GLB:json 物件 + bin 位元組。 */
export function makeGlb(json, bin = new Uint8Array(0)) {
  let j = new TextEncoder().encode(JSON.stringify(json));
  const jp = (4 - (j.length % 4)) % 4, bp = (4 - (bin.length % 4)) % 4;
  const total = 12 + 8 + j.length + jp + (bin.length ? 8 + bin.length + bp : 0);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, j.length + jp, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(j, 20); out.fill(0x20, 20 + j.length, 20 + j.length + jp);
  if (bin.length) { const at = 20 + j.length + jp; dv.setUint32(at, bin.length + bp, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8); }
  return out.buffer;
}
