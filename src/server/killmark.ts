// 倒せる相手・倒される相手のマーク（fb1128）: 自分から見た敵のプレイヤー・Bot ごとに、お互いに「技1発、または通常攻撃 KILL_MARK.aaHits 回で、相手の今の HP を削りきれるか」
// 技1発の数え方は技ごと（skills の oneShot。無い技は数えない）。クールタイム中でも数える。与える側の倍率（atkMult）・受ける側の軽減（cutDmg）・無敵・被弾で即死・通常攻撃無効の状態も今の値で見る
// パワーアップ中の相手は今の HP（変身中のシールド）だけで判定する（元の HP は足さない。本人 F2）
import type { GameRoom, Player } from './GameRoom';
import { CONFIG as C } from '../shared/config';
import { SKILLS } from './skills';

// 戻り: 0＝お互いに倒せない、1＝一方的に倒せる、2＝一方的に倒される、3＝お互いに倒せる
export function killMark(room: GameRoom, me: Player, foe: Player): 0 | 1 | 2 | 3 {
  const a = canKill(room, me, foe), b = canKill(room, foe, me);
  return a && b ? 3 : a ? 1 : b ? 2 : 0;
}

export function canKill(room: GameRoom, p: Player, v: Player) {
  const skill = est(room, p, v, SKILLS[p.char]?.oneShot?.(room, p, v) ?? 0, false);
  const aa = C.KILL_MARK.aaHits * est(room, p, v, room.aaBase(p, v), true);
  return Math.max(skill, aa) >= v.hp;
}

// 1回のダメージの見積もり（hitThing・damagePlayer と同じ倍率。何も起こさない）
function est(room: GameRoom, p: Player, v: Player, base: number, aa: boolean) {
  if (!base || room.effect(v, 'invincible') || (aa && room.effect(v, 'noAaDmg'))) return 0;
  if (room.effect(v, 'fragile')) return Infinity; // 被弾で即死の状態
  return Math.round(room.cutDmg(v, base * room.atkMult(p) * C.DAMAGE_MULT, false));
}
