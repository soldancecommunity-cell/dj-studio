// 練習用の曲。DJ studio が自分で作るリズムなので、だれの曲も使っていない。
const SR = 48000;
export function makeDemo(kind) {
  const [bpm, root, name] = kind ? [124, 196, '練習曲 夕方'] : [118, 220, '練習曲 朝'], b = (60 * SR) / bpm, n = Math.round(b * 128), x = new Float32Array(n), y = new Float32Array(n); let s = 11 + kind; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const add = (t, len, f, pan = 0) => { t = Math.round(t); for (let k = 0; k < len && t + k < n; k++) { const v = f(k); x[t + k] += v * (1 - Math.max(0, pan)); y[t + k] += v * (1 + Math.min(0, pan)); } };
  for (let i = 0; i < 128; i++) {
    const t = i * b, bar = i >> 2, full = bar >= 4 && bar < 28, brk = bar >= 16 && bar < 20;
    if (!brk) add(t, 9000, (k) => 0.62 * Math.exp(-k / 2300) * Math.sin((2 * Math.PI * (46 * k + 1300 * (1 - Math.exp(-k / 600)))) / SR));
    if (full && i % 2) add(t, 6000, (k) => 0.24 * Math.exp(-k / 1200) * r()); if (bar >= 2) add(t + b / 2, 2200, (k) => 0.12 * Math.exp(-k / 420) * r(), 0.3); if (full) add(t + b * 0.75, 1400, (k) => 0.06 * Math.exp(-k / 260) * r(), -0.4);
    const ch = [1, 0.8909, 0.7937, 0.8409][(bar >> 1) % 4]; if (bar >= 4 && !brk) for (const q of [0.5, 0.75]) add(t + q * b, b * 0.24, (k) => 0.24 * Math.exp(-k / 5000) * Math.tanh(2 * Math.sin((2 * Math.PI * (root / 4) * ch * k) / SR)));
    if (bar >= 8 || brk) [1, 1.189, 1.498].forEach((m, q) => add(t + (kind ? q * b * 0.25 : 0), b * 0.9, (k) => 0.055 * Math.min(1, k / 400) * Math.exp(-k / 9000) * Math.sin((2 * Math.PI * root * 2 * ch * m * k) / SR + 0.8 * Math.sin((2 * Math.PI * root * 4 * ch * m * k) / SR)), (q - 1) * 0.5));
  }
  const buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf), w = (o, t) => [...t].forEach((c, k) => v.setUint8(o + k, c.charCodeAt(0))); w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, Math.tanh(x[i]) * 30000, true); v.setInt16(46 + i * 4, Math.tanh(y[i]) * 30000, true); } return new File([buf], `${name}.wav`, { type: 'audio/wav', lastModified: 1 });
}
