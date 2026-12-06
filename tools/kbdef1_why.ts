// kbdef1 の分析: 2回目で何が差になってコバコ狩りを止められたか。logs/kbdef1_r1（1回目）・logs/kbdef1（2回目）の jsonl から、対策側と kobako 側の1試合平均と、自−相手の差と勝敗の関係を出す
// 実行: npx tsx tools/kbdef1_why.ts
import { readdirSync, readFileSync } from 'node:fs';

const load = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)));
const r1 = load('logs/kbdef1_r1'), r2 = load('logs/kbdef1');
const side = (m: any) => m.teams.findIndex((x: any) => x.macro !== 'kobako');
const sets: [string, any[]][] = [
  ['1回目 kbdefw', r1.filter((m) => m.teams[side(m)].macro === 'kbdefw')],
  ['2回目 kbdefw', r2.filter((m) => m.teams[side(m)].macro === 'kbdefw')],
  ['std（同ピック、2回の計）', [...r1, ...r2].filter((m) => m.teams[side(m)].macro === 'std')],
];

// 1試合・1陣営の項目
function feats(m: any, t: number) {
  const ev = m.events.filter((e: any) => e.team === t), slot = ev.filter((e: any) => e.type === 'slot');
  const win = slot.filter((e: any) => !e.foe.startsWith('pen:')), su = win.filter((e: any) => e.foe.startsWith('ult:')), sa = win.filter((e: any) => e.foe.startsWith('assist:'));
  const tier = (e: any) => Number(e.foe.split(':').pop()) + 1; // ★の数（tier は0始まり）
  const toku = m.series.toku.map((x: number[]) => x[t]), atWin = win.map((e: any) => toku[Math.floor(e.t)] ?? 0);
  const cs = m.chars.filter((c: any) => c.team === t), ults = cs.reduce((s: number, c: any) => s + c.ults, 0);
  return {
    slotWin: win.length, slotUlt: su.length, slotAssist: sa.length, slotPen: slot.length - win.length,
    tokuAtWin: atWin.length ? atWin.reduce((a: number, b: number) => a + b, 0) / atWin.length : NaN,
    ultAll: ults, ultBox: Math.max(0, ults - su.length), // パワーアップは全部（スロット＋荷物）。荷物分は差し引き
    assistStars: sa.reduce((s: number, e: any) => s + tier(e), 0),
    koba: ev.filter((e: any) => e.type === 'koba').length,
    tokuAvg: toku.reduce((a: number, b: number) => a + b, 0) / Math.max(1, toku.length), toku0: toku.filter((x: number) => x <= 0).length / Math.max(1, toku.length),
    bossChar: m.teams[t].bossDmg.player, bossAssist: m.teams[t].bossDmg.assist,
    kills: cs.reduce((s: number, c: any) => s + c.kills, 0), deaths: cs.reduce((s: number, c: any) => s + c.deaths, 0),
  };
}
const NAMES: Record<string, string> = { slotWin: 'スロット当選', slotUlt: '　うちパワーアップ', slotAssist: '　うちアシスト', slotPen: 'スロットの罰', tokuAtWin: '当選時の徳', ultAll: 'パワーアップ（全部）', ultBox: '　うち荷物（全部−スロット）', assistStars: 'スロットのアシストの★の合計', koba: 'コバコ撃破', tokuAvg: '平均の徳', toku0: '徳0以下の時間割合', bossChar: '大将ダメージ（キャラ）', bossAssist: '大将ダメージ（アシスト）', kills: 'キル', deaths: 'デス' };
const K = Object.keys(NAMES) as (keyof ReturnType<typeof feats>)[];
const f2 = (x: number) => (isNaN(x) ? '-' : Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2));
const mean = (a: number[]) => { const b = a.filter((x) => !isNaN(x)); return b.reduce((s, x) => s + x, 0) / Math.max(1, b.length); };
const out: string[] = [];

// 1. 1試合平均（自／相手）
out.push('### 1試合平均（対策側／kobako 側）\n', `| 項目 | ${sets.map(([n, ms]) => `${n}（${ms.length}試合）`).join(' | ')} |`, `|---|${sets.map(() => '---|').join('')}`);
const rows = sets.map(([, ms]) => ms.map((m) => ({ me: feats(m, side(m)), op: feats(m, 1 - side(m)), win: m.winner === side(m) ? 1 : m.winner === 2 ? 0.5 : 0 })));
for (const k of K) out.push(`| ${NAMES[k]} | ${rows.map((rs) => `${f2(mean(rs.map((r) => r.me[k])))}／${f2(mean(rs.map((r) => r.op[k])))}`).join(' | ')} |`);
out.push(`| 勝率 | ${rows.map((rs) => `${(mean(rs.map((r) => r.win)) * 100).toFixed(1)}%`).join(' | ')} |`);

// 2. 自−相手 の差と勝敗（2回目 kbdefw と、1回目＋2回目の kbdefw を合わせたもの）
const corr = (x: number[], y: number[]) => { const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; x.forEach((v, i) => { a += (v - mx) * (y[i] - my); b += (v - mx) ** 2; c += (y[i] - my) ** 2; }); return a / Math.sqrt(b * c || 1); };
const DK = ['slotWin', 'slotUlt', 'slotAssist', 'ultBox', 'koba', 'tokuAvg', 'bossAssist', 'kills', 'deaths'] as const;
for (const [title, rs] of [['2回目 kbdefw', rows[1]], ['1回目＋2回目 kbdefw', [...rows[0], ...rows[1]]]] as const) {
  const d = (r: any, k: string) => r.me[k] - r.op[k];
  out.push(`\n### 自−相手 の差と勝敗（${title}、${rs.length}試合）\n`, '| 差（自−相手） | 勝ち試合の平均 | 負け試合の平均 | 勝敗との相関 | ロジスティック回帰の係数（標準化） |', '|---|---|---|---|---|');
  // ロジスティック回帰（標準化した差。勾配降下、L2 弱め）
  const X = rs.map((r) => DK.map((k) => d(r, k))), mu = DK.map((_, j) => mean(X.map((x) => x[j]))), sd = DK.map((_, j) => Math.sqrt(mean(X.map((x) => (x[j] - mu[j]) ** 2))) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mu[j]) / sd[j])), y = rs.map((r) => (r.win >= 0.5 ? 1 : 0));
  const w = DK.map(() => 0); let b0 = 0;
  for (let it = 0; it < 4000; it++) {
    const g = DK.map(() => 0); let gb = 0;
    Z.forEach((z, i) => { const p = 1 / (1 + Math.exp(-(b0 + z.reduce((s, v, j) => s + v * w[j], 0)))), e = p - y[i]; gb += e; z.forEach((v, j) => (g[j] += e * v)); });
    w.forEach((_, j) => (w[j] -= 0.1 * (g[j] / Z.length + 0.01 * w[j]))); b0 -= 0.1 * gb / Z.length;
  }
  DK.forEach((k, j) => { const wi = rs.filter((r) => r.win === 1), lo = rs.filter((r) => r.win === 0); out.push(`| ${NAMES[k].trim()} | ${f2(mean(wi.map((r) => d(r, k))))} | ${f2(mean(lo.map((r) => d(r, k))))} | ${f2(corr(rs.map((r) => d(r, k)), rs.map((r) => r.win)))} | ${f2(w[j])} |`); });
}
console.log(out.join('\n'));
