// ボタンの場所と大きさの表。k=部品の名前, [左, 上, 幅, 高さ]（ます目の数）。画面はこの表を読んで並べるだけ。
export const GRID = { 'phone-tall': [12, 26], 'phone-wide': [28, 24], pad: [32, 24], mac: [40, 24] };
export const SCREEN_NAME = { 'phone-tall': 'iPhone 縦', 'phone-wide': 'iPhone 横', pad: 'iPad', mac: 'Mac' };
const both = (o) => Object.entries(o).flatMap(([k, [a, b]]) => [[k + 'A', ...a], [k + 'B', ...b]]);
const P = {
  'phone-tall': [['wave', 0, 2, 12, 5], ...both({
    head: [[0, 0, 6, 2], [6, 0, 6, 2]], disc: [[0, 7, 3, 3], [9, 7, 3, 3]], io: [[3, 7, 3, 3], [6, 7, 3, 3]], bpm: [[0, 10, 4, 2], [8, 10, 4, 2]], sync: [[4, 10, 2, 2], [6, 10, 2, 2]], tempo: [[0, 12, 6, 2], [6, 12, 6, 2]],
    set: [[0, 14, 3, 2], [6, 14, 3, 2]], back: [[3, 14, 3, 2], [9, 14, 3, 2]], pads: [[0, 16, 6, 6], [6, 16, 6, 6]], play: [[0, 22, 4, 2], [8, 22, 4, 2]], repeat: [[0, 24, 2, 2], [10, 24, 2, 2]] }),
    ['mixer', 4, 22, 4, 2], ['xfader', 2, 24, 8, 2]],
  'phone-wide': [['wave', 6, 4, 16, 5], ...both({
    head: [[6, 0, 8, 4], [14, 0, 8, 4]], disc: [[0, 0, 6, 8], [22, 0, 6, 8]], bpm: [[0, 8, 3, 4], [25, 8, 3, 4]], sync: [[3, 8, 3, 4], [22, 8, 3, 4]], io: [[0, 12, 6, 4], [22, 12, 6, 4]], tempo: [[0, 16, 6, 4], [22, 16, 6, 4]],
    pads: [[6, 9, 6, 11], [16, 9, 6, 11]], play: [[0, 20, 3, 4], [25, 20, 3, 4]], set: [[3, 20, 3, 4], [19, 20, 3, 4]], back: [[6, 20, 3, 4], [22, 20, 3, 4]], repeat: [[9, 20, 2, 4], [17, 20, 2, 4]] }),
    ['mixer', 12, 9, 4, 11], ['xfader', 11, 20, 6, 4]],
  pad: [['wave', 0, 2, 32, 6], ...both({
    head: [[0, 0, 16, 2], [16, 0, 16, 2]], disc: [[0, 8, 4, 4], [28, 8, 4, 4]], bpm: [[4, 8, 3, 2], [25, 8, 3, 2]], sync: [[7, 8, 3, 2], [22, 8, 3, 2]], io: [[4, 10, 6, 2], [22, 10, 6, 2]], tempo: [[0, 12, 10, 2], [22, 12, 10, 2]],
    pads: [[0, 14, 10, 6], [22, 14, 10, 6]], play: [[0, 20, 4, 4], [28, 20, 4, 4]], set: [[4, 20, 3, 4], [22, 20, 3, 4]], back: [[7, 20, 3, 4], [25, 20, 3, 4]], repeat: [[10, 20, 2, 4], [20, 20, 2, 4]] }),
    ['mixer', 10, 8, 12, 12], ['xfader', 12, 20, 8, 4]],
  mac: [['wave', 0, 2, 40, 6], ...both({
    head: [[0, 0, 20, 2], [20, 0, 20, 2]], disc: [[0, 8, 5, 4], [35, 8, 5, 4]], bpm: [[5, 8, 4, 2], [31, 8, 4, 2]], sync: [[9, 8, 3, 2], [28, 8, 3, 2]], io: [[5, 10, 7, 2], [28, 10, 7, 2]], tempo: [[0, 12, 12, 2], [28, 12, 12, 2]],
    pads: [[0, 14, 12, 6], [28, 14, 12, 6]], play: [[0, 20, 5, 4], [35, 20, 5, 4]], set: [[5, 20, 4, 4], [28, 20, 4, 4]], back: [[9, 20, 3, 4], [32, 20, 3, 4]], repeat: [[12, 20, 3, 4], [25, 20, 3, 4]] }),
    ['mixer', 12, 8, 16, 12], ['xfader', 15, 20, 10, 4]],
};
export const OLD_XF = { 'phone-tall': [0, 24, 12, 2], 'phone-wide': [9, 20, 10, 4], pad: [10, 20, 12, 4], mac: [12, 20, 16, 4] };      // 0.3 までのミキサーバーの場所
export const defaults = (screen) => P[screen].map(([k, x, y, w, h]) => ({ k, x, y, w, h }));
// リピートが無かった頃に保存した配置：ミキサーバーが初めの場所のままなら、少し狭めて両端に置く。動かしてあれば、隠した部品として足すだけ
export function merge(items, screen) { items = items.map((x) => ({ ...x })); const have = new Set(items.map((x) => x.k)); if (!have.has('repeatA')) { const now = defaults(screen), xf = items.find((x) => x.k === 'xfader'), rep = now.filter((x) => /^repeat/.test(x.k)); if (xf && !xf.off && ['x', 'y', 'w', 'h'].every((k, n) => xf[k] === OLD_XF[screen][n])) { Object.assign(xf, now.find((x) => x.k === 'xfader')); items.push(...rep); rep.forEach((x) => have.add(x.k)); } } return [...items, ...defaults(screen).filter((x) => !have.has(x.k)).map((x) => ({ ...x, off: true }))]; }   // 新しい部品が増えた時は、隠した部品として足す
export function screenOf(w, h) { if (Math.min(w, h) < 560) return h >= w ? 'phone-tall' : 'phone-wide'; return matchMedia('(pointer: fine)').matches && w >= 1000 ? 'mac' : 'pad'; }
export const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// 保存してよい配置か。重なり・はみ出し・小さすぎ（44pt未満）を、部品の名前で返す
export function problems(items, screen, W, H) {
  const [c, r] = GRID[screen], cw = W / c, rh = H / r, bad = new Map();
  items.filter((a) => !a.off).forEach((a, i, on) => {
    if (a.x < 0 || a.y < 0 || a.x + a.w > c || a.y + a.h > r) bad.set(a.k, 'はみ出し'); else if (a.w * cw < 44 || a.h * rh < 44) bad.set(a.k, '小さすぎ');
    for (const b of on.slice(i + 1)) if (hit(a, b)) { bad.set(a.k, '重なり'); bad.set(b.k, '重なり'); }
  }); return bad;
}
