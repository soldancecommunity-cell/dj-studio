// 開いた時の動き。起動の絵の「D」が2枚の円盤にひらき、画面の本物のターンテーブルの場所に着いて、そのまま本物に変わる。
// 待たせないための決まり：約1秒で終わる・途中でさわれば早く終わる・画面が見え始めたらもう操作できる・「動きを減らす」設定では静かに切り替えるだけ
import { MARK, inks, face, half, bar } from './mark.js';
const { R } = MARK, calm = matchMedia('(prefers-reduced-motion: reduce)'), clamp = (v) => Math.max(0, Math.min(1, v)), smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
// ばね。response＝着くまでのおよその秒数、damping＝1で行き過ぎない。今の位置と速さから続くので、途中で行き先や速さを変えても飛ばない
export function spring(x, response, damping = 1) { const s = { x, v: 0, to: x, tune(r) { const w = (2 * Math.PI) / r; s.k = w * w; s.c = 2 * damping * w; }, step(dt) { for (let n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; n > 0; n--) { s.v += (s.k * (s.to - s.x) - s.c * s.v) * h; s.x += s.v * h; } }, still: (d) => Math.abs(s.to - s.x) < d && Math.abs(s.v) < d * 12 }; s.tune(response); return s; }
// 動きの中身。時計を持たないので、試験では好きな時刻の絵を1枚ずつ確かめられる。from＝{x,y,k} 印の真ん中と大きさ、goals＝着く場所 [{x,y,r}, …]
export function scene(from, goals) {
  const decks = [0, 1].map((i) => ({ i, x: spring(from.x + (i ? MARK.disc.x : MARK.bar.x + MARK.bar.w) * from.k, i ? 0.5 : 0.54, 0.84), y: spring(from.y, i ? 0.42 : 0.46, 1), r: spring(R * from.k, 0.44, 1), form: spring(i, 0.24, 1), open: spring(0, i ? 0.36 : 0.32, 1), skin: spring(0, 0.4, 1), turn: spring(-1.5, i ? 0.54 : 0.58, 1), hit: null, goal: goals[i] }));
  const s = { t: 0, decks, veil: 1, skip() { for (const d of decks) for (const k of ['x', 'y', 'r', 'form', 'open', 'skin', 'turn']) d[k].tune(0.16); s.t = Math.max(s.t, 0.3); }, step(dt) {
    s.t += dt; for (const d of decks) { const go = s.t - (d.i ? 0 : 0.05); d.form.to = 1; if (go > (d.i ? 0 : 0.1)) d.open.to = Math.PI; if (go > 0.12) { d.x.to = d.goal.x; d.y.to = d.goal.y; d.r.to = d.goal.r; d.turn.to = 0; } if (go > 0.26) d.skin.to = 1; for (const k of ['form', 'open', 'x', 'y', 'r', 'skin', 'turn']) d[k].step(dt); if (d.hit === null && go > 0.12 && Math.hypot(d.x.to - d.x.x, d.y.to - d.y.x) < 3) d.hit = s.t; }
    s.veil = 1 - smooth((s.t - 0.2) / 0.34); s.done = s.t > 0.5 && decks.every((d) => d.x.still(0.4) && d.y.still(0.4) && d.r.still(0.3) && d.skin.still(0.02) && d.turn.still(0.003) && s.t - (d.hit ?? s.t) > 0.3) || s.t > 1.8; } };
  return s;
}
// 円盤を1枚描く。原点＝円盤の真ん中。場所の移動は絵を描き直さずに、置き場所を動かすだけ（古い iPad でも滑らかに）。art＝本物のターンテーブルの絵（円盤・印のある面・つや）と、曲が無い時の面の薄さ
export function draw(x, s, d, ink, art) {
    const k = d.r.x / R, away = clamp(Math.hypot(d.x.to - d.x.x, d.y.to - d.y.x) / 160) * clamp(s.t / 0.2), skin = clamp(d.skin.x), form = clamp(d.form.x), open = Math.min(Math.PI, d.open.x), side = d.i ? 1 : -1; x.save();
    if (d.hit !== null) { const p = (s.t - d.hit) / 0.42; if (p < 1) { x.globalAlpha = 0.55 * (1 - p) ** 2; x.strokeStyle = ink.deck[d.i][0]; x.lineWidth = 2.5 * (1 - p) + 0.5; x.beginPath(); x.arc(0, 0, d.r.x * (1 + 0.34 * (1 - (1 - p) ** 3)), 0, 7); x.stroke(); x.globalAlpha = 1; } }      // 着いた時の、1回だけの輪
    if (away > 0.02 && open > 0.4) { const r = d.r.x * 1.28, g = x.createRadialGradient(0, d.r.x * 0.12, d.r.x * 0.7, 0, d.r.x * 0.12, r); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.globalAlpha = away * clamp((open - 0.4) / 2); x.fillStyle = g; x.fillRect(-r, -r, 2 * r, 2 * r + d.r.x * 0.2); x.globalAlpha = 1; }      // 浮いている間だけの影
    if (skin < 1) { x.save(); x.scale(k, k); x.globalAlpha = 1 - (art ? skin : 0) ** 2; const paint = () => { if (form < 1) { x.save(); x.fillStyle = bar(x, ink); x.fillRect(-R, -R, 2 * R, 2 * R); x.globalAlpha *= form; face(x, d.i, ink); x.restore(); } else face(x, d.i, ink); if (art) { const a = x.globalAlpha, q = R / 0.985; x.globalAlpha = a * 0.95 * form * smooth(s.t / 0.16); x.rotate(-2.4 + s.t * 7); x.drawImage(art[d.i][2], -q, -q, 2 * q, 2 * q); x.rotate(2.4 - s.t * 7); x.globalAlpha = a; } };      // つやの光が面をすべる
      if (open > 3.12) { x.beginPath(); x.arc(0, 0, R, 0, 7); x.clip(); paint(); } else for (const a of open > 0.01 ? [open * side, 0] : [0]) { x.save(); x.rotate(a); half(x, side, form); x.clip(); x.rotate(-a); paint(); x.restore(); } x.restore(); }
    if (art && skin > 0) { const [base, spin, shine, dim] = art[d.i], q = d.r.x / 0.985, put = (c) => x.drawImage(c, -q, -q, 2 * q, 2 * q); x.globalAlpha = skin; put(base); x.save(); x.rotate(d.turn.x * 2 * Math.PI); x.globalAlpha = skin * (1 - (1 - dim) * smooth((skin - 0.6) / 0.4)); put(spin); x.restore(); x.globalAlpha = skin; put(shine); }
    x.restore();
}
export const AIR = 1.42;      // 円盤の外に要る幅（影と、着いた時の輪）
export function launch() {
  const box = document.getElementById('launch'), body = document.body; if (!box) return Promise.resolve();
  const pl = [0, 1].map((i) => document.querySelector(`.d${i}.disc .pl, .d${i} .disc .pl`)), emblem = box.querySelector('svg'), veil = box.querySelector('i');
  return new Promise((done) => {
    const end = () => { box.remove(); body.classList.remove('opening', 'opened'); done(); };
    if (calm.matches || document.hidden || !pl[0] || !pl[1]) { box.classList.add(calm.matches ? 'calm' : 'plain'); box.style.pointerEvents = 'none'; setTimeout(end, 320); return; }      // 動きを減らす設定・ターンテーブルを出していない配置
    const at = (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; }, e = at(emblem), dpr = Math.min(devicePixelRatio || 1, 3), ink = inks();
    const aim = () => pl.map((n) => { const g = at(n); g.r *= 0.985; return g; }); let tall = box.offsetHeight, wide = box.offsetWidth;
    const s = scene({ x: e.x, y: e.y, k: MARK.k }, aim()), art = pl.map((n) => { const [a, b, d] = n.children; return [a, b, d, +getComputedStyle(b).opacity]; });
    const lamp = (cls, i, css) => { const n = document.createElement('b'); n.className = `${cls} d${i}`; n.style.cssText = css; box.append(n); return n; }, glow = s.decks.map((d) => { const g = Math.ceil(Math.max(d.r.x, d.goal.r) * 2.3); return { g, n: lamp('glow', d.i, `width:${2 * g}px;height:${2 * g}px`) }; }), w = document.querySelector('.wave')?.getBoundingClientRect(), run = w ? [0, 1].map((i) => lamp('run', i, `left:${i ? w.left + w.width / 2 : w.left}px;top:${w.bottom - 2}px;width:${w.width / 2}px`)) : [];
    const view = s.decks.map((d) => { const h = Math.ceil(Math.max(d.r.x, d.goal.r) * AIR), q = Math.min(dpr, 700 / h), c = document.createElement('canvas'); c.width = c.height = Math.round(2 * h * q); c.style.cssText = `width:${2 * h}px;height:${2 * h}px`; box.append(c); return { d, h, q, c, x: c.getContext('2d') }; }); body.classList.add('opening'); box.addEventListener('pointerdown', () => s.skip(), { once: true });
    let last = 0, t0 = 0; const frame = (now) => { t0 ||= now; if (box.offsetHeight !== tall || box.offsetWidth !== wide) { tall = box.offsetHeight; wide = box.offsetWidth; aim().forEach((g, i) => { s.decks[i].goal = g; }); }      // 途中で画面の大きさが変わったら、行き先だけ変えて続ける
      if (last) s.step(Math.min(1 / 20, (now - last) / 1000)); last = now; if (now - t0 > 1500) s.skip(); if (s.done || now - t0 > 2200) return end();      // 重くてコマが抜けても、飛ばずに続きから動く。遅い機種でも2秒ほどで必ず終わる
      for (const { d, h, q, c, x } of view) { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.setTransform(q, 0, 0, q, c.width / 2, c.height / 2); draw(x, s, d, ink, art); { const { g, n } = glow[d.i], p = d.hit === null ? 0 : (s.t - d.hit) / 0.5, o = p ? Math.max(0, 1 - p) ** 2 : smooth(d.open.x / 2.6) * 0.6; n.style.opacity = o.toFixed(3); n.style.transform = `translate3d(${(d.x.x - g).toFixed(2)}px,${(d.y.x - g).toFixed(2)}px,0) scale(${(0.7 + 0.3 * smooth(d.open.x / 3) + (p ? 0.12 * smooth(p) : 0)).toFixed(3)})`; if (run[d.i] && p) { const q = clamp(p * 1.05), e = 1 - (1 - q) ** 3; run[d.i].style.opacity = ((1 - q) ** 1.5).toFixed(3); run[d.i].style.transform = `scaleX(${e.toFixed(3)})`; } } c.style.transform = `translate3d(${(d.x.x - h).toFixed(2)}px,${(d.y.x - h).toFixed(2)}px,0)`; } emblem.style.visibility = 'hidden'; veil.style.opacity = s.veil; if (s.veil < 0.9) body.classList.add('opened'); if (s.veil < 0.6) box.style.pointerEvents = 'none'; requestAnimationFrame(frame); }; requestAnimationFrame(frame);
  });
}
