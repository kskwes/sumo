// Sumo-API からデータを取得して data/ に保存する。依存パッケージなし（Node 20 以上）。
//   node tools/fetch.mjs                … 新しい場所・進行中の場所だけ更新
//   node tools/fetch.mjs --from 202501  … 指定した場所から取得（既定は 202501）
//   node tools/fetch.mjs --all          … 終わった場所も取り直す
// 途中で失敗したら何も書き換えずに終了する。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const API = 'https://sumo-api.com/api/';
const DATA = new URL('../data/', import.meta.url);
const arg = n => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const FROM = arg('--from') || '202501';
const ALL = process.argv.includes('--all');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(path) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(API + path, { signal: AbortSignal.timeout(40000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      await sleep(150);
      return j;
    } catch (e) {
      if (n >= 3) throw new Error(`${path}: ${e.message}`);
      await sleep(2000 * n);
    }
  }
}
const load = async (f, d) => { try { return JSON.parse(await readFile(new URL(f, DATA), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
const out = new Map();

const jst = new Date(Date.now() + 9 * 3600e3);
const nowId = jst.toISOString().slice(0, 7).replace('-', '');
function* bashoIds() {
  // 番付は前の月に発表されるので、2か月先まで見る
  const end = new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth() + 2, 1)).toISOString().slice(0, 7).replace('-', '');
  for (let y = +FROM.slice(0, 4); y <= +end.slice(0, 4); y++)
    for (let m = 1; m <= 11; m += 2) { const id = `${y}${String(m).padStart(2, '0')}`; if (id >= FROM && id <= end) yield id; }
}
// 「大の里　泰輝」「栃武蔵(とちむさし)」→ 四股名だけ
const clean = s => (s || '').replace(/<[^>]*>/g, '').split(/[　 (（]/)[0];
const rankCode = r => { const m = /^(\w+) (\d+) (East|West)/.exec(r || ''); return m ? (m[1] === 'Maegashira' ? 'M' : m[1] === 'Juryo' ? 'J' : m[1][0]) + m[2] + m[3][0] : ''; };
const ORDER = 'YOSKMJ';
const rankKey = c => ORDER.indexOf(c[0]) * 1000 + parseInt(c.slice(1)) * 2 + (c.endsWith('W') ? 1 : 0);

const { heya: HEYA, old: OLD, rename: RENAME } = JSON.parse(await readFile(new URL('names.json', import.meta.url), 'utf8'));
const heyaOf = h => { if (h && !HEYA[h]) console.warn(`部屋の漢字名が未登録: ${h}（tools/names.json に追加してください）`); return HEYA[h] || [h || '', '']; };
const AWARDS_FROM = '200001';  // 優勝・三賞の一覧の始まり
const names = {};       // 最新の四股名
const bashos = [];
let touched = false;
for (const id of bashoIds()) {
  const old = await load(`basho/${id}.json`, null);
  if (old?.done && !ALL) { bashos.push(old); continue; }
  const bz = await api(`basho/${id}/banzuke/Makuuchi`);
  if (!bz.east?.length) { if (id < nowId) console.warn(`${id}: 番付なし（中止など）`); continue; }
  const info = await api(`basho/${id}`);
  const rikishi = [...bz.east, ...bz.west].map(x => ({ id: x.rikishiID, name: clean(x.shikonaJp), en: x.shikonaEn, rank: rankCode(x.rank), api: [x.wins || 0, x.losses || 0, x.absences || 0] }))
    .sort((a, b) => rankKey(a.rank) - rankKey(b.rank));
  const bouts = [], guests = {};
  const inM = new Set(rikishi.map(r => r.id));
  for (let d = 1; d <= 16; d++) {
    const t = (await api(`basho/${id}/torikumi/Makuuchi/${d}`)).torikumi || [];
    if (!t.length && d < 16) break;
    for (const m of t) {
      bouts.push([d, m.matchNo, m.eastId, m.westId, m.winnerId || 0, m.kimarite || '']);
      for (const s of ['east', 'west']) if (!inM.has(m[s + 'Id'])) guests[m[s + 'Id']] = { en: m[s + 'Shikona'], rank: rankCode(m[s + 'Rank']) };
    }
  }
  const day = s => s.slice(0, 10);
  const b = { id, start: day(info.startDate), end: day(info.endDate), rikishi, guests, bouts,
    yusho: info.yusho?.find(y => y.type === 'Makuuchi')?.rikishiId || 0,
    sansho: (info.specialPrizes || []).map(p => [p.type, p.rikishiId]) };
  // 三賞などの登録が遅れることがあるので、千秋楽の3日後までは「進行中」として取り直す
  b.done = jst.getTime() > Date.parse(b.end) + 4 * 864e5 && !!b.yusho && bouts.filter(x => x[0] === 15).length > 0 && bouts.every(x => x[4]);
  bashos.push(b);
  if (JSON.stringify(b) !== JSON.stringify(old)) { touched = true; out.set(`basho/${id}.json`, b); }
  console.log(`${id}: ${rikishi.length}人 ${bouts.length}番${b.done ? '' : '（進行中）'}`);
}
if (!bashos.length) throw new Error('場所のデータが1つも取れませんでした');
if (!touched && !ALL) { console.log('変更なし'); process.exit(0); }

// 対象力士（取得した場所の幕内全員）の全取組から、力士データと直接対戦を作る
const ids = [...new Set(bashos.flatMap(b => b.rikishi.map(r => r.id)))];
const inAll = new Set(ids);
const people = {}, h2h = {};
for (const id of ids) {
  const p = await api(`rikishi/${id}`);
  const recs = (await api(`rikishi/${id}/matches`)).records || [];
  names[id] = clean(p.shikonaJp);
  const hist = {}, win = {}, lose = {};
  for (const m of recs) {
    const east = m.eastId === id, opp = east ? m.westId : m.eastId;
    if (m.day <= 15 && m.winnerId) {
      const h = hist[m.bashoId] ??= [m.bashoId, (east ? m.eastRank : m.westRank) || '', 0, 0];
      h[m.winnerId === id ? 2 : 3]++;
      if (m.division === 'Makuuchi' && !/^fusen/.test(m.kimarite)) { const k = m.winnerId === id ? win : lose; k[m.kimarite] = (k[m.kimarite] || 0) + 1; }
    }
    if (inAll.has(opp) && m.winnerId) {
      const key = id < opp ? `${id}-${opp}` : `${opp}-${id}`;
      (h2h[key] ??= {})[`${m.bashoId}-${m.day}`] = [+m.bashoId, m.day, m.winnerId, m.kimarite || '', m.division === 'Makuuchi' ? 0 : m.division];
    }
  }
  const [heya, ichimon] = heyaOf(p.heya);
  people[id] = { name: names[id], heya, ichimon, en: p.shikonaEn, birth: (p.birthDate || '').slice(0, 10), h: p.height || 0, w: p.weight || 0, debut: p.debut || '',
    hist: Object.values(hist).sort((a, b) => b[0] - a[0]), win, lose };
}
console.log(`力士 ${ids.length}人 / 対戦のある組 ${Object.keys(h2h).length}`);
// 場所のデータに漢字名がないときは改名の履歴から当時の四股名を探し、なければ今の四股名で補う
const shikona = {};
async function nameAt(id, basho, en) {
  if (OLD[id]) return Array.isArray(OLD[id]) ? OLD[id].find(x => basho <= x[0])[1] : OLD[id];
  shikona[id] ??= ((await api(`shikonas?rikishiId=${id}`)) || []).sort((a, b) => b.bashoId - a.bashoId);
  names[id] ??= clean((await api(`rikishi/${id}`)).shikonaJp);
  const then = shikona[id].find(x => x.bashoId <= basho), ro = (then?.shikonaEn || '').split(' ')[0];
  // 当時の漢字名 → 同じローマ字の後の記録 → 旧四股名の表 → 今の四股名
  const same = shikona[id].find(x => x.shikonaEn.split(' ')[0] === ro && clean(x.shikonaJp));
  return clean(then?.shikonaJp) || clean(same?.shikonaJp) || RENAME[ro] || names[id] || en;
}
for (const b of bashos) {
  let ch = false;
  for (const r of b.rikishi) if (!r.name) { r.name = await nameAt(r.id, b.id, r.en); ch = true; }
  for (const [g, v] of Object.entries(b.guests)) {
    if (!v.name) { v.name = await nameAt(+g, b.id, v.en); ch = true; }
    if (v.heya === undefined && !people[g]) { v.heya = heyaOf((await api(`rikishi/${g}`)).heya)[0]; ch = true; }
  }
  if (ch) out.set(`basho/${b.id}.json`, b);
}
// 優勝・三賞（終わった場所は保存済みのものを使う）
const prev = new Map((ALL ? [] : await load('awards.json', [])).map(x => [x.id, x]));
const awards = [];
for (let y = +AWARDS_FROM.slice(0, 4); y <= +nowId.slice(0, 4); y++) for (let m = 1; m <= 11; m += 2) {
  const id = `${y}${String(m).padStart(2, '0')}`;
  if (id > nowId) break;
  const p = prev.get(id), b = bashos.find(x => x.id === id);
  if (p && !(p.off && id > '202005') && b?.done !== false) { awards.push(p); continue; }
  const i = await api(`basho/${id}`), top = i.yusho?.find(x => x.type === 'Makuuchi'), jur = i.yusho?.find(x => x.type === 'Juryo');
  if (!top) { if (id < nowId) awards.push({ id, off: 1 }); continue; }  // 中止（2011年3月・2020年5月）
  const bz = await api(`basho/${id}/banzuke/Makuuchi`), r = [...(bz.east || []), ...(bz.west || [])].find(x => x.rikishiID === top.rikishiId);
  const who = async x => [x.rikishiId, await nameAt(x.rikishiId, id, x.shikonaEn)];
  const a = { id, y: [...await who(top), rankCode(r?.rank), r ? [r.wins || 0, r.losses || 0, r.absences || 0] : null], j: jur ? await who(jur) : null, s: [] };
  for (const p of i.specialPrizes || []) a.s.push([{ 'Shukun-sho': '殊', 'Kanto-sho': '敢', 'Gino-sho': '技' }[p.type] || p.type, ...await who(p)]);
  awards.push(a);
}
out.set('awards.json', awards);
console.log(`優勝・三賞 ${awards.length}場所`);
out.set('rikishi.json', people);
out.set('h2h.json', Object.fromEntries(Object.entries(h2h).map(([k, v]) => [k, Object.values(v).sort((a, b) => b[0] - a[0] || b[1] - a[1])])));
out.set('index.json', { updated: new Date().toISOString(), bashos: bashos.map(b => ({ id: b.id, start: b.start, end: b.end, done: b.done, yusho: b.yusho })) });

await mkdir(new URL('basho/', DATA), { recursive: true });
for (const [f, v] of out) await writeFile(fileURLToPath(new URL(f, DATA)), JSON.stringify(v));
console.log(`${out.size} ファイルを保存`);
