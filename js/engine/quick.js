// 「はやい」分け方。数字は Spleeter 4stems（Deezer・MIT ライセンス）。声・ドラム・ベース・その他の強さを別々に見積もり、その割合で元の音を分ける。計算は「きれい」の約12分の1
import { Calc, NF } from './net.js?v=f55cf81a';
const T = 512, W = 1024, CH = [16, 32, 64, 128, 256, 512], B = NF / 2 + 1, TOP = 96;
export class Quick extends Calc {
  seg = T * 1024; lap = 32768;
  constructor(file) { super(file, 112); }
  net(s, X) {                                                 // X：左右の強さ（T 行 × W 列）→ 1つの楽器の強さ
    const { F, k } = this, act = (o, C, R, n) => { const m = this.f(`${s}.m${n}`), a = this.f(`${s}.a${n}`); for (let c = 0; c < C; c++) { F[this.s >> 2] = m[c]; F[(this.s >> 2) + 1] = a[c]; for (let r = 0; r < R; r++) k.aff(o.N / 4, o.p + (c * R + r) * o.ld * 4, this.s); } }, elu = (o, n) => { for (let r = 0; r < n; r++) k.elu(o.N / 4, o.p + r * o.ld * 4); };
    const fill = (o, C, R, b) => { for (let c = 0; c < C; c++) for (let r = 0; r < R; r++) { const p = (o.p >> 2) + (c * R + r) * o.ld; F.fill(b[c], p, p + o.N); } }, skips = []; let x = X, I = 2, R = T;
    for (let j = 0; j < 6; j++) { const C = CH[j], Q = R / 2, N = x.N / 2, o = this.rows(C * Q, N); this.lend(() => { const w = this.w(`${s}.c${j}`); fill(o, C, Q, this.f(`${s}.b${j}`)); for (let t = 0; t < Q; t++) { this.each(I * 25, (q) => { const r = 2 * t - 1 + (((q % 25) / 5) | 0); return r < 0 || r >= R ? this.zero : x.p + ((((q / 25) | 0) * R + r) * x.ld + (q % 5) - 1) * 4; }); this.mul(o.p + t * o.ld * 4, Q * o.ld, C, N, I * 25, w, 8); } }); if (j) this.put(x.base); skips.push(o); I = C; R = Q;
      if (j < 5) { x = this.rows(C * Q, N); F.copyWithin(x.base >> 2, o.base >> 2, (o.base >> 2) + C * Q * o.ld); act(x, C, Q, j); elu(x, C * Q); } }
    let y = skips.pop(), one = I; for (let j = 0; j < 6; j++) {   // 2倍に戻す。行と列の偶数・奇数で使う重みがちがう
      const C = j < 5 ? CH[4 - j] : 1, sk = j ? skips.pop() : null, N = y.N, o = this.rows(C * R * 2, N * 2), h = this.rows(C * 2, N), b = this.f(`${s}.v${j}`), src = sk ? [sk, y] : [y], K = one * src.length; this.lend(() => { const w = [0, 1, 2, 3].map((q) => this.w(`${s}.u${j}${q}`));
        for (let t = 0; t < R * 2; t++) { const pt = t & 1, m = t >> 1, nt = 2 + pt; for (let pf = 0; pf < 2; pf++) { const nf = 2 + pf, z = h.p + pf * C * h.ld * 4; for (let c = 0; c < C; c++) F.fill(b[c], (z >> 2) + c * h.ld, (z >> 2) + c * h.ld + N); this.each(K * nt * nf, (q) => { const c = (q / (nt * nf)) | 0, a = q % (nt * nf), r = m + pt - ((a / nf) | 0), l = pf - (a % nf), v = src[(c / one) | 0]; return r < 0 || r >= R ? this.zero : v.p + (((c % one) * R + r) * v.ld + l) * 4; }); if (C > 1) this.mul(z, h.ld, C, N, K * nt * nf, w[pt * 2 + pf]); else { const u = this.tmp2 ||= this.get(4 * (W + 32) * 4); F.fill(0, u >> 2, (u >> 2) + 4 * (W + 32)); this.mul(u, W + 32, 1, N, K * nt * nf, w[pt * 2 + pf]); k.acc(N / 4, u, z); } }
          for (let c = 0; c < C; c++) { const a = (h.p >> 2) + c * h.ld, d = a + C * h.ld; let q = (o.p >> 2) + (c * R * 2 + t) * o.ld; for (let i = 0; i < N; i++) { F[q++] = F[a + i]; F[q++] = F[d + i]; } } } });
      this.put(h.base, y.base); if (sk) this.put(sk.base); R *= 2; elu(o, C * R); act(o, C, R, 6 + j); y = o; one = C; }
    const out = new Float32Array(2 * T * W), l = this.rows(4, W); this.lend(() => { const w = this.w(`${s}.c6`), b = this.f(`${s}.b6`); for (let t = 0; t < T; t++) { for (let c = 0; c < 4; c++) F.fill(b[c] || 0, (l.p >> 2) + c * l.ld, (l.p >> 2) + c * l.ld + W); this.each(16, (q) => { const r = t - 3 + 2 * (q >> 2); return r < 0 || r >= T ? this.zero : y.p + (r * y.ld - 3 + 2 * (q & 3)) * 4; }); this.mul(l.p, l.ld, 4, W, 16, w); for (let c = 0; c < 2; c++) { const p = l.p + c * l.ld * 4; k.glu(W / 4, X.p + (c * T + t) * X.ld * 4, p, p); out.set(F.subarray(p >> 2, (p >> 2) + W), (c * T + t) * W); } } }); this.put(y.base, l.base); return out;
  }
  async run(L, R, rest = () => {}) {
    const { F } = this, X = this.rows(2 * T, W), S = new Float32Array(4 * B * T); this.spec(L, R, T, (k, t, a, b, c, d) => { const p = (t * B + k) * 4; S[p] = a; S[p + 1] = b; S[p + 2] = c; S[p + 3] = d; if (k < W) { F[(X.p >> 2) + t * X.ld + k] = Math.hypot(a, b); F[(X.p >> 2) + (T + t) * X.ld + k] = Math.hypot(c, d); } }); await rest();
    const e = []; for (let s = 0; s < 4; s++) { e.push(this.net(s, X)); await rest(); } this.put(X.base);
    for (let i = 0; i < 2 * T * W; i++) { let z = 1e-10; for (const v of e) { v[i] *= v[i]; z += v[i]; } for (const v of e) v[i] = (v[i] + 2.5e-11) / z; }
    const out = []; for (let s = 0; s < 3; s++) { const v = e[s], top = new Float32Array(2 * T); for (let r = 0; r < 2 * T; r++) { let z = 0; for (let k = W - TOP; k < W; k++) z += v[r * W + k]; top[r] = z / TOP; } out.push(this.unspec(this.seg, T, (k, t, o) => { const p = (t * B + k) * 4, a = k < W ? v[t * W + k] : top[t], b = k < W ? v[(T + t) * W + k] : top[T + t]; o[0] = S[p] * a; o[1] = S[p + 1] * a; o[2] = S[p + 2] * b; o[3] = S[p + 3] * b; }, 1)); await rest(); } return out;      // 11kHz より上は、すぐ下の割合を使う
  }
}
