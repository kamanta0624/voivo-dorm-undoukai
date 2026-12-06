// 猫使ビィ（bii5 で作り直し）: 照準の向き（矢印。動かさなければ自動照準）へ分身を1体出す。分身は止まらず走り続ける
// 出る所: 本人の足元から照準の向きへ ahead px（壁の手前まで）。ビィ本人はその場（動きは縛らない）
// 走り方: 速さ speed（固定）。分身の視界（本人と同じ半径・壁で遮る）に敵（キャラ・アシスト・大将）が居れば、一番近い敵の今の位置へ毎tick向き直す。見失ったらその時の向きのまま。壁に当たったら壁に沿って走る（行き止まりは左・右・後ろの順に曲がる）。壁は壊さない
// 接触: 分身の体の中心から半径 touch に敵（キャラ・アシスト・大将）の体が触れたら dmg（大将は bossDmg）を与えて消える（同じ tick に触れていた敵には全員）
// 消える: 当たった・撃破された（HP hp。敵の攻撃・自動照準の対象）・出てから life 秒。分身が居る間は CT を進めない（消えた時から ct 秒）
// 視界: 分身は本人と同じ半径の視界を陣営に足す（eye）
import type { GameRoom, Ent } from '../GameRoom';
import type { Skill } from './index';
import { CONFIG as C } from '../../shared/config';
import { CHARS, moveWalls, visionRadius } from '../../shared/chars';
import { moveBody, lineOfSight } from '../../shared/geom';

const B = CHARS.bii.skill;
const EYE = visionRadius('bii'); // 分身の視界の半径（本人と同じ）
const foe = (room: GameRoom, team: number) => room.enemyThings(team).filter((t) => (t.k === 'p' || t.k === 'boss') && room.targetable(t)); // 分身の相手: 敵キャラ（アシスト含む）・大将
const gone = (room: GameRoom, e: Ent) => { const o = room.players.get(e.owner); if (o) o.skillReadyAt = room.now + B.ct; }; // 消えた時から CT

function update(room: GameRoom, e: Ent, dt: number) {
  const own = room.players.get(e.owner);
  if (own) own.skillReadyAt = room.now + B.ct; // 居る間は CT を進めない
  if (room.now - e.born >= B.life - 1e-9) { room.removeEnt(e); return gone(room, e); }
  // 捕捉: 視界の中の一番近い敵へ向く
  const t = foe(room, e.team).filter((x) => Math.hypot(x.x - e.x, x.y - e.y) <= EYE && lineOfSight(e.x, e.y, x.x, x.y, room.seeWalls)).sort((u, v) => Math.hypot(u.x - e.x, u.y - e.y) - Math.hypot(v.x - e.x, v.y - e.y))[0];
  if (t) e.a = Math.atan2(t.y - e.y, t.x - e.x);
  // 走る: 壁に当たったら滑った向きを新しい向きにする。全く進めなければ左・右・後ろの順に曲がる
  const d = B.speed * dt, walls = moveWalls('bii', room.obstacles());
  for (const turn of [0, -Math.PI / 2, Math.PI / 2, Math.PI]) {
    const a = e.a + turn, q = moveBody(e.x, e.y, Math.cos(a) * d, Math.sin(a) * d, e.r, walls), mx = q.x - e.x, my = q.y - e.y;
    if (Math.hypot(mx, my) < 1e-6) continue;
    if (turn || Math.hypot(mx, my) < d - 1e-6) e.a = Math.atan2(my, mx);
    Object.assign(e, { x: q.x, y: q.y });
    break;
  }
  // 接触
  if (!own || room.phase !== 'playing') return;
  const c = room.body({ k: 'e', o: e, x: e.x, y: e.y, r: e.r });
  const hits = foe(room, e.team).filter((x) => room.bodyDist(x, c.x, c.y) <= B.touch);
  if (!hits.length) return;
  for (const x of hits) { const b = room.boxCenter(x), dd = Math.hypot(b.x - c.x, b.y - c.y) || 1, k = Math.min(1, B.touch / dd); room.hitThing(own, x, x.k === 'boss' ? B.bossDmg : B.dmg); room.addFx({ x: c.x + (b.x - c.x) * k, y: c.y + (b.y - c.y) * k, team: e.team }, 'ring', { r: B.touch, color: 'biiHit' }); } // 当たりの印（bii4 の案 A）: 分身の中心から敵の方へ touch の所
  room.removeEnt(e); gone(room, e);
}

const skill: Skill = {
  oneShot: () => B.dmg, // 倒せる相手のマーク（fb1128）
  use(room, p) {
    const a = room.skillAim(p, EYE), q = moveBody(p.x, p.y, Math.cos(a) * B.ahead, Math.sin(a) * B.ahead, C.PLAYER_RADIUS, moveWalls('bii', room.obstacles()), false);
    room.ents.push({ id: room.nextId++, kind: 'biiClone', team: p.team, owner: p.id, x: q.x, y: q.y, r: C.PLAYER_RADIUS, body: 'unit', dot: 1, hp: B.hp, a, born: room.now });
  },
  botUse: (room, p) => room.nearFoe(p, EYE, (t) => (t.k === 'p' || t.k === 'boss') && room.seenBy(p.team, t)), // 本人の視界の中に見えている敵キャラ・大将が居る時
  statuses: [],
  arrow: () => ({ R: EYE }),
  ents: { biiClone: { update, fog: true, eye: () => EYE, down: gone } }, // 撃破された時から CT
};
export default skill;
