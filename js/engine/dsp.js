// DJ studio の音の心臓部。画面にも AudioWorklet にも頼らない純粋な計算だけを置く（Node で試験できる）。
// 位置はすべて「元の曲の何コマ目か」（48kHz）で持つ。テンポを変えても SET やキューはずれない。

export const SR = 48000;
export const PAGE = 65536;          // 曲を分ける1枚の長さ（約1.37秒）
const I16 = 1 / 32768;

const ms = (v) => Math.round((v * SR) / 1000);
const SEQ = ms(56);                 // テンポ変更：1区切りの長さ
const OVL = ms(10);                 // 区切りどうしを重ねる長さ
const SEEK = ms(11);                // 似た波形をさがす幅（前後）
const LOCK_FADE = ms(3);            // 拍の頭で位置をぴったりに戻す時の重ね
const LOCK_PRE = ms(4);             // 拍のどれだけ手前で戻すか
const LOCK_SEEK = ms(1.2);          // 拍の頭で許すずれ（聞き分けられない範囲で、つなぎ目をなめらかにする）
const JUMP_FADE = ms(5);
const LOOP_MIN = ms(50);              // IN と OUT がこれより近い時は、ループにしない

export class PcmTrack {
  constructor(frames, parts = 1) {
    this.frames = frames;
    this.parts = parts;
    this.pages = Array.from({ length: parts }, () => new Map());
    this.want = new Set();          // 足りなかった断片（呼び出し側が読みに行く）
  }
  put(part, index, data) { this.pages[part].set(index, data); this.want.delete(index); }
  has(index) { return this.pages.every((m) => m.has(index)); }
  drop(keep) { for (const m of this.pages) for (const k of [...m.keys()]) if (!keep.has(k)) m.delete(k); }
  static fromFloat(partsLR) {       // 試験と短い音のため
    const n = partsLR[0][0].length;
    const t = new PcmTrack(n, partsLR.length);
    partsLR.forEach(([L, R], p) => {
      for (let i = 0; i * PAGE < n; i++) {
        const a = new Int16Array(PAGE * 2);
        for (let k = 0; k < PAGE && i * PAGE + k < n; k++) {
          a[k * 2] = Math.max(-32768, Math.min(32767, Math.round(L[i * PAGE + k] * 32767)));
          a[k * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(R[i * PAGE + k] * 32767)));
        }
        t.put(p, i, a);
      }
    });
    return t;
  }
}

// 1パートを読む針。直前の断片を覚えて、毎回さがさない。
class Reader {
  constructor(track, part) { this.t = track; this.m = track.pages[part]; this.idx = -1; this.pg = null; this.l = 0; this.r = 0; }
  at(i) {
    if (i < 0 || i >= this.t.frames) { this.l = this.r = 0; return; }
    const p = Math.floor(i / PAGE);
    if (p !== this.idx || !this.pg) { this.pg = this.m.get(p) || null; this.idx = p; if (!this.pg) this.t.want.add(p); }
    if (!this.pg) { this.l = this.r = 0; return; }
    const k = (i - p * PAGE) * 2;
    this.l = this.pg[k] * I16; this.r = this.pg[k + 1] * I16;
  }
  read(pos) {
    const i = Math.floor(pos), f = pos - i;
    if (f < 1e-6) { this.at(i); return; }
    this.at(i - 1); const a = this.l, A = this.r;
    this.at(i); const b = this.l, B = this.r;
    this.at(i + 1); const c = this.l, C = this.r;
    this.at(i + 2); const d = this.l, D = this.r;
    this.l = herm(a, b, c, d, f); this.r = herm(A, B, C, D, f);
  }
}
function herm(a, b, c, d, f) {
  const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d, c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * f + c2) * f + c1) * f + b;
}

export class Deck {
  constructor(ctxRate = SR) {
    this.ratio = SR / ctxRate;
    this.track = null;
    this.tempo = 1; this.tempoNow = 1; this.keylock = true; this.semitones = 0;
    this.playing = false; this.gate = 0; this.gateStep = 1 / ms(4);
    this.pos = 0; this.readPos = 0; this.segLeft = 0; this.lockNext = false;
    this.tailPos = 0; this.fadeLen = 0; this.fadeLeft = 0;
    this.resL = 0; this.resR = 0; this.resK = Math.exp(-1 / ms(1.2)); this.declick = false;
    this.lastL = 0; this.lastR = 0;
    this.loop = { on: false, start: 0, end: 0 }; this.loopIn = null;      // loopIn＝IN で覚えた始まり
    this.brake = 0; this.braking = false; this.spin = 1; this.spinG = 1;  // 止める時の回転：brake＝止まるまでの秒（0＝すぐ止まる）、spin＝今の回転の速さ（1〜0）
    this.set = null;                // SET の位置
    this.bpm = 0; this.firstBeat = 0;
    this.scratching = false; this.scratchTarget = 0; this.scratchRate = 0;
    this.gains = [1, 1, 1, 1]; this.gainsNow = [1, 1, 1, 1];
    this.ended = false; this.repeat = false; this.wrapped = false;      // repeat＝最後まで行ったら最初から。曲を入れ替えても残る
  }
  load(track, { bpm = 0, firstBeat = 0, set = null } = {}) {
    this.track = track; this.bpm = bpm; this.firstBeat = firstBeat; this.set = set;
    this.main = Array.from({ length: track.parts }, (_, p) => new Reader(track, p));
    this.tail = Array.from({ length: track.parts }, (_, p) => new Reader(track, p));
    this.probe = Array.from({ length: track.parts }, (_, p) => new Reader(track, p));
    this.playing = false; this.gate = 0; this.loop.on = false; this.loopIn = null; this._noBrake(); this.ended = false; this.scratching = false; this.lockNext = false; this.lockedBeat = -Infinity;
    this.pos = this.readPos = set ?? 0; this.segLeft = 0; this.fadeLeft = 0; this.declick = true;
  }
  swap(track) {                     // 鳴らしたまま、分けた音へ入れ替える（足すと同じ曲なので、聞こえ方は変わらない）
    this.track = track; for (const k of ['main', 'tail', 'probe']) this[k] = Array.from({ length: track.parts }, (_, p) => new Reader(track, p));
    this.gains = Array(track.parts).fill(1); this.gainsNow = Array(track.parts).fill(1); this.declick = true;
  }
  get beatLen() { return this.bpm > 0 ? (60 * SR) / this.bpm : 0; }

  // --- 操作 ---
  play() { if (!this.track) return; if (this.pos >= this.track.frames - 1) this.seek(0); this.ended = false; if (this.braking) { this._noBrake(); this._jump(this.pos, JUMP_FADE); } this.playing = true; }     // 止まりかけで押したら、その場からすぐ元の速さで鳴る
  pause() { if (this.playing && this.brake > 0 && this.track && !this.scratching) { this.braking = true; this.spin = 1; } this.playing = false; }
  _noBrake() { this.braking = false; this.spin = 1; }
  seek(p) { if (!this.track) return; if (this.braking) this._noBrake(); if (this.loop.on && p >= this.loop.end) this.loop.on = false; this._jump(Math.max(0, Math.min(this.track.frames - 1, p)), JUMP_FADE); }
  markSet(quantize = false) {       // SET：再生は止めない。1つ前を返す（元に戻す用）
    const before = this.set;
    let p = this.pos;
    if (quantize && this.beatLen) p = this.firstBeat + Math.round((p - this.firstBeat) / this.beatLen) * this.beatLen;
    this.set = Math.max(0, p);
    return before;
  }
  backToSet() { if (this.set == null) return false; this.seek(this.set); return true; }  // 鳴っていれば鳴ったまま、止まっていれば止まったまま
  setLoop(start, end) { if (end - start < ms(5)) return; this.loop = { on: true, start, end }; this.loopIn = null; }
  loopBeats(beats) {
    const b = this.beatLen || SR / 2;
    const s = this.beatLen ? this.firstBeat + Math.floor((this.pos - this.firstBeat) / b + 1e-6) * b : this.pos;
    this.setLoop(beats < 1 ? this.firstBeat + Math.floor((this.pos - this.firstBeat) / (b * beats) + 1e-6) * b * beats : s,
      (beats < 1 ? this.firstBeat + Math.floor((this.pos - this.firstBeat) / (b * beats) + 1e-6) * b * beats : s) + b * beats);
  }
  exitLoop() { this.loop.on = false; }
  // IN と OUT。合図が届いた時の本当の位置で決める。画面で測った位置を使うと、届くまでの間に終わりを通り過ぎて、ループに入れない
  _onBeat(p) { const b = this.beatLen; return b ? Math.max(0, this.firstBeat + Math.round((p - this.firstBeat) / b) * b) : p; }
  markIn(quantize = false) { this.loop.on = false; this.loopIn = quantize ? this._onBeat(this.pos) : this.pos; return this.loopIn; }
  markOut(quantize = false) {
    const s = this.loopIn; if (s == null || this.pos - s < LOOP_MIN) return false;
    let e = quantize ? this._onBeat(this.pos) : this.pos; if (e - s < LOOP_MIN) e = quantize && this.beatLen ? s + this.beatLen : this.pos;
    this.loop = { on: true, start: s, end: e }; this.loopIn = null;
    if (this.pos >= e) this._jump(s + ((this.pos - e) % (e - s)), JUMP_FADE);     // 終わりを過ぎていたら、過ぎた分だけ進めた所へ今すぐ戻る（拍はずれない）
    return true;
  }
  beatJump(beats) { this.seek(this.pos + beats * (this.beatLen || SR / 2)); }
  scratchStart() { this._noBrake(); this.scratching = true; this.scratchTarget = this.pos; this.scratchRate = 0; }
  scratchTo(p) { this.scratchTarget = p; }
  scratchEnd() { this.scratching = false; if (this.loop.on && this.scratchTarget >= this.loop.end) this.loop.on = false; if (this.track) this._jump(Math.max(0, Math.min(this.track.frames - 1, this.scratchTarget)), JUMP_FADE); }     // 速く動かして離しても、指の位置まで進む
  phase(p = this.pos) { const b = this.beatLen; if (!b) return 0; const x = (p - this.firstBeat) / b; return x - Math.floor(x); }

  _jump(p, fade) {
    if (this.fadeLeft > 0) this.declick = true;   // 重ねの途中で飛ぶ時は、残りの段差をなめらかに消す
    this.tailPos = this.readPos; this.fadeLen = this.fadeLeft = fade;
    this.pos = p; this.readPos = p; this.lockedBeat = -Infinity;
    const step = this.keylock ? Math.pow(2, this.semitones / 12) * this.ratio : this.tempoNow * this.ratio;
    this._plan(this.tempoNow * this.ratio, step);
  }
  // 区切りの長さを決める。次の拍を今の針が追い越す前に区切り、拍の頭でずれを戻す。
  _plan(adv, step) {
    this.segLeft = SEQ; this.lockNext = false;
    const b = this.beatLen; if (!b || adv <= 0) return;
    const n = Math.max(Math.ceil((this.pos + LOCK_PRE + 1 - this.firstBeat) / b), this.lockedBeat + 1);
    const nb = this.firstBeat + n * b;
    const k = Math.floor(Math.min((nb - LOCK_PRE - this.pos) / adv, (nb - LOCK_PRE - this.readPos) / step));
    if (k <= SEQ + OVL) { this.segLeft = Math.max(1, k); this.lockNext = true; this.lockBeat = n; }
  }
  _mono(readers, i) { let s = 0; for (let q = 0; q < readers.length; q++) { readers[q].at(i); s += readers[q].l + readers[q].r; } return s; }

  // 次の区切りの始まりを決める。全パートに同じ位置を使うので、声とドラムがずれない。
  _nextSegment(adv, step) {
    let base = this.pos, seek = SEEK, fade = OVL, coarse = 4;
    const locking = this.lockNext;
    if (locking) {                    // 拍の瞬間に、針と曲の時刻がちょうど重なる位置から始める
      const nb = this.firstBeat + this.lockBeat * this.beatLen;
      base = nb - ((nb - this.pos) * step) / adv; seek = LOCK_SEEK; fade = LOCK_FADE; coarse = 1;
      this.lockedBeat = this.lockBeat;
    }
    const N = 60, dec = 8, from = Math.floor(this.readPos), b0 = Math.floor(base), H = N * dec + seek * 2 + 1;
    if (!this.tpl) { this.tpl = new Float32Array(N); this.hay = new Float32Array(N * dec + SEEK * 2 + 1); }
    let e0 = 1e-9, best = -1e9, d = 0;
    for (let k = 0; k < N; k++) { const v = this._mono(this.probe, from + k * dec); this.tpl[k] = v; e0 += v * v; }
    for (let k = 0; k < H; k++) this.hay[k] = this._mono(this.probe, b0 - seek + k);
    const score = (o) => {
      let c = 0, e = 1e-9; const h = o + seek;
      for (let k = 0; k < N; k++) { const v = this.hay[h + k * dec]; c += v * this.tpl[k]; e += v * v; }
      return c / Math.sqrt(e * e0) - 0.06 * Math.abs(o) / seek;       // 正しい時刻に近いほど少し有利
    };
    for (let o = -seek; o <= seek; o += coarse) { const q = score(o); if (q > best) { best = q; d = o; } }
    if (coarse > 1) for (let c0 = d, o = Math.max(-seek, c0 - 3); o <= Math.min(seek, c0 + 3); o++) { const q = score(o); if (q > best) { best = q; d = o; } }
    if (this.fadeLeft > 0) this.declick = true;
    this.tailPos = this.readPos; this.fadeLen = this.fadeLeft = fade;
    this.readPos = base + d;
    this._plan(adv, step);
  }

  process(L, R, n, off = 0) {
    if (!this.track || (!this.playing && !this.scratching && !this.braking && this.gate <= 0)) {
      for (let i = 0; i < n; i++) { this.resL *= this.resK; this.resR *= this.resK; L[off + i] = this.resL; R[off + i] = this.resR; }
      this.lastL = this.resL; this.lastR = this.resR; return;
    }
    const parts = this.main.length;
    let i = 0;
    while (i < n) {
      this.tempoNow += (this.tempo - this.tempoNow) * 0.2;
      if (Math.abs(this.tempo - this.tempoNow) < 1e-6) this.tempoNow = this.tempo;
      let adv = this.tempoNow * this.ratio, step, stretch = false; const slow = this.braking && !this.scratching;
      if (this.scratching) {
        const want = Math.max(-12, Math.min(12, (this.scratchTarget - this.pos) / ms(16)));
        this.scratchRate += (want - this.scratchRate) * 0.25;
        adv = step = this.scratchRate * this.ratio;
      } else if (slow) {                // 手で円盤を止めたように、速さと高さが一緒に落ちていく
        adv = step = adv * this.spin;
      } else if (this.keylock) {
        step = Math.pow(2, this.semitones / 12) * this.ratio;
        stretch = Math.abs(adv - step) > 1e-7;
      } else step = adv;

      if (stretch) { if (this.segLeft <= 0) this._nextSegment(adv, step); }
      else if (!this.scratching && !slow && !this.keylock && Math.abs(this.readPos - this.pos) > 0.5) this._jump(this.pos, JUMP_FADE);

      let c = Math.min(n - i, this.scratching || slow ? 32 : 128); const loud = slow ? Math.min(1, this.spin / 0.35) : 1;
      if (stretch) c = Math.min(c, this.segLeft);
      if (this.loop.on && adv > 0 && this.pos < this.loop.end) c = Math.min(c, Math.max(1, Math.ceil((this.loop.end - this.pos) / adv)));

      if (adv > 0 && !this.scratching && this.pos < this.track.frames) c = Math.min(c, Math.max(1, Math.ceil((this.track.frames - this.pos) / adv)));      // 曲の終わりをまたがない（またぐと、無い所を読んで急に無音になる）

      for (let k = 0; k < c; k++) {
        let l = 0, r = 0, tl = 0, tr = 0;
        const fading = this.fadeLeft > 0;
        for (let q = 0; q < parts; q++) {
          const g = (this.gainsNow[q] += (this.gains[q] - this.gainsNow[q]) * 0.004);
          const a = this.main[q]; a.read(this.readPos); l += a.l * g; r += a.r * g;
          if (fading) { const b = this.tail[q]; b.read(this.tailPos); tl += b.l * g; tr += b.r * g; }
        }
        if (fading) {
          const w = 0.5 - 0.5 * Math.cos(Math.PI * (1 - this.fadeLeft / this.fadeLen));
          l = tl + (l - tl) * w; r = tr + (r - tr) * w;
          this.tailPos += step; this.fadeLeft--;
        }
        const open = this.playing || this.scratching || slow ? 1 : 0;
        if (this.gate < open) this.gate = Math.min(1, this.gate + this.gateStep);
        else if (this.gate > open) this.gate = Math.max(0, this.gate - this.gateStep);
        this.spinG += (loud - this.spinG) * 0.02; const g2 = this.gate * this.spinG; l *= g2; r *= g2;
        if (this.declick) { this.resL = this.lastL - l; this.resR = this.lastR - r; this.declick = false; }
        this.resL *= this.resK; this.resR *= this.resK;
        l += this.resL; r += this.resR;
        L[off + i + k] = l; R[off + i + k] = r; this.lastL = l; this.lastR = r;
        this.readPos += step; this.pos += adv;
      }
      i += c; this.segLeft -= c;
      if (slow) { this.spin -= c / (this.brake * SR / this.ratio); if (this.spin <= 0) { this._noBrake(); this.gate = 0; this.resL = this.lastL; this.resR = this.lastR; for (; i < n; i++) { this.resL *= this.resK; this.resR *= this.resK; L[off + i] = this.resL; R[off + i] = this.resR; } this.lastL = this.resL; this.lastR = this.resR; return; } }
      if (this.scratching) { this.pos = Math.max(0, Math.min(this.track.frames - 1, this.pos)); this.readPos = this.pos; }
      if (this.loop.on && !this.scratching && this.pos >= this.loop.end)      // どんな理由で終わりを過ぎても、必ず中へ戻る（わざと後ろへ飛んだ時は、seek がループを切っている）
        this._jump(this.loop.start + ((this.pos - this.loop.end) % (this.loop.end - this.loop.start)), JUMP_FADE);
      if (this.repeat && this.playing && !this.scratching && this.pos >= this.track.frames) { this._jump((this.pos - this.track.frames) % this.track.frames, 0); this.declick = true; this.wrapped = true; }      // 重ねずにすぐ続ける（すき間なし）。音の段差は declick がなめらかに消す
      if (this.pos >= this.track.frames && !this.scratching) { this.playing = false; this._noBrake(); this.ended = true; this.pos = this.readPos = this.track.frames - 1; this.declick = true; }
    }
  }
}

// 相手の曲にテンポと拍を合わせる。半分・倍のBPMも近い方で合わせる。
// f を位置 p に置いた時、m の拍まであと何拍ずれているか（-0.5〜0.5）。速さが2倍・半分ちがう曲どうしでも数える
export function beatGap(f, m, p = f.pos) {
  const r = 2 ** Math.round(Math.log2((f.bpm * f.tempo) / (m.bpm * m.tempo))), g = ((m.pos - m.firstBeat) / m.beatLen) * r - (p - f.firstBeat) / f.beatLen; return g - Math.round(g);
}
export function syncDeck(f, m, { beats = true } = {}) {
  if (!f.bpm || !m.bpm) return false;
  const target = m.bpm * m.tempo;
  let r = target / f.bpm;
  while (r > 1.42) r /= 2;
  while (r < 0.7) r *= 2;
  f.tempo = r; f.tempoNow = r;
  if (beats && m.playing) {
    const d = beatGap(f, m); f._jump(Math.max(0, Math.min(f.track.frames - 1, f.pos + d * f.beatLen)), JUMP_FADE);
  }
  return true;
}

// --- ミキサー ---
class Biquad {
  constructor() { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; this.z = new Float64Array(4); }
  set(type, f, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * f) / Biquad.rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    let b0, b1, b2;
    if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = 1 - al; b1 = -2 * c; b2 = 1 + al; }            // 'ap'
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
    return this;
  }
  run(x, ch) {
    const z = this.z, k = ch * 2, y = this.b0 * x + z[k];
    z[k] = this.b1 * x - this.a1 * y + z[k + 1]; z[k + 1] = this.b2 * x - this.a2 * y;
    return y;
  }
}
Biquad.rate = SR;

// 完全に消せる3バンドEQ。3つとも真ん中なら、音の大きさは変わらない。
export class IsolatorEQ {
  constructor(lo = 260, hi = 4200) {
    const mk = (t, f) => new Biquad().set(t, f);
    this.l1 = mk('lp', lo); this.l2 = mk('lp', lo); this.lap = mk('ap', hi);
    this.h1 = mk('hp', lo); this.h2 = mk('hp', lo);
    this.m1 = mk('lp', hi); this.m2 = mk('lp', hi); this.t1 = mk('hp', hi); this.t2 = mk('hp', hi);
    this.g = [1, 1, 1]; this.now = [1, 1, 1];
  }
  process(L, R, n) {
    const g = this.now;
    for (let i = 0; i < n; i++) {
      for (let b = 0; b < 3; b++) g[b] += (this.g[b] - g[b]) * 0.003;
      for (let ch = 0; ch < 2; ch++) {
        const X = ch ? R : L, x = X[i];
        const lo = this.lap.run(this.l2.run(this.l1.run(x, ch), ch), ch);
        const up = this.h2.run(this.h1.run(x, ch), ch);
        X[i] = lo * g[0] + this.m2.run(this.m1.run(up, ch), ch) * g[1] + this.t2.run(this.t1.run(up, ch), ch) * g[2];
      }
    }
  }
}

// 1つのつまみのフィルター。左=高い音を削る、右=低い音を削る、真ん中=素通し。
export class SweepFilter {
  constructor() { this.v = 0; this.now = 0; this.s = new Float64Array(4); this.k = 1 / 1.1; }
  process(L, R, n) {
    if (this.v === 0 && Math.abs(this.now) < 1e-4) { this.now = 0; this.s.fill(0); return; }
    const s = this.s, rate = Biquad.rate;
    for (let i = 0; i < n; i++) {
      this.now += (this.v - this.now) * 0.002;
      const a = Math.abs(this.now), lp = this.now < 0;
      const f = lp ? 20000 * Math.pow(90 / 20000, a) : 20 * Math.pow(9000 / 20, a);
      const g = Math.tan((Math.PI * Math.min(f, rate * 0.45)) / rate), k = this.k, h = 1 / (1 + g * (g + k));
      const wet = Math.min(1, a * 25);
      for (let ch = 0; ch < 2; ch++) {
        const X = ch ? R : L, x = X[i], j = ch * 2;
        const hp = (x - (g + k) * s[j] - s[j + 1]) * h, bp = g * hp + s[j], low = g * bp + s[j + 1];
        s[j] = g * hp + bp; s[j + 1] = g * bp + low;
        X[i] = x + ((lp ? low : hp) - x) * wet;
      }
    }
  }
}

export function crossfade(x, curve = 'smooth') {   // x: 0=左だけ, 1=右だけ → [左, 右]
  if (curve === 'linear') return [1 - x, x];
  if (curve === 'cut') return [x > 0.96 ? (1 - x) / 0.04 : 1, x < 0.04 ? x / 0.04 : 1];
  if (curve === 'full') return [Math.min(1, 2 - 2 * x), Math.min(1, 2 * x)];
  return [Math.cos((x * Math.PI) / 2), Math.sin((x * Math.PI) / 2)];
}

// 音割れ防止。2ミリ秒先を見て、超える前に下げる。
export class Limiter {
  constructor(ceil = 0.966) {
    this.c = ceil; this.n = ms(2); this.bl = new Float32Array(this.n); this.br = new Float32Array(this.n); this.pk = new Float32Array(this.n);
    this.w = 0; this.g = 1; this.rel = 1 - Math.exp(-1 / ms(90)); this.reduction = 1;
  }
  process(L, R, n) {
    this.reduction = 1;
    for (let i = 0; i < n; i++) {
      const w = this.w, ol = this.bl[w], or = this.br[w];
      this.bl[w] = L[i]; this.br[w] = R[i]; this.pk[w] = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      this.w = (w + 1) % this.n;
      let need = 1;
      for (let k = 0; k < this.n; k++) if (this.pk[k] * need > this.c) need = this.c / this.pk[k];
      if (need < this.g) this.g += (need - this.g) * 0.12; else this.g += (need - this.g) * this.rel;
      const pk = Math.max(Math.abs(ol), Math.abs(or)); if (pk * this.g > this.c) this.g = this.c / pk;
      L[i] = ol * this.g; R[i] = or * this.g; if (this.g < this.reduction) this.reduction = this.g;
    }
  }
}
