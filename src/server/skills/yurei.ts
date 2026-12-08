// ユーレイちゃん: ジャッジメント（螺旋を描く光弾が直進。当たり判定は先頭の光弾だけ。ダメージは当たった敵の悪行量に比例、指名手配中は即死。パワーアップ中でも多段で倒し切る）
import type { GameRoom, Ent, Thing, Player } from '../GameRoom';
import type { Rect } from '../../shared/config';
import type { Skill } from './index';
import { CONFIG as C, coreStars } from '../../shared/config';
import { CHARS } from '../../shared/chars';
import { inRect } from '../../shared/geom';

const S = CHARS.yurei.skill;

// 当たった敵へのダメージ（基本値。全体の倍率などは hitThing が掛ける）
export function enmaDmg(room: GameRoom, t: Thing) {
  if (t.k !== 'p') return S.minDmg; // 大将・場の物には悪行がない
  if (room.teams[t.o.team].wanted === t.o.id) return S.killDmg;
  if (room.core) return Math.max(S.minDmg, (S.maxDmg * coreStars(t.o.bad)) / C.CORE.stars.length); // コアブレイク: 注目度の星の数に比例（★5 で最大）
  return Math.max(S.minDmg, S.maxDmg * Math.min(1, t.o.bad / C.WANTED_MIN));
}

function update(room: GameRoom, e: Ent, dt: number) {
  const o = room.players.get(e.owner);
  if (!o) return room.removeEnt(e);
  let step = Math.min(S.speed * dt, e.left);
  while (step > 0) {
    const m = Math.min(8, step);
    e.x += Math.cos(e.a) * m; e.y += Math.sin(e.a) * m; e.left -= m; step -= m;
    if (room.walls.some((w) => inRect(e.x, e.y, w))) return room.removeEnt(e);
    const t = room.enemyThings(e.team).find((t) => room.bodyDist(t, e.x, e.y) <= e.r);
    if (t) { // 指名手配には多段（killHits 回まで、倒し切るまで。パワーアップ中は1段目で元のキャラに戻り、2段目で倒す。integ1b）
      const n = t.k === 'p' && room.teams[t.o.team].wanted === t.o.id ? S.killHits : 1;
      for (let i = 0; i < n && (t.k !== 'p' || t.o.alive); i++) room.hitThing(o, t, enmaDmg(room, t));
      return room.removeEnt(e);
    }
  }
  if (e.left <= 0) room.removeEnt(e);
}

// Bot の指名手配の動き（tune9b）: 相手の組に指名手配が出たら、ほかの敵を無視してその敵へ向かい（CT 中でも）、射程に入って CT が明けていれば撃つ。
// 撃った後は、その敵から射程の外（range + BOT_AWAY）まで離れ、離れたら徳回収（一番近い資材）。CT が明けたらまた向かう。指名手配が消えたら普段の動きに戻る
// p.sk.yu: chase=向かう、away=撃った後に離れる、gather=離れて徳回収（CT 明けで chase）
const BOT_AWAY = 40;
function botPlan(room: GameRoom, p: Player, obs: Rect[]) {
  const id = room.teams[1 - p.team].wanted, w = id ? room.players.get(id) : undefined;
  if (!w?.alive) { p.sk.yu = undefined; return false; }
  const t: Thing = { k: 'p', o: w, x: w.x, y: w.y, r: C.PLAYER_RADIUS };
  if (p.sk.yu === undefined || (p.sk.yu === 'gather' && room.now >= p.skillReadyAt)) p.sk.yu = 'chase';
  if (p.sk.yu === 'chase') {
    p.goal = `p:${w.id}`; room.rec.bot(p, 'fight');
    if (room.now >= p.skillReadyAt && room.bodyDist(t, p.x, p.y) <= S.range && room.reach(p, t) && !room.effect(p, 'noSkill') && room.phase === 'playing') {
      room.setInput(p.id, 0, 0); room.skill(p.id, Math.atan2(w.y - p.y, w.x - p.x));
      if (room.now < p.skillReadyAt) p.sk.yu = 'away'; // 撃てた
      return true;
    }
    room.botGoto(p, w, obs);
    return true;
  }
  if (p.sk.yu === 'away') {
    if (room.bodyDist(t, p.x, p.y) <= S.range + BOT_AWAY) { room.rec.bot(p, 'flee'); room.setInput(p.id, p.x - w.x || 1, p.y - w.y); return true; }
    p.sk.yu = 'gather';
  }
  room.rec.bot(p, 'gather'); // 離れた: CT が明けるまで徳回収
  const m = [...room.materials].sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y))[0];
  if (m) { p.goal = `mat:${m.id}`; room.botGoto(p, m, obs); } else room.setInput(p.id, 0, 0);
  return true;
}

const skill: Skill = {
  oneShot: (room, _p, t) => enmaDmg(room, { k: 'p', o: t, x: t.x, y: t.y, r: C.PLAYER_RADIUS }), // 倒せる相手のマーク（fb1128）: その相手に対する今の値（本人 F1）
  use(room, p) {
    const a = room.skillAim(p, S.range);
    room.ents.push({ id: room.nextId++, kind: 'enma', team: p.team, owner: p.id, x: p.x, y: p.y, r: S.r, body: null, a, left: S.range });
  },
  // Bot: 射程内に悪行のある敵がいれば撃つ。指名手配が出ている間は botPlan が撃つ
  botUse: (room, p) => !room.players.get(room.teams[1 - p.team].wanted ?? '')?.alive && room.nearFoe(p, S.range, (t) => t.k === 'p' && t.o.bad > 0),
  botPlan,
  botRole: 'gather',
  arrow: () => ({ R: S.range }),
  ents: { enma: { update, fog: true } },
};
export default skill;
