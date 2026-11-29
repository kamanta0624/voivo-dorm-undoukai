// 小夜: 疾風乱舞（dur 秒、移動が速くなり、一定間隔で自分中心の円にダメージ）
import type { Skill } from './index';
import { CHARS } from '../../shared/chars';
import { isUnit } from '../GameRoom';

const S = CHARS.sayo.skill;
const skill: Skill = {
  oneShot: () => S.dmg * S.markHits, // 倒せる相手のマーク（fb1128）: 多段は markHits 回当たった分（本人 F1「４発でいい」）
  use(room, p) {
    p.st.dance = { until: room.now + S.dur, speed: S.speed };
    p.sk.danceNext = room.now;
  },
  tick(room, p) {
    if (!room.stat(p, 'dance') || room.now < p.sk.danceNext) return;
    p.sk.danceNext += S.every;
    room.inBodyCircle(p, S.r).forEach((t) => room.hitThing(p, t, S.dmg)); // 範囲と輪は体の中心
    room.fxAtBody(p, 'ring', { r: S.r, color: 'dance' });
  },
  ended(room, p) {
    if (room.stat(p, 'dance') && room.now >= p.sk.danceNext) { p.sk.danceNext += S.every; room.fxAtBody(p, 'ring', { r: S.r, color: 'dance' }); }
  },
  botUse: (room, p) => room.nearFoe(p, S.r + 10, isUnit),
  statuses: ['dance'],
};
export default skill;
