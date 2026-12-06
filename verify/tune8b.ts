// tune8b の確認（サーバー）: npx tsx verify/tune8b.ts（test:server に入れてある）
// 2 パワーアップの作り直し、3 リコールと復帰の無敵、防衛（R4〜R6）（1章のアシストの HP は verify/fb1128.ts）
import { GameRoom } from '../src/server/GameRoom';
import { CONFIG as C } from '../src/shared/config';
import { aaMode, aaRange, eyeRadius, visionRadius, CHARS } from '../src/shared/chars';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };
const mk = (chars: string[][] = [['sayo'], ['sayo']]) => {
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
  Object.defineProperty(r, 'clients', { value: [] }); r.onCreate(); r.notice = () => {};
  chars.forEach((cs, t) => cs.forEach((c, i) => { r.addPlayer(`${t}${i}`, t, false); r.players.get(`${t}${i}`).char = c; }));
  r.startMatch(); r.beginPlay();
  r.bosses.forEach((b: any) => { b.x = -500; b.y = -500; }); r.materials = []; r.items = []; r.couriers = []; r.courierAt = 1e9;
  for (const p of r.players.values()) { p.st = {}; p.hp = r.maxHp(p); } // 開始の無敵（復帰扱い）は外して測る
  return r;
};
const power = (r: any, p: any, tier: number) => { p.ult = { tier, until: r.now + 1e6, pending: false }; };
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e;

// 2. パワーアップ
{
  const rows: any[] = []; let good = true, aa0 = 0;
  for (const ch of ['sayo', 'kiritan']) for (let t = -1; t < 4; t++) {
    const r = mk([[ch], ['metan']]), A = r.players.get('00'), B = r.players.get('10');
    Object.assign(A, { x: 1500, y: 900, face: 0 }); Object.assign(B, { x: 1530, y: 900 }); B.st.stage = { until: Infinity, lock: true, noAttack: true, noSkill: true };
    if (t >= 0) power(r, A, t);
    const hpK = t < 0 ? 1 : C.POWER_UP.hp[t], atkK = t < 0 ? 1 : C.POWER_UP.atk[t], rk = t < 0 ? 1 : C.POWER_UP.range, ck = t < 0 ? 1 : C.POWER_UP.cd;
    const m0 = aaMode(ch, 30);
    const shots0 = r.shots.length; A.tgt = { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }; B.hp = 1e6; r.attack('00', 0);
    const shot = r.shots.length > shots0 ? r.shots[r.shots.length - 1] : null;
    if (shot) { shot.x = B.x; shot.y = B.y - 10; for (let i = 0; i < 5 && B.hp === 1e6; i++) r.updateShots?.(0.02); }
    const aa = 1e6 - B.hp; if (t < 0) aa0 = aa;
    const row = { ch, t, hp: r.maxHp(A), aa, kind: shot ? 'shot' : 'melee', range: r.atkRange(A), cd: r.atkCooldown(A), eye: eyeRadius(ch, null, false, r.powered(A)) };
    const want = { hp: CHARS[ch].stat.hp * hpK, aa: aa0 * atkK, kind: m0.kind === 'shot' ? 'shot' : 'melee', range: aaRange(ch) * rk, cd: m0.cd * ck, eye: visionRadius(ch) * (t < 0 ? 1 : C.POWER_UP.vision) };
    const g = near(row.hp, want.hp) && Math.abs(row.aa - want.aa) <= 1.5 && row.kind === want.kind && near(row.range, want.range) && near(row.cd, want.cd) && near(row.eye, want.eye);
    if (!g) { good = false; console.log('  want', JSON.stringify(want)); }
    rows.push(row);
  }
  ok('パワーアップ（強さ 1・2・3・MAX）: 最大HP×1.1・1.3・1.5・1.75、通常攻撃×1.3・1.55・1.85・2.3、射程×1.2・視界×1.2・間隔×0.8。通常攻撃の種類（近接／弾）は変わらない', good, rows);
  // 技の威力にも掛かる（技の当たりは hitThing を通る。技1回分のダメージ 100 で比べる）
  const sk = (t: number) => {
    const r = mk([['sayo'], ['metan']]), A = r.players.get('00'), B = r.players.get('10'); B.hp = 1e6;
    if (t >= 0) power(r, A, t);
    r.hitThing(A, { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }, 100);
    return 1e6 - B.hp;
  };
  const sks = [-1, 0, 1, 2, 3].map(sk);
  ok(`技の威力もパワーアップの倍率（技1回分 100 → なし・1・2・3・MAX で ${sks.join('・')}）`, sks.every((v, i) => Math.abs(v - sks[0] * (i ? C.POWER_UP.atk[i - 1] : 1)) <= 1), { sks });
  // 弾の威力は撃った時点の状態で決まる（R3）: パワーアップ MAX で撃ち、当たる前に解けても MAX の威力
  {
    const shotDmg = (endBefore: boolean) => {
      const r = mk([['kiritan'], ['metan']]), A = r.players.get('00'), B = r.players.get('10');
      Object.assign(A, { x: 1500, y: 900, face: 0 }); Object.assign(B, { x: 1600, y: 900, hp: 1e6 }); B.st.stage = { until: Infinity, lock: true, noAttack: true, noSkill: true };
      power(r, A, 3); A.tgt = { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }; r.attack('00', 0);
      if (endBefore) A.ult = null;
      const s = r.shots[r.shots.length - 1]; s.x = B.x; s.y = B.y - 10; for (let i = 0; i < 5 && B.hp === 1e6; i++) r.updateShots(0.02);
      return 1e6 - B.hp;
    };
    const keep = shotDmg(false), ended = shotDmg(true);
    ok(`弾の威力は撃った時点の状態（MAX で撃って当たる前に解けても ${ended}、解けない時 ${keep}）`, keep > 0 && ended === keep, { keep, ended });
  }
  const r = mk(); const A = r.players.get('00'); power(r, A, 0);
  ok('移動速度・受けるダメージはパワーアップで変わらない（形態の speed・def は無い）', near(r.speedOf(A), CHARS.sayo.stat.speed * C.SPRINT.mult * C.MOVE_SCALE) && near(r.cutDmg(A, 100, false), 100) && !('ULT_FORMS' in C));
}

// 3. リコールと復帰
{
  const recallAt = (powered: boolean) => {
    const r = mk(), A = r.players.get('00'); Object.assign(A, { x: 1500, y: 900 });
    if (powered) power(r, A, 0);
    A.recallAt = r.now; A.qAt = r.now; let done: number | null = null;
    for (let i = 0; i < 80 && done === null; i++) { r.now += 0.05; r.updatePlayers(0.05); if (A.recallAt === null) done = Math.round(r.now * 100) / 100; }
    return { r, A, done };
  };
  const n = recallAt(false), u = recallAt(true);
  ok(`リコールの溜め: 通常 ${C.RECALL_HOLD}秒・パワーアップ中 ${C.RECALL_HOLD_ULT}秒`, near(n.done!, C.RECALL_HOLD, 0.051) && near(u.done!, C.RECALL_HOLD_ULT, 0.051), { normal: n.done, ult: u.done });
  const safeLen = (x: any) => Math.round((x.A.st.safe?.until - x.r.now) * 100) / 100;
  ok(`リコール成功の後の無敵: 通常 ${C.SAFE.recall}秒・パワーアップ中 ${C.SAFE.recallUlt}秒`, near(safeLen(n), C.SAFE.recall, 0.01) && near(safeLen(u), C.SAFE.recallUlt, 0.01), { normal: safeLen(n), ult: safeLen(u) });
  const { r, A } = n, sp0 = CHARS.sayo.stat.speed * C.MOVE_SCALE, hp0 = A.hp; // role1: 全体の移動×0.95（疾走は交戦なしの時だけ）
  r.damagePlayer(A, 50, null);
  ok(`無敵の間は被弾しても HP が減らず、移動速度は ×${C.SAFE.speed}`, A.hp === hp0 && near(r.speedOf(A), sp0 * C.SAFE.speed * (r.sprint(A) ? C.SPRINT.mult : 1)), { hp: A.hp, sp: r.speedOf(A) });
  A.cooldownUntil = 0; A.tgt = null; r.attack('00', 0); const atk = A.cooldownUntil > r.now;
  A.skillReadyAt = 0; r.skill('00'); const skl = A.skillReadyAt > r.now;
  ok('無敵の間も通常攻撃・技が出る', atk && skl, { atk, skl });
  r.now = A.st.safe.until + 0.01; r.damagePlayer(A, 10, null);
  ok('時間切れで元に戻る（被弾で減る・速度は元）', A.hp < hp0 && near(r.speedOf(A), sp0) && !r.sprint(A), { hp: A.hp });
  const B = r.players.get('10'); r.damagePlayer(B, 1e9, null); r.now = B.respawnAt; r.respawn(B);
  ok(`撃破から復帰した後の無敵: ${C.SAFE.respawn}秒（被弾しても減らない）`, near(B.st.safe.until - r.now, C.SAFE.respawn) && (r.damagePlayer(B, 50, null), B.hp === r.maxHp(B)));
}

// 技で置く物の威力も置いた時の状態（R6）: ユーレイちゃんの光弾を MAX で置き、当たる前に解けても MAX の威力
{
  const entDmg = (endBefore: boolean) => {
    const r = mk([['yurei'], ['metan']]), A = r.players.get('00'), B = r.players.get('10');
    Object.assign(A, { x: 500, y: 150, face: 0 }); Object.assign(B, { x: 640, y: 150, hp: 1e6 }); B.st.stage = { until: Infinity, lock: true, noAttack: true, noSkill: true };
    r.noAuto.add('00'); power(r, A, 3); A.skillReadyAt = 0; r.skill('00', 0);
    if (endBefore) A.ult = null;
    for (let i = 0; i < 40 && B.hp === 1e6; i++) { r.now += 0.05; r.updateEnts(0.05); }
    return 1e6 - B.hp;
  };
  const keep = entDmg(false), ended = entDmg(true);
  ok(`技で置く物の威力は置いた時の状態（ユーレイちゃんの光弾: MAX で置いて当たる前に解けても ${ended}、解けない時 ${keep}）`, keep > 0 && ended === keep, { keep, ended });
}

// 防衛（R4〜R6）
{
  const at = (r: any, base: number) => { const b = r.bosses[0]; b.base = base; Object.assign(b, r.bases[0][base]); return b; };
  const r = mk([['sayo'], ['metan']]); r.setBossRooms(['bath', 'library', 'svcC']);
  const A = r.players.get('00'), put = (x: number, y: number) => { Object.assign(A, { x, y }); return r.defending(A); };
  let b = at(r, 0); // bath（前室）
  const bath = r.homes[0][0];
  const d = { in119: put(b.x + 119, b.y), out121: put(b.x, b.y + 121) /* bath の下（廊下） */, bathEdge: put(bath.x + 4, bath.y + 4), study: put(b.x, b.y - 121) };
  ok(`大将が bath（前室）: 距離120の内は付く・外は付かない、bath の内側は付く、上の広い部屋（道場）は距離120の外なら付かない`, d.in119 && !d.out121 && Math.hypot(bath.x + 4 - b.x, bath.y + 4 - b.y) > 120 && d.bathEdge && !d.study, { ...d, bath });
  b = at(r, 1); const lib = r.homes[0][1];
  const e = { corner: put(lib.x + 8, lib.y + 8), outside: put(lib.x - 40, lib.y + 8) };
  ok('大将が library: 部屋の内側なら距離120の外でも付く、部屋の外（距離120の外）は付かない', e.corner && Math.hypot(lib.x + 8 - b.x, lib.y + 8 - b.y) > 120 && !e.outside && Math.hypot(lib.x - 40 - b.x, lib.y + 8 - b.y) > 120, e);
  A.bot = true; const bot = put(b.x, b.y + 10); A.bot = false;
  const as = r.summonAssist(0, 1, 'kurono'); Object.assign(as, { x: b.x, y: b.y + 10 });
  ok('Bot にも付く。アシストには付かない', bot && !r.defending(as));
  // 倒した時の徳・悪行
  const ko = (def: boolean, wanted: boolean) => {
    const r = mk([['sayo'], ['metan']]); r.setBossRooms(['bath', 'library', 'svcC']);
    const A = r.players.get('00'), B = r.players.get('10'), b = at(r, 1);
    Object.assign(A, def ? { x: b.x, y: b.y } : { x: 1552, y: 900 }); Object.assign(B, { x: A.x + 20, y: A.y, hp: 1 });
    if (wanted) r.teams[1].wanted = B.id;
    const k0 = r.teams[0].toku, bad0 = A.bad;
    r.hitThing(A, { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }, 50);
    return { dead: !B.alive, toku: Math.round((r.teams[0].toku - k0) * 100) / 100, bad: Math.round((A.bad - bad0) * 100) / 100 };
  };
  const k = { none: ko(false, false), def: ko(true, false), defWanted: ko(true, true) };
  const h = C.TOKU.hit, eq = (a: number, b: number) => Math.abs(a - b) < 1e-6; // 当てた分（hit）の徳・悪行は防衛と関係なく今のまま
  ok(`防衛ありで倒すと徳 ${C.TOKU.ko} と悪行 +${-C.TOKU.ko} が無い（当てた分 ${h} は今のまま）。指名手配犯なら +${C.TOKU.wantedKo} は入る`, k.none.dead && eq(k.none.toku, C.TOKU.ko + h) && eq(k.none.bad, -C.TOKU.ko - h) && k.def.dead && eq(k.def.toku, h) && eq(k.def.bad, -h) && eq(k.defWanted.toku, C.TOKU.wantedKo + h), k);
  // 弾・技で置く物: 撃った時（置いた時）の居場所で決まる。大将の部屋を入れ替えて「撃った時は防衛あり→当たる時は無し」とその逆を作る
  const shotKo = (char: string, defAtFire: boolean) => {
    const r = mk([[char], ['metan']]); r.setBossRooms(['bath', 'library', 'svcC']);
    const A = r.players.get('00'), B = r.players.get('10');
    Object.assign(A, { x: 500, y: 150, face: 0 }); Object.assign(B, { x: char === 'yurei' ? 640 : 680, y: 150, hp: 1 }); B.st.stage = { until: Infinity, lock: true, noAttack: true, noSkill: true };
    r.noAuto.add('00'); at(r, defAtFire ? 1 : 0);
    const was = r.defending(A), k0 = r.teams[0].toku;
    if (char === 'yurei') { A.skillReadyAt = 0; r.skill('00', 0); } else { A.tgt = { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }; r.attack('00', 0); }
    at(r, defAtFire ? 0 : 1); const now = r.defending(A); // 当たる前に防衛の有無が入れ替わる
    for (let i = 0; i < 60 && B.alive; i++) { r.now += 0.05; r.updateShots(0.05); r.updateEnts(0.05); }
    return { was, now, dead: !B.alive, toku: Math.round((r.teams[0].toku - k0) * 100) / 100 };
  };
  const sh = { shotIn: shotKo('kiritan', true), shotOut: shotKo('kiritan', false), entIn: shotKo('yurei', true), entOut: shotKo('yurei', false) };
  ok('弾・技で置く物で倒した時の防衛は撃った時（置いた時）の居場所: 部屋から撃って当たる前に外れても有効、外から撃って当たる前に入っても無効', Object.values(sh).every((x) => x.dead && x.was !== x.now) && Math.abs(sh.shotIn.toku - C.TOKU.hit) < 1e-6 && Math.abs(sh.entIn.toku - C.TOKU.hit) < 1e-6 && Math.abs(sh.shotOut.toku - C.TOKU.ko - C.TOKU.hit) < 1e-6 && Math.abs(sh.entOut.toku - C.TOKU.ko - C.TOKU.hit) < 1e-6, sh);
  // guard2: 範囲を出ても DEFENSE.linger 秒は残る（範囲に居た最後の tick から）。過ぎたら普通に徳の減少・悪行
  const lingerKo = (after: number) => {
    const r = mk([['sayo'], ['metan']]); r.setBossRooms(['bath', 'library', 'svcC']);
    const A = r.players.get('00'), B = r.players.get('10'), b = at(r, 1);
    Object.assign(A, { x: b.x, y: b.y }); r.updatePlayers(0); // 範囲の中
    Object.assign(A, { x: 1552, y: 900 }); const out = r.inDefense(A);
    r.now += after; Object.assign(B, { x: A.x + 20, y: A.y, hp: 1 });
    const k0 = r.teams[0].toku, bad0 = A.bad, def = r.defending(A);
    r.hitThing(A, { k: 'p', o: B, x: B.x, y: B.y, r: C.PLAYER_RADIUS }, 50);
    return { out: !out, def, dead: !B.alive, toku: Math.round((r.teams[0].toku - k0) * 100) / 100, bad: Math.round((A.bad - bad0) * 100) / 100 };
  };
  const L = C.DEFENSE.linger, g = { in: lingerKo(L - 0.1), after: lingerKo(L + 0.1) };
  ok(`範囲を出て ${L} 秒以内の撃破は徳の減少・悪行の増加なし、${L} 秒を過ぎたら普通にある（guard2）`, g.in.out && g.in.def && g.in.dead && eq(g.in.toku, h) && eq(g.in.bad, -h) && g.after.out && !g.after.def && g.after.dead && eq(g.after.toku, C.TOKU.ko + h) && eq(g.after.bad, -C.TOKU.ko - h), g);
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
