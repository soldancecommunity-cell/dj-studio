// 画面の部品の道具：要素作り・押す・引く・バネ・下から出る板・お知らせ
export const el = (tag, cls = '', ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const time = (f) => { const s = Math.max(0, f / 48000), h = Math.floor(s / 3600); return `${h ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// さわった瞬間に反応するボタン。演奏用なので、離すのを待たない（fire:'up' の時だけ離した時）
// arm＝さわった瞬間に聞く。長押しで消せる物が、もうある時だけ真を返す（無い時は長押ししても何も起きない）。'late' を返すと、fn は離した時に動く（長押しで消す時に、先に fn が動かないように）
export function button(cls, label, fn, { fire = 'down', hold, release, arm } = {}) {
  const b = el('button', `btn ${cls}`); b.type = 'button'; if (typeof label === 'string') b.innerHTML = label; else b.append(label); let timer = 0, held = false, id = null, late = false;
  b.addEventListener('pointerdown', (e) => { if (b.disabled || id !== null || e.button > 0) return; id = e.pointerId; try { b.setPointerCapture(id); } catch {} b.classList.add('down'); held = false; const can = arm ? arm() : true; late = can === 'late'; if (fire === 'down' && !late) fn(e); if (hold && can) { b.classList.add('holding'); timer = setTimeout(() => { held = true; b.classList.remove('down', 'holding'); hold(); }, 480); } });
  const end = (e, ok) => { if (e.pointerId !== id) return; id = null; clearTimeout(timer); b.classList.remove('down', 'holding'); if (release) release(); if (ok && (fire === 'up' || late) && !held) { const r = b.getBoundingClientRect(); if (e.clientX > r.left - 10 && e.clientX < r.right + 10 && e.clientY > r.top - 10 && e.clientY < r.bottom + 10) fn(e, late); } };
  b.addEventListener('pointerup', (e) => end(e, true)); b.addEventListener('pointercancel', (e) => end(e, false));
  b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !b.disabled) { e.preventDefault(); fn(e); if (release) setTimeout(release, 120); } }); return b;
}
// つかんだ所からの動いた分だけ変える。指を置いただけでは値が飛ばない。縦に離すほど細かく動く
export function drag(node, { get, set, span, home, done, axis = 'x' }) {
  let id = null, last = 0, off = 0, v = 0, tap = 0, moved = 0;
  node.addEventListener('pointerdown', (e) => { if (id !== null || e.button > 0) return; id = e.pointerId; try { node.setPointerCapture(id); } catch {} last = axis === 'x' ? e.clientX : -e.clientY; off = axis === 'x' ? e.clientY : e.clientX; v = get(); moved = 0; e.preventDefault(); });
  node.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const p = axis === 'x' ? e.clientX : -e.clientY, away = Math.abs((axis === 'x' ? e.clientY : e.clientX) - off), fine = away > 60 ? 0.2 : 1; moved += Math.abs(p - last); v += ((p - last) / span()) * fine; last = p; v = clamp(v, 0, 1); set(v); });
  const end = (e) => { if (e.pointerId !== id) return; id = null; if (moved < 4 && e.type === 'pointerup') { const n = performance.now(); if (n - tap < 320 && home != null) { set(home); tap = 0; } else tap = n; } done?.(); };
  node.addEventListener('pointerup', end); node.addEventListener('pointercancel', end);
}
export function spring(from, to, v0, step, { damping = 1, response = 0.32 } = {}) {      // 途中でつかめるように、今の値と速さを返す
  if (calm.matches) { step(to); return { stop: () => [to, 0] }; }
  let x = from, v = v0, t = performance.now(), raf = 0; const w = (2 * Math.PI) / response;
  const go = (n) => { let dt = Math.min(0.05, (n - t) / 1000); t = n; while (dt > 0) { const h = Math.min(dt, 0.004); v += (-w * w * (x - to) - 2 * damping * w * v) * h; x += v * h; dt -= h; } if (Math.abs(x - to) < 0.4 && Math.abs(v) < 8) { step(to, true); return; } step(x); raf = requestAnimationFrame(go); };
  raf = requestAnimationFrame(go); return { stop: () => { cancelAnimationFrame(raf); return [x, v]; } };
}
let openSheet = null;
export function sheet(title, build, { short = false, onclose } = {}) {
  openSheet?.close(); const scrim = el('div', 'scrim'), s = el('section', `sheet${short ? ' short' : ''}`), x = el('button', 'tool', '閉じる'), h = el('header', '', el('h2', '', title), x), body = el('div', 'body');
  s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', title); s.append(h, body); document.body.append(scrim, s); const before = document.activeElement; let H = 0, y = 0, sp = null, gone = false;
  const paint = (v) => { y = v; s.style.transform = `translateY(${Math.max(-12, v)}px)`; scrim.style.opacity = 0.5 * clamp(1 - v / H, 0, 1); };
  const me = { el: s, body, close(v = 0) { if (gone) return; gone = true; if (openSheet === me) openSheet = null; sp?.stop(); s.style.pointerEvents = scrim.style.pointerEvents = 'none'; sp = spring(y, H + 20, v, (p, end) => { paint(p); if (end || calm.matches) { s.remove(); scrim.remove(); } }); onclose?.(); before?.focus?.({ preventScroll: true }); } };
  build(body, me); H = s.offsetHeight; paint(H); sp = spring(H, 0, 0, paint); openSheet = me; x.onclick = () => me.close(); scrim.onclick = () => me.close(); s.addEventListener('keydown', (e) => { if (e.key === 'Escape') me.close(); });
  let id = null, y0 = 0, hist = []; h.addEventListener('pointerdown', (e) => { if (e.target === x || gone) return; id = e.pointerId; h.setPointerCapture(id); y = sp.stop()[0]; y0 = e.clientY - y; hist = [[performance.now(), e.clientY]]; });
  h.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; hist.push([performance.now(), e.clientY]); if (hist.length > 5) hist.shift(); const d = e.clientY - y0; paint(d < 0 ? d * 0.15 : d); });
  const up = (e) => { if (e.pointerId !== id) return; id = null; const a = hist[0], b = hist.at(-1), v = b[0] > a[0] ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0; if (y + v * 0.2 > H * 0.4) me.close(v); else sp = spring(y, 0, v, paint, { damping: 0.85 }); }; h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up); return me;
}
let tt = 0; export function toast(msg, { bad = false, act, fn, ms = 3600 } = {}) { const t = document.getElementById('toast'); t.className = `on${bad ? ' bad' : ''}`; t.replaceChildren(msg); if (act) { const b = el('button', '', act); b.onclick = () => { t.className = ''; fn(); }; t.append(b); } clearTimeout(tt); tt = setTimeout(() => (t.className = ''), ms); }
