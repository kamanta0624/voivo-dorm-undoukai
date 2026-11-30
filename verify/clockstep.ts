// サーバーの壁時計（Date.now）が試合の途中で段差を作った時の確認: npx tsx verify/clockstep.ts（test:server に入れてある）
// 2026-11-28 21:20:58 に macOS の時刻合わせ（timed の settimeofday）が時計を -2.145 秒戻した。Colyseus の Clock は Node では Date.now で動くので、tick の dt が約 -2.1 秒になり、
// elapsed（スナップショットの t）が戻ってクライアントの Interp.offset が約 210 秒追いつかず、他キャラが推測の描き方のままカクついた（logs/matches.jsonl の 12:20:08Z の試合）
// Colyseus の setTimestep（Room.mjs: clock.tick() → cb(clock.deltaTime)）と同じ回し方で、戻る向き（-2.145 秒）と進む向き（+2.3 秒）の段差を入れる。直した後（GameRoom.onCreate で clock を performance.now に）は段差に影響されない
import { GameRoom } from '../src/server/GameRoom';
import { Interp } from '../src/shared/netcode';
import { CONFIG as C } from '../src/shared/config';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };

// 時計の差し替え: performance.now は単調、Date.now は壁時計（wallOff で段差）。Colyseus の Clock は作った時の Date.now を持つので、部屋を作る前に差し替える
let mono = 1000, wallOff = 1795868400000;
const realDateNow = Date.now, realPerfNow = performance.now.bind(performance);
Date.now = () => mono + wallOff; (performance as any).now = () => mono;

const TICK = 1000 / C.TICK_HZ;
function run(stepMs: number) {
  let cb: (dtMs: number) => void = () => {};
  const r: any = new (GameRoom as any)();
  r.setSimulationInterval = (f: any) => { cb = f; }; r.lock = () => {}; r.unlock = () => {};
  Object.defineProperty(r, 'clients', { value: [] });
  r.onCreate(); r.notice = () => {};
  r.addPlayer('a', 0, false); r.startMatch(); r.beginPlay();
  const A = r.players.get('a');
  const tick = () => { mono += TICK; r.clock.tick(); cb(r.clock.deltaTime); }; // Colyseus の setTimestep と同じ
  for (let i = 0; i < 20 * C.TICK_HZ; i++) tick();
  const clk = { until: r.now + 100, invincible: true }; A.st.clk = clk; // 期限の見張り（状態の until は now で比べる。倒されて消えないよう無敵）。読むのは手元の clk（この時点で倒れていて次の tick で復活すると A.st は作り直されて消えるため。testfix1）
  const shot = r.shoot(A, 'bullet', 0, 1e9, 0); Object.assign(shot, { x: -5000, y: -5000 }); // 弾の見張り: 壁も相手も無い所を右へ飛ぶ
  const ip = new Interp(), LAT = 30; let maxLag = 0, dropped = 0, lastT = -Infinity;
  const feed = () => { if (r.elapsed <= lastT) dropped++; lastT = Math.max(lastT, r.elapsed); ip.push(r.elapsed, mono + LAT, []); const lag = (mono + LAT) / 1000 - r.elapsed - ip.offset!; maxLag = Math.max(maxLag, lag); };
  feed();
  // 段差の前後の1 tick ずつを見る
  const bots = [...r.players.values()].filter((p: any) => p.bot && p.alive && p.recallAt === null);
  const before = { e: r.elapsed, now: r.now, left: r.timeLeft, rest: clk.until - r.now, sx: shot.x, bots: new Map(bots.map((p: any) => [p.id, { x: p.x, y: p.y, spd: r.speedOf(p) }])) };
  wallOff += stepMs; tick(); feed();
  const de = r.elapsed - before.e, dn = r.now - before.now, dl = before.left - r.timeLeft, dr = before.rest - (clk.until - r.now), ds = shot.x - before.sx;
  let botMax = 0; for (const p of bots) { const b = before.bots.get(p.id)!; if (p.alive && p.recallAt === null) botMax = Math.max(botMax, Math.hypot(p.x - b.x, p.y - b.y) / Math.max(1, b.spd)); } // 1 tick の移動を秒に直した値
  const lim = (TICK / 1000) * 2, name = `${stepMs > 0 ? '進む' : '戻る'}向き（${stepMs / 1000} 秒）`;
  ok(`${name}: elapsed・now は 1 tick 分だけ進む（戻らない・飛ばない）`, de > 0 && de <= lim && dn > 0 && dn <= lim, { elapsed: +de.toFixed(3), now: +dn.toFixed(3) });
  ok(`${name}: 残り時間・状態の期限は 1 tick 分だけ減る`, dl > 0 && dl <= lim && dr > 0 && dr <= lim, { timeLeft: +dl.toFixed(3), until: +dr.toFixed(3) });
  ok(`${name}: 弾は前へ 1 tick 分だけ進む`, ds > 0 && ds <= shot.sp * lim, { px: +ds.toFixed(1), max: +(shot.sp * lim).toFixed(1) });
  ok(`${name}: Bot は 1 tick 分を超えて動かない（逆向きにも）`, bots.length > 0 && botMax <= lim, { bots: bots.length, maxSec: +botMax.toFixed(3) });
  for (let i = 0; i < 260 * C.TICK_HZ; i++) { tick(); feed(); }
  ok(`${name}: クライアントはスナップショットを捨てず、Interp.offset の実際との差は 0.1 秒以内`, dropped === 0 && maxLag <= 0.1, { dropped, maxLagMs: Math.round(maxLag * 1000) });
  // 試合のログの sec（試合の時計から）: 段差の分ずれない。start・end は壁時計のまま
  const lines: any[] = []; (GameRoom as any).logFile = 'clockstep'; r.appendLog = (_f: string, l: any) => lines.push(l);
  const play = r.elapsed - r.startedEl; r.writeLog('test'); r.flushLog(); (GameRoom as any).logFile = '';
  ok(`${name}: 試合のログの sec は試合の時計（段差でずれない）`, lines.length === 1 && lines[0].sec === Math.round(play) && Math.abs(lines[0].sec - 280) <= 1, { sec: lines[0]?.sec, wallSec: lines[0] && Math.round((Date.parse(lines[0].end) - Date.parse(lines[0].start)) / 1000) });
}
run(-2145);
run(2300);
Date.now = realDateNow; (performance as any).now = realPerfNow;
console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
