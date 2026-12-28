// ボタンの場所と大きさの表。k=部品の名前, [左, 上, 幅, 高さ]（ます目の数）。画面はこの表を読んで並べるだけ。
export const GRID = { 'phone-tall': [12, 26], 'phone-wide': [28, 24], pad: [32, 24], mac: [40, 24] };
export const SCREEN_NAME = { 'phone-tall': 'iPhone 縦', 'phone-wide': 'iPhone 横', pad: 'iPad', mac: 'Mac' };
const both = (o) => Object.entries(o).flatMap(([k, [a, b]]) => [[k + 'A', ...a], [k + 'B', ...b]]);
const P = {
  'phone-tall': [['wave', 0, 2, 12, 7], ...both({
    head: [[0, 0, 6, 2], [6, 0, 6, 2]], bpm: [[0, 9, 4, 2], [8, 9, 4, 2]], sync: [[4, 9, 2, 2], [6, 9, 2, 2]], tempo: [[0, 11, 6, 2], [6, 11, 6, 2]],
    set: [[0, 13, 3, 2], [6, 13, 3, 2]], back: [[3, 13, 3, 2], [9, 13, 3, 2]], play: [[0, 21, 4, 3], [8, 21, 4, 3]], pads: [[0, 15, 6, 6], [6, 15, 6, 6]] }),
    ['mixer', 4, 21, 4, 3], ['xfader', 0, 24, 12, 2]],
  'phone-wide': [['wave', 0, 4, 28, 5], ...both({
    head: [[0, 0, 14, 4], [14, 0, 14, 4]], bpm: [[0, 9, 3, 5], [25, 9, 3, 5]], sync: [[3, 9, 3, 5], [22, 9, 3, 5]], tempo: [[0, 14, 6, 6], [22, 14, 6, 6]],
    pads: [[6, 9, 6, 11], [16, 9, 6, 11]], play: [[0, 20, 3, 4], [25, 20, 3, 4]], set: [[3, 20, 3, 4], [19, 20, 3, 4]], back: [[6, 20, 3, 4], [22, 20, 3, 4]] }),
    ['mixer', 12, 9, 4, 11], ['xfader', 9, 20, 10, 4]],
  pad: [['wave', 0, 2, 32, 8], ...both({
    head: [[0, 0, 16, 2], [16, 0, 16, 2]], bpm: [[0, 10, 6, 2], [26, 10, 6, 2]], sync: [[6, 10, 4, 2], [22, 10, 4, 2]], tempo: [[0, 12, 10, 2], [22, 12, 10, 2]],
    pads: [[0, 14, 10, 6], [22, 14, 10, 6]], play: [[0, 20, 4, 4], [28, 20, 4, 4]], set: [[4, 20, 3, 4], [22, 20, 3, 4]], back: [[7, 20, 3, 4], [25, 20, 3, 4]] }),
    ['mixer', 10, 10, 12, 10], ['xfader', 10, 20, 12, 4]],
  mac: [['wave', 0, 2, 40, 8], ...both({
    head: [[0, 0, 20, 2], [20, 0, 20, 2]], bpm: [[0, 10, 7, 2], [33, 10, 7, 2]], sync: [[7, 10, 5, 2], [28, 10, 5, 2]], tempo: [[0, 12, 12, 2], [28, 12, 12, 2]],
    pads: [[0, 14, 12, 6], [28, 14, 12, 6]], play: [[0, 20, 5, 4], [35, 20, 5, 4]], set: [[5, 20, 4, 4], [28, 20, 4, 4]], back: [[9, 20, 3, 4], [32, 20, 3, 4]] }),
    ['mixer', 12, 10, 16, 10], ['xfader', 12, 20, 16, 4]],
};
export const defaults = (screen) => P[screen].map(([k, x, y, w, h]) => ({ k, x, y, w, h }));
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
