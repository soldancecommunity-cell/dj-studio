// 使い方・録音した物・控え・オフライン対応
import { MARK, inks, mark } from './mark.js'; import { el, sheet, toast, time } from './kit.js'; import * as store from '../store.js'; import { audio } from '../audio.js'; import { S } from '../state.js';
const act = (cls, n, f) => { const b = el('button', cls, n); b.onclick = f; return b; };
const ios = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), app = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
// 別のページとして開くと、ホーム画面のアイコンからでは戻るボタンが無く、曲も止まる。だからアプリの中で見せる
export function terms() { sheet('利用条件', (b) => { const p = el('div', 'terms', '読み込んでいます'); b.append(p); fetch('./licenses.txt').then((r) => (r.ok ? r.text() : Promise.reject())).then((t) => (p.textContent = t)).catch(() => (p.textContent = '読めませんでした。アプリを開き直してください')); }); }
export function guide(library) {
  sheet('使い方', (b, me) => {
    const item = (n, h, t) => el('div', 'row', el('span', 'no num', n), el('div', 't', el('div', 'wrap', h), el('small', '', t)));
    if (ios() && !app()) b.append(el('div', 'note', el('strong', '', '先にホーム画面へ追加してください'), el('p', '', 'Safariの「共有」（□に↑。見えない時はアドレスの左のボタンの中）→「表示を増やす」→「ホーム画面に追加」。追加したアイコンから開くと、電波が無くても使えます。Safariで入れた曲はアイコンの方には移らないので、曲は追加した後に入れてください。')));
    b.append(item('1', '曲をのせる', '左右の「＋ 曲を選ぶ」から。曲が無い時は、練習用の曲を2つ作れます。'), item('2', 'SET と 戻る', 'SETで今の位置を覚え、「戻る」でそこへ飛びます。SETが無い時の「戻る」は曲の最初へ。上の小さな波形にも旗で出ます。曲を閉じても残ります。'), item('3', 'ループとリピート', '一部をくり返すなら、始まりで「IN」、終わりで「OUT」。「リピート」は、最後まで行ったら最初から流します。'), item('4', 'つなぐ', 'SYNCで速さと拍がそろいます。波形が上下でつながって見えたら合っています。'), item('5', 'ターンテーブル', '回すと曲をこすれます。止める時の音の下がり方は、「設定」で変えられます。'), item('6', '長押し', 'SET・IN・OUT・キューは、長押しで消えます（すぐ後なら「元に戻す」が出ます）。BPMは拍の直し、「音」は自分の音に変える、が出ます。'), item('7', '配置を変える', '上の「配置」で、ボタンの場所と大きさを変えて名前を付けて残せます。'), item('8', '1時間以上の音源', 'MP3・M4A・WAVならそのまま入ります。上の小さな波形をなぞると移動し、指を下へ離すほど細かく動きます。'));
    if (matchMedia('(pointer: fine)').matches && !ios()) b.append(item('9', 'Mac で使う時', '曲のファイルは、画面に落としても入ります（左半分に落とすと左、右半分なら右）。キーは、左が Q 再生・W SET・E 戻る・R SYNC・A IN・S OUT、右が P 再生・O SET・I 戻る・U SYNC・K IN・L OUT。'));
    b.append(el('div', 'acts', act('pri', '曲を選ぶ', () => { me.close(); library(0); }), act('sec', '閉じる', () => me.close())));
  }, { short: true });
}
async function hand(blob, name) {                            // iPhone は共有の画面、Mac は書き出し
  const f = new File([blob], name, { type: blob.type || 'application/octet-stream' }); if (ios() && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = el('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export function recordings() {
  let url = null; sheet('録音した物', (b) => {
    const list = el('div'), p = el('audio'); p.controls = true; p.hidden = true; p.style.width = '100%';
    const draw = async () => {
      const all = (await store.all('recordings')).sort((x, y) => y.at - x.at); list.replaceChildren(); if (!all.length) { list.append(el('div', 'empty-lib', el('h3', '', 'まだ録音がありません'), el('p', '', '上の「録音」をさわると、今鳴っている音をそのまま録ります。'))); return; }
      for (const r of all) { let sure = false; const get = async () => new Blob([await audio.job('recFile', { id: r.id })], { type: 'audio/wav' }), bad = (e) => toast(`開けませんでした（${e.message}）`, { bad: true }); const del = act('tool', '消す', () => { if (!sure) { sure = true; del.textContent = '本当に消す'; del.classList.add('danger'); return; } audio.job('recDel', { id: r.id }).then(() => store.del('recordings', r.id)).then(draw).catch(bad); }); list.append(el('div', 'row', el('div', 't', el('div', '', r.name), el('small', 'num', `${time(r.frames)}・${Math.max(1, Math.round(r.bytes / 1e6))}MB`)), act('tool', '聴く', () => get().then((x) => { if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(x); p.src = url; p.hidden = false; p.play(); }).catch(bad)), act('tool', '書き出す', () => get().then((x) => hand(x, `DJ studio ${new Date(r.at).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.wav`)).catch(bad)), del)); }
    }; b.append(p, list); draw().catch((e) => toast(e.message, { bad: true }));
  }, { onclose: () => { if (url) URL.revokeObjectURL(url); } });
}
export async function pack() { const [tracks, cues, layouts, settings] = await Promise.all(['tracks', 'cues', 'layouts', 'settings'].map((n) => store.all(n))); return { app: 'DJ studio', v: 1, at: new Date().toISOString(), tracks: tracks.map(({ id, mark, name, artist, bpm, firstBeat, fixed, map }) => ({ id, mark, name, artist, bpm, firstBeat, fixed, map })), cues, layouts, settings: settings.filter((s) => s.key === 'cfg').map(({ key, v: { small, ...v } }) => ({ key, v })) }; }      // 曲のしまい方（small）は端末ごとに違うので、控えに入れない
export async function unpack(o) {
  if (o?.app !== 'DJ studio' || !Array.isArray(o.tracks)) throw new Error('DJ studio の控えではありません'); const mine = new Map((await store.all('tracks')).map((t) => [t.mark, t])); let n = 0;
  for (const l of o.layouts || []) await store.put('layouts', l); for (const s of o.settings || []) await store.put('settings', s);
  for (const t of o.tracks) { const m = mine.get(t.mark); if (!m) continue; n++; Object.assign(m, { name: t.name, artist: t.artist, bpm: t.bpm, firstBeat: t.firstBeat, fixed: t.fixed, map: t.map ?? m.map }); await store.put('tracks', m); for (const c of (o.cues || []).filter((c) => c.trackId === t.id)) await store.put('cues', { ...c, trackId: m.id }); } return n;
}
export function backup(done) {
  sheet('控え', (b) => { const f = el('input'), m = el('p', ''); f.type = 'file'; f.accept = '.json,application/json'; f.hidden = true; m.setAttribute('role', 'status');
    f.onchange = async () => { try { const n = await unpack(JSON.parse(await f.files[0].text())); m.className = ''; m.textContent = `配置と設定を戻しました。SET・キューは${n}曲に戻しました。開き直すと全部そろいます。`; done?.(); } catch (e) { m.className = 'err'; m.textContent = `戻せませんでした（${e.message}）`; } };
    b.append(el('p', '', '配置・設定・SET・キュー・直したBPMを、1つのファイルに書き出します。曲そのものは入りません。'), el('div', 'acts', act('pri', '書き出す', async () => hand(new Blob([JSON.stringify(await pack())], { type: 'application/json' }), `DJ studio 控え ${new Date().toISOString().slice(0, 10)}.json`)), act('sec', '控えから戻す', () => f.click())), el('small', 'use', '曲の SET とキューは、同じ曲を先に取り込んでおくと戻ります。'), m, f); }, { short: true });
}
export function splash() {                                   // アイコンから開いた瞬間の絵。端末の大きさに合わせてその場で作る。開いた時の動き（launch.js）の1コマ目と同じ絵・同じ場所なので、切り替わりが見えない
  if (!ios() || app()) return; const d = devicePixelRatio || 1, a = Math.min(screen.width, screen.height) * d, b = Math.max(screen.width, screen.height) * d, ink = inks();
  for (const [w, h, o] of [[a, b, 'portrait'], [b, a, 'landscape']]) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = ink.bg; x.fillRect(0, 0, w, h); x.translate(w / 2, h / 2); x.scale(MARK.k * d, MARK.k * d); mark(x, ink);
    const l = document.createElement('link'); l.rel = 'apple-touch-startup-image'; l.media = `(orientation: ${o})`; l.href = c.toDataURL('image/png'); document.head.append(l); c.width = c.height = 0; }
}
// 電波が無い時の準備。アプリ本体は自動で入る。声の分離の AI のデータ（約93MB）だけは、押した時に先に入れる
const packed = location.protocol === 'djstudio:', inside = async () => packed ? true : !('serviceWorker' in navigator) ? false : !!(await navigator.serviceWorker.getRegistration())?.active && !!(await caches.match('./js/app.js', { ignoreSearch: true })), lack = () => (audio.have.fine ? 0 : 53) + (audio.have.fast ? 0 : 40);
async function fill() { try { if (await audio.prepare()) toast('声の分離も、電波なしで使えるようになりました'); } catch (e) { toast(e.name === 'NoNet' ? 'ネットにつながりませんでした。つながる所で、もう一度ためしてください' : `入れられませんでした（${e.message}）`, { bad: true, ms: 9000 }); } }
export function ready() {
  const s = el('small', ''), b = el('button', 'sec go', ''), r = el('div', 'row', el('div', 't', el('div', 'wrap', '電波が無い時の準備'), s), b); let ok = null, known = false; const see = () => inside().catch(() => false).then((v) => (ok = v)); see(); audio.gaugeAi().catch(() => {}).then(() => (known = true)); let k = 0; s.setAttribute('role', 'status');
  b.onclick = () => (audio.getting ? audio.stopPrepare() : fill());
  const f = () => { if (k++ && !r.isConnected) return; if (ok === false && k % 120 === 0) see(); const g = audio.getting, ai = audio.ai?.on, n = lack(), done = known && (!ai || !n), a = ok == null ? 'アプリ：確かめています' : ok ? 'アプリ：OK' : 'アプリ：まだ（ネットにつないで開き直してください）', v = !known ? '声の分離：確かめています' : g ? `声の分離：${g.off ? 'やめています' : g.wait ? '順番待ち' : `取り込み中 ${Math.floor(g.v * 100)}%`}` : done ? '声の分離：OK' : `声の分離：まだ（約${n}MBを先に入れておけます）`, t = `${a}／${v}`, m = g ? 'やめる' : done ? (ok ? '準備OK' : 'もう少し') : '入れる'; if (s.textContent !== t) s.textContent = t; if (b.textContent !== m) b.textContent = m; b.disabled = !known || (!g && done) || !!g?.off; requestAnimationFrame(f); }; f(); return r;
}
export async function early() {                              // 電波がある所で開いた時に、先に入れておくようにすすめる（入れるまで、3回だけ）
  if (ios() && !app()) return; const n = (await store.get('settings', 'early'))?.v || 0; if (n >= 3) return; const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); await wait(9000); while (document.querySelector('.sheet') || document.getElementById('toast').className.includes('on') || S.editing || audio.last?.d.some((d) => d.playing)) await wait(4000);
  await audio.gaugeAi().catch(() => {}); if (!audio.ai?.on || !lack() || audio.getting || !navigator.onLine) return; await store.put('settings', { key: 'early', v: n + 1 }); toast('声の分離も、先に準備しておくと電波なしで使えます', { act: `入れる（${lack()}MB）`, ms: 25000, fn: () => { fill(); toast('取り込んでいます。進み具合は「設定」で見られます'); } });
}
export function offline() {                                  // 一度開いたら、次からは電波が無くても開く
  if (packed || !('serviceWorker' in navigator) || location.port === '48910') return; let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((r) => { const ask = (w) => toast('新しい版があります', { act: '更新する', ms: 20000, fn: () => { if (audio.last?.d.some((d) => d.playing)) return toast('曲を止めてから更新してください'); w.postMessage('go'); navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); } }); if (r.waiting && had) ask(r.waiting); r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) ask(w); if (w.state === 'activated' && !had) { had = true; toast('電波が無くても使えるようになりました'); } }); }); }).catch((e) => console.warn(e));
}
