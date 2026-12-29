// 1曲を通して AI にかける段取り。少しずつ読み、44.1kHz に直して AI に渡し、となりと重ねてつなぎ、48kHz の 声・ドラム・ベース・その他 で書く。
// その他＝元の曲 − 声 − ドラム − ベース。だから4つを足すと元の曲に戻る。
const HALF = 32, EDGE = HALF * 2 + 8;
const bes = (x) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / 2 / k) ** 2; s += t; } return s; };
// 速さ（1秒の数）を変える。出る i 個目＝入る側の i×a/b の所。何個目からでも同じ答えになる
export class Rate {
  constructor(a, b, cut) { this.a = a; this.b = b; this.t = []; for (let f = 0; f < b; f++) { const h = new Float32Array(HALF * 2); let s = 0; for (let j = 0; j < HALF * 2; j++) { const x = j - HALF + 1 - f / b, y = Math.PI * cut * x, q = x / HALF; s += h[j] = Math.abs(q) >= 1 ? 0 : (y ? Math.sin(y) / y : 1) * bes(7 * Math.sqrt(1 - q * q)); } for (let j = 0; j < HALF * 2; j++) h[j] /= s; this.t.push(h); } }
  run(x, x0, i0, n) { const o = new Float32Array(n), { a, b, t } = this; for (let i = 0; i < n; i++) { const p = (i0 + i) * a, f = p % b, h = t[f], q = (p - f) / b - x0 - HALF + 1; let s = 0; for (let j = 0; j < HALF * 2; j++) s += h[j] * x[q + j]; o[i] = s; } return o; }
}
export const plan = (frames, seg, lap) => { const all = Math.ceil((frames * 147) / 160), hop = seg - lap, n = all <= seg ? 1 : 1 + Math.ceil((all - seg) / hop); return { all, n, at: (k) => (k && k === n - 1 ? all - seg : k * hop) }; };       // 最後の回は、曲の終わりにそろえる
// read(位置, 数) → 左右交互の16bit（曲の外は0）／ calc(左, 右) → [声, ドラム, ベース] の左右／ write(位置, 4つの16bit)／ step(終わった回の数)
export async function stems({ frames, seg, lap, from = 0, ahead = 1, read, calc, write, step = () => {} }) {
  const { all, n, at } = plan(frames, seg, lap), down = new Rate(160, 147, 0.86), up = new Rate(147, 160, 0.94), jobs = new Map();
  const take = async (k) => { const a = at(k), x0 = Math.floor((a * 160) / 147) - HALF, d = await read(x0, Math.ceil((seg * 160) / 147) + EDGE), c = [0, 1].map((s) => { const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d[i * 2 + s] / 32767; return down.run(x, x0, a, seg); }); return c.some((x) => x.some((v) => v > 1e-4 || v < -1e-4)) ? calc(...c, k) : null; };       // 音の無い所は計算しない
  const ask = (k) => { for (let j = k; j < Math.min(n, k + ahead); j++) if (!jobs.has(j)) { const p = take(j); p.catch(() => {}); jobs.set(j, p); } const p = jobs.get(k); return p; }, till = (k) => (k === n - 1 ? frames : Math.floor(((at(k) + seg - lap - HALF - 2) * 160) / 147));
  const first = Math.max(0, Math.min(from, n - 1) - 1); let was = null, done = 0;
  for (let k = from ? first : 0; k < n; k++) {
    const y = ((await ask(k)) || [0, 1, 2].map(() => [new Float32Array(seg), new Float32Array(seg)])).flat(), a = at(k), e = was ? at(k - 1) + seg - lap : a, z0 = e - EDGE, end = k === n - 1 ? all : a + seg - lap; jobs.delete(k);
    if (was) y.forEach((v, c) => { const o = was[c], b = at(k - 1); v.set(o.subarray(a - b, e - b)); for (let i = 0; i < lap; i++) { const w = (i + 0.5) / lap, j = e - a + i; v[j] = o[e - b + i] * (1 - w) + v[j] * w; } });
    const to = till(k); if (from && k < from) { done = to; was = y; continue; }                // 途中から：前の回は、つなぎ目のためだけに計算し直す
    const parts = y.map((v, c) => { const z = new Float32Array(end - z0 + EDGE + lap); if (was) z.set(was[c].subarray(z0 - at(k - 1), e - at(k - 1))); z.set(v.subarray(e - a, Math.min(seg, end - a + EDGE)), EDGE); return up.run(z, z0, done, to - done); }), mix = await read(done, to - done), out = [0, 1, 2, 3].map(() => new Int16Array(mix.length));
    for (let i = 0; i < mix.length; i++) { let r = mix[i]; for (let p = 0; p < 3; p++) { const v = Math.max(-32768, Math.min(32767, Math.round(parts[p * 2 + (i & 1)][i >> 1] * 32767))); out[p][i] = v; r -= v; } out[3][i] = Math.max(-32768, Math.min(32767, r)); }
    await write(done, out); done = to; was = y; await step(k + 1, n);
  }
  return n;
}
