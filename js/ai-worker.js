// AI で声と伴奏を分ける係。親＝曲を読み、計算を頼み、書く。子＝計算だけ（t:'net' を受け取った係）。計算が何分も続くので、曲を鳴らす係とは別にしてある
import { dir, hire, write } from './io-worker-head.js?v=6143b439'; import { stems, plan } from './engine/stems.js?v=6143b439'; import { Net } from './engine/net.js?v=6143b439'; import { Quick } from './engine/quick.js?v=6143b439'; import { gauge } from './engine/simd.js?v=6143b439'; import { PARTS } from './engine/split.js?v=6143b439';
export const AI = { fine: { file: 'fine-22fb4303.bin', size: 53169344, sha: '22fb4303aff66f484691bb190d26e0202b545143bbbaad06d7ce96024ffc167d' }, fast: { file: 'fast-ae91f727.bin', size: 39848144, sha: 'ae91f727ecab7b9f267e6e619886850ed47b39060540ed90bc8104527b2fadba' } };
const SIZE = { fine: [343980, 34398], fast: [524288, 32768] };                                     // 1回の長さと、となりと重ねる長さ（44.1kHz）
// --- 子 ---
let net = null, bad = null, slow = 0, at = 0, step = 0; const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const rest = async () => { postMessage({ t: 'tick', v: ++step }); const d = performance.now() - at; await nap(slow ? d * slow : 0); at = performance.now(); };      // 合間に少し休む。古い機種で曲を鳴らしている間は、長めに休む
// --- 親 ---
let kids = [], stop = null;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const packed = self.location.protocol === 'djstudio:';                                               // Mac アプリの中では、AI の数字も最初からアプリに入っている
const kept = async (how) => { const { file, size } = AI[how]; try { const f = await (await (await dir('ai')).getFileHandle(file)).getFile(); return f.size === size ? f : null; } catch { return null; } };      // もう端末の中にあるか
async function model(how, id) {                              // AI の数字は、はじめの1回だけネットから取り、端末の中に置く。あとは電波が無くても使える
  const { file, size, sha } = AI[how], f = packed ? null : await kept(how); if (f) return new Uint8Array(await f.arrayBuffer());
  const no = () => Object.assign(new Error(`分けるためのデータ（${Math.round(size / 1e6)}MB）がまだ入っていません。ネットにつながる所で、設定の「電波が無い時の準備」から入れてください`), { name: 'NoNet' }), a = new Uint8Array(size); let n = 0, r; try { r = await fetch(new URL(`../ai/${file}`, import.meta.url)); } catch { throw no(); } if (!r.ok) throw no();
  const g = r.body.getReader(); try { for (;;) { const { done, value } = await g.read(); if (done) break; if (n + value.length > size) throw 0; a.set(value, n); n += value.length; if (stop) throw stop; postMessage({ t: 'split', id, get: n / size }); } } catch (e) { g.cancel().catch(() => {}); throw e?.name === 'Stop' ? e : no(); }
  if (n !== size || (crypto.subtle && hex(await crypto.subtle.digest('SHA-256', a)) !== sha)) throw new Error('分けるためのデータが途中で壊れました。もう一度ためしてください'); if (packed) return a; const d = await dir('ai'); for await (const k of d.keys()) if (k !== file && k.startsWith(`${how}-`)) await d.removeEntry(k); await write('ai', file, [a]); return a;
}
const jobs = {
  async gauge() { return gauge(); },
  async have() { return packed ? { fine: true, fast: true } : { fine: !!(await kept('fine')), fast: !!(await kept('fast')) }; },
  async fetch({ how }) { stop = null; if (!(await kept(how))) await model(how, how); return true; },      // 分ける前に、データだけ先に入れておく
  async cut({ id, frames, how, from, many }) {               // from＝前に途中まで分けてあれば、続きの回
    stop = null; const names = PARTS.map((p) => `${p}-${how}.i16`), d = await dir(`pcm/${id}`), src = await (await d.getFileHandle('mix.i16')).getFile(), [seg, lap] = SIZE[how], bytes = await model(how, id), ticks = new Map(); let n = 0, all = plan(frames, seg, lap).n, end, busy = null; const halt = new Promise((_, no) => (end = no)); halt.catch(() => {});
    if (from) for (const f of names) try { if (!(await (await d.getFileHandle(f)).getFile()).size) from = 0; } catch { from = 0; }
    try {
      for (let k = 0; k < many; k++) { const w = hire(self.location.href), q = { w, busy: null }; w.onmessage = ({ data: m }) => { if (m.t === 'tick') { ticks.set(k, m.v); postMessage({ t: 'split', id, v: Math.min(1, (n + [...ticks.values()].reduce((a, b) => a + Math.min(0.95, b / (how === 'fine' ? 20 : 8)), 0)) / all) }); return; } const b = q.busy; q.busy = null; ticks.delete(k); m.out ? b.ok(m.out) : b.no(new Error(m.message)); }; w.onerror = (e) => end(new Error(e.message || 'メモリが足りません')); kids.push(q); }
      cancel = () => end(stop); if (stop) throw stop; await Promise.race([halt, Promise.all(kids.map((q) => q.w.ready))]); kids.forEach((q, k) => q.w.postMessage({ t: 'net', how, bytes }, k === many - 1 ? [bytes.buffer] : [])); const free = [...kids], line = [];
      const calc = async (L, R) => { const q = free.pop() || (await new Promise((ok) => line.push(ok))); try { return await new Promise((ok, no) => { q.busy = { ok, no }; q.w.postMessage({ t: 'calc', L, R }, [L.buffer, R.buffer]); }); } finally { const f = line.shift(); f ? f(q) : free.push(q); } };
      const read = async (p, c) => { const o = new Int16Array(c * 2), s = Math.max(0, p), e = Math.min(frames, p + c); if (e > s) o.set(new Int16Array(await src.slice(s * 4, e * 4).arrayBuffer()), (s - p) * 2); return o; };
      // 1回ごとに開いて、書いて、閉じる。途中でアプリが閉じても、そこまでは残る
      const put = async (p, out) => { for (const [k, f] of names.entries()) { const h = await (await d.getFileHandle(f, { create: true })).createSyncAccessHandle(); try { if (!p) await h.truncate(0); if (h.write(out[k], { at: p * 4 }) !== out[k].byteLength) throw Object.assign(new Error('空きが足りません'), { name: 'QuotaExceededError' }); await h.flush(); } finally { await h.close(); } } };
      await Promise.race([halt, stems({ frames, seg, lap, from, ahead: many, read, calc, write: async (p, o) => { if (stop) throw stop; await (busy = put(p, o)); }, step: (k) => { n = k; postMessage({ t: 'split', id, v: k / all, k }); } })]);
      const full = (await (await d.getFileHandle('mix.i16')).getFile()).size, pad = full - frames * 4; if (pad > 0) await put(frames, names.map(() => new Uint8Array(pad))); return names.map((f) => f.slice(0, -4));
    } finally { cancel = null; for (const q of kids) q.w.terminate(); kids = []; await busy?.catch(() => {}); }      // 書いている途中なら、書き終わるのを待ってから終わる
  },
};
let cancel = null;
onmessage = async ({ data: m }) => {
  if (m.t === 'net') { try { net = new (m.how === 'fine' ? Net : Quick)(m.bytes); } catch (e) { bad = e instanceof RangeError ? new Error('メモリが足りません。ほかのアプリを閉じてから、もう一度ためしてください') : e; } return; }
  if (m.t === 'calc') { step = 0; at = performance.now(); try { if (bad) throw bad; const out = await net.run(m.L, m.R, rest); postMessage({ out }, out.flat().map((x) => x.buffer)); } catch (e) { postMessage({ message: String(e?.message || e) }); } return; }
  if (m.t === 'pace') { slow = m.v; for (const q of kids) q.w.postMessage(m); return; }
  if (m.t === 'stop') { stop = Object.assign(new Error('やめました'), { name: 'Stop' }); cancel?.(); return; }
  try { postMessage({ re: m.re, ok: true, v: await jobs[m.t](m) }); } catch (e) { postMessage({ re: m.re, ok: false, name: e?.name, message: String(e?.message || e) }); }
};
postMessage({ t: 'hi' });      // 始まった知らせ（hire が待っている）
