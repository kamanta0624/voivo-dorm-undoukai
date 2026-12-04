// aarewind2（72b）の計測：空振り・離れても当たる・カクつき。verify/aarewind1.ts（72）を広げたもの。ブラウザなし。GameRoom と netcode（予測・補間）を仮想の通信でつなぐ
// tick の回し方（D1・D2）は、この台本の中で再現する（仮想の時計なので本物のタイマーは使えない。本物は aarewind2_timer.ts と GameRoom.setSimulationInterval）。E・C は GameRoom の実装を使う
// 実行: npx tsx verify/aarewind2.ts <main|interp|skill|ctest|calib> [秒]
import { GameRoom, thingId } from '../src/server/GameRoom';
import { CONFIG as C } from '../src/shared/config';
import { CHARS } from '../src/shared/chars';
import { Predictor, Interp } from '../src/shared/netcode';
import { ClientMeasure, LIMITS } from '../src/shared/netmeasure';

const MODE = process.argv[2] || 'main', SEC = Number(process.argv[3]) || 300;
const FOE_SPEED = 170 * 1.6; // さよの疾風乱舞
const KEYS = ['NET_CATCHUP', 'NET_REWIND_MAX', 'NET_REWIND_TGT', 'NET_INTERP_DELAY', 'NET_QUEUE_TRIM'] as const;
const base: any = Object.fromEntries(KEYS.map((k) => [k, (C as any)[k]]));
const mean = (a: number[]) => (a = a.filter(Number.isFinite)).length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : NaN; };
const max = (a: number[]) => a.length ? a.reduce((m, v) => Math.max(m, v), -Infinity) : NaN;

type Opt = {
  lat: number; jit: number; spike?: boolean; // 片道の遅延・揺れ(ms)。spike: 公開版の受信間隔の分布に合わせた、たまの遅れ
  tick: 'cur' | 'D1' | 'D2'; // cur: setInterval(50)＝51.5±3ms ごと・dt は実測／D1: 同じタイマーで遅れを積算し 50ms 刻みの回数で合わせる（setFixedTimestep）／D2: 50ms ごとの時刻に 0〜5ms 遅れで 1 tick
  E?: number; // 入力待ちが2以上のまま E tick 続いたら 1つ余分に処理（NET_QUEUE_TRIM）
  stall?: boolean; // 30秒に1回、入力が 200ms 届かない
  scen?: 'melee' | 'bii' | 'shot'; // 自分: 近接AA（ビィ）／ビィの技も使う／弾を撃つキャラ（いえるたん）
  foe?: 'roam' | 'still' | 'wall' | 'boss' | 'assist' | 'spawn'; // 相手: 速く動き回る／止まっている／壁際で止まっている／大将／アシスト（歩いて行くのを追う）／出現直後のアシスト（3秒ごとに自分の隣に現れる）
  botIn?: number; // G: 相手（Bot 役）は、自分が射程よりこの px だけ内側に入ってから振る
  walk?: boolean; // 自分が動き続ける（当てられた側の距離・他の人から見た揺れを測る場面）。無しは、画面の相手を追って近づいたら止まる
};

function run(o: Opt) {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const FRAME = 1000 / 60, STEP = C.NET_STEP * 1000, scen = o.scen ?? 'melee', fm = o.foe ?? 'roam';
  let now = 0;
  const pipe = (isUp = false) => {
    let last = 0; const q: { at: number; m: any }[] = [];
    return { q, send: (m: any) => {
      let d = o.lat + (rnd() * 2 - 1) * o.jit;
      if (o.spike) { const u = rnd(); d += u < 0.001 ? 100 + rnd() * 150 : u < 0.0035 ? 50 + rnd() * 50 : u < 0.03 ? 25 + rnd() * 25 : 0; }
      let at = now + d;
      if (isUp && o.stall && now >= 30000 && now % 30000 < 200) at = Math.max(at, now - (now % 30000) + 200 + o.lat);
      last = Math.max(last, at); q.push({ at: last, m });
    } };
  };
  const down = pipe(), down2 = pipe(), up = pipe(true);
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {};
  const slim = (m: any) => JSON.parse(JSON.stringify({ t: m.t, phase: m.phase, players: m.players.filter((p: any) => p.id === 'me' || p.id === 'foe' || p.id.startsWith('assist')), shots: (m.shots ?? []).map((s: any) => ({ id: s.id, x: s.x, y: s.y })) }));
  const fake = { sessionId: 'me', send: (t: string, m: any) => { if (t === 'rp') down.send({ k: t, m }); if (t === 's') { const s = slim(m); down.send({ k: t, m: s }); const p = s.players.find((p: any) => p.id === 'me'); down2.send({ t: s.t, p }); } } };
  Object.defineProperty(r, 'clients', { value: [fake] });
  { const s0 = process.env.E2E_HOOKS; process.env.E2E_HOOKS = '1'; r.onCreate({ e2e: 'aarewind2' }); if (s0 === undefined) delete process.env.E2E_HOOKS; }
  r.onJoin(fake); r.rttClock = () => now;
  const me = r.players.get('me'); me.char = scen === 'shot' ? 'ierutan' : 'bii';
  r.startMatch(); r.beginPlay();
  for (const p of r.players.values()) if (p.bot) { p.alive = false; p.respawnAt = 1e9; p.x = p.y = -999; }
  const foe = r.addPlayer('foe', 1 - me.team, false); foe.char = 'sayo';
  r.walls = []; r.seeWalls = []; r.materials = []; r.items = []; r.couriers = []; // seeWalls も空に（視界の壁で相手が画面から消えると、補間の推測に数えられる）
  Object.assign(me, { x: 1500, y: 900, hp: 1e9 }); Object.assign(foe, { x: 1540, y: 900, hp: 1e9 });
  foe.st.test = { until: Infinity, noAuto: fm !== 'roam' || scen !== 'melee' }; me.st.test = { until: Infinity, noKill: true }; // 動き回る相手は、近接AAで自分を攻撃する（人間の型だが描画時刻が無いので Bot と同じ「今の位置」で判定）
  const so = r.speedOf.bind(r); r.speedOf = (p: any) => p.id === 'foe' ? FOE_SPEED : so(p);
  r.maxHp = () => 1e9; r.visibleTo = () => true; // 視界で相手が画面から消えると補間の推測に数えられるので、常に見える扱い
  const boss = r.bosses[1 - me.team];
  if (fm === 'wall') r.walls = [{ x: 1550, y: 850, w: 40, h: 100 }]; // 相手のすぐ後ろに壁
  if (fm === 'boss') { Object.assign(foe, { alive: false, respawnAt: 1e9, x: -999, y: -999 }); r.walls = []; Object.assign(me, { x: boss.x - C.BOSS_RADIUS - 25, y: boss.y }); }
  const TG = fm === 'boss' ? `boss:${boss.team}` : 'p:foe', AS = fm === 'assist' || fm === 'spawn';
  const isTG = (id: string) => AS ? id.startsWith('p:assist') : id === TG;
  let as: any = null, asNext = 0; // アシスト（白上虎太郎: 人間を攻撃しない）。出現は GameRoom.summonAssist（出現の印 born が付く）
  const summon = () => { if (as) r.players.delete(as.id); as = r.summonAssist(1 - me.team, 0, 'shirakami'); Object.assign(as, { x: me.x + (fm === 'spawn' ? 30 : 100), y: me.y }); r.noteJump(`p:${as.id}`, as, as, true); };
  if (AS) Object.assign(foe, { alive: false, respawnAt: 1e9, x: -999, y: -999 });
  let fd = [1, 0], fNext = 0, fseq = 0;
  // 計測
  const sent = new Map<number, number>(); const selfLag: number[] = []; let lastAck = 0;
  const queue: number[] = []; let starve = 0, dbl = 0, ticks = 0, dblTick = 0;
  const tickAt: number[] = [], sendAt: number[] = [], recvIv: number[] = []; let lastRecv = -1;
  const swings: any[] = []; const pendingShow: any[] = [];
  let corrections = 0, corrSum = 0, corrMax = 0;
  const hitsOnMe: any[] = [], pendHit: any[] = [], pendHitF: any[] = []; // 相手の近接AAが自分に当たった（4）
  const waits: number[] = []; let waitFrom: number | null = null, lost = 0; // 今の位置で届いてから振るまで（7）
  const booms: any[] = [], pendBoom: any[] = []; let skillHit = false; // ビィの分身の攻撃（6）
  const shotLog = new Map<number, { hit: boolean; seen: boolean; done: boolean }>(); let shotHits = 0;
  const ht0 = r.hitThing.bind(r);
  r.hitThing = (p: any, t: any, b: number, aa?: boolean) => {
    if (p.id === 'foe' && thingId(t) === 'p:me' && aa) { const sl = [...r.fx].reverse().find((f: any) => f.kind === 'slash' && f.who === 'foe'); const h = { t: r.elapsed, self: { x: me.x, y: me.y }, a: sl?.a, scr: null as any, scrF: null as any }; hitsOnMe.push(h); pendHit.push(h); pendHitF.push(h); }
    if (p.id === 'me' && thingId(t) === 'p:foe') { if (!aa) skillHit = true; else shotHits++; }
    return ht0(p, t, b, aa);
  };
  const fx0 = r.addFx.bind(r);
  r.addFx = (p: any, kind: string, ex: any) => { if (kind === 'aura' && ex.color === 'boom' && p.team === me.team) { const b = { t: r.elapsed, c: { x: p.x, y: p.y }, hit: skillHit, seen: null as any }; skillHit = false; booms.push(b); pendBoom.push(b); } return fx0(p, kind, ex); };
  const us0 = r.updateShots.bind(r);
  r.updateShots = (dt: number) => { const mine = r.shots.filter((s: any) => s.owner === 'me').map((s: any) => s.id); for (const id of mine) if (!shotLog.has(id)) shotLog.set(id, { hit: false, seen: false, done: false }); const h0 = shotHits; us0(dt); for (const id of mine) if (!r.shots.some((s: any) => s.id === id)) { const e = shotLog.get(id)!; e.done = true; if (shotHits > h0) e.hit = true; } };
  const atk = r.attack.bind(r);
  const pendH: any[] = [], hs: any[] = [], pendHShow: any[] = []; // H: 相手（Bot 役）の近接AAの判定を、当てられる人の「要求」（今 − その人の画面の時刻）ぶん遅らせる場合。振った時の相手の位置・向きで、遅らせた時刻の自分の位置を測る
  r.attack = (id: string, aim?: number, courier?: boolean) => {
    if (id === 'foe') { const cd = foe.cooldownUntil; atk(id, aim, courier); if (foe.cooldownUntil !== cd && me.viewT !== undefined && aim !== undefined) { const h = { t: r.elapsed, foe: { x: foe.x, y: foe.y }, a: aim, req: r.elapsed - me.viewT, hit: false, self: null as any, scr: null as any }; pendH.push(h); hs.push(h); pendHShow.push(h); } return; }
    if (id !== 'me' || r.now < me.cooldownUntil || scen === 'shot') return atk(id, aim, courier);
    const lt = r.lagT(me), ft = r.enemyThings(me.team).find((t: any) => isTG(thingId(t)));
    if (!ft || !me.tgt || !isTG(thingId(me.tgt))) return atk(id, aim, courier);
    const rw = lt === null ? ft : r.rewound([ft], lt)[0] ?? ft; /* 出現直後（巻き戻した時刻にまだ居ない）は rewound が返さない */
    let hit = false; const ht = r.hitThing;
    r.hitThing = (p: any, t: any, ...a: any[]) => { if (p.id === 'me' && isTG(thingId(t))) hit = true; return ht(p, t, ...a); };
    const before = me.cooldownUntil; atk(id, aim, courier); r.hitThing = ht;
    if (me.cooldownUntil === before) return;
    const s = { t: r.elapsed, a: aim, lt, req: r.elapsed - me.viewT, act: lt === null ? 0 : r.elapsed - lt, cap: r.elapsed - me.viewT >= C.NET_REWIND_MAX, hit, foeJudge: { x: rw.x, y: rw.y }, foeNow: { x: ft.x, y: ft.y }, screen: null as any };
    swings.push(s); pendingShow.push(s);
  };
  const interp = new Interp(), pred = new Predictor(), obs = new Interp(), cm = new ClientMeasure();
  interp.measure = cm;
  let snap: any = null, acc = 0, fireAt = 0, lastFire = 0, dAcc = 0, tickNo = 0, skillAt = 3000;
  let wa = 0, wNext = 0, lastStop = 0, obsPrev: any = null; const dev: number[] = []; let frozen = 0, jumps = 0, fast = 0, obsFrames = 0;
  const shotPrev = new Map<number, { x: number; y: number; fx: number; fy: number }>();
  const nextFire = () => o.tick === 'D2' ? ++tickNo * 50 + rnd() * 5 : fireAt + 51.5 + (rnd() * 2 - 1) * 3;
  fireAt = nextFire();
  const oneTick = (dt: number) => {
    if (fm === 'roam') {
      if (r.elapsed >= fNext) { const dx = foe.x - me.x, dy = foe.y - me.y, d = Math.hypot(dx, dy); const cx = 1500 - foe.x, cy = 900 - foe.y; const ang = d > 70 ? Math.atan2(-dy, -dx) + (rnd() - .5) : Math.hypot(cx, cy) > 150 ? Math.atan2(cy, cx) + (rnd() - .5) : rnd() * Math.PI * 2; fd = [Math.cos(ang), Math.sin(ang)]; fNext = r.elapsed + 0.25 + rnd() * 0.45; }
      foe.inputs.push({ seq: ++fseq, dx: fd[0], dy: fd[1] });
    }
    if (AS && (!as || (fm === 'spawn' && r.elapsed >= asNext))) { summon(); asNext = r.elapsed + 3; }
    if (o.botIn !== undefined) foe.st.test.noAuto = r.bodyDist({ k: 'p', o: me, x: me.x, y: me.y, r: C.PLAYER_RADIUS }, foe.x, foe.y) > C.ATTACK_RANGE - o.botIn;
    const ql = me.inputs.length, ack0 = me.ack, cd0 = me.cooldownUntil;
    r.tick(dt); ticks++; tickAt.push(fireAt);
    queue.push(ql); const n = me.ack - ack0; if (n === 0) starve++; if (n >= 2) dbl++;
    for (let s = lastAck + 1; s <= me.ack; s++) { const e = sent.get(s); if (e !== undefined) selfLag.push(fireAt - e); sent.delete(s); } lastAck = me.ack;
    while (pendH.length && r.elapsed >= pendH[0].t + pendH[0].req) { const h = pendH.shift(); h.self = { x: me.x, y: me.y }; h.hit = r.bodyCircles({ k: 'p', o: me, x: me.x, y: me.y, r: C.PLAYER_RADIUS }).some((q: any) => r.inArc(h.foe, q.x, q.y, q.r, h.a, C.ATTACK_RANGE, C.ATTACK_ARC)); }
    me.hp = 1e9; foe.hp = 1e9; me.alive = true; if (fm !== 'boss' && !AS) foe.alive = true; if (as) as.hp = 1e9; for (const b of r.bosses) b.hp = 1e9;
    // 7: 今の位置の相手が近接で届き、間隔も明けているのに振っていない時間
    if (scen !== 'shot') {
      const swung = me.cooldownUntil !== cd0, t = r.pickTarget(me), reach = !!t && isTG(thingId(t)) && r.meleeAt(me, t);
      if (swung) { waits.push(waitFrom === null ? 0 : r.elapsed - waitFrom); waitFrom = null; }
      else if (r.now >= me.cooldownUntil && reach) waitFrom ??= r.elapsed;
      else if (waitFrom !== null) { lost++; waitFrom = null; }
    }
  };
  for (let f = 0; now < SEC * 1000; f++) {
    now = f * FRAME;
    while (fireAt <= now) {
      while (up.q.length && up.q[0].at <= fireAt) { const e = up.q.shift()!.m; r.messages[e.k](fake, e.m); }
      let n = 1;
      if (o.tick === 'D1') { dAcc += fireAt - lastFire; n = Math.min(5, Math.floor(dAcc / 50)); dAcc -= n * 50; if (n === 5) dAcc = 0; if (n >= 2) dblTick++; }
      const t0 = now; now = fireAt; // 送信の時刻は tick の時刻
      for (let i = 0; i < n; i++) { oneTick(o.tick === 'cur' ? (fireAt - lastFire) / 1000 : 0.05); if (i === 0) sendAt.push(fireAt); }
      now = t0; lastFire = fireAt; fireAt = nextFire();
    }
    while (down2.q.length && down2.q[0].at <= now) { const e = down2.q.shift()!.m; if (e.p) obs.push(e.t, now, [e.p]); }
    while (down.q.length && down.q[0].at <= now) {
      const e = down.q.shift()!.m; if (e.k === 'rp') { up.send({ k: 'rq', m: e.m }); continue; }
      snap = e.m; if (lastRecv >= 0) recvIv.push(now - lastRecv); lastRecv = now;
      interp.push(snap.t, now, [...snap.players.filter((p: any) => p.id !== 'me'), ...snap.shots.map((s: any) => ({ x: s.x, y: s.y, id: 'shot:' + s.id }))]);
      const m = snap.players.find((p: any) => p.id === 'me');
      const h = pred.hist.find((e) => e.seq === m.ack);
      if (pred.init && h) { const d = Math.hypot(h.x - m.x, h.y - m.y); if (d >= C.NET_EPS && d < 50) { corrections++; /* 50px 以上は試合の出来事（アシストのはじき 60px など）なので数えない */ corrSum += d; corrMax = Math.max(corrMax, d); } }
      pred.reconcile(m.x, m.y, m.ack, m.spd, r.walls);
    }
    if (!snap) continue;
    cm.beginFrame(FRAME);
    const m = snap.players.find((p: any) => p.id === 'me');
    const fv = fm === 'boss' ? { x: boss.x - C.BOSS_RADIUS - 25, y: boss.y } : AS ? (as && interp.at(as.id, now)) : interp.at('foe', now), self = pred.render(acc / STEP, FRAME);
    // 自分の操作: 画面の敵へ向かい、近づいたら止まる（近接 30px・弾 100px）。止まっている相手・大将にも同じ（はじかれたら戻る）
    let k = [0, 0];
    if (fv) { const dx = fv.x - pred.x, dy = fv.y - pred.y, d = Math.hypot(dx, dy); if (d > (scen === 'shot' ? 100 : fm === 'boss' ? 4 : 30)) k = [dx / d, dy / d]; }
    if (o.walk) { // 動き続ける: 1〜2秒ごとに向きを変え、部屋の真ん中から 150px より離れたら戻る（相手は追ってきて攻撃する）
      if (now >= wNext) { const cx = 1500 - pred.x, cy = 900 - pred.y; wa = Math.hypot(cx, cy) > 150 ? Math.atan2(cy, cx) + (rnd() - .5) : rnd() * Math.PI * 2; wNext = now + 1000 + rnd() * 1000; }
      k = [Math.cos(wa), Math.sin(wa)];
    }
    if (!k[0] && !k[1]) lastStop = now;
    acc += FRAME;
    while (acc >= STEP) { acc -= STEP; const rt = interp.renderTime(now); const i = pred.step(k[0], k[1], m.spd, r.walls, m.alive && snap.phase === 'playing'); sent.set(i.seq, now); up.send({ k: 'input', m: { ...i, rt } }); }
    if (scen === 'bii' && now >= skillAt && fv) { skillAt = now + CHARS.bii.skill.ct * 1000 + 300; up.send({ k: 'skillUp', m: { a: Math.atan2(fv.y - self.y, fv.x - self.x) } }); } // 画面の敵へ矢印を向けて技
    // 3: 他の人の画面の自キャラ（補間した後の描画位置）の速さ。自分が 0.9 秒以上動き続けている間だけ（本来の速さ＝m.spd）
    const op = obs.at('me', now);
    if (op && obsPrev && now - lastStop > 900) {
      const v = Math.hypot(op.x - obsPrev.x, op.y - obsPrev.y) / FRAME * 1000; obsFrames++;
      dev.push(Math.abs(v - m.spd)); if (v < m.spd * 0.25) frozen++; // 止まって見えた: 本来の速さの 1/4 未満。飛んで見えた: 1.75 倍より速い
      if (v > m.spd * 1.75) { if (++fast === 2) jumps++; } else fast = 0; /* 2フレーム以上続いた時だけ数える（1フレームだけの速さの揺れは、描く時刻の合わせ直しの数ms で、見えない） */
    }
    obsPrev = op;
    const foeT = (p: { x: number; y: number }) => ({ k: 'p', o: foe, x: p.x, y: p.y, r: C.PLAYER_RADIUS });
    while (pendingShow.length && snap.t >= pendingShow[0].t) { const s = pendingShow.shift(); const fvv = fm === 'boss' ? null : interp.at('foe', now); s.screen = { self: { ...self }, foe: fvv && { x: fvv.x, y: fvv.y } }; }
    // 4: 相手の攻撃が当たった演出が出た時（補間の時刻が当たった時刻に来た時）の、画面の自キャラと画面の相手
    while (pendHit.length && interp.reached(pendHit[0].t, now)) { const h = pendHit.shift(); const fvv = interp.at('foe', now); h.scr = { self: { ...self }, foe: fvv && { x: fvv.x, y: fvv.y } }; }
    while (pendHitF.length && snap.t >= pendHitF[0].t) { const h = pendHitF.shift(); const fvv = interp.at('foe', now); h.scrF = { self: { ...self }, foe: fvv && { x: fvv.x, y: fvv.y } }; } // F: 被弾の演出を、届いた時に出す場合（補間の時刻を待たない）
    while (pendHShow.length && interp.reached(pendHShow[0].t, now)) { const h = pendHShow.shift(); const fvv = interp.at('foe', now); h.scr = { self: { ...self }, foe: fvv && { x: fvv.x, y: fvv.y } }; }
    // 6: 分身の攻撃の輪は届いた時に出る（補間の時刻を待たない）。その時の画面の相手が輪に入っていたか
    while (pendBoom.length && snap.t >= pendBoom[0].t) { const b = pendBoom.shift(); const fvv = interp.at('foe', now); b.seen = !!fvv && r.bodyDist(foeT(fvv), b.c.x, b.c.y) <= CHARS.bii.skill.r; }
    // 6: 弾。画面の弾（補間）が画面の相手（補間）に重なったか（フレームの間は5分割して見る）
    if (scen === 'shot' && fv) interp.shotsAt('shot:', now, (id, x, y) => {
      const n = Number(id.slice(5)), e = shotLog.get(n); if (!e) return;
      const p = shotPrev.get(n) ?? { x, y, fx: fv.x, fy: fv.y };
      for (let i = 1; i <= 5; i++) { const q = i / 5; if (r.bodyDist(foeT({ x: p.fx + (fv.x - p.fx) * q, y: p.fy + (fv.y - p.fy) * q }), p.x + (x - p.x) * q, p.y + (y - p.y) * q) <= C.BULLET_RADIUS) e.seen = true; }
      shotPrev.set(n, { x, y, fx: fv.x, fy: fv.y });
    });
  }
  const inArc = (from: any, tgt: any, o2: any, a: number) => r.bodyCircles({ k: 'p', o: o2, x: tgt.x, y: tgt.y, r: C.PLAYER_RADIUS }).some((q: any) => r.inArc(from, q.x, q.y, q.r, a, C.ATTACK_RANGE, C.ATTACK_ARC));
  const sw = swings.filter((s) => s.screen && s.lt !== null);
  const miss = sw.filter((s) => !s.hit), seenMiss = miss.filter((s) => s.screen.foe && inArc(s.screen.self, s.screen.foe, foe, s.a));
  const hm = hitsOnMe.filter((h) => h.scr);
  const hmD = hm.map((h) => Math.hypot(h.scr.self.x - h.self.x, h.scr.self.y - h.self.y));
  const hmOut = hm.filter((h) => h.scr.foe && h.a !== undefined && !inArc(h.scr.foe, h.scr.self, me, h.a));
  const hf = hitsOnMe.filter((h) => h.scrF), hfD = hf.map((h) => Math.hypot(h.scrF.self.x - h.self.x, h.scrF.self.y - h.self.y)), hfOut = hf.filter((h) => h.scrF.foe && h.a !== undefined && !inArc(h.scrF.foe, h.scrF.self, me, h.a));
  const hh = hs.filter((h) => h.scr && h.self && h.hit), hhD = hh.map((h) => Math.hypot(h.scr.self.x - h.self.x, h.scr.self.y - h.self.y)), hhOut = hh.filter((h) => h.scr.foe && !inArc(h.scr.foe, h.scr.self, me, h.a));
  const iv = (a: number[]) => a.slice(1).map((t, i) => t - a[i]);
  const tIv = iv(tickAt), sIv = iv(sendAt), bs = booms.filter((b) => b.seen !== null), sh = [...shotLog.values()].filter((e) => e.done);
  const hist = LIMITS.map(() => 0).concat(0); for (const v of recvIv) { const i = LIMITS.findIndex((l) => v <= l); hist[i < 0 ? LIMITS.length : i]++; }
  return {
    queue: mean(queue), qMax: max(queue), qDist: [0, 1, 2].map((n) => queue.filter((v) => v === n).length / queue.length * 100).concat(queue.filter((v) => v >= 3).length / queue.length * 100), starve, dbl, ticks, selfLag: mean(selfLag), selfLagP95: pct(selfLag, .95),
    tIv: [mean(tIv), pct(tIv, .95), max(tIv)], dblTick, sIv: [mean(sIv), pct(sIv, .95), max(sIv)], simSec: SEC, elapsed: r.elapsed,
    swings: sw.length, miss: miss.length, seenMiss: seenMiss.length, req: mean(sw.map((s) => s.req * 1000)), reqMax: max(sw.map((s) => s.req * 1000)), capped: sw.filter((s) => s.cap).length,
    flee: mean(sw.filter((s) => s.hit).map((s) => Math.hypot(s.foeNow.x - s.foeJudge.x, s.foeNow.y - s.foeJudge.y))),
    hitN: hm.length, hitD: mean(hmD), hitDP95: pct(hmD, .95), hitOut: hmOut.length, hSwing: hs.filter((h) => h.scr && h.self).length, hHit: hh.length, hD: mean(hhD), hDP95: pct(hhD, .95), hOut: hhOut.length, hReq: mean(hs.map((h) => h.req * 1000)), hitFD: mean(hfD), hitFDP95: pct(hfD, .95), hitFOut: hfOut.length, hitFN: hf.length,
    devMean: mean(dev), devP95: pct(dev, .95), devMax: max(dev), frozen, jumps, obsFrames,
    corrections, corrMean: corrSum / Math.max(1, corrections), corrMax,
    extMs: cm.extrapolate.ms, extN: cm.extrapolate.count, capN: cm.capped.count, capMs: cm.capped.ms, recvN: recvIv.length, recv75: recvIv.filter((v) => v > 75).length, recv100: recvIv.filter((v) => v > 100).length, recv150: recvIv.filter((v) => v > 150).length, recvMax: max(recvIv), hist,
    waitMean: mean(waits) * 1000, waitP95: pct(waits, .95) * 1000, waitMax: max(waits) * 1000, lost,
    boomN: bs.length, boomHit: bs.filter((b) => b.hit).length, boomSeenMiss: bs.filter((b) => b.seen && !b.hit).length, boomUnseenHit: bs.filter((b) => !b.seen && b.hit).length,
    shotN: sh.length, shotHit: sh.filter((e) => e.hit).length, shotSeenMiss: sh.filter((e) => e.seen && !e.hit).length, shotUnseenHit: sh.filter((e) => !e.seen && e.hit).length,
  };
}

const f = (v: number, d = 0) => Number.isFinite(v) ? v.toFixed(d) : '-';
const NETS: [string, Partial<Opt> & { lat: number; jit: number }][] = [['PC 往復40ms 揺れ±5', { lat: 20, jit: 5 }], ['iPhone 往復50ms 揺れ±25', { lat: 25, jit: 25 }], ['悪い回線 往復120ms 揺れ±50', { lat: 60, jit: 50 }], ['公開版の受信間隔に合わせた揺れ（往復44ms 揺れ±8＋たまの遅れ）', { lat: 22, jit: 8, spike: true }]];
type V = [string, Partial<Opt> & { tick: Opt['tick'] }, Record<string, any>];
const Cc = { NET_REWIND_TGT: true };
const VARS: V[] = [
  ['今', { tick: 'cur' }, {}],
  ['A 待ちの上限1', { tick: 'cur' }, { NET_CATCHUP: 1 }], ['A2 待ちの上限2', { tick: 'cur' }, { NET_CATCHUP: 2 }], ['B 巻き戻し上限0.45', { tick: 'cur' }, { NET_REWIND_MAX: 0.45 }],
  ['C 巻き戻しで届く時だけ振る', { tick: 'cur' }, Cc], ['A+C', { tick: 'cur' }, { NET_CATCHUP: 1, ...Cc }], ['A2+C', { tick: 'cur' }, { NET_CATCHUP: 2, ...Cc }],
  ['D1 だけ', { tick: 'D1' }, {}], ['D2 だけ', { tick: 'D2' }, {}],
  ['D2+A', { tick: 'D2' }, { NET_CATCHUP: 1 }], ['D2+A2', { tick: 'D2' }, { NET_CATCHUP: 2 }], ['D2+E10', { tick: 'D2', E: 10 }, {}], ['D2+E20', { tick: 'D2', E: 20 }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D1+E100', { tick: 'D1', E: 100 }, {}],
  ['D2+E100+C', { tick: 'D2', E: 100 }, Cc],
  ['D2+E100+C+補間0.15', { tick: 'D2', E: 100 }, { ...Cc, NET_INTERP_DELAY: 0.15 }], ['D2+E100+C+補間0.1', { tick: 'D2', E: 100 }, { ...Cc, NET_INTERP_DELAY: 0.1 }],
];
const go = (o: Opt, cfg: Record<string, any>) => { Object.assign(C, base, { NET_REWIND_TGT: false, NET_QUEUE_TRIM: o.E ?? 0 }, cfg); /* 「今」は直す前（C なし・E なし）。E は GameRoom の実装（NET_QUEUE_TRIM）を使う */ try { return run(o); } finally { Object.assign(C, base); } };

if (MODE === 'calib') { // 模擬の受信間隔を公開版のログと同じ区切りで出す
  for (const [nn, n] of NETS) { const x = go({ ...n, tick: 'cur', walk: true }, {}); console.log(nn, 'n', x.recvN, '>75', (x.recv75 / x.recvN * 100).toFixed(2) + '%', '>100', (x.recv100 / x.recvN * 100).toFixed(2) + '%', '>150', (x.recv150 / x.recvN * 100).toFixed(2) + '%', 'max', f(x.recvMax), 'queue', f(x.queue, 2), 'qMax', x.qMax, 'ext ms/分', f(x.extMs / SEC * 60), 'cap/分', f(x.capN / SEC * 60, 1), '入力待ち 0/1/2/3以上 %', x.qDist.map((v: number) => v.toFixed(2)).join('/')); }
}
if (MODE === 'main') for (const [nn, n] of NETS.slice(0, 3)) {
  console.log(`\n## ${nn} / 30秒に1回 入力が200ms届かない / ${SEC}秒 ×2場面（追う＝画面の相手を追って振る／動く＝自分が動き続け、相手が追ってきて振る）`);
  console.log('| 案 | tick の間隔 平均/95%点/最大 ms | 同じ瞬間に2tick | 入力待ち 平均 | 自分の遅れ 平均/95%点 ms | 空の tick / 2つ処理 | 追う: 振り | 空振り（画面で重なったのに空振り） | 巻き戻しの要求 平均/最大 ms | 上限で切られた | 当たった時の相手の今の位置と判定位置の差 px | 動く: 当てられた回数 | 当てられた側の距離（4）平均/95%点 px | 画面で斬撃の外なのに被弾 | 他の人から見た速さの外れ（3）平均/95%点/最大 px/秒 | 止まって見えたフレーム | 飛んで見えた回数 | 自キャラの引き戻し 回/平均/最大 px（追う＋動く） | 推測に入った時間 ms / 上限に達した回数 |');
  console.log('|' + '---|'.repeat(19));
  for (const [vn, vo, cfg] of VARS) {
    const x = go({ ...n, stall: true, ...vo }, cfg), w = go({ ...n, stall: true, ...vo, walk: true }, cfg);
    console.log(`| ${vn} | ${f(w.tIv[0], 2)}/${f(w.tIv[1], 1)}/${f(w.tIv[2], 1)} | ${w.dblTick} | ${f(w.queue, 2)} | ${f(w.selfLag)}/${f(w.selfLagP95)} | ${w.starve}/${w.dbl} | ${x.swings} | ${x.miss}（${x.seenMiss}） | ${f(x.req)}/${f(x.reqMax)} | ${x.capped} | ${f(x.flee, 1)} | ${w.hitN} | ${f(w.hitD, 1)}/${f(w.hitDP95, 1)} | ${w.hitOut} | ${f(w.devMean, 1)}/${f(w.devP95, 1)}/${f(w.devMax)} | ${w.frozen}（${w.obsFrames}中） | ${w.jumps} | ${x.corrections + w.corrections}/${f((x.corrMean * x.corrections + w.corrMean * w.corrections) / Math.max(1, x.corrections + w.corrections), 1)}/${f(Math.max(x.corrMax, w.corrMax), 1)} | ${f(w.extMs)}/${w.capN} |`);
  }
}
if (MODE === 'interp') for (const [nn, n] of [NETS[3], NETS[1], NETS[2]]) { // 5: NET_INTERP_DELAY 0.2・0.15・0.1
  console.log(`\n## ${nn} / 30秒に1回 入力が200ms届かない / ${SEC}秒 ×2場面`);
  console.log('| 案 | 補間の遅れ | 推測に入った時間 ms（1分あたり） | 推測に入った回数 | 上限に達した回数/時間 ms | 他の人から見た速さの外れ 平均/95%点/最大 px/秒 | 止まって見えたフレーム | 飛んで見えた回数 | 当てられた側の距離 平均/95%点 px | 画面で斬撃の外なのに被弾/当てられた回数 | 巻き戻しの要求 平均/最大 ms | 上限で切られた/振り | 空振り（画面で重なったのに） | 当たった時の相手の今の位置と判定位置の差 px | F（被弾を届いた時に出す場合）当てられた側の距離 平均/95%点 px | F 画面で斬撃の外なのに被弾 |');
  console.log('|' + '---|'.repeat(16));
  for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E100+C', { tick: 'D2', E: 100 }, Cc], ['D1+E100+C', { tick: 'D1', E: 100 }, Cc]] as V[]) for (const d of [0.2, 0.15, 0.1]) {
    const x = go({ ...n, stall: true, ...vo }, { ...cfg, NET_INTERP_DELAY: d }), w = go({ ...n, stall: true, ...vo, walk: true }, { ...cfg, NET_INTERP_DELAY: d });
    console.log(`| ${vn} | ${d} | ${f(w.extMs)}（${f(w.extMs / SEC * 60)}） | ${w.extN} | ${w.capN}/${f(w.capMs)} | ${f(w.devMean, 1)}/${f(w.devP95, 1)}/${f(w.devMax)} | ${w.frozen} | ${w.jumps} | ${f(w.hitD, 1)}/${f(w.hitDP95, 1)} | ${w.hitOut}/${w.hitN} | ${f(x.req)}/${f(x.reqMax)} | ${x.capped}/${x.swings} | ${x.miss}（${x.seenMiss}） | ${f(x.flee, 1)} | ${f(w.hitFD, 1)}/${f(w.hitFDP95, 1)} | ${w.hitFOut}/${w.hitFN} |`);
  }
}
if (MODE === 'skill') { // 6: 人間の技・弾（巻き戻しなし）
  console.log(`\n## 技・弾 / iPhone 往復50ms 揺れ±25 / ${SEC}秒`);
  console.log('| 案 | ビィの分身の攻撃 回 | 当たり | 画面で輪に重なったのに外れ | 画面で輪の外なのに当たり | 弾（いえるたん）発 | 当たり | 画面で弾が重なったのに外れ | 画面で重ならないのに当たり |');
  console.log('|' + '---|'.repeat(9));
  for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E100+補間0.15', { tick: 'D2', E: 100 }, { NET_INTERP_DELAY: 0.15 }], ['D2+E100+補間0.1', { tick: 'D2', E: 100 }, { NET_INTERP_DELAY: 0.1 }]] as V[]) {
    const b = go({ ...NETS[1][1], ...vo, scen: 'bii' }, cfg), s = go({ ...NETS[1][1], ...vo, scen: 'shot' }, cfg);
    console.log(`| ${vn} | ${b.boomN} | ${b.boomHit} | ${b.boomSeenMiss} | ${b.boomUnseenHit} | ${s.shotN} | ${s.shotHit} | ${s.shotSeenMiss} | ${s.shotUnseenHit} |`);
  }
}
if (MODE === 'ctest') { // 7: C の副作用
  console.log(`\n## C の副作用 / iPhone 往復50ms 揺れ±25 / ${SEC}秒`);
  console.log('| 相手 | 案 | 振り | 空振り | 今の位置で届いてから振るまで 平均/95%点/最大 ms | 届いたのに振らないまま離れた回数 |');
  console.log('|---|---|---|---|---|---|');
  for (const [fn, fm] of [['速く動き回る', 'roam'], ['止まっている', 'still'], ['壁際で止まっている', 'wall'], ['大将', 'boss'], ['アシスト（歩いて行くのを追う）', 'assist'], ['出現直後のアシスト（3秒ごとに隣に出る）', 'spawn']] as const) for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['C', { tick: 'cur' }, Cc], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E100+C', { tick: 'D2', E: 100 }, Cc]] as V[]) {
    const x = go({ ...NETS[1][1], ...vo, foe: fm }, cfg);
    console.log(`| ${fn} | ${vn} | ${x.swings} | ${x.miss} | ${f(x.waitMean)}/${f(x.waitP95)}/${f(x.waitMax)} | ${x.lost} |`);
  }
}
if (MODE === 'equeue') for (const [nn, n] of [NETS[3], NETS[1], NETS[2]]) { // 2: 入力待ちの縮め方（E の N）と、カクつきの釣り合い
  console.log(`\n## ${nn} / 30秒に1回 入力が200ms届かない / ${SEC}秒（自分が動き続ける場面）`);
  console.log('| 案 | 入力待ち 平均 | 入力待ち 0/1/2/3以上 % | 自分の遅れ 平均/95%点 ms | 空の tick / 2つ処理 | 他の人から見た速さの外れ 平均/95%点 px/秒 | 止まって見えたフレーム | 飛んで見えた回数 | 当てられた側の距離 平均/95%点 px | 自キャラの引き戻し 回 |');
  console.log('|' + '---|'.repeat(10));
  for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['D2 だけ', { tick: 'D2' }, {}], ['D2+A', { tick: 'D2' }, { NET_CATCHUP: 1 }], ['D2+A2', { tick: 'D2' }, { NET_CATCHUP: 2 }], ['D2+E10', { tick: 'D2', E: 10 }, {}], ['D2+E20', { tick: 'D2', E: 20 }, {}], ['D2+E60', { tick: 'D2', E: 60 }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E200', { tick: 'D2', E: 200 }, {}], ['D2+A2+E100', { tick: 'D2', E: 100 }, { NET_CATCHUP: 2 }]] as V[]) {
    const w = go({ ...n, stall: true, ...vo, walk: true }, cfg);
    console.log(`| ${vn} | ${f(w.queue, 2)} | ${w.qDist.map((v: number) => v.toFixed(1)).join('/')} | ${f(w.selfLag)}/${f(w.selfLagP95)} | ${w.starve}/${w.dbl} | ${f(w.devMean, 1)}/${f(w.devP95, 1)} | ${w.frozen} | ${w.jumps} | ${f(w.hitD, 1)}/${f(w.hitDP95, 1)} | ${w.corrections} |`);
  }
}
if (MODE === 'bot') { // G: Bot が射程の内側に入ってから振る
  console.log(`\n## G: Bot は相手が射程より内側に入ってから振る / iPhone 往復50ms 揺れ±25 / ${SEC}秒（自分が動き続ける場面）`);
  console.log('| 案 | 補間の遅れ | 内側 px | 当てられた回数 | 当てられた側の距離 平均/95%点 px | 画面で斬撃の外なのに被弾 |');
  console.log('|---|---|---|---|---|---|');
  for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E100', { tick: 'D2', E: 100 }, { NET_INTERP_DELAY: 0.15 }]] as V[]) for (const b of [0, 10, 20, 30]) {
    const w = go({ ...NETS[1][1], stall: true, ...vo, walk: true, botIn: b }, cfg);
    console.log(`| ${vn} | ${cfg.NET_INTERP_DELAY ?? 0.2} | ${b} | ${w.hitN} | ${f(w.hitD, 1)}/${f(w.hitDP95, 1)} | ${w.hitOut}（${f(w.hitOut / Math.max(1, w.hitN) * 100)}%） |`);
  }
}
if (MODE === 'hbot') for (const [nn, n] of NETS) { // H: Bot の近接の判定を、当てられる人の画面に合わせて遅らせる
  console.log(`\n## H / ${nn} / 30秒に1回 入力が200ms届かない / ${SEC}秒（自分が動き続ける場面）`);
  console.log('| 案 | 補間の遅れ | 相手が振った回数 | 今の判定: 当たり | 当てられた側の距離 平均/95%点 px | 画面で斬撃の外なのに被弾 | H: 遅らせる時間 平均 ms | H: 当たり | H: 当てられた側の距離 平均/95%点 px | H: 画面で斬撃の外なのに被弾 |');
  console.log('|' + '---|'.repeat(10));
  for (const [vn, vo, cfg] of [['今', { tick: 'cur' }, {}], ['D2+E100', { tick: 'D2', E: 100 }, {}], ['D2+E100', { tick: 'D2', E: 100 }, { NET_INTERP_DELAY: 0.15 }]] as V[]) {
    const w = go({ ...n, stall: true, ...vo, walk: true }, cfg);
    console.log(`| ${vn} | ${cfg.NET_INTERP_DELAY ?? 0.2} | ${w.hSwing} | ${w.hitN} | ${f(w.hitD, 1)}/${f(w.hitDP95, 1)} | ${w.hitOut}（${f(w.hitOut / Math.max(1, w.hitN) * 100)}%） | ${f(w.hReq)} | ${w.hHit} | ${f(w.hD, 1)}/${f(w.hDP95, 1)} | ${w.hOut}（${f(w.hOut / Math.max(1, w.hHit) * 100)}%） |`);
  }
}
