import { el, sheet, toast, time } from './kit.js'; import * as store from '../store.js'; import { audio } from '../audio.js'; import { makeDemo } from '../demo.js';
let sort = 'addedAt';
export function openLibrary(i, pick) {
  sheet(`${i ? '右' : '左'}のデッキにのせる曲`, (body, me) => {
    me.el.classList.add(`d${i}`); const input = el('input'); input.type = 'file'; input.multiple = true; input.accept = 'audio/*,.mp3,.m4a,.aac,.wav,.aif,.aiff,.flac,.zip'; input.hidden = true;
    const q = el('input', 'field'); q.type = 'search'; q.placeholder = '曲名・作者・BPMで探す'; q.setAttribute('aria-label', '曲を探す'); const add = el('button', 'pri', '曲を取り込む'), demo = el('button', 'sec', '練習用の曲を作る'), list = el('div'), note = el('p', ''); note.setAttribute('role', 'status'); add.onclick = () => input.click();
    const seg = el('div', 'seg'); for (const [k, t] of [['addedAt', '新しい順'], ['name', '名前順'], ['bpm', 'BPM順']]) { const b = el('button', sort === k ? 'on' : '', t); b.onclick = () => { sort = k; for (const c of seg.children) c.classList.toggle('on', c === b); draw(); }; seg.append(b); }
    const take = async (files) => { let bad = [], n = 0; add.disabled = demo.disabled = true; for (const [k, f] of files.entries()) { try { const r = await audio.import(f, (s) => { note.className = ''; note.textContent = `${k + 1}／${files.length}曲：${f.name}（${s}）`; }); if (!r.known) n++; await draw(); } catch (e) { bad.push(`${f.name}：${e.message}`); if (e.name === 'QuotaExceededError') break; } } add.disabled = demo.disabled = false; note.className = bad.length ? 'err' : ''; note.textContent = bad.length ? bad.join(' ／ ') : n ? `${n}曲を取り込みました` : 'もう入っている曲です'; if (!me.el.isConnected) toast(note.textContent, { bad: !!bad.length }); };
    input.onchange = () => { const f = [...input.files]; input.value = ''; if (f.length) take(f); }; demo.onclick = () => { note.textContent = '曲を作っています'; setTimeout(() => take([makeDemo(0), makeDemo(1)]), 30); };
    async function draw() {
      const [all, st, set] = await Promise.all([store.all('tracks'), store.all('stems'), store.all('settings')]), half = new Set(set.filter((x) => x.key.startsWith('half:')).map((x) => x.key.slice(5))), how = new Map(st.map((x) => [x.trackId, x.how])), w = q.value.trim().toLowerCase(), rows = all.filter((t) => `${t.name} ${t.artist} ${Math.round(t.bpm)}`.toLowerCase().includes(w)).sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'ja') : sort === 'bpm' ? a.bpm - b.bpm : b.addedAt - a.addedAt)); list.replaceChildren();
      if (!all.length) { const e = el('div', 'empty-lib', el('h3', '', 'まだ曲がありません'), el('p', '', '「曲を取り込む」から、端末に入っているMP3などを選んでください。曲はこの端末の中だけに保存されます。')); list.append(e); return; } if (!rows.length) { list.append(el('p', 'empty-lib', '見つかりませんでした')); return; }
      for (const t of rows) { const r = el('button', 'row', el('div', 't', el('div', '', t.name), el('small', '', [t.artist, how.has(t.id) ? `声を分けた曲（${{ ai: 'Macで分けた', fine: 'きれい', fast: 'はやい' }[how.get(t.id)] || '簡易'}）` : half.has(t.id) ? '声を分けている途中' : '', t.long ? '長い音源' : ''].filter(Boolean).join('・') || '作者の情報なし')), el('span', 'num', t.map ? `${Math.round(Math.min(...t.map.map((m) => m.bpm)))}〜${Math.round(Math.max(...t.map.map((m) => m.bpm)))}` : t.bpm ? t.bpm.toFixed(1) : '—'), el('small', 'num', time(t.frames))); r.onclick = () => { me.close(); pick(t); }; const more = el('button', 'tool', '⋯'); more.setAttribute('aria-label', `${t.name}の整理`); more.onclick = () => tidy(t, how.has(t.id) || half.has(t.id), () => openLibrary(i, pick)); list.append(el('div', 'line', r, more)); }
      const e = await navigator.storage?.estimate?.(); if (e?.quota) list.append(el('p', 'use', `${all.length}曲・使用中 ${(e.usage / 1e9).toFixed(1)}GB／あと ${((e.quota - e.usage) / 1e9).toFixed(0)}GB 入ります`)); else list.append(el('p', 'use', `${all.length}曲・使用中 約${((await audio.used()) / 1e9).toFixed(1)}GB`));
    }
    q.oninput = draw; body.append(q, el('div', 'acts', add, demo, seg), note, list, input); draw().catch((e) => { note.className = 'err'; note.textContent = `曲の一覧を開けませんでした（${e.message}）`; });
  });
}

function tidy(t, split, again) {
  sheet(t.name, (b, me) => {
    const f = el('input', 'field'), g = el('input', 'field'), m = el('p', 'err'), run = async (fn, msg) => { try { await fn(); toast(msg); me.close(); again(); } catch (e) { m.textContent = e.message; } }; f.value = t.name; g.value = t.artist; f.setAttribute('aria-label', '曲名'); g.setAttribute('aria-label', '作者'); g.placeholder = '作者';
    const s = el('button', 'pri', '名前を保存'), u = el('button', 'sec', '分けた分だけ消す'), d = el('button', 'sec', 'この曲を消す'); s.onclick = () => run(() => store.put('tracks', Object.assign(t, { name: f.value.trim() || t.name, artist: g.value.trim() })), '名前を変えました'); u.onclick = () => run(() => audio.unsplit(t.id), '分けた分を消しました'); let sure = false; d.onclick = () => { if (!sure) { sure = true; d.textContent = '本当に消す（元に戻せません）'; d.classList.add('danger'); return; } run(() => audio.remove(t.id), '曲を消しました'); };
    b.append(el('div', 'stack', f, g), m, el('div', 'acts', s, split ? u : null, d), el('small', 'use', '消えるのは DJ studio の中の曲と、その SET・キューだけです。元のファイルは残ります。'));
  }, { short: true });
}
