// voiceplay1 の確認（サーバー）: npx tsx verify/voiceplay1.ts（test:server に入れてある）
// キャラボイス 'vo' の送り先（技・AA・復活も）: 自キャラ・自キャラ単独の視界（壁で遮る）に見えるキャラだけ、倒した側 → 倒された側の順、距離 d、観戦者は実況追従のフォーカス、決着の止め・勝ち負け
import { GameRoom } from '../src/server/GameRoom';
import { visionRadius } from '../src/shared/chars';
import { CONFIG as C } from '../src/shared/config';
import { HANDLERS } from '../src/server/messages';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };
const mk = () => {
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
  Object.defineProperty(r, 'clients', { value: [] }); r.onCreate(); r.notice = () => {};
  [['sayo', 'metan'], ['sayo', 'metan']].forEach((cs, t) => cs.forEach((c, i) => { r.addPlayer(`${t}${i}`, t, false); r.players.get(`${t}${i}`).char = c; }));
  r.startMatch(); r.beginPlay();
  r.bosses.forEach((b: any) => { b.x = -500; b.y = -500; }); r.materials = []; r.items = []; r.couriers = []; r.courierAt = 1e9;
  const got: Record<string, any[]> = {};
  for (const id of ['00', '01', '10', '11', 'spec']) { got[id] = []; r.clients.push({ sessionId: 's' + id, send: (t: string, m: any) => { if (t === 'vo') got[id].push(m); } }); if (id !== 'spec') r.owners.set('s' + id, id); }
  for (const p of r.players.values()) if (!['00', '01', '10', '11'].includes(p.id)) { p.x = -9000; p.y = -9000; } // Bot・アシストは遠くへ
  return { r, got, P: (id: string) => r.players.get(id) };
};
const R = visionRadius('sayo'), far = (p: any) => { p.x = -5000; p.y = -5000; };
// 壁を挟まずに見通せる場所（視界の判定と同じ壁）を探す
const open = (r: any) => { for (let y = 100; y < 2000; y += 20) for (let x = 100; x < 3000; x += 20) { if (r.seeWalls.every((w: any) => x + R * 1.3 < w.x || x - 40 > w.x + w.w || y + 40 < w.y || y - 40 > w.y + w.h)) return { x, y }; } throw new Error('no open'); };

{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); Object.assign(P('10'), { x: o.x + R * 0.5, y: o.y }); far(P('01')); far(P('11'));
  r.damagePlayer(P('10'), 1e9, '00');
  ok('倒した本人: 自分の撃破ボイス → 相手の倒されたボイスの順（self・d）', got['00'].map((m) => m.ev).join() === 'kill,koed' && got['00'][0].self && got['00'][0].d === 0 && !got['00'][1].self && Math.abs(got['00'][1].d - 0.5) < 0.05, got['00']);
  ok('倒された本人: 相手の撃破ボイス → 自分の倒されたボイス', got['10'].map((m) => m.ev).join() === 'kill,koed' && got['10'][1].self, got['10']);
  ok('視界の外の味方・敵には送らない（陣営の視界は使わない）', got['01'].length === 0 && got['11'].length === 0, { a: got['01'], b: got['11'] });
  ok('観戦者（実況追従以外）には送らない', got['spec'].length === 0);
}
{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); Object.assign(P('10'), { x: o.x + R * 1.2, y: o.y }); Object.assign(P('01'), { x: o.x + R * 1.0, y: o.y }); far(P('11'));
  r.damagePlayer(P('10'), 1e9, '01');
  ok('自キャラの視界の外の撃破は聞こえない／視界内の味方の撃破だけ聞こえる（d は距離）', got['00'].map((m) => m.ev).join() === 'kill' && got['00'][0].d > 0.9, got['00']);
}
{
  const { r, got, P } = mk();
  const w = r.seeWalls.find((w: any) => w.w <= 60 && w.h >= 100);
  Object.assign(P('00'), { x: w.x - 30, y: w.y + w.h / 2 }); Object.assign(P('10'), { x: w.x + w.w + 30, y: w.y + w.h / 2 }); Object.assign(P('11'), { x: w.x + w.w + 30, y: w.y + w.h / 2 + 10 }); far(P('01'));
  r.damagePlayer(P('10'), 1e9, '11');
  ok('壁の向こうは聞こえない（距離は視界の内）', Math.hypot(P('10').x - P('00').x, P('10').y - P('00').y) < R && got['00'].length === 0, { got: got['00'], w });
}
{
  const { r, got, P } = mk(), o = open(r);
  r.specView.set('sspec', 'focus'); r.cm.focus = '01';
  Object.assign(P('01'), o); Object.assign(P('10'), { x: o.x + 30, y: o.y }); far(P('00')); far(P('11'));
  r.damagePlayer(P('10'), 1e9, '01');
  ok('観戦者（実況追従）はフォーカスのキャラの視点', got['spec'].map((m) => m.ev).join() === 'kill,koed' && !got['spec'][0].self, got['spec']);
}
{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); far(P('01')); far(P('10')); far(P('11'));
  r.startFinale(0, 'boss', P('01'));
  for (let i = 0; i < 400 && r.phase === 'finale'; i++) r.updateFinale(0.05);
  const evs = (id: string) => got[id].map((m) => `${m.ev}${m.self ? '*' : ''}`).join();
  ok('決着: 止めのキャラの勝ちボイスは全員に（本人は self）→ 自キャラの勝ち・負け（止めの本人は言わない）', evs('00') === 'win,win*' && evs('01') === 'win*' && evs('10') === 'win,lose*' && evs('spec') === 'win', { a: evs('00'), b: evs('01'), c: evs('10'), s: evs('spec') });
}
{
  const { r, got, P } = mk();
  r.startFinale(1, 'timeout', null);
  for (let i = 0; i < 400 && r.phase === 'finale'; i++) r.updateFinale(0.05);
  ok('時間切れ: 自キャラの勝ち・負けだけ', got['00'].map((m) => m.ev).join() === 'lose' && got['10'].map((m) => m.ev).join() === 'win' && got['spec'].length === 0, { a: got['00'], c: got['10'] });
}

{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); Object.assign(P('01'), { x: o.x + R * 0.5, y: o.y }); far(P('10')); far(P('11'));
  const A = P('00');
  r.attack('00'); A.cooldownUntil = 0; r.now += 1; r.attack('00'); A.cooldownUntil = 0; r.now += C.VO.aaEvery; r.attack('00');
  ok(`AAボイス: 同じキャラは ${C.VO.aaEvery}秒に1回まで`, got['00'].filter((m) => m.ev === 'aa').length === 2 && got['01'].filter((m) => m.ev === 'aa').length === 2, { a: got['00'], b: got['01'] });
  r.skill('00');
  ok('技ボイス: 自キャラ・視界内の味方へ', got['00'].some((m) => m.ev === 'skill' && m.self) && got['01'].some((m) => m.ev === 'skill' && !m.self), { a: got['00'].map((m) => m.ev), b: got['01'].map((m) => m.ev) });
  r.damagePlayer(P('10'), 1e9, null); got['10'].length = 0; got['00'].length = 0; r.respawn(P('10'));
  ok('復活ボイス: 本人へ（視界外の敵には送らない）', got['10'].some((m) => m.ev === 'respawn' && m.self) && !got['00'].some((m) => m.ev === 'respawn'), { c: got['10'], a: got['00'] });
}

{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); Object.assign(P('01'), { x: o.x + R * 0.5, y: o.y }); Object.assign(P('10'), { x: o.x + R * 0.3, y: o.y }); far(P('11'));
  r.damagePlayer(P('10'), 1e9, '00');
  ok('撃破・倒されたに相手（to）を付ける（呼びかけ用）', got['00'][0].to === P('10').char && got['00'][1].to === P('00').char, got['00']);
  for (const id of ['00', '01', '10', '11']) got[id].length = 0;
  for (const p of r.players.values()) { p.fightAt = -Infinity; p.voAt = r.now; p.idleGap = undefined; }
  r.now += C.VO.idleGap[0] - 1; r.voTickAt = 0; r.voiceTick();
  const early = got['00'].filter((m) => m.ev === 'idle').length;
  r.now += C.VO.idleGap[1] - C.VO.idleGap[0] + 2; r.voTickAt = 0; r.voiceTick();
  ok(`待機ボイス: 喋ってから ${C.VO.idleGap.join('〜')}秒（本人・視界内の味方へ）`, early === 0 && got['00'].some((m) => m.ev === 'idle' && m.self) && got['01'].some((m) => m.ev === 'idle' && !m.self), { early, a: got['00'], b: got['01'] });
  P('00').fightAt = r.now; P('00').idleGap = 0; got['00'].length = 0; r.voTickAt = 0; r.voiceTick();
  ok(`戦闘から ${C.VO.idleCalm}秒の間は待機ボイスなし`, !got['00'].some((m) => m.ev === 'idle' && m.self));
}
{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); far(P('01')); far(P('11')); P('10').alive = true; far(P('10'));
  r.voTickAt = 0; r.voiceTick();
  Object.assign(P('10'), { x: o.x + R * 0.5, y: o.y }); r.voTickAt = 0; r.voiceTick();
  const n1 = got['00'].filter((m) => m.ev === 'call' && m.self && m.to === P('10').char).length;
  far(P('10')); r.voTickAt = 0; r.voiceTick(); Object.assign(P('10'), { x: o.x + R * 0.5, y: o.y }); r.voTickAt = 0; r.voiceTick();
  const n2 = got['00'].filter((m) => m.ev === 'call' && m.self).length;
  r.now += C.VO.callEvery; far(P('10')); r.voTickAt = 0; r.voiceTick(); Object.assign(P('10'), { x: o.x + R * 0.5, y: o.y }); r.voTickAt = 0; r.voiceTick();
  const n3 = got['00'].filter((m) => m.ev === 'call' && m.self).length;
  ok(`呼びかけ: 敵が視界に入った時（同じ敵は ${C.VO.callEvery}秒に1回まで）`, n1 === 1 && n2 === 1 && n3 === 2, { n1, n2, n3 });
}
{
  const { r, got, P } = mk(), o = open(r);
  Object.assign(P('00'), o); far(P('01')); far(P('10')); far(P('11'));
  HANDLERS.qdown(r, { sessionId: 's00' } as any, {}); // 人間の Q（messages.ts）
  ok('リコールボイス: 溜めを始めた時', got['00'].some((m) => m.ev === 'recall' && m.self), got['00']);
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
if (fails) process.exit(1);
