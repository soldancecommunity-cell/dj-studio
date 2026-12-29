// 読み書き係：曲を端末の中にしまい、解析し、鳴らす分だけ断片で渡す。
import { PAGE } from './engine/dsp.js?v=62129c9e'; import { wavHead } from './io-worker-head.js?v=62129c9e';
import { index, pcm } from './engine/long.js?v=62129c9e'; import { analyze, LongScan } from './engine/analysis.js?v=62129c9e'; import { Splitter, PARTS } from './engine/split.js?v=62129c9e'; import { SOUNDS, makeSound } from './engine/sampler.js?v=62129c9e';

const files = new Map(); let audio = null, sum = null, tape = null;
function record(data) {                                     // 5秒ごとに長さを書き直す。途中でアプリが落ちても、そこまでは聴ける
  if (!tape || tape.full) return; const a = new Uint8Array(data); if (tape.h.write(a, { at: 44 + tape.n }) !== a.length) { tape.full = true; postMessage({ t: 'recfull' }); return; } tape.n += a.length; if (++tape.k % 30 === 0) { tape.h.write(wavHead(tape.n), { at: 0 }); tape.h.flush(); }
}
async function dir(path, create = true) { let d = await navigator.storage.getDirectory(); for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create }); return d; }
async function write(path, name, chunks) {                 // 書き終わるまでは仮の名前。途中で止まっても壊れた曲を残さない
  const h = await (await dir(path)).getFileHandle(name, { create: true }), a = await h.createSyncAccessHandle();      // 古い Safari では truncate・flush・close の返事を待つ必要がある
  try { await a.truncate(0); let at = 0; for await (const c of chunks) { const n = a.write(c, { at }); if (n !== c.byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); at += n; } await a.flush(); return at; } finally { await a.close(); }
}
async function file(id, part) { const k = `${id}/${part}`; if (!files.has(k)) files.set(k, (await (await dir(`pcm/${id}`, false)).getFileHandle(`${part}.i16`)).getFile()); return files.get(k); }
function* toPages(L, R) { for (let s = 0; s < L.length; s += PAGE) { const a = new Int16Array(PAGE * 2), n = Math.min(PAGE, L.length - s); for (let k = 0; k < n; k++) { a[k * 2] = Math.max(-1, Math.min(1, L[s + k])) * 32767; a[k * 2 + 1] = Math.max(-1, Math.min(1, R[s + k])) * 32767; } yield a; } }

// 長い音源は、鳴らす所の約12秒分だけを画面の側で広げてもらい（need → got）、ここで断片に切って渡す。使ったばかりの8個は手元に残す
const long = new Map(), waits = new Map(); let asked = 0, sum2 = null;
function part(id, k, m) {
  const g = long.get(id), have = g.have, near = m.at >= -2 && m.at <= 5, ask = (q) => postMessage({ t: 'need', id, k, q, near, at: m.at, f: m.f }); let p = have.get(k);
  if (p) { have.delete(k); if (near && waits.has(p.q)) ask(p.q); }                                  // キューの分として待っている所へ飛んだ時は、急ぎに変えてもらう
  else { const q = ++asked; p = new Promise((ok, no) => waits.set(q, { ok, no })); p.q = q; p.catch(() => { if (have.get(k) === p) have.delete(k); }); ask(q); }
  have.set(k, p); for (const [o, v] of have) { if (have.size <= 8) break; if (!waits.has(v.q)) have.delete(o); } return p;
}
async function longPage(m) {
  const g = long.get(m.id), a = new Int16Array(PAGE * 2), from = m.n * PAGE, to = Math.min(from + PAGE, g.frames);
  for (let i = from; i < to;) { const k = Math.floor(i / g.len), d = await part(m.id, k, m), s = i - k * g.len, c = Math.min(to - i, g.len - s); a.set(d.subarray(s * 2, (s + c) * 2), (i - from) * 2); i += c; } return a.buffer;
}
async function servePage(m) {
  if (long.has(m.id)) { try { const b = await longPage(m); audio.postMessage({ i: m.i, token: m.token, n: m.n, data: [b] }, [b]); } catch (e) { audio.postMessage({ i: m.i, token: m.token, n: m.n, data: null }); if (e?.name !== 'Late') postMessage({ t: 'ioerror', i: m.i, id: m.id, message: String(e?.message || e) }); } return; }
  const at = m.n * PAGE * 4;
  try { const data = await Promise.all(m.parts.map(async (p) => (await file(m.id, p)).slice(at, at + PAGE * 4).arrayBuffer())); audio.postMessage({ i: m.i, token: m.token, n: m.n, data }, data); }
  catch (e) { files.clear(); postMessage({ t: 'ioerror', i: m.i, id: m.id, message: String(e?.message || e) }); }
}
const jobs = {
  async port({ port }) { audio = port; audio.onmessage = (e) => servePage(e.data); },
  async save({ id, L, R, quick }) {
    const l = new Float32Array(L), r = R ? new Float32Array(R) : l; let bytes;
    try { bytes = await write(`pcm/${id}`, 'mix.i16', toPages(l, r)); } catch (e) { await jobs[quick ? 'squeeze' : 'remove']({ id }); throw e; }      // 広げ直しの失敗では、しまってある元のファイルは消さない
    if (quick) return { frames: l.length, bytes }; const a = analyze(l, r); await write('peaks', `${id}.u8`, [a.peaks]);
    return { bpm: a.bpm, firstBeat: a.firstBeat, confidence: a.confidence, gain: a.gain, frames: l.length, bytes };
  },
  // 長い音源：切り方の表を作る・届いた分から調べる・鳴らす準備・画面の側から届いた音を受け取る
  async index({ file }) { return index(file); },
  async scanOpen({ frames }) { sum2 = new LongScan(frames); return true; },
  async scan({ L, R }) { sum2.push(new Float32Array(L), R ? new Float32Array(R) : null); return true; },
  async scanEnd({ id }) { const { peaks, ...a } = sum2.end(); sum2 = null; await write('peaks', `${id}.u8`, [peaks]); return a; },
  async scanOff() { sum2 = null; return true; },
  async openLong({ id, frames, len }) { if (!long.has(id)) long.set(id, { frames, len, have: new Map() }); return true; },
  async shutLong({ id }) { long.delete(id); return true; },
  async got({ q, L, R, start, len, error, late }) { const w = waits.get(q); waits.delete(q); if (error) w.no(Object.assign(new Error(error), { name: late ? 'Late' : 'Error' })); else w.ok(pcm(new Float32Array(L), R ? new Float32Array(R) : null, start || 0, len)); return true; },
  async peaks({ id }) { return (await (await (await dir('peaks')).getFileHandle(`${id}.u8`)).getFile()).arrayBuffer(); },
  async remove({ id }) { for (const k of [...files.keys()]) if (k.startsWith(id)) files.delete(k); try { await (await dir('pcm')).removeEntry(id, { recursive: true }); } catch {} try { await (await dir('peaks')).removeEntry(`${id}.u8`); } catch {} for (const n of [id, `${id}.idx`]) try { await (await dir('src')).removeEntry(n); } catch {} return true; },
  // 小さくしまう：元のファイルを置く・取り出す・広げた音だけ片付ける
  async keep({ id, file }) { await write('src', id, (async function* () { for (let k = 0; k < file.size; k += 1 << 20) yield new Uint8Array(await file.slice(k, k + (1 << 20)).arrayBuffer()); })()); return true; },
  async source({ id }) { return (await (await dir('src')).getFileHandle(id)).getFile(); },
  async has({ id, bytes }) { try { return (await (await (await dir(`pcm/${id}`, false)).getFileHandle('mix.i16')).getFile()).size === bytes; } catch { return false; } },      // 大きさも見る。途中で落ちて半端に広がった曲は、広げ直す
  async squeeze({ id }) { for (const k of [...files.keys()]) if (k.startsWith(id)) files.delete(k); try { await (await dir('pcm')).removeEntry(id, { recursive: true }); } catch {} return true; },
  async split({ id, frames }) {                             // 曲を少しずつ読み、4つに分けて書く。全部をメモリに広げない
    const src = await (await (await dir(`pcm/${id}`, false)).getFileHandle('mix.i16')).getFile(), d = await dir(`pcm/${id}`), hs = [], at = [0, 0, 0, 0];
    try {
      for (const p of PARTS) { const h = await (await d.getFileHandle(`${p}.i16`, { create: true })).createSyncAccessHandle(); hs.push(h); await h.truncate(0); }
      const buf = new Int16Array(PAGE * 2); let fill = 0; const bufs = PARTS.map(() => new Int16Array(PAGE * 2));
      const flush = () => { bufs.forEach((b, p) => { const c = fill === buf.length ? b : b.subarray(0, fill), n = hs[p].write(c, { at: at[p] }); if (n !== c.byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); at[p] += n; }); fill = 0; };
      const sp = new Splitter((o) => { for (let i = 0; i < o[0][0].length; i++) { for (let p = 0; p < 4; p++) { bufs[p][fill] = Math.max(-32768, Math.min(32767, Math.round(o[p][0][i] * 32767))); bufs[p][fill + 1] = Math.max(-32768, Math.min(32767, Math.round(o[p][1][i] * 32767))); } fill += 2; if (fill === buf.length) flush(); } });
      for (let i = 0; i < frames; i += PAGE) { const n = Math.min(PAGE, frames - i), a = new Int16Array(await src.slice(i * 4, (i + n) * 4).arrayBuffer()), L = new Float32Array(n), R = new Float32Array(n); for (let k = 0; k < n; k++) { L[k] = a[k * 2] / 32767; R[k] = a[k * 2 + 1] / 32767; } sp.push(L, R); postMessage({ t: 'split', id, v: (i + n) / frames }); }
      sp.end(); if (fill) flush(); while (at.some((v) => v % (PAGE * 4))) hs.forEach((h, p) => { const pad = (PAGE * 4 - (at[p] % (PAGE * 4))) % (PAGE * 4); if (pad) { h.write(new Uint8Array(pad), { at: at[p] }); at[p] += pad; } });
      for (const h of hs) await h.flush();
    } finally { for (const h of hs) await h.close(); } return PARTS;
  },
  async sounds() { return SOUNDS.map(([k, name]) => ({ id: k, name, L: makeSound(k) })); },
  async part({ id, part, L, R, quick }) {                          // Mac で分けた曲：1つずつ書きながら、足して元の曲を作る
    const l = new Float32Array(L), r = R ? new Float32Array(R) : l; try { await write(`pcm/${id}`, `${part}.i16`, toPages(l, r)); } catch (e) { sum = null; await jobs[quick ? 'squeeze' : 'remove']({ id }); throw e; }
    if (!sum || sum.id !== id) sum = { id, l: new Float32Array(l.length), r: new Float32Array(l.length) }; const n = Math.min(sum.l.length, l.length); for (let i = 0; i < n; i++) { sum.l[i] += l[i]; sum.r[i] += r[i]; } return true;
  },
  async mixdown({ id, quick }) { const s = sum; sum = null; return jobs.save({ id, quick, L: s.l.buffer, R: s.r.buffer }); },
  async unsplit({ id }) { for (const k of [...files.keys()]) if (k.startsWith(id)) files.delete(k); const d = await dir(`pcm/${id}`); for (const p of PARTS) try { await d.removeEntry(`${p}.i16`); } catch {} return true; },
  async recStart({ id }) { tape = { id, n: 0, k: 0, h: await (await (await dir('rec')).getFileHandle(`${id}.wav`, { create: true })).createSyncAccessHandle() }; await tape.h.truncate(0); tape.h.write(wavHead(0), { at: 0 }); return true; },
  async recEnd() { const t = tape; tape = null; if (!t) return null; t.h.write(wavHead(t.n), { at: 0 }); await t.h.flush(); await t.h.close(); return { id: t.id, bytes: t.n, frames: t.n / 4, full: !!t.full }; },
  async recFile({ id }) { return (await (await dir('rec', false)).getFileHandle(`${id}.wav`)).getFile(); },
  async recDel({ id }) { await (await dir('rec')).removeEntry(`${id}.wav`); return true; },
  async list() { const out = []; for await (const k of (await dir('pcm')).keys()) out.push(k); return out; },
};
onmessage = async ({ data: m }) => { if (m.t === 'rec') return record(m.data); try { const v = await jobs[m.t](m); postMessage({ re: m.re, ok: true, v }, v instanceof ArrayBuffer ? [v] : []); } catch (e) { postMessage({ re: m.re, ok: false, name: e?.name, message: String(e?.message || e) }); } };
