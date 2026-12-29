// 長い音源（1時間のミックスなど）を、広げずに鳴らすための読み方。
// 1時間を全部広げるとメモリが約1.4GB要るので、元のファイルのまま置き、鳴らす所の約12秒だけを切り出して、その場で広げる。
// 切り出した分だけで1つの正しい音のファイルになるように包み直すので、広げる計算は端末の decodeAudioData に任せられる。
export const SR = 48000;
const SPAN = 12, ID = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]), u16 = (b, i) => (b[i] << 8) | b[i + 1], u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0, l32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const gcd = (a, b) => (b ? gcd(b, a % b) : a), read = async (f, a, b) => new Uint8Array(await f.slice(a, Math.min(b, f.size)).arrayBuffer());

// 切り方を決める。F＝1つのかたまりに入る音の数、sr＝元の細かさ、n＝かたまりの数
// 48000Hz に直した時に切れ目がちょうど整数になる長さ（unit）の倍数で切る。だから、つなぎ目で音がずれない
function plan(x, lead) {
  const unit = x.sr / gcd(x.F * SR, x.sr), sec = (unit * x.F) / x.sr, count = unit * Math.max(1, Math.round(SPAN / sec));
  return { ...x, unit, count, lead: unit * Math.ceil(lead / sec), per: (x.F * SR) / x.sr, frames: Math.floor((x.n * x.F * SR) / x.sr), shift: {} };
}
export const pieces = (x) => Math.ceil(x.n / x.count);                     // 何回に分けて広げるか
export const pieceLen = (x) => Math.round(x.count * x.per);                // 1回ぶんの長さ（48000Hz）

// --- MP3 と AAC（かたまりが並んでいるだけの形） ---
const KBPS = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]], HZ = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
export function mp3Head(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe6) !== 0xe2) return null; const v = (b[i + 1] >> 3) & 3, k = b[i + 2] >> 4, r = (b[i + 2] >> 2) & 3; if (v === 1 || r === 3 || !k || k === 15) return null;
  const one = v === 3, sr = [44100, 48000, 32000][r] / (one ? 1 : v === 2 ? 2 : 4); return { sr, F: one ? 1152 : 576, size: Math.floor(((one ? 144000 : 72000) * KBPS[one ? 0 : 1][k]) / sr) + ((b[i + 2] >> 1) & 1) };
}
export function aacHead(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xf6) !== 0xf0) return null; const sr = HZ[(b[i + 2] >> 2) & 15], size = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5); return sr && size > 7 && !(b[i + 6] & 3) ? { sr, F: 1024, size } : null;
}
const HEAD = { mp3: mp3Head, aac: aacHead }, BLOCK = 1 << 22, ROOM = 9000;
async function chain(file, kind) {
  let at = 0, b = await read(file, 0, 10); if (ID(b, 0).startsWith('ID3')) at = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) + (b[5] & 16 ? 10 : 0);
  const head = HEAD[kind], marks = []; let first = null, unit = 1, n = 0, p = 0, base = at, end = at, fresh = true, lost = 0; b = await read(file, base, base + BLOCK);
  for (;;) {
    if (p + ROOM > b.length && base + b.length < file.size) { base += p; p = 0; b = await read(file, base, base + BLOCK); } if (p + 7 >= b.length) break;
    let h = head(b, p); if (h && first && (h.sr !== first.sr || h.F !== first.F)) h = null;
    if (h && fresh) { const q = p + h.size; if (q + 7 < b.length && !head(b, q)) h = null; }                    // たまたま似た数字を、かたまりの始まりと間違えない
    if (!h) { p++; fresh = true; if (!first && ++lost > 1 << 20) return null; continue; }
    if (base + p + h.size > file.size) break; fresh = false;
    if (!first) { first = h; unit = h.sr / gcd(h.F * SR, h.sr); const t = String.fromCharCode(...b.subarray(p, p + Math.min(h.size, 200))); if (kind === 'mp3' && /Xing|Info|VBRI/.test(t)) { p += h.size; continue; } }      // 曲の情報だけのかたまりは、音ではないので飛ばす
    if (n % unit === 0) marks.push(base + p); n++; p += h.size; end = base + p;
  }
  if (!first || n < 50) return null; marks.push(end); return plan({ kind, sr: first.sr, F: first.F, n, marks }, 0.3);
}
async function cutChain(file, x, from, to) {
  const m = x.marks, a = m[from / x.unit], last = m.length - 1, k = Math.min(last, Math.floor(to / x.unit)), extra = to - k * x.unit, b = await read(file, a, k < last ? m[k] + extra * 2900 + ROOM : m[last]); let p = Math.min(b.length, m[k] - a);
  for (let j = 0; j < extra && p + 7 < b.length; j++) { const h = HEAD[x.kind](b, p); if (!h || p + h.size > b.length) break; p += h.size; } return b.subarray(0, p);
}

// --- M4A・MP4 ---
function* boxes(b, s = 0, e = b.length) { while (s + 8 <= e) { let len = u32(b, s), h = 8; if (len === 1) { len = u32(b, s + 8) * 2 ** 32 + u32(b, s + 12); h = 16; } if (!len) len = e - s; if (len < h || s + len > e) return; yield [ID(b, s + 4), s + h, s + len]; s += len; } }
const find = (b, path, s, e) => { let r = [s, e]; for (const k of path) { let got = null; for (const [t, x, y] of boxes(b, r[0], r[1])) if (t === k) { got = [x, y]; break; } if (!got) return null; r = got; } return r; };
async function movie(file) {
  let at = 0, b = null; while (at + 8 <= file.size) { const h = await read(file, at, at + 16); let len = u32(h, 0), n = 8; if (len === 1) { len = u32(h, 8) * 2 ** 32 + u32(h, 12); n = 16; } if (!len) len = file.size - at; if (len < n) return null; if (ID(h, 4) === 'moov') { b = await read(file, at + n, at + len); break; } at += len; }
  if (!b) return null;
  for (const [t, s, e] of boxes(b)) {
    if (t !== 'trak') continue; const hd = find(b, ['mdia', 'hdlr'], s, e), md = find(b, ['mdia', 'mdhd'], s, e), st = find(b, ['mdia', 'minf', 'stbl'], s, e); if (!hd || !md || !st || ID(b, hd[0] + 8) !== 'soun') continue;
    const get = (k) => find(b, [k], st[0], st[1]), sd = get('stsd'), tt = get('stts'), sz = get('stsz'), sc = get('stsc'), co = get('stco'), c8 = get('co64'); if (!sd || !tt || !sz || !sc || !(co || c8)) continue;
    const type = ID(b, sd[0] + 12); if (type !== 'mp4a' && type !== 'alac') continue; let sr = u32(b, md[0] + (b[md[0]] ? 20 : 12)), F = u32(b, tt[0] + 12); const n = u32(b, sz[0] + 8), same = u32(b, sz[0] + 4), runs = u32(b, tt[0] + 4); if (!n) return null;
    if (runs > 2 || (runs === 2 && u32(b, tt[0] + 16) > 1)) { F = 1024; sr = u16(b, sd[0] + 40); }      // 長さの書き方が細かく分かれている時は、音の形から決める
    const size = same ? new Array(n).fill(same) : Array.from({ length: n }, (_, k) => u32(b, sz[0] + 12 + k * 4)), nc = u32(b, (co || c8)[0] + 4), where = (k) => (co ? u32(b, co[0] + 8 + k * 4) : u32(b, c8[0] + 8 + k * 8) * 2 ** 32 + u32(b, c8[0] + 12 + k * 8)), ns = u32(b, sc[0] + 4), run = []; let k = 0, next = -1;
    for (let c = 0, q = 0; c < nc && k < n; c++) { while (q + 1 < ns && u32(b, sc[0] + 8 + (q + 1) * 12) <= c + 1) q++; const o = where(c); if (o !== next) run.push([k, o]); next = o; for (let j = u32(b, sc[0] + 12 + q * 12); j > 0 && k < n; j--) next += size[k++]; }      // となり合う置き場所は1つにまとめる
    if (k < n || !(sr > 0) || !(F > 0)) return null; return plan({ kind: 'mp4', sr, F, n, desc: Array.from(b.subarray(sd[0], sd[1])), size, run }, 0.15);
  }
  return null;
}
const be = (...v) => v.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]), box = (t, ...d) => { const n = d.reduce((s, x) => s + x.length, 8), o = new Uint8Array(n); o.set(be(n)); for (let k = 0; k < 4; k++) o[4 + k] = t.charCodeAt(k); let p = 8; for (const x of d) { o.set(x, p); p += x.length; } return o; }, txt = (s) => [...s].map((c) => c.charCodeAt(0));
const UNITY = be(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
export function wrap(x, size, data) {                                       // 切り出した音だけの、小さな M4A を作る
  const n = size.length, d = n * x.F, top = box('ftyp', txt('M4A '), be(0), txt('M4A mp42isom')), moov = (at) => box('moov', box('mvhd', be(0, 0, 0, x.sr, d, 0x10000), [1, 0], new Array(10).fill(0), UNITY, new Array(24).fill(0), be(2)), box('trak', box('tkhd', be(7, 0, 0, 1, 0, d, 0, 0), [0, 0, 0, 0, 1, 0, 0, 0], UNITY, be(0, 0)), box('mdia', box('mdhd', be(0, 0, 0, x.sr, d), [0x55, 0xc4, 0, 0]), box('hdlr', be(0, 0), txt('soun'), be(0, 0, 0), [0]), box('minf', box('smhd', be(0, 0)), box('dinf', box('dref', be(0, 1), box('url ', be(1)))), box('stbl', box('stsd', x.desc), box('stts', be(0, 1, n, x.F)), box('stsc', be(0, 1, 1, n, 1)), box('stsz', be(0, 0, n), size.flatMap((v) => be(v))), box('stco', be(0, 1, at)))))));
  const m = moov(top.length + moov(0).length + 8), o = new Uint8Array(top.length + m.length + 8 + data.length); o.set(top); o.set(m, top.length); o.set(be(data.length + 8), top.length + m.length); o.set(txt('mdat'), top.length + m.length + 4); o.set(data, top.length + m.length + 8); return o;
}
async function cutMovie(file, x, from, to) {
  const size = x.size.slice(from, to), out = new Uint8Array(size.reduce((a, b) => a + b, 0)); let r = 0, w = 0; while (r + 1 < x.run.length && x.run[r + 1][0] <= from) r++;
  for (let k = from; k < to; r++) { const [first, off] = x.run[r], stop = Math.min(to, r + 1 < x.run.length ? x.run[r + 1][0] : x.n); let a = off, len = 0; for (let j = first; j < k; j++) a += x.size[j]; for (let j = k; j < stop; j++) len += x.size[j]; out.set(await read(file, a, a + len), w); w += len; k = stop; } return wrap(x, size, out);
}

// --- WAV ---
async function wave(file) {
  const h = await read(file, 0, 12); if (!/^RIFF|^RF64/.test(ID(h, 0)) || ID(h, 8) !== 'WAVE') return null; let at = 12, fmt = null;
  while (at + 8 <= file.size) { const b = await read(file, at, at + 48), t = ID(b, 0), len = l32(b, 4); if (t === 'fmt ') fmt = b.slice(8, 8 + Math.min(40, len)); if (t === 'data') { if (!fmt) return null; const tag = fmt[0] | (fmt[1] << 8), sr = l32(fmt, 4), step = fmt[12] | (fmt[13] << 8), n = Math.floor(Math.min(len || Infinity, file.size - at - 8) / step); return [1, 3, 0xfffe].includes(tag) && n > 0 ? plan({ kind: 'wav', sr, F: 1, n, fmt: Array.from(fmt), step, at: at + 8 }, 0.02) : null; } at += 8 + len + (len & 1); }
  return null;
}
async function cutWave(file, x, from, to) {
  const d = await read(file, x.at + from * x.step, x.at + to * x.step), h = 20 + x.fmt.length + 8, o = new Uint8Array(h + d.length), le = (v, i) => { for (let k = 0; k < 4; k++) o[i + k] = (v >>> (8 * k)) & 255; }; o.set(txt('RIFF')); le(o.length - 8, 4); o.set(txt('WAVEfmt '), 8); le(x.fmt.length, 16); o.set(x.fmt, 20); o.set(txt('data'), h - 8); le(d.length, h - 4); o.set(d, h); return o;
}

// 中身を見て、切り方の表を作る。読めない形なら null
export async function index(file) {
  const b = await read(file, 0, 12); if (b.length < 12) return null;
  if (ID(b, 4) === 'ftyp') return movie(file); if (/^RIFF|^RF64/.test(ID(b, 0))) return wave(file); if (['fLaC', 'FORM', 'OggS'].includes(ID(b, 0))) return null;
  return (await chain(file, 'mp3')) || chain(file, 'aac');
}
// k 番目を広げるためのファイルと、広げた後に使う範囲。前後に少し余分を付けて、切れ目の音の乱れを外に出す
export async function piece(file, x, k) {
  const a = k * x.count, from = Math.max(0, a - x.lead), to = Math.min(x.n, a + x.count + (x.F > 1 ? 8 : 2048)), cut = x.kind === 'mp4' ? cutMovie : x.kind === 'wav' ? cutWave : cutChain;
  const d = await cut(file, x, from, to); return { data: d.byteLength === d.buffer.byteLength ? d.buffer : d.slice().buffer, skip: Math.round((a - from) * x.per) + (x.shift[k] || 0), len: Math.min(pieceLen(x), x.frames - k * pieceLen(x)) };
}
// 広げる係によっては、途中から始まる時に最初のかたまりを飛ばすことがある。前の回の続き（tail）と比べて、ずれていれば直す量を返す
export function slip(tail, now, at, per) {
  const n = Math.min(tail.length, 2048); let e = 0; for (let j = 0; j < n; j++) e += tail[j] ** 2; if (n < 512 || e < n * 1e-6) return 0;
  const miss = (l) => { if (at + l < 0 || at + l + n > now.length) return Infinity; let s = 0; for (let j = 0; j < n; j++) s += (now[at + l + j] - tail[j]) ** 2; return s / e; }, zero = miss(0); if (zero < 0.1) return 0;
  let best = zero, l = 0; for (let q = -4; q <= 4; q++) { const v = miss(Math.round(q * per)); if (v < best) { best = v; l = Math.round(q * per); } } return best < 0.3 ? l : 0;
}
// 48000Hz・16ビットの断片にする。start から len 個。足りない分は無音
export function pcm(L, R, start, len) { const a = new Int16Array(len * 2); for (let k = 0; k < len; k++) { const j = start + k, l = L[j] || 0, r = R ? R[j] || 0 : l; a[k * 2] = Math.max(-1, Math.min(1, l)) * 32767; a[k * 2 + 1] = Math.max(-1, Math.min(1, r)) * 32767; } return a; }
