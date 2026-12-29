// 画面と音の係のあいだ。画面はここだけを呼ぶ。
import * as store from './store.js'; import { piece, pieces, pieceLen, slip } from './engine/long.js?v=1b166d44'; import { partAt } from './engine/analysis.js?v=1b166d44';
const SR = 48000;
export async function unzip(file) {                          // 圧縮していない zip だけを読む（Mac の道具が作る形）
  const b = new DataView(await file.arrayBuffer()), out = {}; let e = b.byteLength - 22; while (e >= 0 && b.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('この zip は読めませんでした。');
  let p = b.getUint32(e + 16, true); for (let k = b.getUint16(e + 10, true); k > 0; k--) { const m = b.getUint16(p + 10, true), n = b.getUint32(p + 24, true), l = b.getUint16(p + 28, true), at = b.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(b.buffer, p + 46, l)); if (m !== 0) throw new Error('この zip は読めませんでした。'); const s = at + 30 + b.getUint16(at + 26, true) + b.getUint16(at + 28, true); out[name] = new Blob([new Uint8Array(b.buffer, s, n)]); p += 46 + l + b.getUint16(p + 30, true) + b.getUint16(p + 32, true); } return out;
}
const PARTS = ['voice', 'drums', 'bass', 'other'], OPEN = 6, LONG = 600;      // OPEN＝小さくしまう時に広げておく曲の数、LONG＝これより長い音源は、広げずに少しずつ流す（秒）
const seconds = (file) => new Promise((ok) => { const a = new Audio(), u = URL.createObjectURL(file), end = (v) => { clearTimeout(t); URL.revokeObjectURL(u); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); ok(v); }, t = setTimeout(() => end(0), 3000); a.preload = 'metadata'; a.onloadedmetadata = () => end(a.duration || 0); a.onerror = () => end(0); a.src = u; });
export const audio = {
  ctx: null, node: null, io: null, heavy: null, splitting: new Map(), ready: false, listeners: new Set(), last: null, lastAt: 0,
  tracks: [null, null], parts: [['mix'], ['mix']], token: 0, jobs: new Map(), jobN: 0,

  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); },
  emit(m) { for (const f of this.listeners) f(m); },
  worker() {                                        // 読み書き係は、音を出す前から使える（取り込みのため）
    return (this.io ||= this.spawn());
  },
  spawn() {
    const w = new Worker(new URL('./io-worker.js?v=1b166d44', import.meta.url), { type: 'module' });
    w.onmessage = ({ data: m }) => { if (m.re) { const j = this.jobs.get(m.re); this.jobs.delete(m.re); m.ok ? j.ok(m.v) : j.no(Object.assign(new Error(m.message), { name: m.name })); } else if (m.t === 'need') this.need(w, m); else this.emit(m); };
    w.onerror = (e) => { for (const j of this.jobs.values()) j.no(new Error(e.message || '読み書き係が止まりました')); this.jobs.clear(); if (w === this.heavy) this.heavy = null; }; return w;
  },
  // 時間のかかる計算は別の係に任せる。演奏中の曲を読む係を待たせない
  job(t, m = {}, move = []) { const re = ++this.jobN, w = t.startsWith('rec') ? (this.tape ||= this.spawn()) : ['save', 'split', 'sounds', 'part', 'mixdown', 'keep', 'index', 'scanOpen', 'scan', 'scanEnd', 'scanOff'].includes(t) ? (this.heavy ||= this.spawn()) : this.worker(); return new Promise((ok, no) => { this.jobs.set(re, { ok, no }); w.postMessage({ t, re, ...m }, move); }); },
  async split(track) {
    if (track.long) throw new Error('長い音源は分けられません。分けたい所だけを切り出して入れてください'); if (this.splitting.has(track.id)) return; const need = track.frames * 16 * 1.05, est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - est.usage < need) throw new Error(`空きが足りません。あと ${Math.ceil((need - est.quota + est.usage) / 1e6)}MB 必要です。`);
    this.splitting.set(track.id, 0); try { const parts = await this.job('split', { id: track.id, frames: track.frames }); for (const part of parts) await store.put('stems', { trackId: track.id, part, how: 'easy' }); [0, 1].forEach((i) => { if (this.tracks[i]?.id === track.id) { this.parts[i] = parts; this.send('parts', i, { id: track.id, token: ++this.token, parts }); } }); } finally { this.splitting.delete(track.id); }
  },
  recording: null,
  async record() {                                   // もう一度呼ぶと止めて保存する
    if (this.recording) { const r = this.recording, done = new Promise((ok) => (this.recDone = ok)); this.send('rec', 0, { on: false }); await Promise.race([done, new Promise((ok) => setTimeout(ok, 1500))]); this.recording = null; const f = await this.job('recEnd'); if (!f?.frames) { if (f) await this.job('recDel', { id: r.id }); return null; } const v = { id: r.id, at: r.at, frames: f.frames, bytes: f.bytes, name: new Date(r.at).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }; await store.put('recordings', v); return v; }
    await this.start(); const id = crypto.randomUUID(); await this.job('recStart', { id }); this.recording = { id, at: Date.now(), t0: this.ctx.currentTime }; this.send('rec', 0, { on: true }); return true;
  },
  async unsplit(id) { if (this.tracks.some((t) => t?.id === id)) throw new Error('デッキにのっている曲は変えられません。先にほかの曲をのせてください。'); for (const s of await store.by('stems', 'trackId', id)) await store.del('stems', [id, s.part]); await this.job('unsplit', { id }); },
  async sounds() { const own = await store.all('samples'); this.pads = await this.job('sounds'); for (const o of own) { const p = this.pads[o.pad]; if (p) Object.assign(p, { name: o.name, L: o.L, R: o.R, own: true }); } this.pads.forEach((p, k) => this.send('sound', 0, { id: k, L: p.L, R: p.R })); this.emit({ t: 'sounds' }); },
  async setSound(k, file) { let b; try { b = await new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, SR).decodeAudioData(await file.arrayBuffer()); } catch { throw new Error('この音は読めませんでした'); } const n = Math.min(b.length, SR * 30), L = b.getChannelData(0).slice(0, n), R = b.numberOfChannels > 1 ? b.getChannelData(1).slice(0, n) : L, name = file.name.replace(/\.[^.]+$/, '').slice(0, 24); await store.put('samples', { id: `pad${k}`, pad: k, name, L, R }); Object.assign(this.pads[k], { name, L, R, own: true }); this.send('sound', 0, { id: k, L, R }); this.emit({ t: 'sounds' }); },

  async start() {                                   // iPhone は、指でさわった時にしか音を始められない
    // 指を置いた時に許されない端末（iPad）では、離した時にもう一度頼む。頼んだ返事は待たない（返ってこないことがある）
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    if (this.ready) return; if (this.starting) return this.starting;
    return (this.starting = (async () => {
      const C = window.AudioContext || window.webkitAudioContext;
      if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch {}   // 消音スイッチが入っていても鳴らす
      this.ctx = new C({ sampleRate: SR, latencyHint: 512 / SR });      // 音の余裕は約0.01秒。いちばん小さくすると、古い iPad で重い瞬間に音が途切れる
      this.ctx.resume().catch(() => {});
      await this.ctx.audioWorklet.addModule(new URL('./engine/worklet.js?v=1b166d44', import.meta.url));
      this.node = new AudioWorkletNode(this.ctx, 'dj', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.port.onmessage = ({ data }) => { if (data.t === 'rec') { if (data.data.byteLength) this.tape.postMessage({ t: 'rec', data: data.data }, [data.data]); if (data.end) this.recDone?.(); return; } if (data.t === 'state') { this.last = data; this.lastAt = performance.now(); this.regrid(); } this.emit(data); };
      this.node.onprocessorerror = () => this.emit({ t: 'stopped' });
      this.node.connect(this.ctx.destination);
      const c = new MessageChannel(); this.node.port.postMessage({ t: 'io', port: c.port1 }, [c.port1]); this.worker().postMessage({ t: 'port', re: 0, port: c.port2 }, [c.port2]);
      this.ctx.onstatechange = () => this.emit({ t: 'ctx', state: this.ctx.state });
      this.ready = true; this.emit({ t: 'ready' });
    })().catch((e) => { this.starting = null; throw e; }));
  },
  send(t, i, m = {}) { this.node?.port.postMessage({ t, i, ...m }); },

  // 今の位置。音の係の知らせは約16ミリ秒ごとなので、間は速さから補う
  pos(i) {
    const s = this.last?.d[i]; if (!s) return 0; if (!s.rate || this.ctx.state !== 'running') return s.pos;     // rate＝今の本当の速さ。止まりかけ・こすっている時も合う
    let p = Math.max(0, s.pos + (Math.min(120, performance.now() - this.lastAt) / 1000) * SR * s.rate);
    if (s.loop && p >= s.loop[1] && s.pos < s.loop[1]) p = s.loop[0] + ((p - s.loop[0]) % (s.loop[1] - s.loop[0])); const all = this.tracks[i]?.frames; if (s.repeat && s.playing && all && p >= all) p %= all; return p;
  },
  async load(i, track) {
    await this.start(); await this.ensure(track);
    const [cues, stems] = await Promise.all([store.by('cues', 'trackId', track.id), store.by('stems', 'trackId', track.id)]), set = cues.find((c) => c.n === 0)?.pos ?? null;
    this.tracks[i] = track; this.zone[i] = -1; for (const id of [...this.long.keys()]) if (!this.tracks.some((x) => x?.id === id)) { this.long.delete(id); this.job('shutLong', { id }); } const pins = cues.map((c) => c.pos);
    this.send('load', i, { id: track.id, token: ++this.token, frames: track.frames, parts: this.parts[i] = stems.length === 4 ? ['voice', 'drums', 'bass', 'other'] : ['mix'], bpm: track.bpm, firstBeat: track.firstBeat, set, pins });
    this.send('gain', i, { v: track.gain ?? 1 }); if (track.src) store.put('tracks', Object.assign(track, { usedAt: Date.now() })).then(() => this.trim()).catch(() => {}); return cues;
  },
  // 曲のしまい方：ふつうは広げた音（4分で約46MB）を置いておく。small（小さくしまう）の時は元のファイルを置き、最近使った曲だけ広げておく
  small: null, opening: new Map(), thrifty() { return this.small ?? !navigator.storage?.estimate; },      // estimate が無い＝iPadOS 16 までの古い機種
  async import(file, step = () => {}) {
    const mark = `${file.name}|${file.size}|${file.lastModified}`, known = (await store.all('tracks')).find((t) => t.mark === mark); if (known) return { track: known, known: true };
    const zip = /\.zip$/i.test(file.name), id = crypto.randomUUID(); step('読み込み中');
    this.opening.set(id, null);
    try {
      const x = zip ? null : await this.job('index', { file }).catch(() => null), sec = x ? x.frames / SR : zip ? 0 : await seconds(file), far = sec > (this.thrifty() ? LONG * 0.7 : LONG); if (far && !x && sec > LONG * (this.thrifty() ? 1 : 1.5)) throw Object.assign(new Error('この形式の長い音源は入れられません。MP3・M4A・WAV のどれかに変えてから入れてください。'), { name: 'Unreadable' });
      const { info, ...a } = far && x ? await this.takeLong(id, file, x, step) : await this.room(() => this.unpack(id, file, zip, step)), base = file.name.replace(/\.[^.]+$/, ''), m = base.match(/^(.+?)\s+[-–]\s+(.+)$/);
      const track = { id, mark, name: zip ? String(info.name || base).slice(0, 200) : m ? m[2] : base, artist: zip ? String(info.artist || '').slice(0, 200) : m ? m[1] : '', addedAt: Date.now(), usedAt: Date.now(), ...a };
      if (!a.long && this.thrifty() && file.size < a.frames * (zip ? 20 : 4) * 0.6) { await this.room(() => this.job('keep', { id, file })); Object.assign(track, { src: file.size, zip }); }
      await store.put('tracks', track); if (zip) for (const part of PARTS) await store.put('stems', { trackId: id, part, how: 'ai' }); return { track, known: false };
    } catch (e) { await this.job('remove', { id }); throw e; } finally { this.opening.delete(id); await this.trim().catch(() => {}); }
  },
  // ファイルを広げて端末の中に置く。zip は Mac の道具で分けた曲（4つの音）。4つを足した物を元の曲として使うので、ずれない。quick＝前に調べた曲（BPM などは調べ直さない）
  async unpack(id, file, zip, step = () => {}, quick = false) {
    const O = window.OfflineAudioContext || window.webkitOfflineAudioContext, open = async (f) => new O(2, 1, SR).decodeAudioData(await f.arrayBuffer()), cut = (b) => { const L = b.getChannelData(0).slice().buffer, R = b.numberOfChannels > 1 ? b.getChannelData(1).slice().buffer : null; return [{ L, R }, R ? [L, R] : [L]]; };
    if (zip) {
      const z = await unzip(file); if (!PARTS.every((p) => z[`${p}.m4a`])) throw Object.assign(new Error('DJ studio 用に分けた曲ではありません。'), { name: 'Unreadable' });
      for (const [k, p] of PARTS.entries()) { step(`分けた音を入れています ${k + 1}／4`); const [d, move] = cut(await open(z[`${p}.m4a`])); await this.job('part', { id, part: p, quick, ...d }, move); }
      step('BPMを調べています'); return { ...(await this.job('mixdown', { id, quick })), info: z['info.json'] ? JSON.parse(await z['info.json'].text()) : {} };
    }
    let buf; try { buf = await open(file); } catch { throw Object.assign(new Error('この曲は読めませんでした。形式が合わないか、コピーが禁止されている曲です。'), { name: 'Unreadable' }); }
    const need = buf.length * 4 * 1.1, est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - est.usage < need) throw Object.assign(new Error(`空きが足りません。あと ${Math.ceil((need - (est.quota - est.usage)) / 1e6)}MB 必要です。`), { name: 'QuotaExceededError' });
    step('BPMを調べています'); const [d, move] = cut(buf); buf = null; return this.job('save', { id, quick, ...d }, move);
  },
  async room(f) { try { return await f(); } catch (e) { if (e.name !== 'QuotaExceededError' || !this.thrifty()) throw e; await this.trim(1); return f(); } },      // 空きが足りなければ、広げた曲を片付けてもう一度だけ試す
  // 小さくしまった曲を、のせる前に広げる。もう広げてあれば何もしない
  async ensure(t) { if (t.long) return this.openLong(t); if (!t.src) return; const now = this.opening.get(t.id); if (now) return now; const run = (async () => { if (await this.job('has', { id: t.id, bytes: t.bytes })) return; try { await this.room(async () => this.unpack(t.id, await this.job('source', { id: t.id }), t.zip, undefined, true)); } catch (e) { await this.job('squeeze', { id: t.id }); throw e; } })(); this.opening.set(t.id, run); try { await run; } finally { this.opening.delete(t.id); } },
  // --- 長い音源（1時間のミックスなど）。元のファイルのまま置き、鳴らす所の約12秒だけをその場で広げる。何時間でも、使うメモリはほぼ同じ ---
  long: new Map(), zone: [-1, -1], asks: [], asking: false,
  async openLong(t) {
    if (!this.long.has(t.id)) { const [file, x] = await Promise.all([this.job('source', { id: t.id }), this.job('source', { id: `${t.id}.idx` }).then((f) => f.text()).then(JSON.parse)]); this.long.set(t.id, { file, x }); }
    await this.job('openLong', { id: t.id, frames: t.frames, len: pieceLen(this.long.get(t.id).x) });
  },
  async widen({ file, x }, k, tail) {
    const p = await piece(file, x, k), b = await (this.wide ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, SR)).decodeAudioData(p.data), l = b.getChannelData(0), r = b.numberOfChannels > 1 ? b.getChannelData(1) : null; let at = p.skip;
    if (tail) { const s = slip(tail, l, at, x.per); if (s) { x.shift[k] = s; at += s; } } if (l.length - at < p.len - x.per * 3) throw new Error('この音源は途中までしか読めませんでした'); const L = l.slice(at, at + p.len).buffer, R = r ? r.slice(at, at + p.len).buffer : null; return { m: { L, R, len: p.len }, move: R ? [L, R] : [L], tail: l.slice(at + p.len, at + p.len + 2048) };
  },
  // 順番：今鳴らす所 → その先 → キューや SET の所。すばやく位置を動かした時の、もう要らない分は見送る
  async need(w, m) {
    if (this.doing === m.q) return; const same = this.asks.find(([, q]) => q.q === m.q); if (!same) this.asks.push([w, m]); else if (!same[1].near || same[1].f < m.f) same[1] = m; this.asks.sort(([, a], [, b]) => a.near - b.near || (a.near ? a.f - b.f || Math.abs(b.at) - Math.abs(a.at) : b.f - a.f || b.at - a.at)); const near = this.asks.filter(([, q]) => q.near); for (const x of near.slice(0, Math.max(0, near.length - 4))) { this.asks.splice(this.asks.indexOf(x), 1); x[0].postMessage({ t: 'got', re: 0, q: x[1].q, error: 'late', late: true }); } if (this.asking) return; this.asking = true;
    try { while (this.asks.length) { const [o, q] = this.asks.pop(); this.doing = q.q; try { const g = this.long.get(q.id); if (!g) throw Object.assign(new Error('late'), { name: 'Late' }); const d = await this.widen(g, q.k); o.postMessage({ t: 'got', re: 0, q: q.q, ...d.m }, d.move); } catch (e) { o.postMessage({ t: 'got', re: 0, q: q.q, error: String(e?.message || e), late: e?.name === 'Late' }); } } } finally { this.asking = false; this.doing = 0; }
  },
  async takeLong(id, file, x, step) {
    step('端末に入れています'); await this.room(() => this.job('keep', { id, file })); await this.job('scanOpen', { frames: x.frames }); const n = pieces(x); let tail = null, wait = null;
    try { for (let k = 0; k < n; k++) { step(`長い音源を調べています ${Math.floor((100 * k) / n)}%（画面はこのままで）`); while (this.asking) await new Promise((ok) => setTimeout(ok, 15)); let d; try { d = await this.widen({ file, x }, k, tail); } catch (e) { throw Object.assign(new Error(`この音源は読めませんでした。形式が合わないか、途中で壊れています。`), { name: 'Unreadable', cause: e }); } tail = d.tail; await wait; wait = this.job('scan', d.m, d.move); wait.catch(() => {}); } } catch (e) { this.job('scanOff'); throw e; }
    await wait; const a = await this.job('scanEnd', { id }); await this.job('keep', { id: `${id}.idx`, file: new Blob([JSON.stringify(x)]) }); return { ...a, bytes: 0, src: file.size, long: true };
  },
  // BPMが途中で変わる音源では、今の位置の区間の拍に切り替える
  regrid() { for (const i of [0, 1]) { const t = this.tracks[i], s = this.last.d[i]; if (!t?.map || s.id !== t.id) continue; const k = partAt(t.map, s.pos); if (k === this.zone[i]) continue; this.zone[i] = k; Object.assign(t, { bpm: t.map[k].bpm, firstBeat: t.map[k].firstBeat }); this.send('grid', i, { bpm: t.bpm, firstBeat: t.firstBeat, live: true }); } },
  // 最近使った曲だけ広げたままにする。デッキの曲・この端末で声を分けた曲は残す（分け直しに時間がかかる）
  async trim(keep = OPEN) { if (!this.thrifty()) return; const [all, st, have] = await Promise.all([store.all('tracks'), store.all('stems'), this.job('list')]), easy = new Set(st.filter((x) => x.how === 'easy').map((x) => x.trackId)), on = new Set(have); let n = 0; for (const t of all.filter((x) => x.src && on.has(x.id) && !easy.has(x.id)).sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0))) { if (this.tracks.some((x) => x?.id === t.id) || this.opening.has(t.id) || this.splitting.has(t.id)) { n++; continue; } if (++n > keep) await this.job('squeeze', { id: t.id }); } },
  async used() { const [all, st, have] = await Promise.all([store.all('tracks'), store.all('stems'), this.job('list')]), on = new Set(have); return all.reduce((s, t) => s + (t.src || 0) + (on.has(t.id) ? t.frames * 4 * (1 + st.filter((x) => x.trackId === t.id).length) : 0), 0); },
  async remove(id) { if (this.tracks.some((t) => t?.id === id)) throw new Error('デッキにのっている曲は消せません。先にほかの曲をのせてください。'); await store.removeTrack(id); await this.job('remove', { id }); },
  peaks(id) { return this.job('peaks', { id }).then((b) => new Uint8Array(b)); },
};
