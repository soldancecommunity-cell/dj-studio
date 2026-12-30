// 2つのデッキとミキサーをまとめる。AudioWorklet はこれを薄く包むだけ。
import { FxRack } from './fx.js?v=6143b439'; import { Sampler } from './sampler.js?v=6143b439';
import { SR, Deck, IsolatorEQ, SweepFilter, Limiter, crossfade, syncDeck, beatGap } from './dsp.js?v=6143b439';

class Channel {
  constructor() { this.eq = new IsolatorEQ(); this.filter = new SweepFilter(); this.gain = 1; this.vol = 1; this.g = 1; this.v = 1; this.x = 1; this.cue = false; this.meter = 0; this.fx = new FxRack(); }
}
export class Engine {
  constructor(rate = SR) {
    this.decks = [new Deck(rate), new Deck(rate)]; this.ch = [new Channel(), new Channel()];
    this.xf = 0.5; this.curve = 'full'; this.master = 1; this.split = false; this.cueMix = 0;
    this.follow = [null, null]; this.align = true;  // SYNC 中の相手
    this.lim = new Limiter(); this.extra = new Sampler();
    this.a = [new Float32Array(128), new Float32Array(128)]; this.b = [new Float32Array(128), new Float32Array(128)];
    this.cl = new Float32Array(128); this.peak = 0;
  }
  sync(i, on = true, beats = true) {
    if (!on) { this.follow[i] = null; return true; }
    const ok = syncDeck(this.decks[i], this.decks[1 - i], { beats }); if (ok) { this.follow[i] = { beats }; this.follow[1 - i] = null; } return ok;
  }
  setTempo(i, t) {                                  // 基準の曲のテンポを動かすと、SYNC 中の相手もついてくる
    this.decks[i].tempo = t; this.follow[i] = null;
    if (this.follow[1 - i]) syncDeck(this.decks[1 - i], this.decks[i], { beats: false });
  }
  // 曲の途中でBPMが変わった時：SYNC 中なら、合わせている方の速さと拍を合わせ直す
  regrid(i) { for (const k of [i, 1 - i]) if (this.follow[k]) syncDeck(this.decks[k], this.decks[1 - k], this.follow[k]); }
  play(i) {
    const d = this.decks[i], m = this.decks[1 - i]; d.play();
    if (this.follow[i]?.beats && m.playing) syncDeck(d, m); else if (this.follow[1 - i]?.beats && m.playing) this.jump(i, d.pos);     // 基準の曲を後から鳴らしても拍がそろう
  }
  // SYNC で2曲とも鳴っている時に飛ぶと、狙った場所から半拍以内で相手の拍にそろえて着地する（align を切ると、ぴったりその場所）
  jump(i, p) {
    const d = this.decks[i], m = this.decks[1 - i], f = this.follow[i] || this.follow[1 - i];
    if (this.align && f?.beats && d.playing && m.playing && d.beatLen && m.beatLen) { const g = beatGap(d, m, p); p += g * d.beatLen; if (p < 0) p += d.beatLen; } d.seek(p);
  }
  process(L, R, n = L.length) {
    L.fill(0); R.fill(0); this.cl.fill(0);
    const xg = crossfade(this.xf, this.curve); let anyCue = false;
    for (let i = 0; i < 2; i++) {
      const [A, B] = i ? this.b : this.a, c = this.ch[i];
      this.decks[i].process(A, B, n);
      for (let k = 0; k < n; k++) { c.g += (c.gain - c.g) * 0.003; A[k] *= c.g; B[k] *= c.g; }
      c.eq.process(A, B, n); c.filter.process(A, B, n); c.fx.process(A, B, n, this.decks[i]);
      let m = 0; if (c.cue) anyCue = true;
      for (let k = 0; k < n; k++) {
        const p = Math.max(Math.abs(A[k]), Math.abs(B[k])); if (p > m) m = p;
        if (c.cue) this.cl[k] += (A[k] + B[k]) * 0.5;
        c.v += (c.vol - c.v) * 0.004; c.x += (xg[i] - c.x) * 0.006; const g = c.v * c.x; L[k] += A[k] * g; R[k] += B[k] * g;
      }
      c.meter = Math.max(m, c.meter * 0.988);
    }
    for (let i = 0; i < 2; i++) { const d = this.decks[i]; if (d.wrapped) { d.wrapped = false; if (this.follow[i] || this.follow[1 - i]) this.jump(i, d.pos); } }     // リピートで最初へ戻った時も、SYNC 中なら相手の拍にそろえる
    this.extra.process(L, R, n);
    for (let k = 0; k < n; k++) { L[k] *= this.master; R[k] *= this.master; }
    this.lim.process(L, R, n);
    let pk = 0; for (let k = 0; k < n; k++) { const p = Math.max(Math.abs(L[k]), Math.abs(R[k])); if (p > pk) pk = p; } this.peak = Math.max(pk, this.peak * 0.988);
    if (this.split) for (let k = 0; k < n; k++) {   // 左＝ヘッドホン（先聴き）、右＝スピーカー
      const m = (L[k] + R[k]) * 0.5, c = Math.max(-1, Math.min(1, anyCue ? this.cl[k] * (1 - this.cueMix) + m * this.cueMix : m)); L[k] = c; R[k] = m;
    }
  }
}
