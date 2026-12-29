// 曲の解析：BPM・拍の始まり・波形の絵のもと。別の計算係（Worker）と Node の両方で動く。
export const PEAK_HOP = 160;                      // 波形の細かさ：1秒に300本
const SR = 48000, HOP = 240;                      // 拍さがしの細かさ：5ミリ秒

function onePole(fc) { return 1 - Math.exp((-2 * Math.PI * fc) / SR); }

// 低・中・高の3つに分けた大きさを、一度の読み通しで作る
export function scan(L, R, keep = {}) {               // keep＝長い音源を分けて調べる時に、前の続きから始めるための覚え
  const n = L.length, np = Math.ceil(n / PEAK_HOP), nf = Math.ceil(n / HOP);
  const peaks = new Uint8Array(np * 4), env = [new Float32Array(nf), new Float32Array(nf), new Float32Array(nf)];
  const kl = onePole(170), km = onePole(2400); let { a1 = 0, a2 = 0, b1 = 0, b2 = 0 } = keep;
  let pl = 0, pm = 0, ph = 0, pk = 0, loud = 0;
  for (let i = 0; i < n; i++) {
    const x = (L[i] + R[i]) * 0.5;
    a1 += (x - a1) * kl; a2 += (a1 - a2) * kl; b1 += (x - b1) * km; b2 += (b1 - b2) * km;
    const lo = a2, mi = b2 - a2, hi = x - b2, f = (i / HOP) | 0;
    env[0][f] += lo * lo; env[1][f] += mi * mi; env[2][f] += hi * hi; loud += x * x;
    const al = Math.abs(lo), am = Math.abs(mi), ah = Math.abs(hi), ax = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (al > pl) pl = al; if (am > pm) pm = am; if (ah > ph) ph = ah; if (ax > pk) pk = ax;
    if ((i + 1) % PEAK_HOP === 0 || i === n - 1) {
      const k = ((i / PEAK_HOP) | 0) * 4, q = (v) => Math.min(255, Math.round(v * 255));
      peaks[k] = q(pl); peaks[k + 1] = q(pm); peaks[k + 2] = q(ph); peaks[k + 3] = q(pk); pl = pm = ph = pk = 0;
    }
  }
  Object.assign(keep, { a1, a2, b1, b2 }); return { peaks, env, rms: Math.sqrt(loud / Math.max(1, n)), loud };
}

function onsetCurve(env, w = [1.3, 0.8, 0.6]) {
  const n = env[0].length, o = new Float32Array(n);
  env.forEach((e, b) => {
    let mean = 0; for (const v of e) mean += v; mean = mean / n + 1e-12;
    const lg = e.map((v) => Math.log1p((v / mean) * 8));
    for (let i = 2; i < n; i++) o[i] += w[b] * Math.max(0, lg[i] - Math.max(lg[i - 1], lg[i - 2]));
  });
  const W = 100; let s = 0; const out = new Float32Array(n);   // まわりの平均を引いて、静かな所と大きい所をそろえる
  for (let i = 0; i < n + W; i++) { if (i < n) s += o[i]; if (i - 2 * W >= 0) s -= o[i - 2 * W]; const c = i - W; if (c >= 0 && c < n) out[c] = Math.max(0, o[c] - s / (2 * W)); }
  return out;
}

function fold(o, period, bins) {                  // 拍の長さで折りたたみ、いちばん山が集まる所を見る
  const h = new Float32Array(bins), k = bins / period;
  for (let i = 0; i < o.length; i++) if (o[i] > 0) { const x = i * k; h[Math.floor(x) % bins] += o[i]; }
  let best = -1, at = 0;
  for (let b = 0; b < bins; b++) { const v = h[b] + 0.6 * (h[(b + 1) % bins] + h[(b + bins - 1) % bins]); if (v > best) { best = v; at = b; } }
  return [best, at];
}

export function findBeat(L, R, env, { min = 72, max = 178 } = {}) {
  const o = onsetCurve(env), n = o.length, fps = SR / HOP; let sum = 0; for (const v of o) sum += v;
  if (n < fps * 4 || sum < 1e-3) return { bpm: 0, firstBeat: 0, confidence: 0 };
  const acf = (lag) => { const i0 = Math.floor(lag), f = lag - i0; let s = 0; const m = n - i0 - 1; for (let i = 0; i < m; i++) s += o[i] * (o[i + i0] * (1 - f) + o[i + i0 + 1] * f); return s / m; };
  const c = [];
  for (let b = min; b <= max; b += 0.5) { const p = (60 * fps) / b; c.push([b, (acf(p) + 0.5 * acf(p * 2) + 0.25 * acf(p * 4)) * Math.exp(-0.5 * (Math.log2(b / 122) / 0.75) ** 2)]); }
  c.sort((a, b) => b[1] - a[1]);
  const seeds = []; for (const [b] of c) if (seeds.every((s) => Math.abs(s - b) > 2)) { seeds.push(b); if (seeds.length === 3) break; }
  let top = { v: -1 };
  for (const s of seeds) {
    const pr = Math.exp(-0.5 * (Math.log2(s / 122) / 0.75) ** 2), try_ = (b) => { const p = (60 * fps) / b, bins = Math.round(p / 2); const [v, at] = fold(o, p, bins); return { v: (v / sum) * Math.sqrt(bins) * pr, b, at: ((at + 0.5) / bins) * p }; };
    let loc = { v: -1 };
    for (let b = s - 1; b <= s + 1; b += Math.max(0.004, (s * 3) / n)) { const t = try_(b); if (t.v > loc.v) loc = t; }
    const w = Math.max(0.02, (s * 4) / n); for (let b = loc.b - w; b <= loc.b + w; b += w / 20) { const t = try_(b); if (t.v > loc.v) loc = t; }
    const r = Math.round(loc.b); if (Math.abs(r - loc.b) < 0.06) { const t = try_(r); if (t.v > loc.v * 0.97) loc = t; }   // ほとんどの曲は整数のBPM
    if (loc.v > top.v) top = loc;
  }
  let beat = (60 * SR) / top.b, phase = top.at * HOP;
  // 速い答えで、強い音（低・中）が1拍おきにしか無ければ、本当は半分の速さ
  if (top.b > 150) {
    const q = onsetCurve(env, [1.3, 0.8, 0]), e = [0, 0]; let i = 0;
    for (let t = phase / HOP; t < n - 3; t += beat / HOP, i++) { let m = 0; for (let k = -2; k <= 2; k++) m = Math.max(m, q[Math.max(0, Math.round(t) + k)]); e[i % 2] += m; }
    if (Math.min(...e) < 0.5 * Math.max(...e)) { if (e[1] > e[0]) phase += beat; beat *= 2; }
  }
  // 曲をいくつかに分けて拍のまわりを重ね、「曲が進むほど拍がずれる量」を測ってBPMを直す
  const H = 24, W = 90, total = Math.floor((L.length - phase) / beat), S = Math.max(1, Math.min(16, Math.floor(total / 8)));
  const stack = (from, to) => {
    const acc = new Float64Array(W * 2);
    for (let i = from; i < to; i++) {
      const base = Math.round(phase + i * beat) - W * H; if (base < 0 || base + 2 * W * H >= L.length) continue;
      for (let k = 0; k < W * 2; k++) { let e = 0; for (let j = 0; j < H; j += 2) { const x = L[base + k * H + j] + R[base + k * H + j]; e += x * x; } acc[k] += Math.sqrt(e); }
    }
    const up = new Float64Array(W * 2);
    for (let k = 10; k < W * 2 - 6; k++) { let a = 0, b = 0; for (let j = 1; j <= 8; j++) a += acc[k - j]; for (let j = 0; j < 5; j++) b += acc[k + j]; up[k] = Math.max(0, b / 5 - a / 8); }
    return up;
  };
  for (let round = 0; round < 3 && S >= 3; round++) {
    const all = stack(0, total), pts = [];
    for (let q = 0; q < S; q++) {
      const from = Math.floor((q * total) / S), to = Math.floor(((q + 1) * total) / S), u = stack(from, to), cc = []; let best = -1, at = 0;
      for (let d = -40; d <= 40; d++) { let c = 0; for (let k = 45; k < W * 2 - 45; k++) c += all[k] * u[k + d]; cc.push(c); if (c > best) { best = c; at = d; } }
      if (best <= 0 || Math.abs(at) === 40) continue;
      const l = cc[at + 39], r = cc[at + 41], den = l - 2 * best + r, fine = den < 0 ? (0.5 * (l - r)) / den : 0;
      pts.push([(from + to) / 2, (at + fine) * H, best]);
    }
    if (pts.length < 3) break;
    let sw = 0, mx = 0, my = 0; for (const [x, y, w] of pts) { sw += w; mx += w * x; my += w * y; } mx /= sw; my /= sw;
    let num = 0, den = 0; for (const [x, y, w] of pts) { num += w * (x - mx) * (y - my); den += w * (x - mx) ** 2; }
    const slope = num / den; if (!Number.isFinite(slope) || Math.abs(slope) > beat * 0.004) break;
    beat += slope; phase += my - slope * mx; if (Math.abs(slope) * total < 4) break;
  }
  let bpm = (60 * SR) / beat;                       // 曲の終わりまでで 3ミリ秒も変わらないなら、きりのよい数字にする
  for (const unit of [1, 0.5]) { const r = Math.round(bpm / unit) * unit; if (Math.abs((60 * SR) / r - beat) * total < SR * 0.003) { phase += ((beat - (60 * SR) / r) * total) / 2; bpm = r; beat = (60 * SR) / r; break; } }
  const up = stack(0, total); let rise = 0, at = W; for (let k = 0; k < W * 2; k++) if (up[k] > rise) { rise = up[k]; at = k; }
  phase += (at - W) * H; phase = ((phase % beat) + beat) % beat;
  return { bpm: Math.round(bpm * 10000) / 10000, firstBeat: phase, confidence: Math.min(1, top.v / 4) };
}

export function analyze(L, R) {
  const s = scan(L, R), b = findBeat(L, R, s.env);
  const gain = s.rms > 1e-4 ? Math.max(0.5, Math.min(2, 0.13 / s.rms)) : 1;       // 曲ごとの音量差をならす
  return { ...b, gain, peaks: s.peaks };
}

// 長い音源を、届いた分から約44秒ずつ調べる。全部をメモリに置かない。
// ミックス音源は途中でBPMが変わるので、同じ拍が続く区間（map）に分けて覚える
const WIN = 480 * 4369;
export class LongScan {
  constructor(frames) { this.frames = frames; this.peaks = new Uint8Array(Math.ceil(frames / PEAK_HOP) * 4); this.l = new Float32Array(WIN); this.r = new Float32Array(WIN); this.n = 0; this.at = 0; this.keep = {}; this.loud = 0; this.parts = []; }
  push(L, R) { for (let i = 0; i < L.length;) { const c = Math.min(L.length - i, WIN - this.n); this.l.set(L.subarray(i, i + c), this.n); this.r.set((R || L).subarray(i, i + c), this.n); this.n += c; i += c; if (this.n === WIN) this.look(); } }
  look() {
    if (!this.n) return; const l = this.l.subarray(0, this.n), r = this.r.subarray(0, this.n), s = scan(l, r, this.keep), b = this.n > SR * 8 ? findBeat(l, r, s.env) : { bpm: 0 }; this.peaks.set(s.peaks.subarray(0, this.peaks.length - (this.at / PEAK_HOP) * 4), (this.at / PEAK_HOP) * 4); this.loud += s.loud;
    if (b.bpm && b.confidence > 0.12) this.beat(b); this.at += this.n; this.n = 0;
  }
  // 前の区間の拍を先へのばした線と比べる。合っていれば続き（直線を当て直して細かく合わせる）、合わなければ新しい区間
  beat(b) {
    const mid = (len, first) => this.at + first + Math.round((this.n / 2 - first) / len) * len, last = this.parts.at(-1); let len = (60 * SR) / b.bpm, t = mid(len, b.firstBeat);
    if (last) { for (const k of [2, 0.5]) if (Math.abs((len * k) / last.len - 1) < 0.004) { len *= k; if (k === 2) { const off = (x) => { const q = (x - last.t0) / last.len; return Math.abs(q - Math.round(q)); }; if (off(t + len / 2) < off(t)) t += len / 2; } break; }      // 倍・半分に数えた時は、前の区間の数え方にそろえる
      const q = (t - last.t0) / last.len, n = Math.round(q); if (Math.abs(len / last.len - 1) < 0.004 && Math.abs(q - n) < 0.12) { last.pts.push([n, t]); last.end = this.at + this.n; fit(last); return; } }
    this.parts.push({ at: this.at, end: this.at + this.n, t0: t, len, pts: [[0, t]] });
  }
  end() {
    this.look(); const p = this.parts; for (let k = 1; k + 1 < p.length; k++) { const a = p[k - 1], c = p[k + 1]; if (p[k].pts.length > 1) continue; const q = (c.t0 - a.t0) / a.len; if (Math.abs(c.len / a.len - 1) < 0.004 && Math.abs(q - Math.round(q)) < 0.12) { const n = Math.round(q); for (const [i, t] of c.pts) a.pts.push([n + i, t]); a.end = c.end; fit(a); p.splice(k, 2); k--; } }      // 1回だけ外れた所は、前後が同じ拍なら無かったことにする
    const map = p.map((s, k) => ({ at: k ? s.at : 0, bpm: Math.round(((60 * SR) / s.len) * 10000) / 10000, firstBeat: s.t0 })), main = p.map((s, k) => [s.end - s.at, k]).sort((a, b) => b[0] - a[0])[0]?.[1], rms = Math.sqrt(this.loud / Math.max(1, this.frames)), m = map[main] || { bpm: 0, firstBeat: 0 };
    return { bpm: m.bpm, firstBeat: m.firstBeat, map: map.length > 1 ? map : null, gain: rms > 1e-4 ? Math.max(0.5, Math.min(2, 0.13 / rms)) : 1, peaks: this.peaks, frames: this.frames };
  }
}
function fit(s) { let mx = 0, my = 0; for (const [n, t] of s.pts) { mx += n; my += t; } mx /= s.pts.length; my /= s.pts.length; let a = 0, b = 0; for (const [n, t] of s.pts) { a += (n - mx) * (t - my); b += (n - mx) ** 2; } if (b) { s.len = a / b; s.t0 = my - s.len * mx; } }
// 今の位置の区間
export const partAt = (map, p) => { let k = 0; while (k + 1 < map.length && map[k + 1].at <= p) k++; return k; };
