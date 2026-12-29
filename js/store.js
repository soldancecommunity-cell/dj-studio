// 一覧・SET・キュー・配置・設定をしまう所（IndexedDB）
const NAME = 'dj-studio', VERSION = 1;
let db;
const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function open() {
  if (db) return db;
  const r = indexedDB.open(NAME, VERSION);
  r.onupgradeneeded = () => {
    const d = r.result, t = d.createObjectStore('tracks', { keyPath: 'id' }); t.createIndex('mark', 'mark', { unique: true });
    for (const [n, k, ix] of [['cues', ['trackId', 'n'], 'trackId'], ['loops', ['trackId', 'n'], 'trackId'], ['stems', ['trackId', 'part'], 'trackId'], ['samples', 'id', 'pad'], ['layouts', 'id', 'screen'], ['recordings', 'id', 'at'], ['settings', 'key', null]]) { const s = d.createObjectStore(n, { keyPath: k }); if (ix) s.createIndex(ix, ix); }
  };
  db = await wrap(r); db.onversionchange = () => { db.close(); db = null; }; return db;
}
const at = async (n, mode = 'readonly') => (await open()).transaction(n, mode).objectStore(n);
export const all = async (n) => wrap((await at(n)).getAll());
export const get = async (n, k) => wrap((await at(n)).get(k));
export const put = async (n, v) => wrap((await at(n, 'readwrite')).put(v));
export async function puts(n, list) { const t = (await open()).transaction(n, 'readwrite'), s = t.objectStore(n); for (const v of list) s.put(v); return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); }); }      // まとめて1回で。途中で止まったら1つも残らない
export const del = async (n, k) => wrap((await at(n, 'readwrite')).delete(k));
export const by = async (n, ix, k) => wrap((await at(n)).index(ix).getAll(k));
export async function removeTrack(id) {                    // 曲と、その曲の SET・キューなどを1回でまとめて消す
  const t = (await open()).transaction(['tracks', 'cues', 'loops', 'stems', 'settings'], 'readwrite'); t.objectStore('tracks').delete(id); t.objectStore('settings').delete(`half:${id}`);
  for (const n of ['cues', 'loops', 'stems']) { const s = t.objectStore(n); for (const k of await wrap(s.index('trackId').getAllKeys(id))) s.delete(k); }
  return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
}
