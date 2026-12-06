// WhiteCUL: 吹雪（予告の後、前方の長方形にダメージとはじき）。予告（role1）: 発動した時の場所と向きで範囲を決めて予告を出し、WARN 秒後にその範囲に吹雪。予告の間も WhiteCUL は動ける
import type { GameRoom, Player, Ent } from '../GameRoom';
import type { Skill } from './index';
import { CHARS } from '../../shared/chars';

const S = CHARS.whitecul.skill;
export const WARN = (CHARS.sora.skill.delay as number[])[1]; // 予告の秒数＝そらの発射の遅れの最短（本人 2026-12-06）

// 予告の場の物（見えない。WhiteCUL が予告の間に倒されても出す: 本人 2026-12-06）。明けたらその範囲に吹雪（結果画面は見た目だけ）
function update(room: GameRoom, e: Ent) {
  const p = room.players.get(e.owner);
  if (!p) return room.removeEnt(e);
  if (room.now < e.at - 1e-9) return;
  room.removeEnt(e);
  const o = Object.assign(Object.create(p) as Player, { x: e.x, y: e.y }), ux = Math.cos(e.a), uy = Math.sin(e.a); // 範囲は予告した時の場所から
  if (room.phase === 'playing') for (const t of room.inRectAhead(o, e.a, S.len, S.w)) { room.hitThing(p, t, S.dmg); room.push(t, ux, uy, S.push); }
  room.addFx({ x: e.x, y: e.y, team: e.team }, 'rect', { a: e.a, len: S.len, w: S.w, color: 'blizzard' });
}

const skill: Skill = {
  oneShot: () => S.dmg, // 倒せる相手のマーク（fb1128）: 吹雪1回
  use(room, p) {
    const a = room.skillAim(p, S.len);
    room.ents.push({ id: room.nextId++, kind: 'blizzard', team: p.team, owner: p.id, x: p.x, y: p.y, r: 0, body: null, at: room.now + WARN, a });
    room.addFx(p, 'rect', { a, len: S.len, w: S.w, color: 'blizzardWarn' });
  },
  botUse: (room, p) => room.inRectAhead(p, room.skillAim(p, S.len), S.len, S.w).some((t) => room.reach(p, t)),
  arrow: () => ({ R: S.len }),
  ents: { blizzard: { update, fog: true } },
};
export default skill;
