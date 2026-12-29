// AI の計算の芯。4つの数をいっぺんに計算する命令（WebAssembly SIMD）を、ここで組み立てる。外の部品は使わない。
// 数はすべて 32bit の小数。p で始まる物はメモリの番地（バイト）。
let fuse = false;                                              // かけ算と足し算を1回でする命令。新しい端末だけで使える
const I = 0x7f, V = 0x7b, u = (n) => { const r = []; do { const b = n & 127; n >>>= 7; r.push(n ? b | 128 : b); } while (n); return r; };
const s = (n) => { const r = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) { r.push(b); return r; } r.push(b | 128); } };
const g = (i) => [0x20, u(i)], set = (i, e) => [e, 0x21, u(i)], c = (n) => [0x41, s(n)], add = (a, b) => [a, b, 0x6a], sub = (a, b) => [a, b, 0x6b], mul = (a, b) => [a, b, 0x6c], inc = (i, e) => set(i, add(g(i), e));
const fd = (op) => [0xfd, u(op)], bin = (op) => (a, b) => [a, b, fd(op)], one = (op) => (a) => [a, fd(op)];
const ld = (p, o = 0) => [p, fd(0), 2, u(o)], spl = (p, o = 0) => [p, fd(9), 2, u(o)], sto = (p, v, o = 0) => [p, v, fd(11), 2, u(o)], w32 = (p, o = 0) => [p, 0x28, 2, u(o)];
const k = (x) => { const b = [...new Uint8Array(new Float32Array([x, x, x, x]).buffer)]; return [fd(12), b]; }, ki = (x) => [fd(12), [...new Uint8Array(new Int32Array([x, x, x, x]).buffer)]];
const vadd = bin(0xe4), vsub = bin(0xe5), vmul = bin(0xe6), vdiv = bin(0xe7), vmin = bin(0xe8), vmax = bin(0xe9), vabs = one(0xe0), vneg = one(0xe1), vsqrt = one(0xe3), near = one(0x6a), toI = one(0xf8), iadd = bin(0xae), mad = (a, b, d) => (fuse ? [a, b, d, fd(0x105)] : vadd(vmul(a, b), d));
const shl = (a, n) => [a, c(n), fd(0xab)];
const rep = (n, body) => [0x03, 0x40, body, g(n), c(1), 0x6b, 0x22, u(n), 0x0d, 0, 0x0b];            // n が 0 になるまで（1回は必ず）
const fn = (np, build) => { const t = Array(np).fill(I), loc = (x) => t.push(x) - 1; const body = build([...Array(np).keys()], loc); return { np, loc: t.slice(np), body }; };
const set2 = (i, e) => [e, 0x22, u(i)];
// e の x 乗。r と n は作業用
const vexp = (x, r, n) => [set(n, near(vmul(set2(r, vmax(x, k(-87))), k(1.44269504)))), set(r, vsub(vsub(g(r), vmul(g(n), k(0.693359375))), vmul(g(n), k(-2.12194440e-4)))),
  vmul(vadd(mad(mad(mad(mad(mad(mad(k(1.9875691500e-4), g(r), k(1.3981999507e-3)), g(r), k(8.3334519073e-3)), g(r), k(4.1665795894e-2)), g(r), k(1.6666665459e-1)), g(r), k(5.0000001201e-1)), vmul(g(r), g(r)), g(r)), k(1)), shl(iadd(toI(g(n)), ki(127)), 23))];
const parts = () => { const F = {
  // C += A×B。C は 4行×16列を nb 個（行の間は lc バイト）。A は 4行ぶんずつ並べた物（1個ごとに ax バイトとばす）。B は K×16
  tile: fn(7, ([nb, K, A, B, C, lc, ax], L) => { const i = L(I), b = L(I), p = [C, L(I), L(I), L(I)], q = Array.from({ length: 16 }, () => L(V)), d = [0, 1, 2, 3].map(() => L(V)), a = L(V); return rep(nb, [
    [1, 2, 3].map((r) => set(p[r], add(g(p[r - 1]), g(lc)))), q.map((x, j) => set(x, ld(g(p[j >> 2]), (j & 3) * 16))), set(i, g(K)), set(b, g(B)),
    rep(i, [d.map((x, j) => set(x, ld(g(b), j * 16))), [0, 1, 2, 3].map((r) => [set(a, spl(g(A), r * 4)), d.map((x, j) => set(q[r * 4 + j], mad(g(a), g(x), g(q[r * 4 + j]))))]), inc(A, c(16)), inc(b, c(64))]),
    q.map((x, j) => sto(g(p[j >> 2]), g(x), (j & 3) * 16)), inc(A, g(ax)), set(C, add(g(p[3]), g(lc)))]); }),
  // 番地の表（K個）の行から、16列ぶんを K×16 に集める。st は列の間かく（バイト）
  pack: fn(4, ([K, T, o, D], L) => { const p = L(I), v = L(V); return rep(K, [set(p, add(w32(g(T)), g(o))), [0, 16, 32, 48].map((j) => sto(g(D), ld(g(p), j), j)), inc(T, c(4)), inc(D, c(64))]); }),
  packs: fn(5, ([K, T, o, st, D], L) => { const p = L(I); return rep(K, [set(p, add(w32(g(T)), g(o))), [...Array(16).keys()].map((j) => [g(D), w32(g(p)), 0x36, 2, u(j * 4), inc(p, g(st))]), inc(T, c(4)), inc(D, c(64))]); }),
  pack4: fn(4, ([K, T, o, D]) => rep(K, [sto(g(D), ld(add(w32(g(T)), g(o)))), inc(T, c(4)), inc(D, c(16))])),
  // なめらかな折れ線（GELU）。n は 4の倍数に切り上げて使う
  gelu: fn(2, ([n, p], L) => { const x = L(V), a = L(V), t = L(V), r = L(V), q = L(V); return rep(n, [set(x, ld(g(p))), set(a, vabs(g(x))), set(t, vdiv(k(1), mad(g(a), k(0.3275911 * Math.SQRT1_2), k(1)))),
    sto(g(p), vsub(vmax(g(x), k(0)), vmul(vmul(g(a), k(0.5)), vmul(vmul(mad(mad(mad(mad(k(1.061405429), g(t), k(-1.453152027)), g(t), k(1.421413741)), g(t), k(-0.284496736)), g(t), k(0.254829592)), g(t)), vexp(vmul(vmul(g(x), g(x)), k(-0.5)), r, q))))), inc(p, c(16))]); }),
  // もう1つの折れ線（ELU）：0より下は、なだらかに -1 へ
  elu: fn(2, ([n, p], L) => { const x = L(V), r = L(V), q = L(V); return rep(n, [set(x, ld(g(p))), sto(g(p), vadd(vmax(g(x), k(0)), vsub(vexp(vmin(g(x), k(0)), r, q), k(1)))), inc(p, c(16))]); }),
  // o = a × s(b)　／　o += 倍率 × a × s(b)　（s は 0〜1 に丸める曲線）
  glu: fn(4, ([n, a, b, o], L) => { const r = L(V), q = L(V); return rep(n, [sto(g(o), vdiv(ld(g(a)), vadd(k(1), vexp(vmin(vneg(ld(g(b))), k(87)), r, q)))), [a, b, o].map((x) => inc(x, c(16)))]); }),
  glua: fn(5, ([n, a, b, o, m], L) => { const r = L(V), q = L(V), w = L(V); return [set(w, spl(g(m))), rep(n, [sto(g(o), vadd(ld(g(o)), vdiv(vmul(g(w), ld(g(a))), vadd(k(1), vexp(vmin(vneg(ld(g(b))), k(87)), r, q))))), [a, b, o].map((x) => inc(x, c(16)))])]; }),
  sums: fn(3, ([n, p, o], L) => { const a = L(V), b = L(V), x = L(V); return [set(a, k(0)), set(b, k(0)), rep(n, [set(x, ld(g(p))), set(a, vadd(g(a), g(x))), set(b, mad(g(x), g(x), g(b))), inc(p, c(16))]), sto(g(o), g(a)), sto(g(o), g(b), 16)]; }),
  aff: fn(3, ([n, p, m], L) => { const a = L(V), b = L(V); return [set(a, spl(g(m))), set(b, spl(g(m), 4)), rep(n, [sto(g(p), mad(ld(g(p)), g(a), g(b))), inc(p, c(16))])]; }),   // p = p×m[0] + m[1]
  acc: fn(3, ([n, a, o]) => rep(n, [sto(g(o), vadd(ld(g(o)), ld(g(a)))), inc(a, c(16)), inc(o, c(16))])),                                                                                  // o += a
  accm: fn(4, ([n, a, o, m], L) => { const w = L(V); return [set(w, spl(g(m))), rep(n, [sto(g(o), mad(ld(g(a)), g(w), ld(g(o)))), inc(a, c(16)), inc(o, c(16))])]; }),                       // o += a×m
  // たて（C行）で平均0・広がり1にそろえて、行ごとの倍率とずらしをかける。16列ずつ
  ln: fn(6, ([K, S, ls, W, D, q], L) => { const i = L(I), p = L(I), a = [0, 1, 2, 3].map(() => L(V)), b = [0, 1, 2, 3].map(() => L(V)), x = L(V), m = L(V), n = L(V); return [a.map((y, j) => [set(y, k(0)), set(b[j], k(0))]), set(i, g(K)), set(p, g(S)),
    rep(i, [a.map((y, j) => [set(x, ld(g(p), j * 16)), set(y, vadd(g(y), g(x))), set(b[j], mad(g(x), g(x), g(b[j])))]), inc(p, g(ls))]), set(m, spl(g(q))),
    a.map((y, j) => [set(y, vmul(g(y), g(m))), set(b[j], vdiv(k(1), vsqrt(vadd(vsub(vmul(g(b[j]), g(m)), vmul(g(y), g(y))), k(1e-5)))))]), set(i, g(K)), set(p, g(S)),
    rep(i, [set(m, spl(g(W))), set(n, spl(g(W), 4)), a.map((y, j) => sto(g(D), mad(vmul(vsub(ld(g(p), j * 16), g(y)), g(b[j])), g(m), g(n)), j * 16)), inc(p, g(ls)), inc(D, g(ls)), inc(W, c(8))])]; }),
  // 8bit・16bit の重みを、4行ぶんの倍率をかけて小数に戻す
  deq: fn(4, ([n, S, D, m], L) => { const w = L(V); return [set(w, ld(g(m))), rep(n, [sto(g(D), vmul([[g(S), fd(0x5c), 2, 0], fd(0x87), fd(0xa7), fd(0xfa)], g(w))), inc(S, c(4)), inc(D, c(16))])]; }),
  deq2: fn(4, ([n, S, D, m], L) => { const w = L(V); return [set(w, ld(g(m))), rep(n, [sto(g(D), vmul([[g(S), fd(0x5d), 3, 0], fd(0xa7), fd(0xfa)], g(w))), inc(S, c(8)), inc(D, c(16))])]; }),
};
// K×16 の表の、たて16列それぞれを「足すと1」の割合に直す
F.soft = fn(2, ([K, P], L) => { const i = L(I), p = L(I), m = [0, 1, 2, 3].map(() => L(V)), z = [0, 1, 2, 3].map(() => L(V)), r = L(V), n = L(V), y = L(V); const each = (f) => [set(i, g(K)), set(p, g(P)), rep(i, [[0, 1, 2, 3].map(f), inc(p, c(64))])]; return [
  m.map((x, j) => [set(x, ld(g(P), j * 16)), set(z[j], k(0))]), each((j) => set(m[j], vmax(g(m[j]), ld(g(p), j * 16)))),
  each((j) => [set(y, vexp(vsub(ld(g(p), j * 16), g(m[j])), r, n)), sto(g(p), g(y), j * 16), set(z[j], vadd(g(z[j]), g(y)))]), z.map((x) => set(x, vdiv(k(1), g(x)))), each((j) => sto(g(p), vmul(ld(g(p), j * 16), g(z[j])), j * 16))]; }); return F; };
const vec = (a) => [u(a.length), a], sec = (id, a) => { const b = a.flat(Infinity); return [id, u(b.length), b]; };
export function code(quick = false) {
  fuse = quick; const L = Object.entries(parts()), str = (t) => [u(t.length), [...t].map((x) => x.charCodeAt(0))];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, sec(1, vec(L.map(([, f]) => [0x60, u(f.np), Array(f.np).fill(I), 0]))), sec(2, [1, str('e'), str('m'), 2, 0, 1]), sec(3, vec(L.map((_, i) => u(i)))),
    sec(7, vec(L.map(([n], i) => [str(n), 0, u(i)]))), sec(10, vec(L.map(([, f]) => { const b = [vec(f.loc.map((t) => [1, t])), f.body, 0x0b].flat(Infinity); return [u(b.length), b]; })))].flat(Infinity));
}
let mod; export const able = () => { for (const q of [true, false]) try { mod ||= new WebAssembly.Module(code(q)); return true; } catch {} return false; };
export const kernels = (memory) => { if (!able()) throw new Error('この端末では使えない計算です'); return new WebAssembly.Instance(mod, { e: { m: memory } }).exports; };
// この端末の速さ（1秒に何十億回かけて足せるか）。0.1秒ほどで計る
export function gauge() { if (!able()) return 0; const m = new WebAssembly.Memory({ initial: 4 }), k = kernels(m); let t = performance.now(), n = 0; const go = (ms) => { n = 0; t = performance.now(); do { k.tile(16, 256, 1024, 70000, 90000, 64, 0); n++; } while (performance.now() - t < ms); }; go(60); go(80); return (n * 16 * 4 * 256 * 16) / (performance.now() - t) / 1e6; }
