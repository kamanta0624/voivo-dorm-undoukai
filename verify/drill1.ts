// drill1 の試験（ブラウザなし）: 演習戦の部屋。人間は全員同じ組（始めはだいだい）、相手の組は Bot 固定。入れ替え・相手 Bot の作戦・上限・空になったら戻す。バトルの部屋は今のまま
import { GameRoom } from '../src/server/GameRoom';
import { CONFIG as C } from '../src/shared/config';
import * as OG from '../src/server/outgame';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };
const mk = (drill: boolean) => {
  const r: any = new (GameRoom as any)(); r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
  const clients: any[] = []; Object.defineProperty(r, 'clients', { value: clients });
  r.onCreate(drill ? { drill: true } : {}); r.autoDispose = false;
  const join = (id: string, name = id) => { clients.push({ sessionId: id, send: () => {} }); r.onJoin({ sessionId: id }, { name }); };
  const leave = (id: string) => { clients.splice(clients.findIndex((c) => c.sessionId === id), 1); r.onLeave({ sessionId: id }); };
  return { r, join, leave };
};
const teams = (r: any) => [0, 1].map((t) => [...r.players.values()].filter((p: any) => p.team === t && !p.assist));

console.log('--- 演習戦: 入ると全員だいだい、みどりは試合で全員 Bot');
{
  const { r, join } = mk(true);
  join('h1'); join('h2');
  ok('人間2人とも だいだい（陣営0）', teams(r)[0].length === 2 && teams(r)[1].length === 0, teams(r).map((l) => l.map((p: any) => p.id)));
  r.messages.team({ sessionId: 'h1' }, { team: 1 });
  ok('「この陣営に入る」（team）では みどりへ行けない', r.players.get('h1').team === 0);
  r.startMatch();
  const [a, b] = teams(r);
  ok('試合: だいだいは人間2＋Bot2、みどりは Bot 4', a.filter((p: any) => !p.bot).length === 2 && a.length === C.TEAM_SIZE && b.length === C.TEAM_SIZE && b.every((p: any) => p.bot));
  ok('相手 Bot の作戦は既定でバランス（std）、人間側も std', r.macros.join() === 'std,std', r.macros);
}

console.log('--- 演習戦: 作戦の選択');
for (const [k, role] of [['rush', 'raid'], ['farm', 'gather'], ['std', null]] as const) {
  const { r, join } = mk(true);
  join('h1');
  r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: k });
  r.startMatch();
  const foe = teams(r)[1];
  ok(`${C.DRILL_MACROS[k]} → 相手の組の macros が ${k}、人間側は std`, r.macros[1] === k && r.macros[0] === 'std' && (!role || foe.every((p: any) => p.role === role)), { macros: r.macros, roles: foe.map((p: any) => p.role) });
}
{
  const { r, join } = mk(true);
  join('h1');
  r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'kobako' });
  r.startMatch();
  const foe = teams(r)[1];
  ok('コバコ狩り → 相手の組の macros が kobako、1・2人目が狩り役（玄関・ウッドデッキ）、狩り役の記録あり', r.macros[1] === 'kobako' && r.macros[0] === 'std' && foe[0].role === 'kobako' && foe[1].role === 'kobako' && r.kb[1]?.hunters.join() === `${foe[0].id},${foe[1].id}` && r.kb[0] === null, { macros: r.macros, roles: foe.map((p: any) => p.role), kb: r.kb });
}
{
  const { r, join } = mk(true);
  join('h1');
  r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'steal' }); r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'constructor' });
  ok('選べるもの以外（steal・constructor）は受けない', r.drillFoe === 'std', r.drillFoe);
  r.messages.drill({ sessionId: 'nobody' }, { op: 'swap' });
  ok('参加者でない人（観戦など）の入れ替えは受けない', r.drillHuman === 0);
}

console.log('--- 演習戦: 入れ替え');
{
  const { r, join } = mk(true);
  join('h1', 'あ'); join('h2', 'い'); r.players.get('h1').char = 'metan'; r.players.get('h1').ok = true;
  r.messages.drill({ sessionId: 'h2' }, { op: 'swap' });
  const [a, b] = teams(r);
  ok('入れ替えで人間全員が みどりへ（誰が押してもよい）', a.length === 0 && b.length === 2 && r.drillHuman === 1);
  ok('キャラ・名前はそのまま、出撃は外れる', r.players.get('h1').char === 'metan' && r.players.get('h1').name === 'あ' && r.players.get('h2').name === 'い' && !r.players.get('h1').ok);
  join('h3');
  ok('入れ替えた後に入った人も みどり', r.players.get('h3').team === 1);
  r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'farm' });
  r.startMatch();
  const [a2, b2] = teams(r);
  ok('試合: だいだいは全員 Bot（作戦 farm）、みどりは人間3＋Bot1（std）', a2.every((p: any) => p.bot) && a2.length === C.TEAM_SIZE && b2.filter((p: any) => !p.bot).length === 3 && r.macros.join() === 'farm,std', r.macros);
}
{
  const { r, join } = mk(true);
  join('h1');
  r.messages.drill({ sessionId: 'h1' }, { op: 'swap' }); r.messages.drill({ sessionId: 'h1' }, { op: 'swap' });
  ok('もう一度押すと だいだいへ戻る', r.drillHuman === 0 && r.players.get('h1').team === 0);
  r.sortieLeft = 3; r.messages.drill({ sessionId: 'h1' }, { op: 'swap' }); r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'rush' });
  ok('開始が決まった後（出撃の秒読み中）は入れ替え・作戦を受けない', r.drillHuman === 0 && r.drillFoe === 'std');
}

console.log('--- 演習戦: 上限 4・空になったら戻す・一覧');
{
  const { r, join, leave } = mk(true);
  for (let i = 1; i <= 5; i++) join(`h${i}`);
  ok('5人目は観戦（参加者は4人）', r.players.size === C.TEAM_SIZE && !r.players.has('h5') && r.spectators() === 1);
  const st = OG.status([r]).rooms[0];
  ok('/status: drill・上限は4・観戦で入れるので満員ではない', st.drill === true && st.max === C.TEAM_SIZE && st.state === 'waiting', st);
  r.messages.drill({ sessionId: 'h1' }, { op: 'swap' }); r.messages.drill({ sessionId: 'h1' }, { op: 'foe', macro: 'rush' });
  for (let i = 1; i <= 5; i++) leave(`h${i}`);
  ok('部屋が空になったら だいだい・バランスに戻す', r.drillHuman === 0 && r.drillFoe === 'std' && r.players.size === 0);
}

console.log('--- バトルの部屋は今のまま');
{
  const { r, join } = mk(false);
  join('h1'); join('h2');
  ok('人間は少ない側へ交互（だいだい・みどり）', r.players.get('h1').team === 0 && r.players.get('h2').team === 1);
  r.messages.team({ sessionId: 'h2' }, { team: 0 });
  ok('「この陣営に入る」で移れる', r.players.get('h2').team === 0);
  r.messages.drill({ sessionId: 'h1' }, { op: 'swap' });
  ok('入れ替えは受けない', r.players.get('h1').team === 0 && r.players.get('h2').team === 0);
  const st = OG.status([r]).rooms[0];
  ok('/status に drill は無く、上限は ROOM_FULL', st.drill === undefined && st.max === C.ROOM_FULL, st);
  r.startMatch();
  ok('macros は std,std', r.macros.join() === 'std,std');
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
