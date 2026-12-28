// 声・ドラム・ベース・その他に分ける（端末の中だけでできる簡易な方法）。
// 声＝真ん中にあって長く伸びる音、ドラム＝短くはじける音、ベース＝低くて伸びる音、その他＝残り全部。
// 4つを足すと必ず元の曲に戻る。
const N = 4096, H = 1024, HB = N / 2, TM = 8, FM = 8;     // TM・FM：前後・上下に見る幅
const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2), rev = new Uint16Array(N), win = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / N); sin[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 12; b++) r |= ((i >> b) & 1) << (11 - b); rev[i] = r; win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); }
export function fft(re, im, inv = false) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  const sg = inv ? 1 : -1; for (let s = 1; s < N; s <<= 1) { const st = N / (s << 1); for (let k = 0; k < s; k++) { const c = cos[k * st], d = sg * sin[k * st]; for (let i = k; i < N; i += s << 1) { const j = i + s, a = re[j] * c - im[j] * d, b = re[j] * d + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; } } }
}
// 9個の真ん中の値。並べ替えずに、決まった順の比べ方だけで出す（速い）
const v9 = new Float32Array(9);
function med9() {
  let a = v9[0], b = v9[1], c = v9[2], d = v9[3], e = v9[4], f = v9[5], g = v9[6], h = v9[7], i = v9[8], t;
  if (b > c) { t = b; b = c; c = t; } if (e > f) { t = e; e = f; f = t; } if (h > i) { t = h; h = i; i = t; }
  if (a > b) { t = a; a = b; b = t; } if (d > e) { t = d; d = e; e = t; } if (g > h) { t = g; g = h; h = t; }
  if (b > c) { t = b; b = c; c = t; } if (e > f) { t = e; e = f; f = t; } if (h > i) { t = h; h = i; i = t; }
  if (a > d) d = a; if (d > g) g = d; if (f > i) f = i; if (c > f) c = f; if (e > h) { t = e; e = h; h = t; } if (b > e) e = b; if (e > h) e = h;
  if (e > c) { t = e; e = c; c = t; } if (g > e) { t = g; g = e; e = t; } if (e > c) e = c; return e;
}
export const PARTS = ['voice', 'drums', 'bass', 'other'];
export class Splitter {
  constructor(out) {
    this.out = out; this.inL = new Float32Array(N); this.inR = new Float32Array(N); this.fill = 0; this.q = []; this.fr = 0; this.ola = [0, 1, 2].map(() => [new Float64Array(N), new Float64Array(N)]); this.dry = []; this.skip = N - H; this.total = 0; this.sent = 0; this.re = new Float64Array(N); this.im = new Float64Array(N); this.prev = new Float32Array(HB + 1);
    this.band = new Float32Array(HB + 1); this.low = new Float32Array(HB + 1); for (let k = 0; k <= HB; k++) { const f = (k * 48000) / N, s = (a, b) => Math.max(0, Math.min(1, (f - a) / (b - a))); this.band[k] = s(130, 220) * (1 - s(8500, 12000)); this.low[k] = 1 - s(150, 260); }
  }
  push(L, R) { this.total += L.length; for (let i = 0; i < L.length; ) { const c = Math.min(H - this.fill, L.length - i); this.inL.set(L.subarray(i, i + c), N - H + this.fill); this.inR.set(R.subarray(i, i + c), N - H + this.fill); this.fill += c; i += c; if (this.fill === H) this.frame(); } }
  frame() {
    const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) { re[i] = this.inL[i] * win[i]; im[i] = this.inR[i] * win[i]; } this.dry.push([this.inL.slice(0, H), this.inR.slice(0, H)]);
    this.inL.copyWithin(0, H); this.inR.copyWithin(0, H); this.inL.fill(0, N - H); this.inR.fill(0, N - H); this.fill = 0; fft(re, im);
    const mag = new Float32Array(HB + 1), mid = new Float32Array(HB + 1); for (let k = 0; k <= HB; k++) { const j = (N - k) & (N - 1), lr = (re[k] + re[j]) / 2, li = (im[k] - im[j]) / 2, rr = (im[k] + im[j]) / 2, ri = (re[j] - re[k]) / 2, a = lr * lr + li * li, b = rr * rr + ri * ri; mag[k] = Math.sqrt(a + b); const sim = (2 * (lr * rr + li * ri)) / (a + b + 1e-12); mid[k] = Math.max(0, Math.min(1, (sim - 0.55) / 0.4)); }
    this.q.push({ re, im, mag, mid }); if (this.q.length > 2 * TM + 1) this.q.shift(); this.fr++; if (this.fr > TM) this.emit(Math.min(this.q.length - 1 - TM, TM));
  }
  emit(ci) {
    const f = this.q[ci], q = this.q, m = f.mag, K = HB + 1, mv = new Float32Array(K), md = new Float32Array(K), mb = new Float32Array(K), near = Array.from({ length: 9 }, (_, t) => q[Math.max(0, Math.min(q.length - 1, ci + t * 2 - TM))].mag);
    for (let k = 0; k < K; k++) {
      for (let t = 0; t < 9; t++) v9[t] = near[t][k]; const h = med9(); for (let d = 0; d < 9; d++) { const j = k + d * 2 - FM; v9[d] = m[j < 0 ? -j : j >= K ? 2 * K - 2 - j : j]; } const p = med9();
      const h2 = h * h, p2 = p * p * 1.1, harm = h2 / (h2 + p2 + 1e-12), perc = 1 - harm; md[k] = perc * (perc > 0.5 ? 1 : perc * 2); const left = 1 - md[k]; mb[k] = left * this.low[k]; mv[k] = (left - mb[k]) * f.mid[k] * this.band[k];
    }
    [mv, md, mb].forEach((mask, p) => { const re = this.re, im = this.im; for (let k = 0; k < K; k++) { const g = mask[k]; re[k] = f.re[k] * g; im[k] = f.im[k] * g; if (k && k < HB) { re[N - k] = f.re[N - k] * g; im[N - k] = f.im[N - k] * g; } } fft(re, im, true); const [a, b] = this.ola[p]; for (let i = 0; i < N; i++) { const w = (win[i] * 0.5) / N; a[i] += re[i] * w; b[i] += im[i] * w; } });
    const o = this.ola.map(([a, b]) => { const r = [Float32Array.from(a.subarray(0, H)), Float32Array.from(b.subarray(0, H))]; a.copyWithin(0, H); a.fill(0, N - H); b.copyWithin(0, H); b.fill(0, N - H); return r; }), d = this.dry.shift(); o.push([0, 1].map((c) => { const x = d[c]; for (let i = 0; i < H; i++) x[i] -= o[0][c][i] + o[1][c][i] + o[2][c][i]; return x; }));
    if (this.skip > 0) { this.skip -= H; return; } const c = Math.min(H, this.total - this.sent); if (c <= 0) return; this.sent += c; this.out(c === H ? o : o.map((x) => x.map((v) => v.subarray(0, c))));
  }
  end() { const t = this.total, z = new Float32Array(H); while (this.sent < t) { const was = this.total; this.push(z.subarray(0, H - this.fill), z.subarray(0, H - this.fill)); this.total = was; } }
}
