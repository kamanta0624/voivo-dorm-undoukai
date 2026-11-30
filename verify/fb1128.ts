// fb1128 の確認（サーバー）: npx tsx verify/fb1128.ts（test:server に入れてある）
// 2 徳の上限・下限なし（スロットの確率は 0〜10 に収めた値）、3 全滅の反省時間、4 大将の反撃の対アシスト補正、1 倒せる相手のマークの判定
import { GameRoom } from '../src/server/GameRoom';
import { killMark, canKill } from '../src/server/killmark';
import { CONFIG as C, slotRate, penaltyRate, chanceRate, sevenRate } from '../src/shared/config';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };
const mk = (chars: string[][] = [['sayo'], ['sayo']]) => {
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
  Object.defineProperty(r, 'clients', { value: [] }); r.onCreate(); r.notice = () => {};
  chars.forEach((cs, t) => cs.forEach((c, i) => { r.addPlayer(`${t}${i}`, t, false); r.players.get(`${t}${i}`).char = c; }));
  r.startMatch(); r.beginPlay();
  r.bosses.forEach((b: any) => { b.x = -500; b.y = -500; }); r.materials = []; r.items = []; r.couriers = []; r.courierAt = 1e9;
  return r;
};

// 2. 徳
{
  const r = mk(), A = r.players.get('00');
  r.teams[0].toku = 0.5; for (let i = 0; i < 5; i++) r.addToku(0, A, 'ko');
  r.teams[1].toku = 9.5; for (let i = 0; i < 20; i++) r.addToku(1, null, 'material');
  ok('徳は 0 を下回る・10 を超える（上限・下限なし）', r.teams[0].toku < 0 && r.teams[1].toku > 10, { t0: r.teams[0].toku, t1: r.teams[1].toku });
  const same = (f: (v: number) => number) => f(-7) === f(0) && f(25) === f(10) && f(5) !== undefined;
  ok('スロットの確率は 0〜10 に収めた徳で決まる（当たり・罰・7。チャンスは 0〜20。fb1130 K2）', same(slotRate) && same(penaltyRate) && chanceRate(-7) === chanceRate(0) && chanceRate(25) === chanceRate(20) && same(sevenRate), { win: [slotRate(-7), slotRate(0), slotRate(25), slotRate(10)] });
}

// 3. 全滅
{
  const r = mk([['sayo', 'metan'], ['sayo', 'metan']]), sent: any[] = [];
  r.clients.push({ sessionId: 'x', send: (t: string, m: any) => { if (t === 'wipe') sent.push(m); } });
  const [a, b] = ['00', '01'].map((id) => r.players.get(id)), bots = [...r.players.values()].filter((p: any) => p.team === 0 && p.bot && !p.assist);
  for (const p of bots) r.damagePlayer(p, 1e9, null);
  r.damagePlayer(a, 1e9, null);
  const before = b.respawnTotal; // まだ1人生きている: 全滅でない
  ok('全滅でない時は今のまま（反省時間は足さない）', !r.teams[0].wipe && !a.wiped, { a: a.respawnTotal });
  const t0 = [a, ...bots].map((p: any) => p.respawnAt);
  r.damagePlayer(b, 1e9, null);
  const all = [a, b, ...bots];
  ok(`全滅: 全員の復活に +${C.WIPE.sec}秒（Bot も）`, all.every((p: any) => p.wiped) && [a, ...bots].every((p: any, i: number) => Math.abs(p.respawnAt - t0[i] - C.WIPE.sec) < 1e-9) && Math.abs(b.respawnTotal - (before + C.WIPE.sec)) < 1e-6 || Math.abs(b.respawnAt - (r.now + b.respawnTotal)) < 1e-9, { wipe: r.teams[0].wipe });
  const w = r.teams[0].wipe;
  r.now = w.from - 0.01; let k0 = r.teams[0].toku; r.addToku(0, null, 'material'); const before1 = r.teams[0].toku - k0;
  r.now = w.from + 0.01; k0 = r.teams[0].toku; r.addToku(0, null, 'material'); const half = r.teams[0].toku - k0;
  k0 = r.teams[0].toku; r.addToku(0, null, 'wall'); const minus = r.teams[0].toku - k0;
  r.now = w.until + 0.01; k0 = r.teams[0].toku; r.addToku(0, null, 'material'); const after = r.teams[0].toku - k0;
  ok(`足した時間の間だけ、徳の増える量が ${C.WIPE.gain} 倍（減る量はそのまま）`, Math.abs(half - C.TOKU.material * C.WIPE.gain) < 1e-9 && Math.abs(before1 - C.TOKU.material) < 1e-9 && Math.abs(after - C.TOKU.material) < 1e-9 && Math.abs(minus - C.TOKU.wall) < 1e-9, { before1, half, after, minus });
  ok('相手の陣営は今のまま', !r.teams[1].wipe);
  ok('全滅の時に全員へ wipe（全滅した陣営）を1回送る（F8 の表示用）', sent.length === 1 && sent[0].team === 0, sent);
  const r2 = mk([['sayo'], ['sayo']]), x = r2.players.get('00'), as = r2.summonAssist(0, 1, 'kurono');
  for (const p of [...r2.players.values()].filter((q: any) => q.team === 0 && !q.assist)) r2.damagePlayer(p, 1e9, null);
  ok('アシストが生きていても、プレイヤーと Bot が全員倒れたら全滅', as.alive && x.wiped && !!r2.teams[0].wipe);
}

// 4. 大将の反撃の対アシスト補正
{
  const r = mk(), boss = r.bosses[1], as = r.summonAssist(0, 1, 'kurono');
  Object.assign(boss, { x: 1500, y: 900, cooldownUntil: 0, moved: false }); Object.assign(as, { x: 1560, y: 900 }); r.walls = [];
  as.hp = 1e9; boss.dmgAtBase = -1e9; // 倒れない・拠点移動しない
  const hits: number[] = [], hit = () => { const h0 = as.hp; boss.cooldownUntil = 0; boss.target = as.id; r.updateBosses(); hits.push(h0 - as.hp); };
  hit(); const base = hits[0];
  r.damageBoss(boss, C.BOSS_HP * C.TOWER_COUNTER.from - 1, as); hit();
  r.damageBoss(boss, 1, as); hit(); hit(); hit();
  const k = hits.map((h) => Math.round((h / base) * 100) / 100);
  const near = (x: number, y: number) => Math.abs(x - y) <= 0.03; // HP は整数に丸めて減る
  ok('アシストが大将に最大HPの10%を与えるまでは補正なし、届いたら反撃ごとに 1.2・1.4・1.6（足し算）', near(k[0], 1) && near(k[1], 1) && near(k[2], 1.2) && near(k[3], 1.4) && near(k[4], 1.6), { k });
  r.players.delete(as.id); const as2 = r.summonAssist(0, 1, 'kurono'); Object.assign(as2, { x: 1560, y: 900, hp: 1e9 });
  const h0 = as2.hp; boss.cooldownUntil = 0; boss.target = as2.id; r.updateBosses();
  ok('次に出たアシストは 0 から数える', Math.round(((h0 - as2.hp) / base) * 100) / 100 === 1 && as2.towerDmg === 0);
}

// 1. 倒せる相手のマーク
{
  const r = mk([['sayo'], ['sayo']]), A = r.players.get('00'), B = r.players.get('10');
  Object.assign(A, { x: 1500, y: 900 }); Object.assign(B, { x: 1530, y: 900 });
  const sk = Math.round(12 * 4 * C.DAMAGE_MULT), aa3 = 3 * Math.round(33.6 * C.DAMAGE_MULT), k = Math.max(sk, aa3); // 小夜: 技1発（4回分）・通常攻撃3回。倒せる HP の上限は大きい方
  const set = (a: number, b: number) => { A.hp = a; B.hp = b; return killMark(r, A, B); };
  const m = [set(k + 1, k + 1), set(k + 1, k), set(k, k + 1), set(k, k)];
  ok(`4種: お互いに倒せない・倒せる・倒される・お互いに（小夜: 技1発 ${sk}・通常攻撃3回 ${aa3}）`, m.join() === '0,1,2,3', { m });
  B.hp = k; B.st.inv = { until: Infinity, invincible: true };
  ok('無敵の相手は倒せない', !canKill(r, A, B)); delete B.st.inv;
  B.hp = 1e4; B.st.cloak = { until: Infinity, fragile: true };
  ok('被弾で即死の相手（ひまりの透明化）は倒せる', canKill(r, A, B)); delete B.st.cloak;
  A.hp = 84; B.hp = k + 20; const before = canKill(r, A, B);
  r.giveUlt(A, 3); Object.assign(A.ult, { pending: false }); const after = canKill(r, A, B);
  ok('パワーアップすると倒せるようになる（今の強化で毎回計算）', !before && after, { before, after });
  const bHp = B.hp; B.hp = 1e4; r.giveUlt(B, 0); Object.assign(B.ult, { pending: false }); B.hp = Math.min(bHp, 10);
  ok('パワーアップ中の相手は今の HP（シールド）だけで判定', canKill(r, A, B));
}

// tune8b 1章: アシストの最大HP（fb1128 の4と同じタグで出す）
{
  const r = mk(), hp = [0, 1, 2, 3].map((tier) => { const a = r.summonAssist(0, tier, 'kurono'); const v = r.maxHp(a); r.players.delete(a.id); return v; });
  const base = C.PLAYER_HP * C.ASSIST.hp, want = [0.49, 0.7, 0.98, 0.98].map((k) => base * k);
  const ri = r.summonAssist(1, 3, 'ritsu'), riHp = r.maxHp(ri);
  ok('tune8b: アシストの最大HPは ★〜★★★★ で 0.49・0.7・0.98・0.98 倍、波音リツはさらに 1.6 倍', hp.every((v, i) => Math.abs(v - want[i]) < 1e-9) && Math.abs(riHp - base * 0.98 * 1.6) < 1e-9, { hp, riHp });
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
