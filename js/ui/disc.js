// 回るターンテーブル。曲の位置と円盤の角度が1対1なので、同じ場所ではいつも同じ向きになる。
// 絵は大きさが決まった時に1回だけ描き、あとは回すだけ（電池と滑らかさのため）。
import { el, clamp } from './kit.js'; import { S } from '../state.js'; import { audio } from '../audio.js';
const TURN = 1.8 * 48000;                                    // 1周ぶんの長さ（33と1/3回転）
const PV = 0.86, REACH = 1.05, REST = 58, calm = matchMedia('(prefers-reduced-motion: reduce)');      // 腕の付け根・長さ・休む角度（円盤の半径を1とする）
const swing = (r) => { const d = PV * Math.SQRT2; return (Math.acos((d * d + REACH * REACH - r * r) / (2 * d * REACH)) * 180) / Math.PI; };     // 針先が中心から r の所に来る角度
export function disc(i) {
  const [base, spin, shine, arm] = Array.from({ length: 4 }, () => el('canvas')), glow = el('i'), pl = el('div', 'pl', base, spin, shine, glow, arm), n = el('div', 'disc empty', pl); arm.className = 'arm'; n.setAttribute('role', 'img'); n.setAttribute('aria-label', `${i ? '右' : '左'}のターンテーブル。回すと曲をこすれます`);
  let D = 0, turn = '', sw = REST, swTxt = '', lit = '';
  function paint() {
    const dpr = Math.min(3, devicePixelRatio || 1), P = Math.round(D * dpr), R = P / 2, css = getComputedStyle(n), v = (k) => css.getPropertyValue(k).trim(), deck = v('--deck'), on = v('--on'), pen = (c) => { c.width = c.height = P; const x = c.getContext('2d'); x.translate(R, R); return x; }, ring = (x, r, w, c, a = 1) => { x.globalAlpha = a; x.lineWidth = w; x.strokeStyle = c; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); x.globalAlpha = 1; }, dot = (x, r, c, a = 1) => { x.globalAlpha = a; x.fillStyle = c; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.globalAlpha = 1; };
    let x = pen(base), g = x.createLinearGradient(-R, -R, R, R); g.addColorStop(0, v('--border-input')); g.addColorStop(0.5, v('--border')); g.addColorStop(1, v('--raised')); dot(x, R * 0.985, g); dot(x, R * 0.9, v('--bg'));
    for (let r = 0.86, k = 0; r > 0.4; r -= 2.2 / Math.max(40, D), k++) ring(x, R * r, Math.max(0.6, dpr * 0.45), v('--muted'), k % 9 === 0 ? 0.03 : 0.1 + 0.06 * Math.sin(k * 1.7));      // みぞ。ところどころ曲間のように空ける
    x = pen(spin); const N = D < 90 ? 28 : 48; for (let k = 0; k < N; k++) { x.save(); x.rotate((k / N) * Math.PI * 2); x.globalAlpha = 0.75; x.fillStyle = v('--bg'); x.beginPath(); x.arc(0, -R * 0.943, R * (D < 90 ? 0.03 : 0.02), 0, 7); x.fill(); x.restore(); }
    dot(x, R * 0.37, deck); ring(x, R * 0.31, Math.max(1, R * 0.012), on, 0.35); x.fillStyle = on; x.globalAlpha = 0.85; x.beginPath(); x.arc(0, 0, R * 0.27, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42); x.arc(0, 0, R * 0.13, -Math.PI / 2 + 0.42, -Math.PI / 2 - 0.42, true); x.fill(); x.globalAlpha = 1;
    x.fillStyle = v('--text'); const w = Math.max(2 * dpr, R * 0.032); x.beginPath(); x.roundRect(-w / 2, -R * 0.87, w, R * 0.46, w / 2); x.fill(); dot(x, R * 0.05, v('--bg'));      // 白い線＝今の向きの目印
    x = pen(shine); if (x.createConicGradient) { const c = x.createConicGradient(-0.9, 0, 0); for (const [at, a] of [[0, 0], [0.07, 0.2], [0.14, 0], [0.5, 0], [0.57, 0.14], [0.64, 0], [1, 0]]) c.addColorStop(at, `rgba(255,255,255,${a})`); x.fillStyle = c; x.beginPath(); x.arc(0, 0, R * 0.89, 0, 7); x.arc(0, 0, R * 0.375, 0, 7, true); x.fill(); }
    x = pen(arm); x.translate(R * PV, -R * PV); x.rotate(Math.PI * 0.75); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = R * 0.06; x.fillStyle = v('--text'); const t = Math.max(1.6 * dpr, R * 0.034); x.beginPath(); x.roundRect(-R * 0.1, -t / 2, R * (REACH + 0.04), t, t / 2); x.fill(); x.fillStyle = deck; x.beginPath(); x.roundRect(R * (REACH - 0.13), -R * 0.05, R * 0.17, R * 0.1, R * 0.025); x.fill(); x.shadowBlur = 0; dot(x, R * 0.115, v('--border-input')); dot(x, R * 0.06, v('--bg')); turn = swTxt = '';
  }
  // 回す：さわっただけでは何も起きない。少し動かすか、少し押さえ続けると円盤をつかむ
  let id = null, last = 0, p = 0, x0 = 0, y0 = 0, held = false, timer = 0, now = null; const ang = (e) => { const r = pl.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
  const grab = () => { clearTimeout(timer); if (id === null || held || !S.d[i].track) return; held = true; p = audio.pos(i); last = ang(now); audio.send('scratch', i, { on: true }); n.classList.add('held'); };
  n.addEventListener('pointerdown', (e) => { if (id !== null || e.button > 0 || !S.d[i].track) return; id = e.pointerId; try { n.setPointerCapture(id); } catch {} now = e; x0 = e.clientX; y0 = e.clientY; held = false; timer = setTimeout(grab, 140); });
  // 画面がつまると、指の動きがまとめて届く。最後の1つだけ見ると回った向きを数え違えるので、全部を順に数える
  n.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const all = e.getCoalescedEvents?.() || []; for (const q of all.length ? all : [e]) step(q); });
  const step = (e) => { now = e; if (!held) { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 6) grab(); return; } let d = ang(e) - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; last = ang(e); p = clamp(p + (d / (2 * Math.PI)) * TURN, 0, S.d[i].track.frames - 1); audio.send('scratch', i, { p }); };
  const end = (e) => { if (e.pointerId !== id) return; id = null; clearTimeout(timer); if (held) audio.send('scratch', i, { on: false }); held = false; n.classList.remove('held'); }; n.addEventListener('pointerup', end); n.addEventListener('pointercancel', end);
  return { el: n, size(w, h) { const d = Math.max(24, Math.floor(Math.min(h, (w + 3) / 1.075))), out = d * 0.075 - 3 - (w - d) / 2; pl.style.marginRight = `${clamp(Math.ceil(2 * out), 0, Math.max(0, w - d))}px`;      // 休んでいる腕は円盤より少し右に出る。端で切れないだけ空ける
    if (d !== D) { D = d; pl.style.width = pl.style.height = `${D}px`; paint(); } }, tick() {
    const t = S.d[i].track, s = audio.last?.d[i], at = t ? audio.pos(i) : 0, a = `rotate(${(((at % TURN) / TURN) * 360).toFixed(2)}deg)`; if (a !== turn) { turn = a; spin.style.transform = a; }
    sw += ((t ? swing(0.86 - 0.42 * clamp(at / t.frames, 0, 1)) : REST) - sw) * 0.14; const b = `rotate(${(-sw).toFixed(2)}deg)`; if (b !== swTxt) { swTxt = b; arm.style.transform = b; }
    let o = 0; if (s?.playing && t?.bpm) { const q = (at - t.firstBeat) / ((60 * 48000) / t.bpm); o = calm.matches ? 0.4 : 0.15 + 0.75 * (1 - (q - Math.floor(q))) ** 2; } const c = o.toFixed(2); if (c !== lit) { lit = c; glow.style.opacity = c; } n.classList.toggle('empty', !t); } };      // ふちが拍に合わせて光る
}
