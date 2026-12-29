// 向かい合う2本の波形。上=左デッキ、下=右デッキ。拍がそろうと、真ん中の線をまたいで1本につながって見える。
const HOP = 160;
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D; out vec4 o;
uniform vec2 res; uniform float span, dpr, lock; uniform sampler2D ta, tb; uniform vec4 d[2]; uniform vec4 g[2]; uniform ivec2 base; uniform vec2 loop[2]; uniform float cue[18]; uniform vec3 col[2]; uniform vec3 bg;
vec4 at(int i,float h){ int k=int(floor(h))+(i==0?base.x:base.y); if(k<0||k>=int(d[i].y)) return vec4(0.); ivec2 q=ivec2(k&2047,k>>11); return i==0?texelFetch(ta,q,0):texelFetch(tb,q,0); }
void main(){
  vec2 u=gl_FragCoord.xy/res; int i=u.y>=.5?0:1; float y=abs(u.y-.5)*2., px=2./res.y, x=u.x-.5, per=span*300.*d[i].z/res.x, h=d[i].x+x*res.x*per; vec3 c=bg;
  if(d[i].y>0.){
    if(loop[i].y>loop[i].x && h>=loop[i].x && h<loop[i].y) c=mix(c,col[i],.2); if(loop[i].y>loop[i].x && min(abs(h-loop[i].x),abs(h-loop[i].y))/per<1.*dpr) c=col[i];
    if(g[i].x>0.){ float b=(h-g[i].y)/g[i].x, n=floor(b+.5), w=abs(b-n)*g[i].x/per; float a=smoothstep(1.2*dpr,.3*dpr,w); bool bar=mod(n,4.)==0.; c=mix(c,vec3(.75,.82,.92),a*(bar?.5:.2)); if(y<.055) c=mix(c,vec3(1.),smoothstep(3.*dpr,2.*dpr,w)*(bar?1.:.6)); }
    vec4 v=vec4(0.); float s=max(1.,per/6.); for(int k=0;k<7;k++){ float t=float(k)*s; if(t>per&&k>0) break; v=max(v,at(i,h+t)); }
    v=min(v*d[i].w,vec4(1.)); float m=max(v.w,.001), lo=pow(max(v.x,m*.35),.8)*.95, mi=pow(v.y,.85)*.8, hi=pow(v.z,.9)*.62; float yy=(y-.05)/.95, e=px*1.5;
    float dim=x<0.?.62:1.;
    c=mix(c,col[i]*.42*dim+bg*.3,smoothstep(lo+e,lo-e,yy)*step(0.,yy)); c=mix(c,col[i]*.9*dim,smoothstep(mi+e,mi-e,yy)*step(0.,yy)); c=mix(c,mix(col[i],vec3(1.),.72)*dim,smoothstep(hi+e,hi-e,yy)*step(0.,yy));
    for(int k=0;k<9;k++){ float q=cue[i*9+k]; if(q<-5e7) continue; float w=abs(h-q)/per; vec3 m=k==0?vec3(1.):col[i]; if(w<1.1*dpr||(y>.86&&h>=q&&w<(k==0?14.:9.)*dpr*(1.-(1.-y)*3.))) c=m; }
  }
  float cx=abs(x)*res.x; if(cx<1.*dpr) c=vec3(1.); else if(cx<10.*dpr) c+=vec3(1.)*lock*.32*(1.-cx/(10.*dpr)); if(abs(u.y-.5)*res.y<.6*dpr) c=mix(c,vec3(1.),.25);
  o=vec4(c,1.); }`;
// 静かに録られた曲でも波形が見えるように、曲ごとの大きさをそろえる
function loudness(p) { if (!p) return 1; const h = new Uint32Array(256); for (let i = 3; i < p.length; i += 4) h[p[i]]++; let c = (p.length / 4) * 0.005, v = 255; while (v > 1 && (c -= h[v]) > 0) v--; return Math.min(4, 245 / v); }
export class Waves {
  constructor(canvas) {
    this.c = canvas; const gl = (this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })); this.n = [0, 0]; this.k = [1, 1]; this.data = [null, null]; this.span = 5; this.sig = '';
    if (!gl) { this.x = canvas.getContext('2d'); return; } this.init(); canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.init(); this.data.forEach((d, i) => this.track(i, d)); });
  }
  init() {
    const gl = this.gl, sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = (this.p = gl.createProgram()); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.u = {}; for (const k of ['res', 'span', 'dpr', 'lock', 'ta', 'tb', 'd', 'g', 'loop', 'cue', 'col', 'bg', 'base']) this.u[k] = gl.getUniformLocation(p, k); this.tex = [0, 1].map(() => gl.createTexture()); [0, 1].forEach((i) => this.track(i, null)); gl.uniform1i(this.u.ta, 0); gl.uniform1i(this.u.tb, 1);
    const css = getComputedStyle(document.documentElement), rgb = (n) => { const h = css.getPropertyValue(n).trim(); return [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255); }; gl.uniform3fv(this.u.col, [...rgb('--a'), ...rgb('--b')]); gl.uniform3fv(this.u.bg, rgb('--surface'));
  }
  track(i, peaks) {
    this.data[i] = peaks; this.n[i] = peaks ? peaks.length / 4 : 0; this.sig = ''; this.k[i] = loudness(peaks); const gl = this.gl; if (!gl) return; const rows = Math.max(1, Math.ceil(this.n[i] / 2048)), buf = new Uint8Array(2048 * rows * 4); if (peaks) buf.set(peaks);
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2048, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  }
  size(w, h) { this.dpr = Math.min(3, devicePixelRatio || 1); this.c.width = Math.max(1, Math.round(w * this.dpr)); this.c.height = Math.max(1, Math.round(h * this.dpr)); this.sig = ''; }
  draw(ds, lock) {
    if (this.lost) return; const sig = ds.map((d) => [d.pos.toFixed(1), d.tempo, d.bpm, d.first, d.set, d.loop, d.cues.join()].join()).join('|') + this.span + lock; if (sig === this.sig) return; this.sig = sig;    // 変わらない時は描かない（電池のため）
    const gl = this.gl; if (!gl) return this.flat(ds); gl.viewport(0, 0, this.c.width, this.c.height); gl.uniform2f(this.u.res, this.c.width, this.c.height); gl.uniform1f(this.u.span, this.span); gl.uniform1f(this.u.dpr, this.dpr); gl.uniform1f(this.u.lock, lock);
    // 画面のカードの計算は大きな数が苦手（1時間先では線がぶれる）。どの位置も「今の位置からの差」にして渡す
    const base = ds.map((d) => Math.floor(d.pos / HOP)), near = (v, i) => v / HOP - base[i]; gl.uniform2iv(this.u.base, base);
    gl.uniform4fv(this.u.d, ds.flatMap((d, i) => [d.pos / HOP - base[i], this.n[i], d.tempo, this.k[i]])); gl.uniform4fv(this.u.g, ds.flatMap((d, i) => { if (!d.bpm) return [0, 0, 0, 0]; const L = (60 * 48000) / d.bpm / HOP, f = near(d.first, i); return [L, f - Math.round(f / (4 * L)) * 4 * L, 0, 0]; })); gl.uniform2fv(this.u.loop, ds.flatMap((d, i) => (d.loop ? d.loop.map((v) => near(v, i)) : [0, 0])));
    gl.uniform1fv(this.u.cue, ds.flatMap((d, i) => Array.from({ length: 9 }, (_, k) => { const v = k ? d.cues[k - 1] : d.set; return v == null ? -1e8 : near(v, i); }))); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  flat(ds) {                       // 3D描画が使えない端末の予備。同じ印を、少し簡単な絵で出す
    const x = this.x, W = this.c.width, H = this.c.height, M = H / 2, css = getComputedStyle(document.documentElement), v = (n) => css.getPropertyValue(n).trim(), D = this.dpr || 1; x.globalAlpha = 1; x.fillStyle = v('--surface'); x.fillRect(0, 0, W, H);
    ds.forEach((d, i) => {
      const p = this.data[i]; if (!p) return; const per = (this.span * 300 * d.tempo) / W, h0 = d.pos / HOP, X = (h) => W / 2 + (h - h0) / per, col = v(i ? '--b' : '--a'), top = i ? M : 0, box = (a, w, y, h, c, al = 1) => { x.globalAlpha = al; x.fillStyle = c; x.fillRect(a, i ? M + y : M - y - h, w, h); };
      if (d.loop) { const a = X(d.loop[0] / HOP), b = X(d.loop[1] / HOP); x.globalAlpha = 0.2; x.fillStyle = col; x.fillRect(a, top, b - a, M); for (const e of [a, b]) box(e - D, 2 * D, 0, M, col); }
      if (d.bpm) { const L = (60 * 48000) / d.bpm / HOP, f = d.first / HOP; for (let k = Math.ceil((h0 - (W / 2) * per - f) / L); X(f + k * L) < W; k++) { const bar = k % 4 === 0; box(X(f + k * L) - D / 2, D, 0, M, '#bfd1eb', bar ? 0.5 : 0.18); } }
      for (let k = 0; k < W; k += 2) { const h = Math.floor(h0 + (k - W / 2) * per); if (h < 0 || h >= this.n[i]) continue; const q = (c) => Math.min(1, (p[h * 4 + c] * this.k[i]) / 255), al = k < W / 2 ? 0.62 : 1; box(k, 1.5, 0, q(3) * M * 0.94, col, 0.45 * al); box(k, 1.5, 0, q(1) * M * 0.75, col, al); box(k, 1.5, 0, q(2) * M * 0.55, '#fff', 0.7 * al); }
      [d.set, ...d.cues].forEach((c, k) => { if (c == null) return; const a = X(c / HOP); if (a < -20 || a > W) return; box(a - D, 2 * D, 0, M, k ? col : '#fff'); x.beginPath(); const y = i ? H : 0, g = i ? -1 : 1, z = (k ? 8 : 13) * D; x.moveTo(a, y); x.lineTo(a + z, y); x.lineTo(a, y + g * z); x.fill(); });
    }); x.globalAlpha = 1; x.fillStyle = '#fff'; x.fillRect(W / 2 - D, 0, 2 * D, H);
  }
}
// 曲全体を w 本ぶんの幅にまとめる。[左端, 高さ(0〜1), 低音の強さ(0〜1)]
export function columns(peaks, W, step) {
  const n = peaks.length / 4, cols = []; let top = 1; if (!n) return cols;
  for (let k = 0; k < W; k += step) {
    const s = Math.min(n - 1, Math.floor((k / W) * n)), e = Math.min(n, Math.max(s + 1, Math.floor(((k + step) / W) * n))); let lo = 0, a = 0, c = 0;
    for (let j = s; j < e; j += 4) { lo = Math.max(lo, peaks[j * 4]); a += peaks[j * 4 + 3]; c++; } const v = a / c; cols.push([k, v, lo / 255]); top = Math.max(top, v);
  }
  return cols.map(([k, v, lo]) => [k, Math.max(0.05, v / top), lo]);
}
export function overview(canvas, peaks, color) {                  // 曲全体の小さな波形。1回だけ描く
  const dpr = Math.min(3, devicePixelRatio || 1), W = (canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr))), H = (canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr))), x = canvas.getContext('2d'), bw = Math.max(1, Math.round(1.5 * dpr)), gap = Math.max(1, Math.round(dpr));
  x.fillStyle = color; for (const [k, v, lo] of columns(peaks, W, bw + gap)) { const h = v * H * 0.96; x.globalAlpha = 0.45 + 0.55 * lo; x.fillRect(k, H - h, bw, h); }
}
