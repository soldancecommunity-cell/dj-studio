// 読み書きの係たちが一緒に使う物
// 録音のファイル（WAV・48kHz・16bit・ステレオ）の頭の44文字ぶん。n＝音の部分の大きさ
export function wavHead(n) { const b = new ArrayBuffer(44), v = new DataView(b), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0))); s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 48000, true); v.setUint32(28, 192000, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n, true); return new Uint8Array(b); }
export async function dir(path, create = true) { let d = await navigator.storage.getDirectory(); for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create }); return d; }
export async function write(path, name, chunks) {                 // 書き終わるまでは仮の名前。途中で止まっても壊れた曲を残さない
  const h = await (await dir(path)).getFileHandle(name, { create: true }), a = await h.createSyncAccessHandle();      // 古い Safari では truncate・flush・close の返事を待つ必要がある
  try { await a.truncate(0); let at = 0; for await (const c of chunks) { const n = a.write(c, { at }); if (n !== c.byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); at += n; } await a.flush(); return at; } finally { await a.close(); }
}
