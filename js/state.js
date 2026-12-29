import * as store from './store.js'; import { audio } from './audio.js';
export const S = { screen: '', items: [], layoutId: null, editing: false, cfg: { range: 16, keylock: true, quantize: false, curve: 'full', split: false, syncBeats: true, align: true, loopBeat: true, brake: true, brakeAmt: 5, repeat: [false, false] },
  d: [0, 1].map(() => ({ track: null, cues: [], loading: false, peaks: null, pads: 'cue', part: [1, 1, 1, 1], fx: {} })), mix: [0, 1].map(() => ({ gain: 0.5, hi: 0.5, mid: 0.5, lo: 0.5, filter: 0.5, vol: 1 })), xf: 0.5, tempo: [1, 1], pre: [false, false] };
export async function loadCfg() { for (const r of await store.all('settings')) if (r.key === 'cfg') Object.assign(S.cfg, r.v); audio.small = S.cfg.small ??= audio.thrifty(); }
export async function saveCfg(p) { Object.assign(S.cfg, p); audio.small = S.cfg.small; applyCfg(); await store.put('settings', { key: 'cfg', v: { ...S.cfg } }); }
export const brakeSec = (n) => 0.25 * 12 ** ((n - 1) / 9);      // 強さ1〜10 → 止まるまで 0.25〜3秒
export function applyCfg() { audio.send('brake', 0, { v: S.cfg.brake ? brakeSec(S.cfg.brakeAmt) : 0 }); audio.send('mix', 0, { v: { curve: S.cfg.curve, split: S.cfg.split, align: S.cfg.align } }); for (const i of [0, 1]) { audio.send('key', i, { lock: S.cfg.keylock, semi: 0 }); audio.send('repeat', i, { on: !!S.cfg.repeat[i] }); if (!S.cfg.split) S.pre[i] = false; audio.send('cue', i, { on: S.pre[i] }); } }
const eq = (v) => (v <= 0.5 ? (v / 0.5) ** 2 : 1 + (v - 0.5) * 2);       // 真ん中=そのまま、左端=完全に消える、右端=+6dB
export function sendMix(i, k) { const v = S.mix[i][k]; if (k === 'vol') audio.send('vol', i, { v: v * v }); else if (k === 'filter') audio.send('filter', i, { v: (v - 0.5) * 2 }); else if (k === 'gain') audio.send('gain', i, { v: eq(v) * (S.d[i].track?.gain ?? 1) }); else audio.send('eq', i, { b: { lo: 0, mid: 1, hi: 2 }[k], v: eq(v) }); }
export function sendAll() { applyCfg(); for (const i of [0, 1]) for (const k in S.mix[i]) sendMix(i, k); audio.send('xf', 0, { v: S.xf }); }
export function setPart(i, p, v) { S.d[i].part[p] = v; audio.send('part', i, { p, v }); }
export function setFx(i, k, o) { const f = (S.d[i].fx[k] ||= { on: false, amt: 0.5 }); Object.assign(f, o); audio.send('fx', i, { k, on: f.on, amt: f.amt }); }
export function setTempo(i, t) { S.tempo[i] = t; audio.send('tempo', i, { v: t }); }
