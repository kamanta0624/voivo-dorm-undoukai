// 満別花丸: ピンポンダッシュ（swap1: ビィのオーバードライブから。加速・通常攻撃なし・残像のおとりを置く。触れた瞬間に敵へダメージ＋1キャラ分はじく。1回の技で同じ相手には1回）。パッシブ: 壁へ押し込み続けると一気に壊す
import type { GameRoom, Player, Ent } from '../GameRoom';
import { unbreakable, thingId } from '../GameRoom';
import type { Skill } from './index';
import { CONFIG as C } from '../../shared/config';
import { CHARS, moveWalls } from '../../shared/chars';
import { moveBody, circleRect, circleBody } from '../../shared/geom';
import { breakTiles } from './bii';

const B = CHARS.hanamaru.skill, T = C.TILE;

// ダッシュの進行（花丸1人に1つ。終了・撤退で消える）。hit: この技で当てた敵（thingId）
function update(room: GameRoom, e: Ent) {
  const p = room.players.get(e.owner);
  if (!p?.alive || !room.stat(p, 'overload')) { if (p) delete p.st.overload; return room.removeEnt(e); }
  Object.assign(e, { x: p.x, y: p.y });
  if (room.now >= e.nextDecoy - 1e-9) { e.nextDecoy += B.every; decoy(room, p); } // 1e-9: 時刻の足し算の誤差でtickが1つずれないように
  if (!room.contactTick) dashContacts(room, e); // 単体更新時は従来の終点判定
}

// 触れた敵にダメージ＋花丸から離れる向きへ knock はじく（1回の技で1人1回）。両者の相対移動の最接近点で判定。瞬間移動・出現を含む組は終点だけを見る
export function dashContacts(room: GameRoom, e: Ent) {
  const p = room.players.get(e.owner);
  if (room.phase !== 'playing' || !p?.alive || !room.stat(p, 'overload')) return;
  const c = room.bodyOf(p), motion = room.contactTick, ownerId = `p:${p.id}`;
  for (const t of room.enemyThings(p.team)) {
    if ((t.k !== 'p' && t.k !== 'boss') || !room.targetable(t)) continue;
    const id = thingId(t);
    if (e.hit.has(id)) continue;
    const b = room.body(t), c0 = motion?.starts.get(ownerId), b0 = motion?.starts.get(id);
    let dx = b.x - c.x, dy = b.y - c.y;
    if (c0 && b0 && !motion!.jumped.has(ownerId) && !motion!.jumped.has(id)) {
      const x0 = b0.x - c0.x, y0 = b0.y - c0.y, vx = dx - x0, vy = dy - y0, len2 = vx * vx + vy * vy;
      const u = len2 ? Math.max(0, Math.min(1, -(x0 * vx + y0 * vy) / len2)) : 0;
      dx = x0 + vx * u; dy = y0 + vy * u;
    }
    const sh = room.hitShape(t), fy = dy + (t.y - b.y), cy = Math.max(fy - sh.hi, Math.min(fy - sh.lo, 0)); // 相手の体の箱（足元から上へ lo〜hi の線分、半径 r）までの距離で測る（hitbox1）
    if (Math.hypot(dx, cy) > sh.r + B.touch) continue;
    e.hit.add(id);
    room.hitThing(p, t, t.k === 'boss' ? B.bossDmg : B.dmg);
    room.addFx({ x: t.x, y: t.y, team: p.team }, 'aura', { r: t.r + 16, color: 'boom' });
    const ux = t.x - p.x, uy = t.y - p.y, d = Math.hypot(ux, uy);
    const [kx, ky] = d > 1e-6 ? [ux / d, uy / d] : [Math.cos(p.face), Math.sin(p.face)]; // 重なっていたら花丸の向きへ
    room.push(t, kx, ky, B.knock);
  }
}

// 残像（おとり）をその場に置く
function decoy(room: GameRoom, p: Player) {
  room.ents.push({ id: room.nextId++, kind: 'biiDecoy', team: p.team, owner: p.id, x: p.x, y: p.y, r: C.PLAYER_RADIUS, body: 'unit', dot: 1, hp: B.decoyHp, a: p.face, until: room.now + B.decoyLife });
}
// 残像: decoyLife 秒で消える（攻撃を受けたら hitThing が消す）
function updateDecoy(room: GameRoom, e: Ent) {
  if (room.now >= e.until) room.removeEnt(e);
}

// パッシブ: 壁へ押し込み続ける（移動入力の向きに壁があって進めない）と、push 秒でその壁を壊す。触れた瞬間では壊れない
// 対象は移動を実際に止めている壁タイル（進む向きに少しずらした体が触れる壁タイルのうち、移動の当たり判定の形（終端を短く・凸角を丸めた形）で新たに重なる壁の長方形に属するもので、体の中心に一番近いもの）
function pushWall(room: GameRoom, p: Player, px: number, py: number) {
  const [ix, iy] = room.moveIntent(p);
  if (!ix && !iy) { p.sk.pushTile = null; return; }
  const [dx, dy] = Math.abs(ix) >= Math.abs(iy) ? [Math.sign(ix), 0] : [0, Math.sign(iy)];
  const moved = dx ? Math.abs(p.x - px) : Math.abs(p.y - py), R = C.PLAYER_RADIUS, nx = p.x + dx * 4.5, ny = p.y + dy * 4.5; // 4.5: 移動の1ステップ（最大4px）より少し先
  const blockers: number[][] = [];
  for (let ty = Math.floor((ny - R) / T); ty <= Math.floor((ny + R) / T); ty++) {
    for (let tx = Math.floor((nx - R) / T); tx <= Math.floor((nx + R) / T); tx++) {
      const b = { x: tx * T, y: ty * T, w: T, h: T };
      const w = room.tiles[ty]?.[tx] === '#' && !unbreakable(tx, ty) && circleRect(nx, ny, R, b) ? room.walls.find((o) => b.x >= o.x && b.x < o.x + o.w && b.y >= o.y && b.y < o.y + o.h) : undefined;
      if (w && circleBody(nx, ny, R, w) && !circleBody(p.x, p.y, R, w)) blockers.push([tx, ty]);
    }
  }
  const hit = blockers.sort((u, v) => Math.hypot((u[0] + 0.5) * T - p.x, (u[1] + 0.5) * T - p.y) - Math.hypot((v[0] + 0.5) * T - p.x, (v[1] + 0.5) * T - p.y))[0];
  if (!hit || moved > 0.5) { p.sk.pushTile = null; return; }
  const key = `${hit[0]},${hit[1]}`;
  if (p.sk.pushTile !== key) { p.sk.pushTile = key; p.sk.pushAt = room.now; return; }
  if (room.now - p.sk.pushAt < B.push) return;
  const tiles = breakTiles(room, p, Math.atan2(dy, dx), hit, { reach: 0, w: B.w, d: B.d });
  p.sk.pushTile = null;
  if (!tiles.length) return;
  const adv = room.hitWalls(tiles, new Set(), C.WALL_HITS, p); // 一気に破壊
  room.addToku(p.team, p, 'wall', undefined, Math.max(...adv.map((t) => t[2]))); // 残っていた段階の分（一番多いマス）
  room.addFx(p, 'wall', { tiles, r: 0 });
}

const skill: Skill = {
  oneShot: () => B.dmg, // 倒せる相手のマーク（fb1128）: 1回分
  use(room, p) {
    p.st.overload = { until: room.now + B.dur, speed: B.speed, noAttack: true, cancel: true };
    room.ents = room.ents.filter((e) => !(e.kind === 'overload' && e.owner === p.id));
    room.ents.push({ id: room.nextId++, kind: 'overload', team: p.team, owner: p.id, x: p.x, y: p.y, r: 0, body: null, hit: new Set(), nextDecoy: room.now + B.every });
    decoy(room, p); // 発動した位置に1つ目
  },
  // パッシブの壁壊し。Bot: ダッシュ中は、まだ当てていない一番近い敵へ寄る（通常の移動の代わり）
  afterMove(room, p, dt, px, py, locked) {
    if (!locked && room.now >= p.stunUntil) pushWall(room, p, px, py);
    if (!p.bot || locked || !room.stat(p, 'overload')) return;
    const e = room.ents.find((x) => x.kind === 'overload' && x.owner === p.id);
    const t = room.enemyThings(p.team).filter((t) => (t.k === 'p' || t.k === 'boss') && room.targetable(t) && room.reach(p, t) && !e?.hit.has(thingId(t)))
      .sort((u, v) => Math.hypot(u.x - px, u.y - py) - Math.hypot(v.x - px, v.y - py))[0];
    if (!t) return;
    const d = Math.hypot(t.x - px, t.y - py) || 1, sp = Math.min(room.speedOf(p) * dt, d);
    Object.assign(p, moveBody(px, py, ((t.x - px) / d) * sp, ((t.y - py) / d) * sp, C.PLAYER_RADIUS, moveWalls(p.char, room.obstacles()), true, (q) => room.noteJump(`p:${p.id}`, { x: px, y: py }, q)));
  },
  botUse: (room, p) => room.nearFoe(p, B.botRange, (t) => t.k === 'p' || t.k === 'boss'),
  statuses: ['overload'],
  ents: { overload: { update, fog: false }, biiDecoy: { update: updateDecoy, fog: true } },
};
export default skill;
