// aarewind1（72）の計測：近接AAの空振り。ブラウザなし。GameRoom と netcode（予測・補間）を遅延・揺らぎのある仮想の通信でつなぐ（verify/net.ts と同じ作り）
// 実行: npx tsx verify/aarewind1.ts [秒]   案は CONFIG を書き換えて比べる（A: NET_CATCHUP=1、B: NET_REWIND_MAX=0.45）。main・公開版の数値は変えない
import { GameRoom, thingId } from '../src/server/GameRoom';
import { CONFIG as C } from '../src/shared/config';
import { Predictor, Interp } from '../src/shared/netcode';

const SEC = Number(process.argv[2]) || 120;
const FOE_SPEED = 170 * 1.6; // さよの疾風乱舞
const base = { NET_CATCHUP: C.NET_CATCHUP, NET_REWIND_MAX: C.NET_REWIND_MAX, NET_REWIND_TGT: false, NET_QUEUE_TRIM: 0 }; // 「今」は 72b で直す前（C なし・E なし）
const mean = (a: number[]) => (a = a.filter(Number.isFinite)).length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : NaN; };

function run(lat: number, jit: number, tickMs: number, tickJit: number) {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const FRAME = 1000 / 60, STEP = C.NET_STEP * 1000;
  let now = 0;
  const pipe = () => { let last = 0; const q: { at: number; m: any }[] = []; return { q, send: (m: any) => { last = Math.max(last, now + lat + (rnd() * 2 - 1) * jit); q.push({ at: last, m: JSON.parse(JSON.stringify(m)) }); } }; };
  const down = pipe(), up = pipe();
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {};
  const fake = { sessionId: 'me', send: (t: string, m: any) => { if (t === 's' || t === 'rp') down.send({ k: t, m }); } };
  Object.defineProperty(r, 'clients', { value: [fake] });
  { const s0 = process.env.E2E_HOOKS; process.env.E2E_HOOKS = '1'; r.onCreate({ e2e: 'aarewind1' }); if (s0 === undefined) delete process.env.E2E_HOOKS; }
  r.onJoin(fake); r.rttClock = () => now; // 往復の遅延の計測（sync1）も仮想の時計で
  const me = r.players.get('me'); me.char = 'bii';
  r.startMatch(); r.beginPlay();
  for (const p of r.players.values()) if (p.bot) { p.alive = false; p.respawnAt = 1e9; p.x = p.y = -999; }
  const foe = r.addPlayer('foe', 1 - me.team, false); foe.char = 'sayo';
  r.walls = []; r.materials = []; r.items = []; r.couriers = [];
  Object.assign(me, { x: 1500, y: 900, hp: 1e9 }); Object.assign(foe, { x: 1540, y: 900, hp: 1e9 });
  foe.st.test = { until: Infinity, noAuto: true }; me.st.test = { until: Infinity, noKill: true };
  const so = r.speedOf.bind(r); r.speedOf = (p: any) => p.id === 'foe' ? FOE_SPEED : so(p);
  r.maxHp = () => 1e9;
  // 敵の動き（サーバーで直接。遅延なし）: 0.25〜0.7秒ごとに向きを変え、自分から 70px より離れたら自分の方へ戻る（自分のまわりを速く動き回る）
  let fd = [1, 0], fNext = 0, fseq = 0;
  // 計測
  const sent = new Map<number, { at: number; self: { x: number; y: number }; rt: number }>(); // seq → 送った時刻・その時の画面の自キャラ
  const selfLag: number[] = []; let lastAck = 0;
  const queue: number[] = []; let starve = 0, dbl = 0, ticks = 0;
  const swings: any[] = []; const pendingShow: any[] = [];
  let corrections = 0, corrSum = 0, corrMax = 0;
  // 攻撃を横取りして、判定に使った位置を記録
  const atk = r.attack.bind(r);
  r.attack = (id: string, aim?: number, courier?: boolean) => {
    if (id !== 'me' || r.now < me.cooldownUntil) return atk(id, aim, courier);
    const lt = r.lagT(me), ft = r.enemyThings(me.team).find((t: any) => thingId(t) === 'p:foe');
    const rw = lt === null ? ft : r.rewound([ft], lt)[0];
    if (!me.tgt || thingId(me.tgt) !== 'p:foe') return atk(id, aim, courier); // 敵プレイヤーへの振りだけ数える
    const tgtRewound = me.tgt.x === rw.x && me.tgt.y === rw.y;
    let hit = false; const ht = r.hitThing.bind(r);
    r.hitThing = (p: any, t: any, ...a: any[]) => { if (p.id === 'me' && thingId(t) === 'p:foe') hit = true; return ht(p, t, ...a); };
    const before = me.cooldownUntil; atk(id, aim, courier); r.hitThing = ht;
    if (me.cooldownUntil === before) return;
    const s = { t: r.elapsed, a: aim, lt, req: r.elapsed - me.viewT, act: lt === null ? 0 : r.elapsed - lt, cap: r.elapsed - me.viewT >= C.NET_REWIND_MAX, hit, tgtRewound,
      selfSrv: { x: me.x, y: me.y }, foeNow: { x: foe.x, y: foe.y }, foeJudge: { x: rw.x, y: rw.y }, foeAtView: null as any, screen: null as any };
    swings.push(s); pendingShow.push(s);
  };
  const interp = new Interp(), pred = new Predictor();
  let snap: any = null, acc = 0, nextTick = 0;
  const foeTruth: { t: number; x: number; y: number }[] = [];
  const truthAt = (T: number) => { let a = foeTruth[0]; for (const e of foeTruth) { if (e.t > T) { const k = a && e.t > a.t ? (T - a.t) / (e.t - a.t) : 1; return { x: a.x + (e.x - a.x) * k, y: a.y + (e.y - a.y) * k }; } a = e; } return a; };
  for (let f = 0; now < SEC * 1000; f++) {
    now = f * FRAME;
    while (nextTick <= now) {
      while (up.q.length && up.q[0].at <= nextTick) { const e = up.q.shift()!.m; r.messages[e.k](fake, e.m); }
      // 敵
      if (r.elapsed >= fNext) { const dx = foe.x - me.x, dy = foe.y - me.y, d = Math.hypot(dx, dy); const cx = 1500 - foe.x, cy = 900 - foe.y; const ang = d > 70 ? Math.atan2(-dy, -dx) + (rnd() - .5) : Math.hypot(cx, cy) > 150 ? Math.atan2(cy, cx) + (rnd() - .5) : rnd() * Math.PI * 2; /* 部屋の真ん中（1500,900）から 150px 以内で */ fd = [Math.cos(ang), Math.sin(ang)]; fNext = r.elapsed + 0.25 + rnd() * 0.45; }
      foe.inputs.push({ seq: ++fseq, dx: fd[0], dy: fd[1] });
      const ql = me.inputs.length, ack0 = me.ack;
      const dt = (tickMs + (rnd() * 2 - 1) * tickJit) / 1000;
      r.tick(dt); nextTick += dt * 1000; ticks++;
      queue.push(ql); const n = me.ack - ack0; if (n === 0 && r.phase === 'playing') starve++; if (n >= 2) dbl++;
      for (let s = lastAck + 1; s <= me.ack; s++) { const e = sent.get(s); if (e) selfLag.push(nextTick - e.at); sent.delete(s); } lastAck = me.ack;
      foeTruth.push({ t: r.elapsed, x: foe.x, y: foe.y }); if (foeTruth.length > 200) foeTruth.shift();
      me.hp = 1e9; foe.hp = 1e9; me.alive = foe.alive = true; for (const b of r.bosses) b.hp = 1e9;
    }
    while (down.q.length && down.q[0].at <= now) {
      const e = down.q.shift()!.m; if (e.k === 'rp') { up.send({ k: 'rq', m: e.m }); continue; }
      snap = e.m;
      interp.push(snap.t, now, snap.players.filter((p: any) => p.id !== 'me'));
      const m = snap.players.find((p: any) => p.id === 'me');
      const h = pred.hist.find((e) => e.seq === m.ack);
      if (pred.init && h) { const d = Math.hypot(h.x - m.x, h.y - m.y); if (d >= C.NET_EPS) { corrections++; corrSum += d; corrMax = Math.max(corrMax, d); } }
      pred.reconcile(m.x, m.y, m.ack, m.spd, []);
    }
    if (!snap) continue;
    const m = snap.players.find((p: any) => p.id === 'me');
    // 自分の操作: 画面の敵へ向かい、30px 以内なら止まる
    const fv = interp.at('foe', now), self = pred.render(acc / STEP, FRAME);
    let k = [0, 0];
    if (fv) { const dx = fv.x - pred.x, dy = fv.y - pred.y, d = Math.hypot(dx, dy); if (d > 30) k = [dx / d, dy / d]; }
    acc += FRAME;
    while (acc >= STEP) { acc -= STEP; const rt = interp.renderTime(now); const i = pred.step(k[0], k[1], m.spd, [], m.alive && snap.phase === 'playing'); sent.set(i.seq, { at: now, self: { ...self }, rt }); up.send({ k: 'input', m: { ...i, rt } }); }
    // 斬撃がこの画面に出た時（その tick のスナップショットが届いた時）の、画面の自キャラと敵
    while (pendingShow.length && snap.t >= pendingShow[0].t) {
      const s = pendingShow.shift(); const fvv = interp.at('foe', now);
      s.screen = { self: { ...self }, foe: fvv && { x: fvv.x, y: fvv.y } };
      s.foeAtView = truthAt(s.t - s.req); // 画面の時刻（rt）の、サーバー上の本当の敵の位置
    }
  }
  // 斬撃（画面の自キャラの位置に、サーバーで決めた向き a で描く）に画面の敵が入っていたか
  const inArcScreen = (s: any) => { if (!s.screen?.foe) return false; const t = { k: 'p', o: foe, x: s.screen.foe.x, y: s.screen.foe.y, r: C.PLAYER_RADIUS }; return r.bodyCircles(t).some((q: any) => r.inArc(s.screen.self, q.x, q.y, q.r, s.a, C.ATTACK_RANGE, C.ATTACK_ARC)); };
  const sw = swings.filter((s) => s.screen && s.lt !== null); // 巻き戻しのある振り（最初の入力が届く前の振りは除く）
  const miss = sw.filter((s) => !s.hit), seenMiss = miss.filter(inArcScreen);
  const capS = sw.filter((s) => s.cap), freeS = sw.filter((s) => !s.cap);
  const err = (a: any[]) => a.map((s) => Math.hypot(s.foeJudge.x - s.foeAtView.x, s.foeJudge.y - s.foeAtView.y));
  const flee = sw.filter((s) => s.hit).map((s) => Math.hypot(s.foeNow.x - s.foeJudge.x, s.foeNow.y - s.foeJudge.y));
  const selfOff = sw.map((s) => Math.hypot(s.screen.self.x - s.selfSrv.x, s.screen.self.y - s.selfSrv.y));
  return {
    queue: mean(queue), starve, dbl, ticks, selfLag: mean(selfLag), selfLagP95: pct(selfLag, .95),
    swings: sw.length, req: mean(sw.map((s) => s.req * 1000)), reqMax: Math.max(...sw.map((s) => s.req * 1000).filter(Number.isFinite)), act: mean(sw.map((s) => s.act * 1000)),
    capped: capS.length, cutMean: mean(capS.map((s) => (s.req - s.act) * 1000)), cutMax: Math.max(0, ...capS.map((s) => (s.req - s.act) * 1000)),
    errCap: mean(err(capS)), errCapMax: Math.max(0, ...err(capS)), errFree: mean(err(freeS)),
    miss: miss.length, missCap: miss.filter((s) => s.cap).length, missTgtNow: miss.filter((s) => !s.tgtRewound).length, seenMiss: seenMiss.length,
    flee: mean(flee), fleeP95: pct(flee, .95), selfOff: mean(selfOff), corrections, corrMean: corrSum / Math.max(1, corrections), corrMax,
  };
}

const NETS = [['PC 往復40ms 揺れ±5', 20, 5], ['iPhone 往復50ms 揺れ±25', 25, 25], ['悪い回線 往復120ms 揺れ±50', 60, 50]] as const;
const TICKS = [['tick 50.0ms', 50, 0], ['tick 51.5ms±3（公開版の平均）', 51.5, 3]] as const;
const VARIANTS = [['今', {}], ['A NET_CATCHUP=1', { NET_CATCHUP: 1 }], ['A2 NET_CATCHUP=2', { NET_CATCHUP: 2 }], ['B NET_REWIND_MAX=0.45', { NET_REWIND_MAX: 0.45 }], ['C 巻き戻しで届く時だけ振る', { NET_REWIND_TGT: true }], ['A+C', { NET_CATCHUP: 1, NET_REWIND_TGT: true }], ['A2+C', { NET_CATCHUP: 2, NET_REWIND_TGT: true }]] as const;
const f = (v: number, d = 0) => Number.isFinite(v) ? v.toFixed(d) : '-';
for (const [tn, tm, tj] of TICKS) for (const [nn, lat, jit] of NETS) {
  console.log(`\n## ${nn} / ${tn} / ${SEC}秒`);
  console.log('| 案 | 入力待ち 平均 | 入力を送ってから処理まで（サーバー上の自分の遅れ）平均/p95 ms | 空の tick / 2つ処理 | 振り/当たり | 要求 平均/最大 ms | 実際 ms | 上限で切られた | 切られた分 平均/最大 ms | 判定位置と画面の敵の差 切られた時/切られない時 px | 空振り（うち切られた時/今の位置で狙った時） | 画面で斬撃に重なったのに空振り | 当たった時の相手の今の位置と判定位置の差 平均/p95 px | 斬撃が出た時の画面の自キャラとサーバーの自分の差 px | 自キャラの引き戻し 回/平均/最大 px |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [vn, v] of VARIANTS) {
    Object.assign(C, base, v);
    const x = run(lat, jit, tm, tj);
    console.log(`| ${vn} | ${f(x.queue, 2)} | ${f(x.selfLag)}/${f(x.selfLagP95)} | ${x.starve}/${x.dbl}（${x.ticks}tick） | ${x.swings}/${x.swings - x.miss} | ${f(x.req)}/${f(x.reqMax)} | ${f(x.act)} | ${x.capped}/${x.swings} | ${f(x.cutMean)}/${f(x.cutMax)} | ${f(x.errCap, 1)}（最大${f(x.errCapMax, 1)}）/${f(x.errFree, 1)} | ${x.miss}（${x.missCap}/${x.missTgtNow}） | ${x.seenMiss} | ${f(x.flee, 1)}/${f(x.fleeP95, 1)} | ${f(x.selfOff, 1)} | ${x.corrections}/${f(x.corrMean, 1)}/${f(x.corrMax, 1)} |`);
  }
}
Object.assign(C, base);
