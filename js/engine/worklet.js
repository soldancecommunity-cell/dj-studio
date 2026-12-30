// 音を出す係。計算は engine.js、曲の断片は読み書き係（io-worker）から直接受け取る。
import { PAGE, PcmTrack } from './dsp.js?v=6143b439';
import { Engine } from './engine.js?v=6143b439';

class DJ extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = new Engine(sampleRate); this.io = null; this.tick = 0; this.rec = null; this.recN = 0;
    this.slot = [this.empty(), this.empty()]; this.under = 0; this.turn = 0;
    this.port.onmessage = (ev) => this.on(ev.data);
  }
  empty() { return { id: null, pins: [], pending: new Set(), token: 0, wantPlay: false }; }
  on(m) {
    const d = this.e.decks[m.i], c = this.e.ch[m.i], s = this.slot[m.i];
    switch (m.t) {
      case 'io': this.io = m.port; this.io.onmessage = (ev) => this.page(ev.data); break;
      case 'load': {
        const n = this.empty(); n.id = m.id; n.token = m.token; n.pins = m.pins || []; this.slot[m.i] = n; this.e.follow[m.i] = null;
        d.load(new PcmTrack(m.frames, m.parts.length), m); n.parts = m.parts; d.tempo = d.tempoNow = m.tempo ?? 1;
        d.gains = m.parts.map(() => 1); d.gainsNow = m.parts.map(() => 1); this.feed(m.i); break;
      }
      case 'parts': if (s.id === m.id && d.track) { s.next = { track: new PcmTrack(d.track.frames, m.parts.length), token: m.token, parts: m.parts, pending: new Set() }; this.feed(m.i); } break;
      case 'fx': c.fx.set(m.k, m); break;
      case 'sound': this.e.extra.load(m.id, m.L, m.R); break;
      case 'hit': this.e.extra.hit(m.id); break;
      case 'hush': this.e.extra.stop(m.id); break;
      case 'svol': this.e.extra.vol = m.v; break;
      case 'eject': this.slot[m.i] = this.empty(); d.track = null; d.playing = false; d.loopIn = null; d._noBrake(); break;
      case 'pins': s.pins = m.pins; this.feed(m.i); break;
      case 'grid': d.bpm = m.bpm; d.firstBeat = m.firstBeat; if (m.live) this.e.regrid(m.i); break;
      case 'play': this.e.play(m.i); this.push(); break;
      case 'pause': d.pause(); this.push(); break;
      case 'seek': this.e.jump(m.i, m.p); this.feed(m.i); this.push(); break;
      case 'set': { const before = d.markSet(m.quantize, m.held ? s.mark : undefined); s.pins = [...s.pins, d.set]; this.port.postMessage({ t: 'set', i: m.i, id: s.id, p: d.set, before }); break; }
      case 'mark': s.mark = d.pos; break;                        // SET をさわった瞬間の場所。長押しで消すのか、覚え直すのかは、離した時に決まる
      case 'unset': { const before = d.set; d.set = null; if (before != null) this.port.postMessage({ t: 'set', i: m.i, id: s.id, p: null, before }); this.push(); break; }
      case 'setTo': d.set = m.p; break;
      case 'back': if (d.track) { this.e.jump(m.i, d.set ?? 0); this.feed(m.i); } this.push(); break;      // SET が無ければ曲の最初へ
      case 'loopBeats': d.loopBeats(m.beats); s.pins = [...s.pins, d.loop.start]; this.feed(m.i); this.push(); break;
      case 'loopClear': d.exitLoop(); d.loopIn = null; if (m.keep != null) s.pins = [...s.pins, m.keep]; this.push(); break;      // keep＝「元に戻す」に備えて、始まりの音は手元に残す
      case 'loopTo': if (m.loop) d.setLoop(...m.loop); else d.loopIn = m.loopIn; this.feed(m.i); this.push(); break;
      case 'loopIn': d.markIn(m.quantize); this.feed(m.i); this.push(); break;
      case 'loopOut': if (!d.markOut(m.quantize)) this.port.postMessage({ t: 'noloop', i: m.i }); this.feed(m.i); this.push(); break;
      case 'brake': for (const x of this.e.decks) x.brake = m.v; break;
      case 'repeat': d.repeat = m.on; this.feed(m.i); break;
      case 'loopOff': d.exitLoop(); this.push(); break;
      case 'jump': d.beatJump(m.beats); this.feed(m.i); break;
      case 'scratch': if (m.on === true) d.scratchStart(); else if (m.on === false) d.scratchEnd(); else d.scratchTo(m.p); break;
      case 'tempo': this.e.setTempo(m.i, m.v); this.push(); break;
      case 'key': d.keylock = m.lock; d.semitones = m.semi; break;
      case 'sync': { const ok = this.e.sync(m.i, m.on, m.beats); this.port.postMessage({ t: 'sync', i: m.i, ok, on: !!this.e.follow[m.i] }); this.push(); break; }
      case 'gain': c.gain = m.v; break;
      case 'vol': c.vol = m.v; break;
      case 'eq': c.eq.g[m.b] = m.v; break;
      case 'filter': c.filter.v = Math.abs(m.v) < 0.02 ? 0 : m.v; break;
      case 'part': d.gains[m.p] = m.v; break;
      case 'cue': c.cue = m.on; break;
      case 'xf': this.e.xf = m.v; break;
      case 'mix': Object.assign(this.e, m.v); break;             // curve・master・split・cueMix
      case 'rec': this.rec = m.on ? new Int16Array(16384) : (this.flushRec(true), null); this.recN = 0; break;
    }
  }
  page(m) {
    const s = this.slot[m.i], x = s.next; if (!m.data) { if (s.token === m.token) s.pending.delete(m.n); return; }      // 間に合わず見送られた断片。まだ要るなら、次の feed で頼み直す
    if (x && x.token === m.token) {                                    // 分けた音が今の位置までそろったら入れ替える
      m.data.forEach((b, p) => x.track.put(p, m.n, new Int16Array(b))); x.pending.delete(m.n); const d = this.e.decks[m.i], c = Math.floor(d.pos / PAGE);
      if (x.track.has(c) && (x.track.has(c + 1) || (c + 1) * PAGE >= x.track.frames)) { d.swap(x.track); Object.assign(s, { token: x.token, parts: x.parts, pending: x.pending, next: null }); this.port.postMessage({ t: 'parts', i: m.i, id: s.id }); } return;
    }
    if (s.token !== m.token) return;   // 前の曲の断片が遅れて来ても混ぜない
    const t = this.e.decks[m.i].track; m.data.forEach((b, p) => t.put(p, m.n, new Int16Array(b))); s.pending.delete(m.n);
  }
  feed(i) {
    const d = this.e.decks[i], s = this.slot[i]; if (!d.track || !this.io || !s.id) return;
    const last = Math.floor((d.track.frames - 1) / PAGE), keep = new Set(), add = (n) => { if (n >= 0 && n <= last) keep.add(n); };
    const c = Math.floor(d.pos / PAGE); for (const k of [0, 1, -1, 2, 3, -2, 4, 5]) add(c + k); if (d.repeat) { add(0); add(1); for (let n = last + 1; n <= c + 5; n++) add(n - last - 1); }      // リピート中は、曲の頭をいつも手元に置く
    const pins = [...s.pins]; pins.push(d.set ?? 0); if (d.loop.on) pins.push(d.loop.start); if (d.loopIn != null) pins.push(d.loopIn);     // IN の所の音は、OUT を押すまで手元に置く
    for (const p of pins) { const n = Math.floor(p / PAGE); add(n); add(n + 1); if (p % PAGE < 2000) add(n - 1); }
    if (d.fadeLeft > 0) { const n = Math.floor(d.tailPos / PAGE); add(n - 1); add(n); add(n + 1); }      // 飛んだ直後は、前の場所の音が消え終わるまで手元に残す（先に捨てると一瞬欠ける）
    d.track.want.clear(); this.turn++;      // at＝今の位置から何個先か、f＝何回目の頼みか。長い音源は、これを見て「今鳴らす所」から先に広げる
    for (const [t, o] of [[d.track, s], ...(s.next ? [[s.next.track, s.next]] : [])]) { t.drop(keep); for (const n of keep) if (!t.has(n) && !o.pending.has(n)) { o.pending.add(n); this.io.postMessage({ i, id: s.id, token: o.token, n, parts: o.parts, at: n - c, f: this.turn }); } }
  }
  push() {
    const e = this.e;
    this.port.postMessage({ t: 'state', at: currentTime, peak: e.peak, limit: e.lim.reduction, under: this.under, d: e.decks.map((d, i) => ({
      id: this.slot[i].id, pos: d.pos, playing: d.playing, tempo: d.tempo, set: d.set, loop: d.loop.on ? [d.loop.start, d.loop.end] : null, loopIn: d.loopIn, rate: d.scratching ? d.scratchRate : d.braking ? d.tempo * d.spin : d.playing ? d.tempo : 0, meter: e.ch[i].meter, sync: !!e.follow[i], repeat: d.repeat, ended: d.ended,
      ready: !d.track || d.track.has(Math.floor(d.pos / PAGE)) })) });
  }
  flushRec(end) { if (this.rec) { const b = this.rec.slice(0, this.recN); this.port.postMessage({ t: 'rec', data: b.buffer, end }, [b.buffer]); this.recN = 0; } }
  process(_, out) {
    const [L, R] = out[0]; if (!L || !R) return true;
    this.e.process(L, R, L.length);
    if (this.rec) for (let k = 0; k < L.length; k++) { this.rec[this.recN++] = L[k] * 32767; this.rec[this.recN++] = R[k] * 32767; if (this.recN === this.rec.length) this.flushRec(false); }
    if (++this.tick % 6 === 0) {                                  // 約16ミリ秒ごとに今の位置を知らせる
      for (let i = 0; i < 2; i++) { const d = this.e.decks[i]; if (d.playing && d.track?.want.size) this.under++; }
      this.push(); if (this.tick % 24 === 0) { this.feed(0); this.feed(1); }
    }
    return true;
  }
}
registerProcessor('dj', DJ);
