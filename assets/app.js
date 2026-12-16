{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const API = 'https://sumo-api.com/api/';
const main = $('#main'), sel = $('#basho'), dlg = $('#dlg');
const get = async f => { const r = await fetch('data/' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.json(); };

/* ---------- データ ---------- */
let IDX, PEOPLE, H2H, FIX, AWARDS, LIVE = '';
const CACHE = {};
const pair = (a, b) => a < b ? `${a}-${b}` : `${b}-${a}`;
const jstDay = (t = Date.now()) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10);
const KM = k => KIMARITE[k] || k || '';
const isFusen = k => /^fusen/.test(k || '');
const MON = { '01': '初場所', '03': '春場所', '05': '夏場所', '07': '名古屋場所', '09': '秋場所', '11': '九州場所' };
const year = id => `令和${+id.slice(0, 4) - 2018}年`;
const bname = id => { id = String(id); const y = +id.slice(0, 4); return (y > 2019 || (y === 2019 && +id.slice(4) >= 5) ? `令${y - 2018}` : `平${y - 1988}`) + (MON[id.slice(4)] || `${+id.slice(4)}月`).replace('場所', ''); };
const RN = { Y: '横綱', O: '大関', S: '関脇', K: '小結', M: '前頭', J: '十両' };
const num = c => parseInt(c.slice(1));
const rname = c => !c ? '' : 'MJ'.includes(c[0]) ? `${RN[c[0]]}${num(c) === 1 ? '筆頭' : num(c) + '枚目'}` : RN[c[0]];
const rshort = c => !c ? '' : `${{ Y: '横', O: '大', S: '関', K: '小', M: '前', J: '十' }[c[0]]}${num(c)}${c.endsWith('E') ? '東' : '西'}`;
// 番付の段（シートの番付ID と同じ数え方）
const tier = c => ({ Y: 1, O: 2, S: 3, K: 4 }[c[0]] ?? (c[0] === 'M' ? 4 + num(c) : 99));

async function basho(id) {
  if (CACHE[id]) return CACHE[id];
  const b = await get(`basho/${id}.json`);
  for (const m of b.bouts) fix(b, m);
  b.byId = Object.fromEntries(b.rikishi.map(r => [r.id, r]));
  for (const r of b.rikishi) r.name = FIX.names[r.id] || r.name;
  tally(b);
  return CACHE[id] = b;
}
function fix(b, m) { const c = FIX.bouts[`${b.id}-${m[0]}-${pair(m[2], m[3])}`]; if (c) { if (c.winner) m[4] = c.winner; if (c.kimarite) m[5] = c.kimarite; } }
// 取組から勝敗・休場を数える
function tally(b) {
  b.last = Math.max(0, ...b.bouts.filter(m => m[0] < 16 && m[4]).map(m => m[0]));
  for (const r of b.rikishi) { r.w = r.l = 0; r.days = {}; }
  for (const m of b.bouts) if (m[0] < 16) for (const s of [2, 3]) {
    const r = b.byId[m[s]]; if (!r) continue;
    r.days[m[0]] = m; if (m[4]) m[4] === r.id ? r.w++ : r.l++;
  }
  // 最終の日がまだ途中のときは、その日に取組が組まれていない力士だけを休場とする
  for (const r of b.rikishi) { r.a = 0; for (let d = 1; d <= b.last; d++) if (!r.days[d]) r.a++; }
}
const heya = (b, id) => PEOPLE[id]?.heya || b.guests[id]?.heya || '';
const who = (b, id) => b.byId[id] || b.guests[id] || { name: PEOPLE[id]?.name || '—', rank: '' };
// 記号。◎=平幕が大関・関脇・小結に勝った / ☆=金星（平幕が横綱に勝った）
function mark(b, m, id) {
  if (!m || !m[4]) return '';
  const won = m[4] === id;
  if (isFusen(m[5])) return won ? '□' : '■';
  if (!won) return '●';
  const me = who(b, id).rank, op = who(b, m[2] === id ? m[3] : m[2]).rank;
  if (m[0] < 16 && me[0] === 'M') { if (op[0] === 'Y') return m[5] === 'hansoku' ? '○' : '☆'; if ('OSK'.includes(op[0] || '-')) return '◎'; }
  return '○';
}
const MW = { '○': '勝ち', '◎': '三役以上に勝ち', '☆': '金星', '●': '負け', '□': '不戦勝', '■': '不戦敗' };
const mk = s => s ? `<span class="m ${'●■'.includes(s) ? 'lo' : 'wi'}${'☆◎'.includes(s) ? ' sp' : ''}" aria-label="${MW[s]}">${s}</span>` : '';
// 直接対戦（until の場所まで。優勝決定戦は通算に含めない）
function duel(a, b, until = 999999) {
  const list = (H2H[pair(a, b)] || []).filter(x => x[0] <= until);
  const reg = list.filter(x => x[1] < 16);
  const w = reg.filter(x => x[2] === a).length;
  return { list, w, l: reg.length - w, fusen: reg.filter(x => isFusen(x[3])).length };
}

/* ---------- 場所中の更新：ブラウザから直接 API を読む ---------- */
async function live() {
  const cur = IDX.bashos.at(-1), t = jstDay();
  if (!cur || cur.done || t < cur.start || t > cur.end || document.hidden) return;
  const b = await basho(cur.id), today = Math.round((Date.parse(t) - Date.parse(cur.start)) / 864e5) + 1;
  let from = 1; while (from < today && b.bouts.some(m => m[0] === from) && b.bouts.filter(m => m[0] === from).every(m => m[4])) from++;
  try {
    for (let d = from; d <= Math.min(today + 1, 15) || (d === 16 && today === 15); d++) {
      const r = await fetch(`${API}basho/${cur.id}/torikumi/Makuuchi/${d}`); if (!r.ok) throw new Error('HTTP ' + r.status);
      const got = (await r.json()).torikumi || []; if (!got.length) continue;
      b.bouts = b.bouts.filter(m => m[0] !== d);
      for (const m of got) {
        const x = [d, m.matchNo, m.eastId, m.westId, m.winnerId || 0, m.kimarite || '']; fix(b, x); b.bouts.push(x);
        for (const s of ['east', 'west']) { const id = m[s + 'Id']; if (!b.byId[id] && !b.guests[id]) b.guests[id] = { name: PEOPLE[id]?.name || m[s + 'Shikona'], rank: '' }; }
      }
    }
    b.bouts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    tally(b); mergeDuels(b);
    LIVE = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) + ' に最新の結果を確認';
    if (!dlg.open && !document.activeElement?.matches('input,select')) render(true);  // 入力中は書き換えない
  } catch (e) { LIVE = '最新の結果を取得できませんでした（保存済みのデータを表示中）'; }
  stamp();
}
function mergeDuels(b) {
  for (const m of b.bouts) if (m[4]) {
    const k = pair(m[2], m[3]), l = H2H[k] ??= [], i = l.findIndex(x => x[0] === +b.id && x[1] === m[0]), x = [+b.id, m[0], m[4], m[5], 0];
    if (i < 0) l.unshift(x); else l[i] = x;
  }
  for (const m of b.bouts) if (m[4]) H2H[pair(m[2], m[3])].sort((p, q) => q[0] - p[0] || q[1] - p[1]);
}
function stamp() { $('#stamp').textContent = `保存データの更新：${new Date(IDX.updated).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}${LIVE ? '　' + LIVE : ''}`; }

/* ---------- 画面 ---------- */
const S = { mode: 'now', range: 'all', day: 0, rday: 0, q: '', show: 'name' };
const seg = (key, opts) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${String(S[key]) === v}">${t}</button>`).join('')}</div>`;
const rlink = (id, n) => PEOPLE[id] ? `<a href="#/rikishi/${id}">${esc(n)}</a>` : esc(n);
const rec = r => `${r.w}勝${r.l}敗${r.a ? r.a + '休' : ''}`;

function matrix(b) {
  const list = S.range === 'top' ? b.rikishi.filter(r => tier(r.rank) <= 9) : b.rikishi;
  const all = S.mode === 'all', met = {};
  for (const m of b.bouts) if (m[0] < 16) met[pair(m[2], m[3])] = m;
  const cell = (r, c) => {
    if (r === c) return '<td class="self"></td>';
    const t = `data-a="${r.id}" data-b="${c.id}" data-c="${c.id}"`, lab = `${esc(r.name)} 対 ${esc(c.name)}`;
    if (all) {
      const d = duel(r.id, c.id, +b.id); if (!d.w && !d.l) return `<td ${t}></td>`;
      return `<td ${t} class="${d.w > d.l ? 'win' : d.w < d.l ? 'lose' : 'even'}"><button aria-label="${lab} ${d.w}勝${d.l}敗">${d.w}-${d.l}</button></td>`;
    }
    const m = met[pair(r.id, c.id)];
    if (!m) return `<td ${t}><button class="none" aria-label="${lab} 今場所の対戦なし"></button></td>`;
    const k = mark(b, m, r.id);
    return `<td ${t} class="${!k ? 'plan' : '●■'.includes(k) ? 'lose' : 'win'}"><button aria-label="${lab} ${m[0]}日目 ${MW[k] || '取組予定'}"><i>${m[0]}</i>${k ? mk(k) : '<span class="m">予</span>'}</button></td>`;
  };
  return `<div class="tools"><h2>${year(b.id)}${MON[b.id.slice(4)]}の対戦表</h2>
    ${seg('mode', [['now', '今場所の結果'], ['all', '通算成績']])}${seg('range', [['all', '幕内全員'], ['top', '前頭五枚目まで']])}</div>
    <p class="note">左の力士から見た結果です。マスを押すと、2人の過去の対戦が開きます。${all ? `${bname(b.id)}までの通算で、十両以下での対戦と不戦を含み、優勝決定戦は含みません。` : '数字は何日目かを表します。'}</p>
    <div class="scroll mx"><table class="matrix"><thead><tr><th class="corner">力士</th>${list.map(r => `<th data-c="${r.id}" scope="col"><span>${esc(r.name)}</span></th>`).join('')}</tr></thead>
    <tbody>${list.map(r => `<tr><th scope="row"><small>${rshort(r.rank)}</small><a href="#/rikishi/${r.id}">${esc(r.name)}</a><small>${r.w}-${r.l}${r.a ? '-' + r.a : ''}</small></th>${list.map(c => cell(r, c)).join('')}</tr>`).join('')}</tbody></table></div>
    ${all ? '' : legend}`;
}
const legend = `<ul class="legend">${[['○', '勝ち'], ['●', '負け'], ['◎', '平幕が大関・関脇・小結に勝ち'], ['☆', '金星（平幕が横綱に勝ち）'], ['□', '不戦勝'], ['■', '不戦敗']].map(([s, t]) => `<li>${mk(s)} ${t}</li>`).join('')}</ul>`;

// d日目の取組前の状態。調子（直近5日）・連勝連敗・節目を返す。結果待ちの日は数えない
function form(b, r, d) {
  const h = []; // 1=勝ち 0=負け -1=休場
  for (let k = 1; k < d; k++) { const m = r.days[k]; if (!m) h.push(-1); else if (m[4]) h.push(m[4] === r.id ? 1 : 0); }
  const w = h.filter(v => v === 1).length, l = h.length - w;
  let n = 0; while (n < h.length && h.at(-1) >= 0 && h.at(-1 - n) === h.at(-1)) n++;
  const w5 = h.slice(-5).filter(v => v === 1).length;
  return { w, l, mood: h.length < 5 ? '' : w5 >= 4 ? 'good' : w5 <= 1 ? 'bad' : '', run: n >= 3 ? `${n}連${h.at(-1) ? '勝' : '敗'}` : '', up: h.at(-1) === 1 };
}
function badges(b, id, d, low) {
  const r = b.byId[id]; if (!r || d > 15) return '';
  const f = form(b, r, d), t = [];
  if (f.mood || f.run) t.push(`<span class="fm ${f.mood || (f.up ? 'good' : 'bad')}">${f.run || { good: '好調', bad: '不調' }[f.mood]}</span>`);
  if (d >= 13 && f.l - low <= 1) t.push('<span class="ms">優勝争い</span>');
  return t.length ? `<div class="bd">${t.join('')}</div>` : '';
}

function day(b) {
  const days = [...new Set(b.bouts.map(m => m[0]))];
  if (!days.length) return `<div class="tools"><h2>取組</h2></div><p class="note">まだ取組が発表されていません。初日は ${b.start} です。</p>`;
  const open = days.find(d => b.bouts.some(m => m[0] === d && !m[4]));
  const d = days.includes(+S.day) ? +S.day : open || Math.max(...days.filter(x => x < 16));
  const upto = (id, n) => { let w = 0, l = 0; for (const m of b.bouts) if (m[0] <= n && m[0] < 16 && m[4] && (m[2] === id || m[3] === id)) m[4] === id ? w++ : l++; return `${w}-${l}`; };
  const low = Math.min(...b.rikishi.map(r => form(b, r, d).l));
  const side = (m, s) => { const id = m[s], r = who(b, id); return `<div class="${s === 2 ? 'e' : 'w'}${m[4] === id ? ' won' : ''}">${mk(mark(b, m, id))}<div><b>${rlink(id, r.name)}${heya(b, id) ? `<span class="hy">（${esc(heya(b, id))}）</span>` : ''}</b><small>${rname(r.rank)} <span>${upto(id, d)}</span></small>${badges(b, id, d, low)}</div></div>`; };
  const rows = b.bouts.filter(m => m[0] === d).sort((p, q) => p[1] - q[1]).map(m => {
    const prev = (H2H[pair(m[2], m[3])] || []).filter(x => x[0] < +b.id || (x[0] === +b.id && x[1] < d)), reg = prev.filter(x => x[1] < 16);
    const w = reg.filter(x => x[2] === m[2]).length, known = PEOPLE[m[2]] && PEOPLE[m[3]];
    const past = !known ? '<small>過去の対戦データなし</small>' : !reg.length ? '<small>初対戦</small>' : `<b>${w} - ${reg.length - w}</b><small>${reg.slice(0, 5).reverse().map(x => x[2] === m[2] ? '○' : '●').join('')}</small>`;
    return `<li data-a="${m[2]}" data-b="${m[3]}" data-done="${m[4] ? 1 : ''}">${side(m, 2)}<button type="button" data-a="${m[2]}" data-b="${m[3]}" ${known ? '' : 'disabled'}><em>${m[4] ? esc(isFusen(m[5]) ? '不戦勝' : KM(m[5])) : '—'}</em>${past}</button>${side(m, 3)}</li>`;
  }).join('');
  return `<div class="tools"><h2>${d === 16 ? '優勝決定戦' : `${d}日目の取組`}</h2><span class="step"><button type="button" data-step="-1" aria-label="前の日">←</button><button type="button" data-step="1" aria-label="次の日">→</button></span></div>
    <div class="scroll days">${days.map(x => `<button type="button" data-set="day" data-v="${x}" aria-pressed="${x === d}">${x === 16 ? '決定戦' : x}</button>`).join('')}</div>
    <p class="note">中央は、決まり手と取組前の通算成績（東－西）、直近5番の東の勝敗（右が新しい）です。押すと過去の対戦が開きます。${d < 16 ? '<br>ラベルは取組前の状態です。<b>好調</b>は直近5日で4勝以上、<b>不調</b>は1勝以下（6日目から）。3連勝・3連敗以上は、その数を表示します。<b>優勝争い</b>はトップと1差以内（13日目から）。' : ''}</p>
    <ol class="bouts">${rows}</ol>`;
}

// 優勝争い：選んだ日の終了時点の成績で、トップとの差（負け数の差。休場も負けに数える）ごとに並べる
function race(b) {
  if (!b.last) return `<div class="tools"><h2>優勝争い</h2></div><p class="note">まだ取組の結果がありません。初日は ${esc(b.start)} です。</p>`;
  const d = +S.rday >= 1 && +S.rday <= b.last ? +S.rday : b.last, left = 15 - d;
  const busy = b.bouts.some(m => m[0] === d && !m[4]);
  const st = b.rikishi.map(r => {
    let w = 0, l = 0, a = 0, marks = '';
    for (let k = 1; k <= d; k++) { const m = r.days[k]; if (!m) { a++; marks += '<span class="m">休</span>'; } else if (m[4]) { m[4] === r.id ? w++ : l++; marks += mk(mark(b, m, r.id)); } else marks += '<span class="m">・</span>'; }
    return { r, w, l, a, marks, next: r.days[d + 1], wait: r.days[d] && !r.days[d][4] ? r.days[d] : null };
  });
  const low = Math.min(...st.map(x => x.l + x.a)), score = x => `${x.w}勝${x.l}敗${x.a ? x.a + '休' : ''}`;
  const opp = (x, m) => { const o = who(b, m[2] === x.r.id ? m[3] : m[2]); return esc(o.name); };
  const bar = b.bouts.filter(m => m[0] === 16 && m[4]), final = d === 15 && !busy;
  const groups = [0, 1, 2, 3].map(g => {
    const list = st.filter(x => x.l + x.a - low === g).sort((x, y) => y.w - x.w);
    return !list.length ? '' : `<section class="g${g}"><h3>${g ? `${g}差` : 'トップ'}<small>${low + g}敗　${list.length}人</small></h3><ul>${list.map(x => `<li><div><b>${rlink(x.r.id, x.r.name)}</b>${final && b.yusho === x.r.id ? '<span class="tag">優勝</span>' : ''}<small>${rname(x.r.rank)}</small></div><strong>${score(x)}</strong><div class="run">${x.marks}</div><small class="nx">${x.wait ? `今日　${opp(x, x.wait)}` : x.next ? `${d + 1}日目　${opp(x, x.next)}` : ''}</small></li>`).join('')}</ul></section>`;
  }).join('');
  const names = f => { const l = st.filter(f); return `<small>${l.length}人</small><p>${l.map(x => `${rlink(x.r.id, x.r.name)} <small>${x.w}-${x.l}-${x.a}</small>`).join('、') || 'まだいません'}</p>`; };
  return `<div class="tools"><h2>${d}日目${busy ? '途中' : '終了'}時点の優勝争い</h2></div>
    <div class="scroll days">${Array.from({ length: b.last }, (_, k) => `<button type="button" data-set="rday" data-v="${k + 1}" aria-pressed="${k + 1 === d}">${k + 1}</button>`).join('')}</div>
    <p class="note">トップとの差は負け数の差です（休場も負けに数えます）。${left ? `残り${left}日。` : ''}${final && bar.length ? `優勝決定戦：${bar.map(m => `${esc(who(b, m[4]).name)}が${esc(who(b, m[4] === m[2] ? m[3] : m[2]).name)}に${esc(KM(m[5]))}で勝ち`).join('、')}。` : ''}</p>
    <div class="race">${groups}</div>
    <div class="cols kmk"><section><h3>勝ち越し</h3>${names(x => x.w > 7)}</section><section><h3>負け越し</h3>${names(x => x.l + x.a > 7)}</section></div>`;
}

async function hoshi(b) {
  const i = IDX.bashos.findIndex(x => x.id === b.id), p = i > 0 ? await basho(IDX.bashos[i - 1].id) : null;
  const move = r => { const q = p?.byId[r.id]; if (!p) return ''; if (!q) return '<span class="up">入幕</span>'; const d = tier(q.rank) - tier(r.rank); return d > 0 ? `<span class="up">↑${d}</span>` : d < 0 ? `<span class="dn">↓${-d}</span>` : '－'; };
  const kado = r => r.rank[0] === 'O' && p?.byId[r.id]?.rank[0] === 'O' && p.byId[r.id].w < 8;
  const prize = { 'Shukun-sho': '殊勲賞', 'Kanto-sho': '敢闘賞', 'Gino-sho': '技能賞' };
  const tags = r => [b.yusho === r.id && '優勝', kado(r) && 'カド番', ...b.sansho.filter(s => s[1] === r.id).map(s => prize[s[0]] || s[0])].filter(Boolean).map(t => `<span class="tag${t === 'カド番' ? ' kado' : ''}">${esc(t)}</span>`).join('');
  return `<div class="tools"><h2>${year(b.id)}${MON[b.id.slice(4)]}の星取表</h2>${seg('show', [['name', '相手も表示'], ['mark', '記号だけ']])}</div>
    <div class="scroll"><table class="hoshi ${S.show}"><thead><tr><th>番付</th><th class="nm">力士</th><th>成績</th><th>先場所</th>${Array.from({ length: 15 }, (_, k) => `<th>${k + 1}</th>`).join('')}</tr></thead><tbody>
    ${b.rikishi.map(r => `<tr class="t${r.rank[0]}"><td>${rname(r.rank)}<small>${r.rank.endsWith('E') ? '東' : '西'} ${move(r)}</small></td><th class="nm" scope="row">${rlink(r.id, r.name)}${tags(r)}<small>${esc(heya(b, r.id))}</small></th><td class="${r.w > 7 ? 'kk' : r.l + r.a > 7 ? 'mk' : ''}">${r.w}-${r.l}-${r.a}</td><td>${p?.byId[r.id] ? (q => `${q.w}-${q.l}-${q.a}`)(p.byId[r.id]) : '－'}</td>${Array.from({ length: 15 }, (_, k) => {
      const m = r.days[k + 1]; if (!m) return `<td>${k < b.last ? '<small>休</small>' : ''}</td>`;
      const o = m[2] === r.id ? m[3] : m[2];
      return `<td><small class="op">${esc(who(b, o).name)}</small>${mk(mark(b, m, r.id))}</td>`; }).join('')}</tr>`).join('')}
    </tbody></table></div>${legend}`;
}

// 優勝・三賞。一覧は AWARDS（2000年以降）だけから作る
const PZ = { 殊: '殊勲賞', 敢: '敢闘賞', 技: '技能賞' };
function honours(id) {
  const at = f => AWARDS.filter(a => a.y && f(a)).map(a => a.id).reverse();
  const rows = [['幕内優勝', at(a => a.y[0] === id)], ...Object.entries(PZ).map(([k, n]) => [n, at(a => a.s.some(x => x[0] === k && x[1] === id))]), ['十両優勝', at(a => a.j?.[0] === id)]].filter(r => r[1].length);
  return `<section class="hon"><h3>優勝・三賞</h3>${rows.length ? `<dl>${rows.map(([n, l]) => `<dt>${n}<b>${l.length}回</b></dt><dd>${l.map(x => `<span>${bname(x)}</span>`).join('、')}</dd>`).join('')}</dl>` : '<p class="note">幕内・十両優勝と三賞の受賞はまだありません。</p>'}</section>`;
}

function awards() {
  const nm = x => rlink(x[0], x[1]), q = S.q.trim();
  const hit = a => !q || (a.y && [a.y[1], PEOPLE[a.y[0]]?.name, ...a.s.flatMap(x => [x[2], PEOPLE[x[1]]?.name])].some(n => n?.includes(q)));
  const list = AWARDS.filter(a => a.id >= '201905' && hit(a)).reverse();  // 令和以降
  const body = list.map(a => {
    const t = `<td>${bname(a.id)}<small>${a.id.slice(0, 4)}年${+a.id.slice(4)}月</small></td>`;
    if (!a.y) return `<tr>${t}<td colspan="4"><small>開催中止</small></td></tr>`;
    const c = k => a.s.filter(x => x[0] === k).map(x => `<div>${nm(x.slice(1))}</div>`).join('') || '<small>－</small>';
    return `<tr>${t}<td class="win"><b>${nm(a.y)}</b><small>${rname(a.y[2])}${a.y[3] ? `　${a.y[3][0]}勝${a.y[3][1]}敗${a.y[3][2] ? a.y[3][2] + '休' : ''}` : ''}</small></td>${Object.keys(PZ).map(k => `<td data-l="${PZ[k]}">${c(k)}</td>`).join('')}</tr>`;
  }).join('');
  return `<div class="tools"><h2>優勝・三賞</h2><label class="pick">力士名 <input id="q" type="search" value="${esc(q)}" placeholder="例：大の里" autocomplete="off"></label></div>
    <p class="note">令和元年（2019年）夏場所からの幕内の一覧です。四股名は当時のものです。${q ? `「${esc(q)}」を含む場所：${list.length}件` : ''}</p>
    <div class="scroll"><table class="aw"><thead><tr><th>場所</th><th>優勝</th><th>殊勲賞</th><th>敢闘賞</th><th>技能賞</th></tr></thead><tbody>${body || '<tr><td colspan="5">該当する場所がありません。</td></tr>'}</tbody></table></div>`;
}

function rikishi(b, id) {
  id = +id || b.rikishi[0].id; const p = PEOPLE[id]; if (!p) return '<p class="note">この力士のデータはありません。</p>';
  const rest = Object.entries(PEOPLE).filter(([k]) => !b.byId[k]).sort((x, y) => x[1].name.localeCompare(y[1].name, 'ja'));
  const opts = `<label class="pick">力士 <select id="who"><optgroup label="${bname(b.id)}の幕内">${b.rikishi.map(r => `<option value="${r.id}" ${r.id === id ? 'selected' : ''}>${esc(r.name)}（${rshort(r.rank)}）</option>`).join('')}</optgroup><optgroup label="そのほか">${rest.map(([k, v]) => `<option value="${k}" ${+k === id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</optgroup></select></label>`;
  const top = o => { const e = Object.entries(o).sort((x, y) => y[1] - x[1]), n = e.reduce((s, x) => s + x[1], 0); return e.slice(0, 6).map(([k, v]) => `<li><span>${esc(KM(k))}</span><i style="--p:${(v / e[0][1] * 100).toFixed(1)}%"></i><b>${v}</b><small>${Math.round(v / n * 100)}%</small></li>`).join('') || '<li>記録なし</li>'; };
  const ds = b.rikishi.filter(r => r.id !== id).map(r => ({ r, ...duel(id, r.id, +b.id) })).filter(x => x.w + x.l);
  const big = ds.filter(x => x.w + x.l >= 4), rate = x => x.w / (x.w + x.l);
  const rows = a => a.map(x => `<li><button type="button" data-a="${id}" data-b="${x.r.id}"><span>${esc(x.r.name)}</span><b>${x.w}勝${x.l}敗</b></button></li>`).join('') || '<li>4番以上の対戦なし</li>';
  const good = big.filter(x => rate(x) > .5).sort((x, y) => rate(y) - rate(x) || y.w - x.w).slice(0, 6), bad = big.filter(x => rate(x) < .5).sort((x, y) => rate(x) - rate(y) || y.l - x.l).slice(0, 6);
  const age = p.birth ? Math.floor((Date.parse(jstDay()) - Date.parse(p.birth)) / 31557600e3) : 0;
  const RJ = s => { const m = /^(\w+)(?: (\d+))? ?(East|West)?/.exec(s) || [], n = { Yokozuna: '横綱', Ozeki: '大関', Sekiwake: '関脇', Komusubi: '小結', Maegashira: '前頭', Juryo: '十両', Makushita: '幕下', Sandanme: '三段目', Jonidan: '序二段', Jonokuchi: '序ノ口' }[m[1]]; return n ? n + (/^(Y|O|S[e]|K)/.test(s) ? '' : m[2] || '') + (m[3] === 'East' ? ' 東' : m[3] === 'West' ? ' 西' : '') : s; };
  const prof = [b.byId[id] && rname(b.byId[id].rank), p.heya && `${esc(p.heya)}部屋${p.ichimon ? `（${esc(p.ichimon)}一門）` : ''}`, age && `${age}歳`, p.h && `${p.h}cm`, p.w && `${p.w}kg`, p.debut && `初土俵 ${bname(p.debut)}`].filter(Boolean).join('　');
  const li = (k, n, r) => `<a href="#/rikishi/${k}" ${+k === id ? 'class="on"' : ''}><small>${r}</small>${esc(n)}</a>`;
  const side = `<nav class="rk" aria-label="力士を選ぶ">${b.rikishi.map(r => li(r.id, r.name, rshort(r.rank))).join('')}<hr>${rest.map(([k, v]) => li(k, v.name, '')).join('')}</nav>`;
  return `${side}<div class="tools"><h2>${esc(b.byId[id]?.name || p.name)}</h2>${opts}</div><p class="note">${prof}</p>
    ${honours(id)}
    <div class="cols"><section><h3>得意な相手</h3><ul class="opp">${rows(good)}</ul></section><section><h3>苦手な相手</h3><ul class="opp">${rows(bad)}</ul></section>
    <section><h3>勝った決まり手</h3><ul class="bars">${top(p.win)}</ul></section><section><h3>負けた決まり手</h3><ul class="bars lose">${top(p.lose)}</ul></section></div>
    <p class="note">相手は${bname(b.id)}の幕内力士のうち4番以上対戦した力士、決まり手は幕内での全取組（不戦を除く）の集計です。</p>
    <h3>場所ごとの成績</h3><div class="scroll"><table class="hist"><thead><tr><th>場所</th><th>番付</th><th>勝</th><th>敗</th></tr></thead><tbody>${p.hist.slice(0, 18).map(h => `<tr><td>${bname(h[0])}</td><td>${esc(RJ(h[1]))}</td><td>${h[2]}</td><td>${h[3]}</td></tr>`).join('')}</tbody></table></div>`;
}

function openDuel(a, c) {
  const b = CACHE[shown], A = who(b, a), C = who(b, c), d = duel(a, c), n = d.w + d.l;
  const km = {}; for (const x of d.list) if (x[1] < 16 && !isFusen(x[3])) (km[x[2]] ??= {})[x[3]] = (km[x[2]]?.[x[3]] || 0) + 1;
  const best = id => Object.entries(km[id] || {}).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${KM(k)} ${v}`).join('、') || 'なし';
  const DV = { Juryo: '十両', Makushita: '幕下', Sandanme: '三段目', Jonidan: '序二段', Jonokuchi: '序ノ口' };
  const html = `<form method="dialog"><button aria-label="閉じる">閉じる</button></form>
    <h2 id="dlgT"><span>${esc(A.name)}</span><b>${d.w} - ${d.l}</b><span>${esc(C.name)}</span></h2>
    ${n ? `<div class="ratio"><i style="width:${d.w / n * 100}%"></i></div>
    <dl><dt>${esc(A.name)}の勝ち手</dt><dd>${esc(best(a))}</dd><dt>${esc(C.name)}の勝ち手</dt><dd>${esc(best(c))}</dd></dl>${d.fusen ? `<p class="note">通算のうち${d.fusen}番は不戦です。</p>` : ''}` : ''}
    ${d.list.length ? `<table><thead><tr><th>場所</th><th>日</th><th>勝者</th><th>決まり手</th></tr></thead><tbody>${d.list.map(x => `<tr class="${x[2] === a ? 'a' : 'b'}"><td>${bname(x[0])}${x[4] ? `<small> ${esc(DV[x[4]] || x[4])}</small>` : ''}</td><td>${x[1] > 15 ? '決定戦' : x[1] + '日目'}</td><td>${esc(x[2] === a ? A.name : C.name)}</td><td>${esc(KM(x[3])) || '－'}</td></tr>`).join('')}</tbody></table>` : '<p class="note">まだ対戦がありません。</p>'}`;
  main.querySelectorAll('.on').forEach(e => e.classList.remove('on'));
  main.querySelectorAll(`li[data-a="${a}"][data-b="${c}"],td[data-a="${a}"][data-b="${c}"],.opp button[data-b="${c}"]`).forEach(e => e.classList.add('on'));
  if (wide.matches) { panel.innerHTML = html; panel.hidden = false; panel.scrollTop = 0; document.body.classList.add('split'); }
  else { dlg.innerHTML = html; dlg.showModal(); dlg.scrollTop = 0; }
}
const panel = $('#panel'), wide = matchMedia('(min-width:1000px)');
function closePanel() { panel.hidden = true; document.body.classList.remove('split'); main.querySelectorAll('.on').forEach(e => e.classList.remove('on')); }
panel.addEventListener('submit', e => { e.preventDefault(); closePanel(); });
// 画面の幅が変わったら、詳細の出し方を切り替える
wide.addEventListener('change', () => { if (dlg.open) dlg.close(); closePanel(); if (document.body.dataset.page === 'day') pickBout(); });
// 取組ページでは、次の取組（全部終わっていれば結びの一番）を最初から開いておく
let last = null;
function pickBout() {
  if (!wide.matches) return;
  const l = [...main.querySelectorAll('.bouts li')], same = last && l.find(e => e.dataset.a === last[0] && e.dataset.b === last[1]);
  const e = same || l.find(e => !e.dataset.done) || l.at(-1);
  if (e) openDuel(+e.dataset.a, +e.dataset.b); else closePanel();
}
function step(n) { const b = [...main.querySelectorAll('.days button')], i = b.findIndex(x => x.ariaPressed === 'true'); b[i + n]?.click(); }
addEventListener('keydown', e => {
  if (e.target.closest?.('input,select,dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (main.querySelector('.days')) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); } return; }
  if (document.body.dataset.page === 'day' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const l = [...main.querySelectorAll('.bouts li')], i = l.findIndex(x => x.classList.contains('on')), t = l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowUp' ? -1 : 1)))];
    if (t) { e.preventDefault(); last = [t.dataset.a, t.dataset.b]; openDuel(+t.dataset.a, +t.dataset.b); t.scrollIntoView({ block: 'nearest' }); }
  }
});

/* ---------- 動き ---------- */
let seq = 0, shown = '';
const FREE = ['rikishi', 'awards'];  // 場所の選択に左右されないページ（常に最新の場所を基準にする）
async function render(keep) {
  const n = ++seq, [, p0, id] = location.hash.split('/'), page = p0 || 'day';
  try {
    const free = FREE.includes(page), b = await basho(free ? IDX.bashos.at(-1).id : sel.value);
    const sc = keep && [...main.querySelectorAll('.scroll')].map(e => [e.scrollLeft, e.scrollTop]);
    const html = await ({ matrix, race, hoshi, rikishi, awards }[page] || day)(b, id);
    if (n !== seq) return;
    let how = '';
    const body = html.replace(/<p class="note">((?:中央は|左の力士|トップとの差|相手は)[\s\S]*?)<\/p>/g, (_, t) => { how += `<p>${t}</p>`; return ''; });
    main.innerHTML = body + (how ? `<details class="how"><summary>見方</summary>${how}</details>` : ''); shown = b.id;
    document.body.dataset.page = page; document.body.classList.toggle('free', free);
    if (page === 'day') pickBout(); else if (!keep) closePanel();
    if (sc) main.querySelectorAll('.scroll').forEach((e, i) => sc[i] && e.scrollTo(...sc[i]));
    const dn = main.querySelector('.days [aria-pressed=true]'); if (dn) dn.parentNode.scrollLeft = dn.offsetLeft - dn.parentNode.offsetLeft - dn.parentNode.clientWidth / 2;
document.querySelector('.rk .on')?.scrollIntoView({ block: 'nearest' });
    document.querySelectorAll('#tabs a').forEach(a => { a.hash.slice(2) === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  } catch (e) { main.innerHTML = `<p class="note">データを表示できませんでした（${esc(e.message)}）。時間をおいて再読み込みしてください。</p>`; console.error(e); }
}
main.addEventListener('click', e => {
  const st = e.target.closest('[data-step]'); if (st) return step(+st.dataset.step);
  const li = e.target.closest('.bouts li'); if (li && !e.target.closest('a')) { last = [li.dataset.a, li.dataset.b]; openDuel(+li.dataset.a, +li.dataset.b); return; }
  const s = e.target.closest('[data-set]'); if (s) { S[s.dataset.set] = s.dataset.v; render(true); return; }
  const c = e.target.closest('button[data-a],td[data-a]'); if (c && !c.disabled) openDuel(+c.dataset.a, +c.dataset.b);
});
main.addEventListener('change', e => { if (e.target.id === 'who') location.hash = '#/rikishi/' + e.target.value; });
main.addEventListener('input', async e => {
  if (e.target.id !== 'q' || e.isComposing) return;
  S.q = e.target.value; await render(); const i = $('#q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length);
});
main.addEventListener('compositionend', e => { if (e.target.id === 'q') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
let hot;
main.addEventListener('pointerover', e => {
  const c = e.target.closest('.matrix td[data-c]')?.dataset.c; if (c === hot) return; hot = c;
  main.querySelectorAll('.matrix .hot').forEach(x => x.classList.remove('hot'));
  if (c) main.querySelector(`.matrix th[data-c="${c}"]`)?.classList.add('hot');
});
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
sel.addEventListener('change', () => { S.day = S.rday = 0; last = null; if (document.body.classList.contains('free')) location.hash = '#/day'; else render(); });
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
(async () => {
  try {
    [IDX, PEOPLE, H2H, FIX, AWARDS] = await Promise.all(['index.json', 'rikishi.json', 'h2h.json', 'corrections.json', 'awards.json'].map(get));
    for (const [k, c] of Object.entries(FIX.bouts)) { const [bs, d, x, y] = k.split('-'), r = H2H[`${x}-${y}`]?.find(v => v[0] === +bs && v[1] === +d); if (r) { if (c.winner) r[2] = c.winner; if (c.kimarite) r[3] = c.kimarite; } }
    sel.innerHTML = [...IDX.bashos].reverse().map(b => `<option value="${esc(b.id)}">${year(b.id)} ${MON[b.id.slice(4)]}</option>`).join('');
    stamp(); await render(); await live(); setInterval(live, 180e3);
    document.addEventListener('visibilitychange', live);
  } catch (e) { main.innerHTML = `<p class="note">データを読み込めませんでした（${esc(e.message)}）。</p>`; console.error(e); }
})();
}
