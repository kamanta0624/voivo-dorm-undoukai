// tune8b の確認（サーバー）: npx tsx verify/tune8b.ts（test:server に入れてある）
// 2 パワーアップの作り直し、3 リコールと復帰の無敵、4 徳の箱はピンクだけ、5 強襲！（1章のアシストの HP は verify/fb1128.ts）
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
  const r = mk(); const A = r.players.get('00'); power(r, A, 0);
  ok('移動速度・受けるダメージはパワーアップで変わらない（形態の speed・def は無い）', near(r.speedOf(A), CHARS.sayo.stat.speed) && near(r.cutDmg(A, 100, false), 100) && !('ULT_FORMS' in C));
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
  const { r, A } = n, sp0 = CHARS.sayo.stat.speed, hp0 = A.hp;
  r.damagePlayer(A, 50, null);
  ok(`無敵の間は被弾しても HP が減らず、移動速度は ×${C.SAFE.speed}`, A.hp === hp0 && near(r.speedOf(A), sp0 * C.SAFE.speed), { hp: A.hp, sp: r.speedOf(A) });
  A.cooldownUntil = 0; A.tgt = null; r.attack('00', 0); const atk = A.cooldownUntil > r.now;
  A.skillReadyAt = 0; r.skill('00'); const skl = A.skillReadyAt > r.now;
  ok('無敵の間も通常攻撃・技が出る', atk && skl, { atk, skl });
  r.now = A.st.safe.until + 0.01; r.damagePlayer(A, 10, null);
  ok('時間切れで元に戻る（被弾で減る・速度は元）', A.hp < hp0 && near(r.speedOf(A), sp0), { hp: A.hp });
  const B = r.players.get('10'); r.damagePlayer(B, 1e9, null); r.now = B.respawnAt; r.respawn(B);
  ok(`撃破から復帰した後の無敵: ${C.SAFE.respawn}秒（被弾しても減らない）`, near(B.st.safe.until - r.now, C.SAFE.respawn) && (r.damagePlayer(B, 50, null), B.hp === r.maxHp(B)));
}

// 4. 徳の箱
{
  const r = mk(); r.materials = [];
  for (let i = 0; i < 300; i++) { r.spawnMaterial(); if (r.materials.length > 40) r.materials = []; }
  const all: any[] = []; r.materials = []; for (let i = 0; i < 40; i++) { r.spawnMaterial(); all.push(r.materials[r.materials.length - 1]); }
  ok(`資材はすべて裏側のピンク（${C.TOKU.materialBack}）。黄色（手前の部屋）は出ない`, all.every((m) => m?.hi) && C.MATERIAL_BACK === 1, { n: all.length, hi: all.filter((m) => m?.hi).length });
}

// 5. 強襲！
{
  const ko = (raid: boolean, wanted: boolean) => {
    const r = mk(), A = r.players.get('00'), B = r.players.get('10');
    if (raid) r.damageBoss(r.bosses[0], 1, B); // B（陣営1）が敵（陣営0）の大将に当てる
    if (wanted) r.teams[1].wanted = B.id;
    const k0 = r.teams[0].toku, on = r.raiding(B); r.damagePlayer(B, 1e9, A.id);
    return { on, d: Math.round((r.teams[0].toku - k0) * 100) / 100, after: r.raiding(B) };
  };
  const a = ko(false, false), b = ko(true, false), c = ko(true, true), d = ko(false, true);
  ok(`強襲のキャラを倒すと徳は減らない（付いていない ${a.d}・強襲 ${b.d}・強襲＋手配 ${c.d}・手配 ${d.d}）。撃破で消える`, a.d === C.TOKU.ko && b.on && b.d === 0 && c.d === C.TOKU.wantedKo && d.d === C.TOKU.wantedKo && !b.after, { a, b, c, d });
  const r = mk(), B = r.players.get('10'); r.damageBoss(r.bosses[0], 1, B);
  r.now += C.RAID.sec - 0.01; const still = r.raiding(B); r.damageBoss(r.bosses[0], 1, B); r.now += C.RAID.sec - 0.01; const again = r.raiding(B); r.now += 0.02; const gone = !r.raiding(B);
  ok(`強襲は最後に大将へ当ててから ${C.RAID.sec}秒で消える（当て直すと延びる）`, still && again && gone);
  const as = r.summonAssist(1, 1, 'kurono'); r.damageBoss(r.bosses[0], 1, as);
  ok('アシストには付かない', !r.raiding(as));
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
