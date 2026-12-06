// integ1 の集計: 統合版の Bot 戦と現行版の Bot 戦を、キャラ別（試合数・勝率と95%区間・K/D・与ダメ・被ダメ）・作戦別に並べた markdown
// 実行: npx tsx tools/integ1_report.ts <統合版の jsonl のフォルダ> <統合版の commit> <現行版の jsonl のフォルダ> <現行版の commit> [現行版の先頭 N 試合だけ（0＝全部）] [統合版の呼び名] [現行版の呼び名]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import NAMES from '../src/shared/chars.json';

const [DIR, COMMIT, BDIR, BCOMMIT, BN, LA = '統合版', LB = '現行版'] = process.argv.slice(2);
const load = (dir: string, commit: string) => {
  const ms: any[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('_bot.jsonl')).sort())
    for (const l of readFileSync(join(dir, f), 'utf8').split('\n')) if (l.trim()) { try { const m = JSON.parse(l); if (m.commit === commit && m.source === 'bot') ms.push(m); } catch {} }
  return ms;
};
const now = load(DIR, COMMIT), base0 = load(BDIR, BCOMMIT), base = +(BN ?? 0) ? base0.slice(0, +BN) : base0;
const wilson = (w: number, n: number) => { if (!n) return [0, 1]; const z = 1.96, p = w / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
const pct = (x: number) => `${(x * 100).toFixed(1)}%`, r0 = (x: number) => Math.round(x), r2 = (x: number) => x.toFixed(2);
const name = (k: string) => (NAMES as Record<string, any>)[k]?.name ?? k;
type A = { n: number; w: number; k: number; d: number; dc: number; db: number; tc: number };
// 勝ちは自陣の勝ち（引き分けは負けに数える）。filter: 数えるキャラの出場（試合・キャラ）
function chars(ms: any[], filter: (m: any, c: any) => boolean = () => true) {
  const S: Record<string, A> = {};
  for (const m of ms) for (const c of m.chars) {
    if (c.human || !filter(m, c)) continue;
    const a = (S[c.char] ??= { n: 0, w: 0, k: 0, d: 0, dc: 0, db: 0, tc: 0 });
    a.n++; if (m.winner === c.team) a.w++; a.k += c.kills; a.d += c.deaths; a.dc += c.dmg.char; a.db += c.dmg.boss; a.tc += c.taken.char;
  }
  return S;
}
const row = (k: string, a: A | undefined) => {
  if (!a) return `| ${name(k)} | 0 | | | | | | |`;
  const ci = wilson(a.w, a.n);
  return `| ${name(k)} | ${a.n} | ${pct(a.w / a.n)} | ${pct(ci[0])}〜${pct(ci[1])} | ${r2(a.k / Math.max(1, a.d))}（${(a.k / a.n).toFixed(1)}/${(a.d / a.n).toFixed(1)}） | ${r0(a.dc / a.n)} | ${r0(a.db / a.n)} | ${r0(a.tc / a.n)} |`;
};
const HEAD = '| キャラ | 出場 | 勝率 | 95%区間 | K/D（K/D 平均） | 与ダメ 対キャラ | 与ダメ 対大将 | 被ダメ 対キャラ |\n|---|---|---|---|---|---|---|---|';
const table = (S: Record<string, A>) => [HEAD, ...Object.keys(S).sort((x, y) => S[y].w / S[y].n - S[x].w / S[x].n).map((k) => row(k, S[k]))].join('\n');

const out: string[] = [];
const sN = chars(now), sB = chars(base);
out.push(`## 試合数\n\n- ${LA}（${COMMIT}）: ${now.length}試合（引き分け ${now.filter((m) => m.winner === 2).length}）\n- ${LB}（${BCOMMIT}${+(BN ?? 0) ? `、先頭 ${BN}` : ''}）: ${base.length}試合（引き分け ${base.filter((m) => m.winner === 2).length}）\n`);
out.push(`## キャラ別 勝率の比較（${LA}の勝率の高い順。差は ${LA} − ${LB}）\n`);
out.push(`| キャラ | ${LA} 出場 | ${LA} 勝率（95%区間） | ${LB} 出場 | ${LB} 勝率（95%区間） | 差 | ${LA} K/D | ${LB} K/D |\n|---|---|---|---|---|---|---|---|`);
for (const k of Object.keys(sN).sort((x, y) => sN[y].w / sN[y].n - sN[x].w / sN[x].n)) {
  const a = sN[k], b = sB[k], ca = wilson(a.w, a.n), cb = b ? wilson(b.w, b.n) : [0, 0];
  out.push(`| ${name(k)} | ${a.n} | ${pct(a.w / a.n)}（${pct(ca[0])}〜${pct(ca[1])}） | ${b?.n ?? 0} | ${b ? `${pct(b.w / b.n)}（${pct(cb[0])}〜${pct(cb[1])}）` : '-'} | ${b ? `${((a.w / a.n - b.w / b.n) * 100 >= 0 ? '+' : '')}${((a.w / a.n - b.w / b.n) * 100).toFixed(1)}pt` : '-'} | ${r2(a.k / Math.max(1, a.d))} | ${b ? r2(b.k / Math.max(1, b.d)) : '-'} |`);
}
out.push(`\n## ${LA}: キャラ別（全体）\n`, table(sN));
out.push(`\n## ${LB}: キャラ別（全体）\n`, table(sB));

// 作戦（マクロ）別
const mac = (m: any, t: number) => m.teams[t]?.macro ?? '?';
const kobaN = (m: any, t: number) => (m.events ?? []).filter((e: any) => e.type === 'koba' && e.team === t).length; // その陣営がコバコを倒した数
function macros(ms: any[], label: string) {
  const pairs: Record<string, { n: number; w: number[]; kb: number[] }> = {};
  for (const m of ms) { const k = `${mac(m, 0)} 対 ${mac(m, 1)}`; const p = (pairs[k] ??= { n: 0, w: [0, 0, 0], kb: [0, 0] }); p.n++; p.w[m.winner]++; p.kb[0] += kobaN(m, 0); p.kb[1] += kobaN(m, 1); }
  out.push(`\n## ${label}: 作戦の組み合わせ（陣営0 対 陣営1）\n\n| 組み合わせ | 試合 | 陣営0 勝 | 陣営1 勝 | 引き分け | コバコ撃破 陣営0／陣営1（1試合平均） |\n|---|---|---|---|---|---|`);
  for (const [k, p] of Object.entries(pairs).sort()) out.push(`| ${k} | ${p.n} | ${p.w[0]} | ${p.w[1]} | ${p.w[2]} | ${(p.kb[0] / p.n).toFixed(1)}／${(p.kb[1] / p.n).toFixed(1)} |`);
  let kn = 0, kw = 0, km = 0, ko = 0, ak = 0;
  for (const m of ms) {
    const t = [0, 1].find((x) => mac(m, x) === 'kobako' && mac(m, 1 - x) !== 'kobako'); if (t === undefined) continue;
    kn++; if (m.winner === t) kw++; km += kobaN(m, t); ko += kobaN(m, 1 - t);
    ak += m.chars.filter((c: any) => c.team === 1 - t).reduce((q: number, c: any) => q + (c.states?.antikb ?? 0), 0);
  }
  const kc = wilson(kw, kn);
  out.push(`\nコバコ狩りあり 対 なし（片方だけ kobako の試合）: ${kn}試合、kobako 側の勝率 ${pct(kw / Math.max(1, kn))}（95%区間 ${pct(kc[0])}〜${pct(kc[1])}）。コバコ撃破 kobako 側 ${(km / Math.max(1, kn)).toFixed(1)}／なし側 ${(ko / Math.max(1, kn)).toFixed(1)}（1試合平均）。なし側の対策役（antikb）の秒 ${(ak / Math.max(1, kn)).toFixed(0)}（1試合合計の平均）\n`);
}
macros(now, LA);
if (new Set(base.map((m) => mac(m, 0))).size > 1 || base.some((m) => mac(m, 0) === 'kobako' || mac(m, 1) === 'kobako')) macros(base, LB);
out.push(`\n## ${LA}: キャラ別（自陣が kobako）\n`, table(chars(now, (m, c) => mac(m, c.team) === 'kobako')));
out.push(`\n## ${LA}: キャラ別（自陣が std）\n`, table(chars(now, (m, c) => mac(m, c.team) !== 'kobako')));
out.push(`\n## ${LA}: キャラ別（両陣営とも std）\n`, table(chars(now, (m) => mac(m, 0) !== 'kobako' && mac(m, 1) !== 'kobako')));
console.log(out.join('\n'));
