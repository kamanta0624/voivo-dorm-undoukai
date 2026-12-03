// botai5 の集計: logs/botai5b/*.jsonl → markdown の表（kobako 対 既存の作戦）。実行: npx tsx tools/botai5_report.ts
// logs/botai5 は狩り役の引き継ぎが往復していた版（無効）。数えない
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const DIR = 'logs/botai5b', ms: any[] = [];
if (existsSync(DIR)) for (const f of readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort()) for (const l of readFileSync(`${DIR}/${f}`, 'utf8').split('\n')) if (l.trim()) ms.push(JSON.parse(l));
const wilson = (w: number, n: number) => { if (!n) return [0, 1]; const z = 1.96, p = w / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
const pct = (x: number) => `${Math.round(x * 100)}%`, r1 = (x: number) => Math.round(x * 10) / 10;
const out = [`試合数 ${ms.length}（${DIR}、物理はすべて中、陣営を入れ替えて半分ずつ）\n`, '| 相手 | 試合 | kobako の勝率 | 95%区間 | 狩り役が玄関にいた秒（1試合平均） | 引き継ぎ（平均） | コバコ撃破 自／相手（平均） | 大将ダメージ 自／相手（平均） | うちアシスト分 自／相手 |', '|---|---|---|---|---|---|---|---|---|'];
const opps = [...new Set(ms.map((m) => m.teams.find((t: any) => t.macro !== 'kobako')?.macro))];
for (const o of opps) {
  let n = 0, w = 0; const S: Record<string, number> = {}, ad = (k: string, v: number) => (S[k] = (S[k] ?? 0) + v);
  for (const m of ms) {
    const t = m.teams.findIndex((x: any) => x.macro === 'kobako');
    if (t < 0 || m.teams[1 - t].macro !== o) continue;
    n++; w += m.winner === t ? 1 : m.winner === 2 ? 0.5 : 0;
    const cs = (k: number) => m.chars.filter((c: any) => c.team === k);
    ad('dwell', cs(t).reduce((q: number, c: any) => q + (c.states.kobako ?? 0), 0));
    ad('hand', m.teams[t].kb?.handoffs?.length ?? 0);
    ad('kobaMe', m.events.filter((e: any) => e.type === 'koba' && e.team === t).length); ad('kobaOp', m.events.filter((e: any) => e.type === 'koba' && e.team === 1 - t).length);
    for (const [k, x] of [['Me', t], ['Op', 1 - t]] as const) { ad('boss' + k, m.teams[x].bossDmg.player + m.teams[x].bossDmg.assist); ad('ab' + k, m.teams[x].bossDmg.assist); }
  }
  const ci = wilson(w, n), a = (k: string) => r1((S[k] ?? 0) / n);
  out.push(`| ${o} | ${n} | ${pct(w / n)} | ${pct(ci[0])}〜${pct(ci[1])} | ${a('dwell')} | ${a('hand')} | ${a('kobaMe')}／${a('kobaOp')} | ${a('bossMe')}／${a('bossOp')} | ${a('abMe')}／${a('abOp')} |`);
}
console.log(out.join('\n'));
