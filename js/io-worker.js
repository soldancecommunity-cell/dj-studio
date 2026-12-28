// 読み書き係：曲を端末の中にしまい、解析し、鳴らす分だけ断片で渡す。
import { PAGE } from './engine/dsp.js?v=f87c896f'; import { wavHead } from './io-worker-head.js?v=f87c896f';
import { analyze } from './engine/analysis.js?v=f87c896f'; import { Splitter, PARTS } from './engine/split.js?v=f87c896f'; import { SOUNDS, makeSound } from './engine/sampler.js?v=f87c896f';

const files = new Map(); let audio = null, sum = null, tape = null;
function record(data) {                                     // 5秒ごとに長さを書き直す。途中でアプリが落ちても、そこまでは聴ける
  if (!tape || tape.full) return; const a = new Uint8Array(data); if (tape.h.write(a, { at: 44 + tape.n }) !== a.length) { tape.full = true; postMessage({ t: 'recfull' }); return; } tape.n += a.length; if (++tape.k % 30 === 0) { tape.h.write(wavHead(tape.n), { at: 0 }); tape.h.flush(); }
}
async function dir(path, create = true) { let d = await navigator.storage.getDirectory(); for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create }); return d; }
async function write(path, name, chunks) {                 // 書き終わるまでは仮の名前。途中で止まっても壊れた曲を残さない
  const h = await (await dir(path)).getFileHandle(name, { create: true }), a = await h.createSyncAccessHandle();
  try { a.truncate(0); let at = 0; for (const c of chunks) { const n = a.write(c, { at }); if (n !== c.byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); at += n; } a.flush(); return at; } finally { a.close(); }
}
async function file(id, part) { const k = `${id}/${part}`; if (!files.has(k)) files.set(k, (await (await dir(`pcm/${id}`, false)).getFileHandle(`${part}.i16`)).getFile()); return files.get(k); }
function* toPages(L, R) { for (let s = 0; s < L.length; s += PAGE) { const a = new Int16Array(PAGE * 2), n = Math.min(PAGE, L.length - s); for (let k = 0; k < n; k++) { a[k * 2] = Math.max(-1, Math.min(1, L[s + k])) * 32767; a[k * 2 + 1] = Math.max(-1, Math.min(1, R[s + k])) * 32767; } yield a; } }

async function servePage(m) {
  const at = m.n * PAGE * 4;
  try { const data = await Promise.all(m.parts.map(async (p) => (await file(m.id, p)).slice(at, at + PAGE * 4).arrayBuffer())); audio.postMessage({ i: m.i, token: m.token, n: m.n, data }, data); }
  catch (e) { files.clear(); postMessage({ t: 'ioerror', i: m.i, id: m.id, message: String(e?.message || e) }); }
}
const jobs = {
  async port({ port }) { audio = port; audio.onmessage = (e) => servePage(e.data); },
  async save({ id, L, R }) {
    const l = new Float32Array(L), r = R ? new Float32Array(R) : l; let bytes;
    try { bytes = await write(`pcm/${id}`, 'mix.i16', toPages(l, r)); } catch (e) { await jobs.remove({ id }); throw e; }
    const a = analyze(l, r); await write('peaks', `${id}.u8`, [a.peaks]);
    return { bpm: a.bpm, firstBeat: a.firstBeat, confidence: a.confidence, gain: a.gain, frames: l.length, bytes };
  },
  async peaks({ id }) { return (await (await (await dir('peaks')).getFileHandle(`${id}.u8`)).getFile()).arrayBuffer(); },
  async remove({ id }) { for (const k of [...files.keys()]) if (k.startsWith(id)) files.delete(k); try { await (await dir('pcm')).removeEntry(id, { recursive: true }); } catch {} try { await (await dir('peaks')).removeEntry(`${id}.u8`); } catch {} return true; },
  async split({ id, frames }) {                             // 曲を少しずつ読み、4つに分けて書く。全部をメモリに広げない
    const src = await (await (await dir(`pcm/${id}`, false)).getFileHandle('mix.i16')).getFile(), d = await dir(`pcm/${id}`), hs = [], at = [0, 0, 0, 0];
    try {
      for (const p of PARTS) { const h = await (await d.getFileHandle(`${p}.i16`, { create: true })).createSyncAccessHandle(); hs.push(h); h.truncate(0); }
      const buf = new Int16Array(PAGE * 2); let fill = 0; const bufs = PARTS.map(() => new Int16Array(PAGE * 2));
      const flush = () => { bufs.forEach((b, p) => { const c = fill === buf.length ? b : b.subarray(0, fill), n = hs[p].write(c, { at: at[p] }); if (n !== c.byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); at[p] += n; }); fill = 0; };
      const sp = new Splitter((o) => { for (let i = 0; i < o[0][0].length; i++) { for (let p = 0; p < 4; p++) { bufs[p][fill] = Math.max(-32768, Math.min(32767, Math.round(o[p][0][i] * 32767))); bufs[p][fill + 1] = Math.max(-32768, Math.min(32767, Math.round(o[p][1][i] * 32767))); } fill += 2; if (fill === buf.length) flush(); } });
      for (let i = 0; i < frames; i += PAGE) { const n = Math.min(PAGE, frames - i), a = new Int16Array(await src.slice(i * 4, (i + n) * 4).arrayBuffer()), L = new Float32Array(n), R = new Float32Array(n); for (let k = 0; k < n; k++) { L[k] = a[k * 2] / 32767; R[k] = a[k * 2 + 1] / 32767; } sp.push(L, R); postMessage({ t: 'split', id, v: (i + n) / frames }); }
      sp.end(); if (fill) flush(); while (at.some((v) => v % (PAGE * 4))) hs.forEach((h, p) => { const pad = (PAGE * 4 - (at[p] % (PAGE * 4))) % (PAGE * 4); if (pad) { h.write(new Uint8Array(pad), { at: at[p] }); at[p] += pad; } });
      hs.forEach((h) => h.flush());
    } finally { hs.forEach((h) => h.close()); } return PARTS;
  },
  async sounds() { return SOUNDS.map(([k, name]) => ({ id: k, name, L: makeSound(k) })); },
  async part({ id, part, L, R }) {                          // Mac で分けた曲：1つずつ書きながら、足して元の曲を作る
    const l = new Float32Array(L), r = R ? new Float32Array(R) : l; try { await write(`pcm/${id}`, `${part}.i16`, toPages(l, r)); } catch (e) { sum = null; await jobs.remove({ id }); throw e; }
    if (!sum || sum.id !== id) sum = { id, l: new Float32Array(l.length), r: new Float32Array(l.length) }; const n = Math.min(sum.l.length, l.length); for (let i = 0; i < n; i++) { sum.l[i] += l[i]; sum.r[i] += r[i]; } return true;
  },
  async mixdown({ id }) { const s = sum; sum = null; return jobs.save({ id, L: s.l.buffer, R: s.r.buffer }); },
  async unsplit({ id }) { for (const k of [...files.keys()]) if (k.startsWith(id)) files.delete(k); const d = await dir(`pcm/${id}`); for (const p of PARTS) try { await d.removeEntry(`${p}.i16`); } catch {} return true; },
  async recStart({ id }) { tape = { id, n: 0, k: 0, h: await (await (await dir('rec')).getFileHandle(`${id}.wav`, { create: true })).createSyncAccessHandle() }; tape.h.truncate(0); tape.h.write(wavHead(0), { at: 0 }); return true; },
  async recEnd() { const t = tape; tape = null; if (!t) return null; t.h.write(wavHead(t.n), { at: 0 }); t.h.flush(); t.h.close(); return { id: t.id, bytes: t.n, frames: t.n / 4, full: !!t.full }; },
  async recFile({ id }) { return (await (await dir('rec', false)).getFileHandle(`${id}.wav`)).getFile(); },
  async recDel({ id }) { await (await dir('rec')).removeEntry(`${id}.wav`); return true; },
  async list() { const out = []; for await (const k of (await dir('pcm')).keys()) out.push(k); return out; },
};
onmessage = async ({ data: m }) => { if (m.t === 'rec') return record(m.data); try { const v = await jobs[m.t](m); postMessage({ re: m.re, ok: true, v }, v instanceof ArrayBuffer ? [v] : []); } catch (e) { postMessage({ re: m.re, ok: false, name: e?.name, message: String(e?.message || e) }); } };
