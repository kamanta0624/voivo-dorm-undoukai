// WhiteCUL: 吹雪（予告の後、前方の長方形にダメージとはじき）。予告（role1）: 発動した時の場所と向きで範囲を決めて予告を出し、WARN 秒後にその範囲に吹雪。予告の間も WhiteCUL は動ける
import type { GameRoom, Player } from '../GameRoom';
import type { Skill } from './index';
import { CHARS } from '../../shared/chars';

const S = CHARS.whitecul.skill;
export const WARN = (CHARS.sora.skill.delay as number[])[1]; // 予告の秒数＝そらの発射の遅れの最短（本人 2026-12-06）

// 予告が明けたら吹雪（結果画面は見た目だけ）
function step(room: GameRoom, p: Player) {
  const b = p.sk.blizzard;
  if (b && b.ko !== p.koAt) p.sk.blizzard = undefined; // 予告の間に倒された: 出ない
  if (!b || b.ko !== p.koAt || room.now < b.at - 1e-9) return;
  p.sk.blizzard = undefined;
  const o = Object.assign(Object.create(p) as Player, { x: b.x, y: b.y }), ux = Math.cos(b.a), uy = Math.sin(b.a); // 範囲は予告した時の場所から
  if (room.phase === 'playing') for (const t of room.inRectAhead(o, b.a, S.len, S.w)) { room.hitThing(p, t, S.dmg); room.push(t, ux, uy, S.push); }
  room.addFx({ x: b.x, y: b.y, team: p.team }, 'rect', { a: b.a, len: S.len, w: S.w, color: 'blizzard' });
}

const skill: Skill = {
  oneShot: () => S.dmg, // 倒せる相手のマーク（fb1128）: 吹雪1回
  use(room, p) {
    const a = room.skillAim(p, S.len);
    p.sk.blizzard = { at: room.now + WARN, x: p.x, y: p.y, a, ko: p.koAt };
    room.addFx(p, 'rect', { a, len: S.len, w: S.w, color: 'blizzardWarn' });
  },
  tick: (room, p) => step(room, p),
  ended: (room, p) => step(room, p),
  botUse: (room, p) => room.inRectAhead(p, room.skillAim(p, S.len), S.len, S.w).some((t) => room.reach(p, t)),
  arrow: () => ({ R: S.len }),
};
export default skill;
