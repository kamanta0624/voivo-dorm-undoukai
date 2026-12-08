// コアブレイクの Bot 戦の集計（handoff_core1）: 通信・描画なしで GameRoom を直接 tick する（tools/botsim.ts と同じ回し方。記録は書かない）
// 実行: npx tsx verify/core_sim.ts [--matches N] [--mode core|boss] [--seed S] [--win 当選時の徳] [--cost チャンスアップの消費の倍率]
// 出す表: 陣営の勝率・決着の内訳（コア撃破／時間切れ）・徳の推移（1分ごと）・物資の取り合い・スロットで使った徳
import { CONFIG as C } from '../src/shared/config';
import { GameRoom } from '../src/server/GameRoom';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg('--matches', '20')), MODE = arg('--mode', 'core'), SEED = Number(arg('--seed', '1')), DT = 1 / C.TICK_HZ;
Object.assign(C.CORE.slot, { winToku: Number(arg('--win', String(C.CORE.slot.winToku))), costMult: Number(arg('--cost', String(C.CORE.slot.costMult))) }); // スロットで使う徳の案を試す
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const wins = [0, 0, 0], kinds: Record<string, number> = {}, secs: number[] = [], tokuAt: number[][] = [], hpEnd: number[] = [], supply: Record<string, number[]> = {}, slot = { n: 0, win: 0, chance: 0 }, wipes = [0, 0], guardDown = [0, 0];
for (let m = 0; m < N; m++) {
  Math.random = rng(SEED + m);
  const r: any = new (GameRoom as any)();
  r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
  Object.defineProperty(r, 'clients', { value: [] });
  r.onCreate(); r.notice = () => {};
  r.setMode(MODE);
  r.startMatch();
  let down = [false, false];
  while (r.phase !== 'ended') {
    r.tick(DT, false);
    for (const e of r.ents) if (e.kind === 'guardDown' && !down[e.team]) { down[e.team] = true; guardDown[e.team]++; } else if (e.kind === 'guard') down[e.team] = false;
  }
  const s = r.rec.summary();
  wins[r.winner]++; kinds[s.kind] = (kinds[s.kind] ?? 0) + 1; secs.push(s.sec);
  s.series.toku.forEach((v: number[], i: number) => { if (i % 30 === 0) (tokuAt[i / 30] ??= []).push((v[0] + v[1]) / 2); });
  hpEnd.push(...r.bosses.map((b: any) => b.hp / C.BOSS_HP));
  for (const x of s.supply ?? []) (supply[x.kind] ??= [0, 0])[x.team]++;
  for (const sp of s.spins) { slot.n++; if (sp.out === 'win') { slot.win++; slot.chance += sp.tier ?? 0; } }
  for (const e of s.events) if (e.kind === 'wipe') wipes[e.team]++;
  console.log(`種 ${SEED + m}: ${r.winner === 2 ? '引き分け' : `陣営${r.winner}`} ${s.kind} ${Math.round(s.sec)}秒 コアHP ${r.bosses.map((b: any) => Math.round(b.hp)).join('/')} 徳 ${r.teams.map((t: any) => t.toku.toFixed(1)).join('/')}`);
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
console.log(`\n== ${MODE} ${N}試合 ==`);
console.log(`勝ち: だいだい ${wins[0]}・みどり ${wins[1]}・引き分け ${wins[2]}`);
console.log(`決着: ${Object.entries(kinds).map(([k, v]) => `${k} ${v}（${Math.round((v / N) * 100)}%）`).join('・')}  平均 ${Math.round(avg(secs))}秒  終了時のHP割合の平均 ${avg(hpEnd).toFixed(2)}`);
console.log(`徳の推移（両陣営の平均。30秒ごと）: ${tokuAt.map((a) => avg(a).toFixed(1)).join(' → ')}`);
console.log(`スロット: 回転 ${(slot.n / N).toFixed(1)}回/試合  当選 ${(slot.win / N).toFixed(1)}回/試合（当選時の強さの平均 Lv${(slot.chance / Math.max(1, slot.win) + 1).toFixed(2)}）  全滅 ${wipes.map((w) => (w / N).toFixed(1)).join('/')}回/試合  守り手の行動不能 ${guardDown.map((w) => (w / N).toFixed(1)).join('/')}回/試合`);
console.log(`物資（拾った数 だいだい/みどり）: ${Object.entries(supply).map(([k, v]) => `${k} ${v.join('/')}`).join('・') || 'なし'}`);
process.exit(0);
