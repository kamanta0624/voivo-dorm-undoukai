// kbdef1 の集計: logs/kbdef1/*.jsonl（1回目は --dir logs/kbdef1_r1） → markdown の表（kbdef 系の行動案と std 対 kobako）。実行: npx tsx tools/kbdef1_report.ts [--only kbdefw]
// 比較基準: live-20261206-3 の 狩り対通常で狩り側 71.9%（通常側 28.1%）
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const DIR = process.argv.includes('--dir') ? process.argv[process.argv.indexOf('--dir') + 1] : 'logs/kbdef1', ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null, ms: any[] = [];
if (existsSync(DIR)) for (const f of readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort()) for (const l of readFileSync(`${DIR}/${f}`, 'utf8').split('\n')) if (l.trim()) ms.push(JSON.parse(l));
const wilson = (w: number, n: number) => { if (!n) return [0, 1]; const z = 1.96, p = w / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
const pct = (x: number) => `${(x * 100).toFixed(1)}%`, r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1), r2 = (x: number) => x.toFixed(2);
const side = (m: any) => m.teams.findIndex((x: any) => x.macro !== 'kobako'); // 対策側の陣営
const games = ms.filter((m) => side(m) >= 0 && m.teams[1 - side(m)].macro === 'kobako' && (!ONLY || m.teams[side(m)].macro === ONLY));
const score = (m: any, t: number) => (m.winner === t ? 1 : m.winner === 2 ? 0.5 : 0);

const out = [`試合数 ${games.length}（${DIR}${ONLY ? `、${ONLY} のみ` : ''}、物理はすべて中、陣営を入れ替えて半分ずつ）。比較基準: live-20261206-3 の狩り対通常で通常側 28.1%（狩り側 71.9%）\n`,
  '| 作戦 | 試合 | 対 kobako 勝率 | 95%区間 | キル 自／相手 | K/D | 大将ダメージ 自／相手 | 稼いだ徳 | 減った徳 | コバコ撃破 自／相手 | pushN | gankN | 引き継ぎ |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
const macros = [...new Set(games.map((m) => m.teams[side(m)].macro))];
for (const mc of macros) {
  const gs = games.filter((m) => m.teams[side(m)].macro === mc);
  let w = 0; const S: Record<string, number> = {}, ad = (k: string, v: number) => (S[k] = (S[k] ?? 0) + v);
  for (const m of gs) {
    const t = side(m), cs = (k: number) => m.chars.filter((c: any) => c.team === k), sum = (k: number, f: (c: any) => number) => cs(k).reduce((q: number, c: any) => q + f(c), 0);
    w += score(m, t);
    ad('kMe', sum(t, (c) => c.kills)); ad('kOp', sum(1 - t, (c) => c.kills)); ad('dMe', sum(t, (c) => c.deaths));
    ad('bMe', m.teams[t].bossDmg.player + m.teams[t].bossDmg.assist); ad('bOp', m.teams[1 - t].bossDmg.player + m.teams[1 - t].bossDmg.assist);
    ad('tg', sum(t, (c) => c.tokuGain)); ad('tl', sum(t, (c) => c.tokuLoss));
    ad('kbMe', m.events.filter((e: any) => e.type === 'koba' && e.team === t).length); ad('kbOp', m.events.filter((e: any) => e.type === 'koba' && e.team === 1 - t).length);
    ad('push', m.teams[t].kd?.pushN ?? 0); ad('hand', m.teams[t].kd?.handN ?? 0); ad('gank', m.teams[t].kd?.gankN ?? 0);
  }
  const n = gs.length, ci = wilson(w, n), a = (k: string) => r1((S[k] ?? 0) / n);
  out.push(`| ${mc} | ${n} | ${pct(w / n)} | ${pct(ci[0])}〜${pct(ci[1])} | ${a('kMe')}／${a('kOp')} | ${r2((S.kMe ?? 0) / Math.max(1, S.dMe ?? 0))} | ${a('bMe')}／${a('bOp')} | ${a('tg')} | ${a('tl')} | ${a('kbMe')}／${a('kbOp')} | ${mc === 'std' ? '-' : a('push')} | ${mc === 'std' ? '-' : a('gank')} | ${mc === 'std' ? '-' : a('hand')} |`);
}

// 徳とスロット・荷物（kbdef1 3回目）: 徳（0〜10 に収めた値）が10の時間・0以下の時間、スロット当選（パワーアップ・アシスト・7）、荷物からのパワーアップ（ults−スロットのパワーアップ）
out.push('\n| 作戦 | 徳10の時間 | 徳0以下の時間 | スロット当選 パワーアップ／アシスト／7 | 荷物からのパワーアップ 自／相手 |', '|---|---|---|---|---|');
for (const mc of macros) {
  const gs = games.filter((m) => m.teams[side(m)].macro === mc); let t10 = 0, t0 = 0, tn = 0; const S: Record<string, number> = {}, ad = (k: string, v: number) => (S[k] = (S[k] ?? 0) + v);
  for (const m of gs) {
    const t = side(m), tk = m.series.toku.map((x: number[]) => x[t]);
    tn += tk.length; t10 += tk.filter((x: number) => x >= 10).length; t0 += tk.filter((x: number) => x <= 0).length;
    const sl = (k: number) => m.events.filter((e: any) => e.team === k && e.type === 'slot').map((e: any) => e.foe.split(':')[0]);
    for (const kind of ['ult', 'assist', 'seven']) ad(kind, sl(t).filter((x: string) => x === kind).length);
    const box = (k: number) => Math.max(0, m.chars.filter((c: any) => c.team === k).reduce((q: number, c: any) => q + c.ults, 0) - sl(k).filter((x: string) => x === 'ult').length);
    ad('boxMe', box(t)); ad('boxOp', box(1 - t));
  }
  const n = gs.length, a = (k: string) => r2((S[k] ?? 0) / n);
  out.push(`| ${mc} | ${pct(t10 / tn)} | ${pct(t0 / tn)} | ${a('ult')}／${a('assist')}／${a('seven')} | ${a('boxMe')}／${a('boxOp')} |`);
}

// ラッシュ（tkrush 系。kbdef1 4回目）
const rm = macros.filter((mc) => games.some((m) => m.teams[side(m)].macro === mc && m.teams[side(m)].tr));
if (rm.length) {
  out.push('\n| 作戦 | ラッシュ回数 | ラッシュ中の大将ダメージ（1試合） | 1回あたりの大将ダメージ | ラッシュ中のデス（1試合） | 1回あたりのデス | 集合の秒（1回平均） | 集合しきれず出発 |', '|---|---|---|---|---|---|---|---|');
  for (const mc of rm) {
    const gs = games.filter((m) => m.teams[side(m)].macro === mc), T = gs.map((m) => m.teams[side(m)].tr), sum = (k: string) => T.reduce((q, x) => q + (x?.[k] ?? 0), 0), n = gs.length, N = sum('n') || 1;
    out.push(`| ${mc} | ${r2(sum('n') / n)} | ${r1(sum('bossDmg') / n)} | ${r1(sum('bossDmg') / N)} | ${r2(sum('deaths') / n)} | ${r2(sum('deaths') / N)} | ${r2(sum('gatherSec') / N)} | ${pct(sum('timeoutN') / N)} |`);
  }
}

// kbdef 系の陣営のキャラ別・4人組み合わせ別（対 kobako 勝率、出場数つき）
const kd = games.filter((m) => m.teams[side(m)].macro !== 'std');
const tally = (keyOf: (m: any) => string[]) => { const T = new Map<string, [number, number]>(); for (const m of kd) for (const k of keyOf(m)) { const v = T.get(k) ?? [0, 0]; v[0] += score(m, side(m)); v[1]++; T.set(k, v); } return T; };
const top = (T: Map<string, [number, number]>, min: number, k: number, title: string) => {
  const rows = [...T].filter(([, [, n]]) => n >= min).sort((a, b) => wilson(b[1][0], b[1][1])[0] - wilson(a[1][0], a[1][1])[0]).slice(0, k);
  out.push(`\n${title}（kbdef 系 ${kd.length}試合、出場 ${min} 以上、95%区間の下限の順）\n`, '| | 出場 | 勝率 | 95%区間 |', '|---|---|---|---|');
  for (const [name, [w, n]] of rows) { const ci = wilson(w, n); out.push(`| ${name} | ${n} | ${pct(w / n)} | ${pct(ci[0])}〜${pct(ci[1])} |`); }
};
const chars = (m: any) => m.chars.filter((c: any) => c.team === side(m) && !c.human).map((c: any) => c.char);
top(tally((m) => [...new Set(chars(m))] as string[]), 10, 20, 'キャラ別');
top(tally((m) => [[...chars(m)].sort().join('・')]), 3, 10, '4人組み合わせ別');
console.log(out.join('\n'));
