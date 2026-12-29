// エフェクト8種。切っている時は音に一切さわらない。拍に合わせる物は、デッキの拍から長さを決める。
import { SR } from './dsp.js?v=1b166d44';
export const FX = ['echo', 'reverb', 'flanger', 'phaser', 'gate', 'roll', 'crush', 'noise'];
const lerp = (b, m, p) => { const i = Math.floor(p), f = p - i; return b[i & m] * (1 - f) + b[(i + 1) & m] * f; };
class Echo {
  constructor() { this.m = 131071; this.b = [new Float32Array(131072), new Float32Array(131072)]; this.w = 0; this.d = 0; this.hp = [0, 0]; this.lp = [0, 0]; }
  run(X, n, a, send, beat) { const want = Math.min(120000, beat * 0.75); if (!this.d) this.d = want; let e = 0; for (let k = 0; k < n; k++) { this.d += (want - this.d) * 0.0004; for (let c = 0; c < 2; c++) { let y = lerp(this.b[c], this.m, this.w - this.d + 131072); this.hp[c] += (y - this.hp[c]) * 0.02; this.lp[c] += (y - this.hp[c] - this.lp[c]) * 0.55; y = this.lp[c]; this.b[c][this.w] = X[c][k] * send + y * (0.38 + 0.4 * a); X[c][k] += y * (0.35 + 0.55 * a); e += y * y; } this.w = (this.w + 1) & this.m; } return e; }
}
class Reverb {
  constructor() { this.len = [1423, 1777, 2137, 2521, 2903, 3323, 3767, 4211]; this.b = this.len.map((l) => new Float32Array(l)); this.i = new Int32Array(8); this.lp = new Float32Array(8); this.o = new Float32Array(8); this.hp = 0; }
  run(X, n, a, send) { const g = 0.8 + 0.15 * a, o = this.o; let e = 0; for (let k = 0; k < n; k++) { const x = (X[0][k] + X[1][k]) * 0.5 * send; this.hp += (x - this.hp) * 0.025; const u = (x - this.hp) * 0.35; let s = 0; for (let q = 0; q < 8; q++) { const v = this.b[q][this.i[q]]; this.lp[q] += (v - this.lp[q]) * 0.42; o[q] = this.lp[q]; s += o[q]; } s *= 0.25; for (let q = 0; q < 8; q++) { this.b[q][this.i[q]] = u + (o[q] - s) * g; if (++this.i[q] === this.len[q]) this.i[q] = 0; } const l = (o[0] - o[2] + o[4] - o[6]) * (0.4 + 0.7 * a), r = (o[1] - o[3] + o[5] - o[7]) * (0.4 + 0.7 * a); X[0][k] += l; X[1][k] += r; e += l * l + r * r; } return e; }
}
class Flanger {
  constructor() { this.b = [new Float32Array(1024), new Float32Array(1024)]; this.w = 0; this.p = 0; this.f = [0, 0]; }
  run(X, n, a, wet, beat) { for (let k = 0; k < n; k++) { this.p += 1 / (beat * 8); if (this.p >= 1) this.p--; for (let c = 0; c < 2; c++) { const d = 20 + 260 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (this.p + c * 0.12))), y = lerp(this.b[c], 1023, this.w - d + 1024); this.b[c][this.w] = X[c][k] + y * (0.25 + 0.5 * a); X[c][k] = X[c][k] * (1 - 0.25 * wet) + y * 0.65 * wet; } this.w = (this.w + 1) & 1023; } }
}
class Phaser {
  constructor() { this.z = new Float64Array(12); this.p = 0; this.f = [0, 0]; }
  run(X, n, a, wet, beat) { let g = 0; for (let k = 0; k < n; k++) { if (k % 16 === 0) { this.p += 16 / (beat * 16); if (this.p >= 1) this.p--; const f = 250 * Math.pow(18, 0.5 - 0.5 * Math.cos(2 * Math.PI * this.p)), t = Math.tan((Math.PI * f) / SR); g = (t - 1) / (t + 1); } for (let c = 0; c < 2; c++) { let y = X[c][k] + this.f[c] * (0.2 + 0.45 * a); for (let s = 0; s < 6; s++) { const j = c * 6 + s, v = g * y + this.z[j]; this.z[j] = y - g * v; y = v; } this.f[c] = y; X[c][k] = X[c][k] * (1 - 0.5 * wet) + y * 0.5 * wet; } } }
}
class Gate { constructor() { this.g = 1; } run(X, n, a, wet, beat, deck) { const inc = 1 / beat; let ph = deck.beatLen ? deck.phase() - n * inc : (this.q = ((this.q || 0) + n * inc) % 1); for (let k = 0; k < n; k++) { ph += inc; const x = (((ph % 0.25) + 0.25) % 0.25) * 4, t = x < 0.55 ? 1 : 1 - (0.35 + 0.65 * a) * wet; this.g += (t - this.g) * 0.012; X[0][k] *= this.g; X[1][k] *= this.g; } } }
class Roll {
  constructor() { this.b = [new Float32Array(96000), new Float32Array(96000)]; this.n = 0; this.len = 0; }
  start(beat, a) { this.len = Math.max(480, Math.min(96000, Math.round(beat * (a > 0.75 ? 0.125 : a > 0.4 ? 0.25 : 0.5)))); this.n = 0; }
  run(X, n, a, wet, beat) { if (!this.len) this.start(beat, a); for (let k = 0; k < n; k++) { const i = this.n % this.len; if (this.n < this.len) { this.b[0][i] = X[0][k]; this.b[1][i] = X[1][k]; } else { const e = Math.min(1, i / 96, (this.len - i) / 96); for (let c = 0; c < 2; c++) X[c][k] = X[c][k] * (1 - wet) + this.b[c][i] * e * wet; } this.n++; } }
}
class Crush { constructor() { this.h = [0, 0]; this.c = 1; } run(X, n, a, wet) { const step = 1 + Math.pow(a, 1.6) * 22, q = Math.pow(2, 11 - 7 * a); for (let k = 0; k < n; k++) { this.c += 1; if (this.c >= step) { this.c -= step; this.h[0] = Math.round(X[0][k] * q) / q; this.h[1] = Math.round(X[1][k] * q) / q; } X[0][k] += (this.h[0] - X[0][k]) * wet; X[1][k] += (this.h[1] - X[1][k]) * wet; } } }
class Noise { constructor() { this.s = 1; this.z = new Float64Array(4); } run(X, n, a, wet, beat, deck) { const g = Math.tan((Math.PI * (300 * Math.pow(26, a))) / SR), h = 1 / (1 + g * (g + 0.5)), z = this.z, ph = deck.beatLen ? deck.phase() : 0.5, duck = 0.35 + 0.65 * Math.min(1, ph * 2.2); for (let k = 0; k < n; k++) for (let c = 0; c < 2; c++) { this.s = (this.s * 16807) % 2147483647; const x = this.s / 1073741823 - 1, j = c * 2, hp = (x - (g + 0.5) * z[j] - z[j + 1]) * h, bp = g * hp + z[j]; z[j] = g * hp + bp; const low = g * bp + z[j + 1]; z[j + 1] = g * bp + low; X[c][k] += bp * 0.16 * (0.3 + 0.7 * a) * duck * wet; } } }
const make = { echo: () => new Echo(), reverb: () => new Reverb(), flanger: () => new Flanger(), phaser: () => new Phaser(), gate: () => new Gate(), roll: () => new Roll(), crush: () => new Crush(), noise: () => new Noise() };
export class FxRack {
  constructor() { this.u = {}; for (const k of FX) this.u[k] = { on: false, amt: 0.5, wet: 0, tail: false, fx: null }; this.beat = SR / 2; }
  set(k, { on, amt }) { const u = this.u[k]; if (!u) return; if (amt != null) u.amt = Math.max(0, Math.min(1, amt)); if (on != null) { if (on && !u.fx) u.fx = make[k](); if (on && !u.on && k === 'roll') u.fx.start(this.beat, u.amt); u.on = on; } }
  process(A, B, n, deck) {
    this.beat = deck.beatLen ? deck.beatLen / Math.max(0.2, deck.tempo * deck.ratio) : SR / 2; const X = [A, B];
    for (const k of FX) {
      const u = this.u[k]; if (!u.on && u.wet < 1e-3 && !u.tail) { u.wet = 0; continue; } u.wet += ((u.on ? 1 : 0) - u.wet) * Math.min(1, n / 400);
      if (k === 'echo' || k === 'reverb') { const e = u.fx.run(X, n, u.amt, u.on ? 1 : 0, this.beat); u.quiet = !u.on && e < 1e-7 * n ? (u.quiet || 0) + n : 0; u.tail = u.on || u.quiet < SR; if (!u.tail) { u.fx = make[k](); u.wet = 0; } }   // 切った後も響きの残りは自然に消える
      else u.fx.run(X, n, u.amt, u.wet, this.beat, deck);
    }
  }
}
