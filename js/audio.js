// 画面と音の係のあいだ。画面はここだけを呼ぶ。
import * as store from './store.js';
const SR = 48000;
export async function unzip(file) {                          // 圧縮していない zip だけを読む（Mac の道具が作る形）
  const b = new DataView(await file.arrayBuffer()), out = {}; let e = b.byteLength - 22; while (e >= 0 && b.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('この zip は読めませんでした。');
  let p = b.getUint32(e + 16, true); for (let k = b.getUint16(e + 10, true); k > 0; k--) { const m = b.getUint16(p + 10, true), n = b.getUint32(p + 24, true), l = b.getUint16(p + 28, true), at = b.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(b.buffer, p + 46, l)); if (m !== 0) throw new Error('この zip は読めませんでした。'); const s = at + 30 + b.getUint16(at + 26, true) + b.getUint16(at + 28, true); out[name] = new Blob([new Uint8Array(b.buffer, s, n)]); p += 46 + l + b.getUint16(p + 30, true) + b.getUint16(p + 32, true); } return out;
}
export const audio = {
  ctx: null, node: null, io: null, heavy: null, splitting: new Map(), ready: false, listeners: new Set(), last: null, lastAt: 0,
  tracks: [null, null], parts: [['mix'], ['mix']], token: 0, jobs: new Map(), jobN: 0,

  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); },
  emit(m) { for (const f of this.listeners) f(m); },
  worker() {                                        // 読み書き係は、音を出す前から使える（取り込みのため）
    return (this.io ||= this.spawn());
  },
  spawn() {
    const w = new Worker(new URL('./io-worker.js?v=f87c896f', import.meta.url), { type: 'module' });
    w.onmessage = ({ data: m }) => { if (m.re) { const j = this.jobs.get(m.re); this.jobs.delete(m.re); m.ok ? j.ok(m.v) : j.no(Object.assign(new Error(m.message), { name: m.name })); } else this.emit(m); };
    w.onerror = (e) => { for (const j of this.jobs.values()) j.no(new Error(e.message || '読み書き係が止まりました')); this.jobs.clear(); if (w === this.heavy) this.heavy = null; }; return w;
  },
  // 時間のかかる計算は別の係に任せる。演奏中の曲を読む係を待たせない
  job(t, m = {}, move = []) { const re = ++this.jobN, w = t.startsWith('rec') ? (this.tape ||= this.spawn()) : ['save', 'split', 'sounds', 'part', 'mixdown'].includes(t) ? (this.heavy ||= this.spawn()) : this.worker(); return new Promise((ok, no) => { this.jobs.set(re, { ok, no }); w.postMessage({ t, re, ...m }, move); }); },
  async split(track) {
    if (this.splitting.has(track.id)) return; const need = track.frames * 16 * 1.05, est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - est.usage < need) throw new Error(`空きが足りません。あと ${Math.ceil((need - est.quota + est.usage) / 1e6)}MB 必要です。`);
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
      this.ctx = new C({ sampleRate: SR, latencyHint: 'interactive' }); this.ctx.resume().catch(() => {});
      await this.ctx.audioWorklet.addModule(new URL('./engine/worklet.js?v=f87c896f', import.meta.url));
      this.node = new AudioWorkletNode(this.ctx, 'dj', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.port.onmessage = ({ data }) => { if (data.t === 'rec') { if (data.data.byteLength) this.tape.postMessage({ t: 'rec', data: data.data }, [data.data]); if (data.end) this.recDone?.(); return; } if (data.t === 'state') { this.last = data; this.lastAt = performance.now(); } this.emit(data); };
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
    if (s.loop && p >= s.loop[1] && s.pos < s.loop[1]) p = s.loop[0] + ((p - s.loop[0]) % (s.loop[1] - s.loop[0])); return p;
  },
  async load(i, track) {
    await this.start();
    const [cues, stems] = await Promise.all([store.by('cues', 'trackId', track.id), store.by('stems', 'trackId', track.id)]), set = cues.find((c) => c.n === 0)?.pos ?? null;
    this.tracks[i] = track; const pins = cues.map((c) => c.pos);
    this.send('load', i, { id: track.id, token: ++this.token, frames: track.frames, parts: this.parts[i] = stems.length === 4 ? ['voice', 'drums', 'bass', 'other'] : ['mix'], bpm: track.bpm, firstBeat: track.firstBeat, set, pins });
    this.send('gain', i, { v: track.gain ?? 1 }); return cues;
  },
  async import(file, step = () => {}) {
    const mark = `${file.name}|${file.size}|${file.lastModified}`, known = (await store.all('tracks')).find((t) => t.mark === mark); if (known) return { track: known, known: true };
    if (/\.zip$/i.test(file.name)) return this.importParts(file, mark, step);
    step('読み込み中'); const O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let buf; try { buf = await new O(2, 1, SR).decodeAudioData(await file.arrayBuffer()); } catch { throw Object.assign(new Error('この曲は読めませんでした。形式が合わないか、コピーが禁止されている曲です。'), { name: 'Unreadable' }); }
    const need = buf.length * 4 * 1.1, est = await navigator.storage?.estimate?.(); if (est?.quota && est.quota - est.usage < need) throw Object.assign(new Error(`空きが足りません。あと ${Math.ceil((need - (est.quota - est.usage)) / 1e6)}MB 必要です。`), { name: 'QuotaExceededError' });
    step('BPMを調べています'); const id = crypto.randomUUID(), L = buf.getChannelData(0).slice().buffer, R = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice().buffer : null; buf = null;
    const a = await this.job('save', { id, L, R }, R ? [L, R] : [L]);
    const base = file.name.replace(/\.[^.]+$/, ''), m = base.match(/^(.+?)\s+[-–]\s+(.+)$/);
    const track = { id, mark, name: m ? m[2] : base, artist: m ? m[1] : '', addedAt: Date.now(), ...a }; 
    try { await store.put('tracks', track); } catch (e) { await this.job('remove', { id }); throw e; }
    return { track, known: false };
  },
  // Mac の道具で分けた曲（1つの zip に4つの音）。4つを足した物を元の曲として使うので、ずれない
  async importParts(file, mark, step) {
    const z = await unzip(file), parts = ['voice', 'drums', 'bass', 'other']; if (!parts.every((p) => z[`${p}.m4a`])) throw Object.assign(new Error('DJ studio 用に分けた曲ではありません。'), { name: 'Unreadable' });
    const info = z['info.json'] ? JSON.parse(await z['info.json'].text()) : {}, O = window.OfflineAudioContext || window.webkitOfflineAudioContext, id = crypto.randomUUID();
    try { for (const [k, p] of parts.entries()) { step(`分けた音を入れています ${k + 1}／4`); const b = await new O(2, 1, SR).decodeAudioData(await z[`${p}.m4a`].arrayBuffer()), L = b.getChannelData(0).slice().buffer, R = b.numberOfChannels > 1 ? b.getChannelData(1).slice().buffer : null; await this.job('part', { id, part: p, L, R }, R ? [L, R] : [L]); } step('BPMを調べています'); const a = await this.job('mixdown', { id }), track = { id, mark, name: String(info.name || file.name.replace(/\.zip$/i, '')).slice(0, 200), artist: String(info.artist || '').slice(0, 200), addedAt: Date.now(), ...a }; await store.put('tracks', track); for (const part of parts) await store.put('stems', { trackId: id, part, how: 'ai' }); return { track, known: false }; } catch (e) { await this.job('remove', { id }); throw e; }
  },
  async remove(id) { if (this.tracks.some((t) => t?.id === id)) throw new Error('デッキにのっている曲は消せません。先にほかの曲をのせてください。'); await store.removeTrack(id); await this.job('remove', { id }); },
  peaks(id) { return this.job('peaks', { id }).then((b) => new Uint8Array(b)); },
};
