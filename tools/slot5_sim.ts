// スロットの3段階抽選（slot5）の表: 徳を固定してクラシックのスロットだけを回し、1試合の当選・罰の回数、色ごとの最終抽選の当選率（実測）、保留変化の演出の回数を出す
// 使い方: npx tsx tools/slot5_sim.ts [試合数=2000] [変化なし=0|1]  （出力は Markdown の表。holdre_sim.ts の置き換え）
import { GameRoom } from '../src/server/GameRoom';
import { CONFIG as C } from '../src/shared/config';
import { rerollHolds, colorRate } from '../src/server/slot';

const M = +(process.argv[2] ?? 2000), RE = process.argv[3] !== '1', DT = 0.1, COLORS = C.SLOT_MODERN.colors, TOKUS = [0, 2, 5, 8, 10];
const WANT: Record<number, [number, number]> = { 0: [0.5, 11.4], 2: [1.42, 6.9], 5: [3.3, 0], 8: [6.89, 0], 10: [9.8, 0] }; // 引き継ぎ書（金を消した後の Chat の再計算。徳2・8 は最初の版）
function room() {
  const q: any = new (GameRoom as any)(); q.setSimulationInterval = () => {}; q.lock = () => {}; q.unlock = () => {};
  const sent: any[] = []; Object.defineProperty(q, 'clients', { value: [{ sessionId: 'x', send: (_t: string, m: any) => sent.push(m) }] });
  q.onCreate(); q.notice = () => {}; q.startMatch(); q.beginPlay(); q.sent = sent;
  q.payout = () => {}; q.penalty = () => {}; q.addToku = () => {}; q.cm = new Proxy({}, { get: () => () => {} }); q.rec = new Proxy({}, { get: () => () => {} });
  q.teams[1].slot.start = 1e9; // 陣営0だけ回す
  for (let i = 0; i < 4; i++) q.addPlayer('p' + i, 0, false);
  return q;
}
type St = { w: number; p: number; col: { n: number; w: number }[]; saki: { n: number; w: number }; fx: Record<string, number> };
// 1試合: 徳 T 固定（当選の徳の減少・チャンスアップの消費は毎 tick 戻す）
function match(T: number, st: St) {
  const q = room(), sl = q.teams[0].slot;
  q.teams[0].toku = T; sl.holds = sl.holds.map(() => q.classicHold(0, false)); q.startSpin(0);
  let last = sl.cur;
  const end = q.now + C.MATCH_TIME;
  const see = (h: any) => { const win = h.outcome === 'win'; if (win) st.w++; if (h.outcome === 'pen') st.p++; if (h.saki) { st.saki.n++; st.saki.w += +win; } else { st.col[h.color].n++; st.col[h.color].w += +win; } };
  see(last);
  while (q.now < end) {
    q.now += DT; q.teams[0].toku = T; q.updateSlots(); q.teams[0].toku = T;
    if (RE) { const n0 = q.sent.length; rerollHolds(q, DT); for (const m of q.sent.slice(n0)) if (m.type === 'hup' && m.team === 0) st.fx[m.fx ?? 'none'] = (st.fx[m.fx ?? 'none'] ?? 0) + 1; }
    if (sl.cur !== last) { last = sl.cur; see(last); }
  }
}
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
console.log(`試合 ${M}・徳固定・${C.MATCH_TIME}秒・保留変化 ${RE ? 'あり' : 'なし'}\n`);
console.log('| 徳 | 当選（実測） | 当選（表） | 罰（実測） | 罰（表） | 先バレの当選率（実測） | ' + COLORS.map((c) => `${c} 実測／理論`).join(' | ') + ' | 保留変化の演出（1試合） |');
console.log('|---|---|---|---|---|---|' + COLORS.map(() => '---').join('|') + '|---|');
for (const T of TOKUS) {
  const st: St = { w: 0, p: 0, col: COLORS.map(() => ({ n: 0, w: 0 })), saki: { n: 0, w: 0 }, fx: {} };
  for (let m = 0; m < M; m++) match(T, st);
  const fx = Object.entries(st.fx).map(([k, v]) => `${k} ${(v / M).toFixed(2)}`).join('・') || '—';
  console.log(`| ${T} | ${(st.w / M).toFixed(2)} | ${WANT[T][0]} | ${(st.p / M).toFixed(2)} | ${WANT[T][1]} | ${st.saki.n ? `${pct(st.saki.w / st.saki.n)}（${st.saki.n}）` : '—'} | ` + st.col.map((c, i) => `${c.n ? pct(c.w / c.n) : '—'}／${pct(colorRate(i, T))}（${c.n}）`).join(' | ') + ` | ${fx} |`);
}
