// 効果音のパッド。音はすべて DJ studio が計算で作る（だれの素材も使わない）。
import { SR } from './dsp.js?v=62129c9e';
export const SOUNDS = [['clap', '手拍子'], ['horn', 'ホーン'], ['rise', '上昇'], ['drop', '落下'], ['siren', '警報'], ['laser', 'ビーム'], ['roll', 'ロール'], ['boom', 'ドン']];
export function makeSound(k) {
  let s = 77; const r = () => ((s = (s * 16807) % 2147483647) / 1073741823) - 1, T = 2 * Math.PI, dur = { clap: 0.35, horn: 1.1, rise: 4, drop: 2.2, siren: 2.4, laser: 0.45, roll: 2, boom: 1.6 }[k], n = Math.round(SR * dur), x = new Float32Array(n); let p = 0, lp = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, q = i / n; let v = 0;
    if (k === 'clap') { const e = [0, 0.011, 0.023].reduce((a, d) => a + (t >= d ? Math.exp(-(t - d) * 220) : 0), 0) * 0.5 + (t > 0.03 ? Math.exp(-(t - 0.03) * 22) : 0); const w = r(); lp += (w - lp) * 0.35; hp += (lp - hp) * 0.09; v = (lp - hp) * e * 2.2; }
    if (k === 'horn') { p += (T * 233 * (1 + 0.02 * Math.exp(-t * 30))) / SR; for (const m of [1, 1.004, 1.5, 2.003]) v += Math.tanh(3 * Math.sin(p * m)) * 0.25; const g = t < 0.12 ? 1 : t < 0.17 ? 0.05 : 1; v *= g * Math.min(1, t * 90) * Math.min(1, (dur - t) * 7); lp += (v - lp) * 0.4; v = lp; }
    if (k === 'rise') { p += (T * 180 * Math.pow(14, q)) / SR; const w = r(); lp += (w - lp) * (0.02 + 0.6 * q); v = (0.25 * Math.sin(p) + lp * 0.7) * q * q; }
    if (k === 'drop') { p += (T * 900 * Math.pow(0.045, q)) / SR; v = Math.tanh(1.6 * Math.sin(p)) * Math.pow(1 - q, 1.4) * 0.8; }
    if (k === 'siren') { p += (T * (720 + 330 * Math.sin(T * 1.7 * t))) / SR; v = Math.tanh(1.4 * Math.sin(p)) * 0.6 * Math.min(1, t * 40) * Math.min(1, (dur - t) * 9); }
    if (k === 'laser') { p += (T * (2600 * Math.exp(-t * 11) + 90)) / SR; v = Math.sin(p) * Math.exp(-t * 6) * 0.8; }
    if (k === 'roll') { const u = (t * (10 + 12 * q)) % 1; const w = r(); hp += (w - hp) * 0.2; v = ((w - hp) * 0.5 + Math.sin(T * 185 * t) * 0.3) * Math.exp(-u * 5) * (0.3 + 0.7 * q) * Math.min(1, (dur - t) * 40); }
    if (k === 'boom') { p += (T * (38 + 90 * Math.exp(-t * 16))) / SR; v = Math.tanh(1.8 * Math.sin(p)) * Math.exp(-t * 2.6); }
    x[i] = v;
  }
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); for (let i = 0; i < n; i++) x[i] = (x[i] / m) * 0.8 * Math.min(1, i / 48, (n - 1 - i) / 240); return x;
}
export class Sampler {
  constructor() { this.s = new Map(); this.v = []; this.vol = 0.8; this.g = 0.8; }
  load(id, L, R) { this.s.set(id, [L, R || L]); }
  hit(id) { const s = this.s.get(id); if (!s) return; for (const v of this.v) if (v.id === id) v.out = true; if (this.v.length > 15) this.v[0].out = true; this.v.push({ id, s, i: 0, f: 1, out: false }); }   // 連打すると前の音を短く消して鳴らし直す
  stop(id) { for (const v of this.v) if (id == null || v.id === id) v.out = true; }
  playing(id) { return this.v.some((v) => v.id === id && !v.out); }
  process(L, R, n) { for (const v of this.v) for (let k = 0; k < n; k++) { if (v.out) v.f -= 1 / 240; if (v.f <= 0 || v.i >= v.s[0].length) { v.dead = true; break; } this.g += (this.vol - this.g) * 0.002; const g = v.f * this.g; L[k] += v.s[0][v.i] * g; R[k] += v.s[1][v.i] * g; v.i++; } if (this.v.some((v) => v.dead)) this.v = this.v.filter((v) => !v.dead); }
}
