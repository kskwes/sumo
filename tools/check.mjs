// data/ の整合性を API 内の別の値どうしで確かめる（取組から数えた勝敗 と 番付側の勝敗）。
import { readFileSync } from 'node:fs';
const J = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url)));
const H = J('h2h.json'), P = J('rikishi.json'); let bad = 0, n = 0;
for (const { id, done } of J('index.json').bashos) {
  const b = J(`basho/${id}.json`), last = Math.max(0, ...b.bouts.filter(x => x[0] < 16 && x[4]).map(x => x[0]));
  for (const r of b.rikishi) {
    const m = b.bouts.filter(x => x[0] < 16 && (x[2] === r.id || x[3] === r.id) && x[4]);
    const w = m.filter(x => x[4] === r.id).length, l = m.length - w, a = last - m.length; n++;
    if ([w, l, a].join() !== r.api.join()) { bad++; console.log(id, r.name, '取組から', w, l, a, '番付側', r.api.join(' ')); }
  }
  if (done) for (const m of b.bouts) { const k = m[2] < m[3] ? `${m[2]}-${m[3]}` : `${m[3]}-${m[2]}`; if (P[m[2]] && P[m[3]] && !H[k]?.some(x => x[0] == id && x[1] === m[0] && x[2] === m[4])) { bad++; console.log(id, m, '直接対戦に無い'); } }
  const none = [...b.rikishi, ...Object.values(b.guests)].filter(r => !/[^\x00-\x7f]/.test(r.name)); if (none.length) console.log(id, '漢字名なし', none.map(r => r.name).join());
}
console.log(`${n} 件を確認、食い違い ${bad} 件`);
process.exitCode = bad ? 1 : 0;
