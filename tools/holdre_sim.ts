// 保留の再抽選（holdre1）の表: 徳を固定してクラシックのスロットだけを回し、色・演出ごとの信頼度、効くまでの時間、1試合の当選・罰の回数を、再抽選あり・なしで比べる
// 使い方: npx tsx tools/holdre_sim.ts [試合数=400]  （出力は Markdown の表）
import { GameRoom } from '../src/server/GameRoom';
import { CONFIG as C, slotRate } from '../src/shared/config';
import { rerollHolds, liftFxRates } from '../src/server/slot';

const M = +(process.argv[2] ?? 400), DT = 0.1, COLORS = ['白', '青', '緑', '赤', '虹'], TOKUS = [0, 2, 5, 8, 10, -5, -8, -10];
function room() {
  const q: any = new (GameRoom as any)(); q.setSimulationInterval = () => {}; q.lock = () => {}; q.unlock = () => {};
  const sent: any[] = []; Object.defineProperty(q, 'clients', { value: [{ sessionId: 'x', send: (t: string, m: any) => sent.push(m) }] });
  q.onCreate(); q.notice = () => {}; q.startMatch(); q.beginPlay(); q.sent = sent;
  q.payout = () => {}; q.penalty = () => {}; q.addToku = () => {}; q.cm = new Proxy({}, { get: () => () => {} }); q.rec = new Proxy({}, { get: () => () => {} });
  q.teams[1].slot.start = 1e9; // 陣営0だけ回す
  for (let i = 0; i < 4; i++) q.addPlayer('p' + i, 0, false);
  return q;
}
// 1試合: 徳 T 固定（当選の徳の減少・チャンスアップの消費は毎 tick 戻す）。re: 再抽選あり
function match(T: number, re: boolean, st: any) {
  const q = room(), sl = q.teams[0].slot, info = new Map<any, { up: number; fx: string[]; first: number }>();
  const tag = (h: any) => { if (!info.has(h)) info.set(h, { up: 0, fx: [], first: h.color }); return info.get(h)!; };
  q.teams[0].toku = T; sl.holds = sl.holds.map(() => q.classicHold(0)); sl.holds.forEach(tag); q.startSpin(0);
  let last = sl.cur, w = 0, p = 0;
  const end = q.now + C.MATCH_TIME;
  while (q.now < end) {
    q.now += DT; q.teams[0].toku = T; q.updateSlots(); q.teams[0].toku = T;
    if (re) { const n0 = q.sent.length; rerollHolds(q, DT); for (const m of q.sent.slice(n0)) if (m.type === 'hup') { const g = tag(sl.holds[m.i]); g.up++; g.fx.push(m.fx ?? 'none'); } }
    sl.holds.forEach(tag);
    if (sl.cur !== last) {
      last = sl.cur; const h = sl.cur, g = tag(h), win = h.outcome === 'win';
      if (win) w++; if (h.outcome === 'pen') p++;
      const k = g.up ? 'chg' : 'fresh', b = (st[k][h.color] ??= [0, 0]); b[0]++; if (win) b[1]++;
      for (const f of g.fx) { const e = (st.fx[f] ??= [0, 0]); e[0]++; if (win) e[1]++; }
      st.ups += g.up;
    }
  }
  st.w += w; st.p += p; st.n++;
}
const pct = (b?: number[]) => (b && b[0] ? `${((100 * b[1]) / b[0]).toFixed(0)}%` : '―');
const cnt = (b?: number[]) => (b ? b[0] : 0);

console.log(`# 保留の再抽選（holdre1）のシミュレーション\n\n徳を固定して陣営0のスロットだけを ${C.MATCH_TIME} 秒×${M} 試合回した（払い出し・罰の止まる時間は今のまま。当選の徳の減少とチャンスアップの消費は戻して、徳を固定）。\n`);
console.log('## 1. 色ごとの信頼度（その色で回った保留が当たった割合）\n\n「最初から」＝一度も色が変わらなかった保留、「途中で」＝再抽選で色が上がった保留（回った時の色）。（）は回数\n');
console.log(`| 徳 | 理論（最初から） | ${COLORS.map((c) => `${c} 最初から`).join(' | ')} | ${COLORS.slice(1).map((c) => `${c} 途中で`).join(' | ')} |`);
console.log(`|---|---|${COLORS.map(() => '---').join('|')}|${COLORS.slice(1).map(() => '---').join('|')}|`);
const all: Record<number, any> = {};
for (const T of TOKUS) {
  const st = (all[T] = { fresh: {}, chg: {}, fx: {}, w: 0, p: 0, n: 0, ups: 0, w0: 0, p0: 0 }) as any;
  for (let i = 0; i < M; i++) match(T, true, st);
  const s0: any = { fresh: {}, chg: {}, fx: {}, w: 0, p: 0, n: 0, ups: 0 }; for (let i = 0; i < M; i++) match(T, false, s0); st.w0 = s0.w; st.p0 = s0.p;
  const S = C.SLOT_MODERN, pw = slotRate(T), sw = S.colorWin.reduce((a, b) => a + b, 0), sm = S.colorMiss.reduce((a, b) => a + b, 0), th = S.colorWin.map((x, c) => { const a = (pw * x) / sw, b = ((1 - pw) * S.colorMiss[c]) / sm; return `${((100 * a) / (a + b)).toFixed(0)}`; }).join('/');
  console.log(`| ${T} | ${th}% | ${COLORS.map((_, c) => `${pct(st.fresh[c])}（${cnt(st.fresh[c])}）`).join(' | ')} | ${COLORS.slice(1).map((_, c) => `${pct(st.chg[c + 1])}（${cnt(st.chg[c + 1])}）`).join(' | ')} |`);
}
console.log('\n## 2. 演出ごとの信頼度（色が上がった時に出た演出。その保留が回った時に当たった割合）\n\n目標：弾むだけ20%、効果音だけ＝先バレの信頼度、弾む＋効果音＝max(60%, 効果音だけ＋10点)。（）は回数\n');
console.log('| 徳 | 弾むだけ 目標 | 実測 | 効果音だけ 目標 | 実測 | 両方 目標 | 実測 | 色だけ 実測 |\n|---|---|---|---|---|---|---|---|');
for (const T of TOKUS) {
  const st = all[T], f = liftFxRates(T), r = (x: number) => `${(100 * x).toFixed(0)}%`;
  if (Math.abs(T) < C.SLOT.reroll.from) { console.log(`| ${T} | 再抽選なし | | | | | | |`); continue; }
  console.log(`| ${T} | ${r(f.bounce.r)} | ${pct(st.fx.bounce)}（${cnt(st.fx.bounce)}） | ${r(f.se.r)} | ${pct(st.fx.se)}（${cnt(st.fx.se)}） | ${r(f.both.r)} | ${pct(st.fx.both)}（${cnt(st.fx.both)}） | ${pct(st.fx.none)}（${cnt(st.fx.none)}） |`);
}
console.log('\n## 3. 1試合の当選・罰の回数（平均）\n\n| 徳 | 再抽選の間隔 | 当選 今 | 当選 再抽選あり | 罰 今 | 罰 再抽選あり | 色が上がった回数 |\n|---|---|---|---|---|---|---|');
for (const T of TOKUS) {
  const st = all[T], a = Math.abs(T), R = C.SLOT.reroll, sec = a < R.from ? '―' : a >= R.to ? `${R.fast}秒` : `${(R.slow - ((R.slow - R.fast) * (a - R.from)) / (R.to - R.from)).toFixed(1)}秒`;
  console.log(`| ${T} | ${sec} | ${(st.w0 / M).toFixed(2)} | ${(st.w / M).toFixed(2)} | ${(st.p0 / M).toFixed(2)} | ${(st.p / M).toFixed(2)} | ${(st.ups / M).toFixed(1)} |`);
}
// 4. 効くまでの時間: 徳5 で積んだ保留4つのまま、t=0 に徳が T へ変わる。回転ごとの当選率・罰率（再抽選あり・なし）
console.log('\n## 4. 徳が変わってから効くまで（徳5で積んだ保留のまま、0秒で徳が変わる）\n\n回転の番号ごとの当選率／罰率。1〜4回転目は変わる前に積んだ保留、5回転目からは変わった後に積んだ保留。1回転は約5秒\n');
const N4 = M * 20;
console.log('| 変わった先の徳 | 再抽選 | 1回転目 | 2回転目 | 3回転目 | 4回転目 | 5回転目（積み直し後） |\n|---|---|---|---|---|---|---|');
for (const T of [10, 8, -5, -10]) for (const re of [false, true]) {
  const w = [0, 0, 0, 0, 0], p = [0, 0, 0, 0, 0];
  const q = room(), sl = q.teams[0].slot; // 部屋は使い回す（作り直すと重い）
  for (let k = 0; k < N4; k++) {
    q.sent.length = 0; sl.reAcc = 0; q.teams[0].toku = 5; sl.holds = sl.holds.map(() => q.classicHold(0)); q.teams[0].toku = T;
    for (let s = 0; s < 5; s++) { if (re) for (let i = 0; i < Math.round(C.SLOT.spin / DT); i++) rerollHolds(q, DT); q.startSpin(0); q.teams[0].toku = T; if (sl.cur.outcome === 'win') w[s]++; if (sl.cur.outcome === 'pen') p[s]++; }
  }
  console.log(`| ${T} | ${re ? 'あり' : 'なし'} | ${w.map((x, i) => `${((100 * x) / N4).toFixed(1)}%／${((100 * p[i]) / N4).toFixed(1)}%`).join(' | ')} |`);
}
