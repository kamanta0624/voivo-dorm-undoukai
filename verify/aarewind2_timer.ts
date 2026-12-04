// aarewind2（72b）1章: tick を 50.0ms に合わせる回し方の実測。本物の Node のタイマーで、tick の重さ（公開版の tick 時間の分布）を空回しで再現して測る
// 実行: npx tsx verify/aarewind2_timer.ts [秒/方式]   出力: tick の間隔（平均・95%点・最大）、同じ瞬間に 2 tick 進んだ回数
const SEC = Number(process.argv[2]) || 40, STEP = 50;
// 公開版 2026-12-04 06:47 の試合の tick 時間（ms の上限, 回数）
const LOAD: [number, number][] = [[1, 11], [2, 453], [5, 4173], [10, 608], [16.7, 316], [25, 188], [50, 57]];
const total = LOAD.reduce((s, [, n]) => s + n, 0);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const work = () => { let r = rnd() * total, lo = 0.5; for (const [hi, n] of LOAD) { if (r < n) { const ms = lo + rnd() * (hi - lo), end = performance.now() + ms; while (performance.now() < end); return; } r -= n; lo = hi; } };
const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
type Mode = 'cur' | 'D1' | 'D2' | 'D2b';
function run(mode: Mode) {
  return new Promise<{ at: number[]; dt: number[] }>((done) => {
    const at: number[] = [], dts: number[] = []; // tick を始めた時刻・渡した dt
    const t0 = performance.now(); let last = t0, acc = 0, next = t0 + STEP, h: any;
    const tick = (dt: number) => { at.push(performance.now() - t0); dts.push(dt); work(); };
    const fin = () => { if (performance.now() - t0 < SEC * 1000) return false; clearInterval(h); clearTimeout(h); done({ at, dt: dts }); return true; };
    if (mode === 'cur') h = setInterval(() => { const n = performance.now(), d = n - last; last = n; tick(d); fin(); }, STEP); // 今: setInterval(50)、dt は実測
    if (mode === 'D1') h = setInterval(() => { const n = performance.now(); acc += n - last; last = n; let ran = 0; while (acc >= STEP && ran < 5) { acc -= STEP; tick(STEP); ran++; } if (ran === 5) acc = 0; fin(); }, STEP); // @colyseus/core 0.18.27 setFixedTimestep と同じ
    if (mode === 'D2') h = setInterval(() => { let ran = 0; while (performance.now() >= next && ran < 5) { next += STEP; tick(STEP); ran++; } if (ran === 5) next = performance.now() + STEP; fin(); }, 5); // 5ms ごとに時刻を見る
    if (mode === 'D2b') { const loop = () => { let ran = 0; while (performance.now() >= next && ran < 5) { next += STEP; tick(STEP); ran++; } if (ran === 5) next = performance.now() + STEP; if (!fin()) h = setTimeout(loop, Math.max(0, next - performance.now())); }; h = setTimeout(loop, STEP); } // 次の tick の時刻まで寝る（1回の tick に1回だけ起きる）
  });
}
for (const m of ['cur', 'D1', 'D2', 'D2b'] as Mode[]) {
  const r = await run(m), iv = r.at.slice(1).map((t, i) => t - r.at[i]);
  const same = iv.filter((v) => v < 25).length; // 前の tick の直後に続けて進んだ回数（同じ瞬間に 2 tick）
  const gaps = iv.filter((v) => v >= 25);
  console.log(`| ${m} | ${r.at.length} | ${(r.at[r.at.length - 1] / (r.at.length - 1)).toFixed(2)} | ${(iv.reduce((s, v) => s + v, 0) / iv.length).toFixed(2)} / ${pct(iv, .05).toFixed(1)} / ${pct(iv, .95).toFixed(1)} / ${Math.max(...iv).toFixed(1)} | ${same} | ${(gaps.reduce((s, v) => s + v, 0) / gaps.length).toFixed(2)} / ${pct(gaps, .95).toFixed(1)} / ${Math.max(...gaps).toFixed(1)} |`);
}
export {};
