// 猫使ビィ（tune9b で作り直し）: 矢印の向き（矢印を動かさなければ自動照準）へ分身を n 体、時間差で出す。分身は「発生→前進→停止→攻撃→静止→消滅」。次の分身は前の分身が停止した瞬間にその場所で発生する
// ビィ本人はその場（動きは縛らない）。分身は HP1 のおとり（攻撃を受けると消えて攻撃しない。止まる前に消えたら、次の分身は消えた所から出る）
// 出る所と向き（bii3）: 1体目は本人の足元から矢印の向き（矢印を動かさなければ自動照準）へ ahead px（壁の手前まで）。各分身は出た瞬間に1度だけ、分身の位置から自動照準（pickTarget と同じ選び方・陣営の共有視界に映る敵・距離の上限なし）で選んだ敵の足元へ向く（前進中は変えない）。前進はその足元までの距離と step の短い方（追い越さない）。敵が居なければ前進せずその場で攻撃
// 視界（bii3）: 分身は居る間、半径 step の視界を持ち、陣営の視界に足す（eye）
// 当たった時（12-04）: 攻撃の時刻は変えない（0.35秒おき）。変わるのは場所だけ。分身の攻撃が敵に当たったら、すぐ次の分身はその場で前進をやめる（出てくる途中なら前進しない）。
// 前進をやめた分身から出た分身も前進しない（halt を引き継ぐ）。すぐ前の分身の攻撃が外れたら、その時から前進する（前進の時間の残りだけ）
import type { GameRoom, Ent, Thing, Player } from '../GameRoom';
import type { Skill } from './index';
import { CONFIG as C } from '../../shared/config';
import { CHARS, moveWalls } from '../../shared/chars';
import { moveBody } from '../../shared/geom';

const B = CHARS.bii.skill;
const STOP = B.spawn + B.move, HIT = STOP + B.stop, END = HIT + B.still; // 分身が出てから停止・攻撃・消滅までの秒

// 分身を1体出す（i: 何体目、0 始まり）。a: 狙う敵が居ない時の向き（絵の左右だけ。前の分身の向き）
// cast: 1回の技の分身の組（1体目の id）、halt: 前進しない（すぐ前の分身の攻撃が当たった）
function clone(room: GameRoom, owner: string, team: number, x: number, y: number, a: number, i: number, cast?: number, halt = false) {
  const id = room.nextId++, own = room.players.get(owner);
  const t = own ? room.pickTarget(Object.assign(Object.create(own) as Player, { x, y }), Infinity) : null; // 分身の位置から本人と同じ照準の選び方（陣営の視界に映る敵だけ）
  room.ents.push({ id, kind: 'biiClone', team, owner, x, y, r: C.PLAYER_RADIUS, body: 'unit', dot: 1, hp: B.hp, a: t ? Math.atan2(t.y - y, t.x - x) : a, i, born: room.now, went: t ? 0 : B.step, lim: t ? Math.min(B.step, Math.hypot(t.x - x, t.y - y)) : 0, hit: false, next: false, cast: cast ?? id, halt }); // 敵が居なければ前進しない（went を進みきった扱い）。lim: 前進の距離＝出た時のターゲットの足元までの距離と step の短い方（追い越さない。bii3 12）
}

// 分身の進行: 発生（spawn 秒）→前進（move 秒で step px。壁で止まる）→停止（stop 秒。入った瞬間に次の分身）→攻撃（半径 r の敵へ1回）→静止（still 秒）→消滅
function update(room: GameRoom, e: Ent, dt: number) {
  const t = room.now - e.born, own = room.players.get(e.owner);
  if (t >= END - 1e-9) return room.removeEnt(e);
  if (t > B.spawn && t < STOP + 1e-9 && !e.halt && e.went < e.lim) {
    const sp = B.step / B.move, // 速さは step を move 秒（短い前進は早く止まる）
      d = Math.min(sp * dt, e.lim - e.went), q = moveBody(e.x, e.y, Math.cos(e.a) * d, Math.sin(e.a) * d, e.r, moveWalls('bii', room.obstacles()), false);
    e.went = q.x === e.x && q.y === e.y ? e.lim : e.went + d; // 壁で進めなければそこで止まる
    Object.assign(e, { x: q.x, y: q.y });
  }
  if (!e.next && t >= STOP - 1e-9) { e.next = true; if (e.i + 1 < B.n) clone(room, e.owner, e.team, e.x, e.y, e.a, e.i + 1, e.cast, e.halt); }
  if (!e.hit && t >= HIT - 1e-9) {
    e.hit = true;
    if (!own || room.phase !== 'playing') return;
    const c = room.body({ k: 'e', o: e, x: e.x, y: e.y, r: e.r });
    let hit = false;
    for (const x of room.enemyThings(e.team)) if ((x.k === 'p' || x.k === 'boss' || x.k === 'e') && room.targetable(x) && room.bodyDist(x, c.x, c.y) <= B.r) { room.hitThing(own, x as Thing, x.k === 'boss' ? B.bossDmg : B.dmg); hit = true; }
    const nx = room.ents.find((o) => o.kind === 'biiClone' && o.cast === e.cast && o.i === e.i + 1); // すぐ次の分身: 当たれば前進をやめる、外れたら前進する
    if (nx) nx.halt = hit;
    room.addFx({ ...c, team: e.team }, 'aura', { r: B.r, color: 'boom' });
  }
}

const skill: Skill = {
  oneShot: () => B.dmg, // 倒せる相手のマーク（fb1128）: 分身1体分
  use(room, p) { const a = room.skillAim(p, B.step * B.n), q = moveBody(p.x, p.y, Math.cos(a) * B.ahead, Math.sin(a) * B.ahead, C.PLAYER_RADIUS, moveWalls('bii', room.obstacles()), false); clone(room, p.id, p.team, q.x, q.y, a, 0); }, // 1体目: 矢印の向きへ ahead px（壁の手前まで）
  botUse: (room, p) => room.nearFoe(p, B.botRange, (t) => t.k === 'p' || t.k === 'boss'), // 一番近い敵が合計の距離（step×n＝168）以内の時だけ（63-5 B）
  statuses: [],
  arrow: () => ({ R: B.step * B.n }),
  ents: { biiClone: { update, fog: true, eye: () => B.step, down: (room, e) => { if (!e.next && e.i + 1 < B.n) clone(room, e.owner, e.team, e.x, e.y, e.a, e.i + 1, e.cast, e.halt); } } }, // 止まる前に壊された: 消えた所から次の分身
};
export default skill;
