// コアブレイク（handoff_core1）: 部屋のモードが core の時だけ動く処理。大将戦（boss）からは呼ばれない。形は skills と同じ「関数(room, …)」
// コアは場の物（core。上・中・下の部屋に1つずつ・動かない・反撃しない）。room.bosses は陣営のコアの HP の合計。タレットは場の物（turret）
import type { GameRoom, Player, Boss, Ent } from './GameRoom';
import { CONFIG as C, Pt, wallRects, seeRects, roomKindAt } from '../shared/config';
import { lineOfSight, inRect, pushOut } from '../shared/geom';
import { ENTS } from './skills';
import { visionRadius } from '../shared/chars';
import MAP from '../shared/map.json';

const T = C.TILE, K = C.CORE;
// 給湯室の下の壁の出入口（両陣営。タイル [x, y]）と、開けた後のタイル・壁（部屋ごとに作り直さない。経路探索の壁のキャッシュも共有）
export const DOORS: number[][] = [];
for (let x = K.door.x[0]; x <= K.door.x[1]; x++) DOORS.push([x, K.door.y], [MAP.width - 1 - x, K.door.y]);
const TILES = MAP.tiles.map((row, y) => DOORS.reduce((r, [dx, dy]) => (dy === y ? r.slice(0, dx) + '.' + r.slice(dx + 1) : r), row));
const WALLS = wallRects(TILES), SEE = seeRects(TILES);

// 試合の初期状態（GameRoom.setup の後）: 出入口を開け、コアを上・中・下の部屋に置き（場の物 core）、各コアの左右にタレットを置く。出入口は「壊れた壁」として送る（クライアントは壁破壊と同じ経路で描き直す）
// room.bosses[陣営] は「陣営のコアの HP の合計」として使う（HUD・時間切れの判定・実況・決着はそのまま）。位置は中のコア。攻撃の対象にはならない
export function setup(room: GameRoom) {
  Object.assign(room, { tiles: [...TILES], walls: WALLS, seeWalls: SEE, broken: DOORS.map((d) => [...d]), coreDrop: [0, 0], supply: null, supplyN: 0, supplyLog: [] });
  room.supplyAt = K.supply.at.map((a) => a + (Math.random() * 2 - 1) * K.supply.jitter);
  room.setBossRooms(K.cores);
  for (const b of room.bosses) {
    room.bases[b.team].forEach((c, i) => room.ents.push({ id: room.nextId++, kind: 'core', team: b.team, owner: '', x: c.x, y: c.y + 30, hx: c.x, hy: c.y + 30, r: C.BOSS_RADIUS, hp: C.BOSS_HP / K.cores.length, body: 'unit', dot: K.scale, i })); // 30: 大きい絵が部屋の真ん中に見えるように足元を下げる
    const c = room.bases[b.team][K.mid];
    Object.assign(b, { base: K.mid, x: c.x, y: c.y + 30 });
    for (const co of cores(room, b.team)) for (let n = 0; n < K.turret.n; n++) {
      const tx = co.x + (n % 2 ? 1 : -1) * K.turret.off * (1 + (n >> 1));
      room.ents.push({ id: room.nextId++, kind: 'turret', team: b.team, owner: '', x: tx, y: co.y, hx: tx, hy: co.y, r: C.PLAYER_RADIUS, hp: K.turret.hp, body: 'unit', dot: 1, cooldownUntil: 0, i: co.i });
    }
  }
}

// 陣営の残っているコア
export const cores = (room: GameRoom, team: number) => room.ents.filter((e) => e.kind === 'core' && e.team === team);
// コア: 動かない。自陣の視界を持つ。どこにあるかは両陣営に見える
ENTS.core = { fog: false, update(_room: GameRoom, e: Ent) { e.x = e.hx; e.y = e.hy; }, eye: () => visionRadius() }; // はじかれても戻る
// コアに当てた: コアの HP と陣営の合計（room.bosses）を同じだけ減らす。最後の1つが壊れたら合計を0にして決着
export function hitCore(room: GameRoom, e: Ent, dmg: number, p: Player) {
  const pool = room.bosses[e.team];
  if (room.phase !== 'playing' || (room.bossGuard && p.bot)) return;
  const d = Math.min(dmg, e.hp!);
  e.hp! -= d;
  for (const t of room.ents) if (t.kind === 'turretDown' && t.team === e.team && t.i === e.i) t.until -= d * K.turret.perDmg; // コアが削れると、止まっているタレットの復活が早まる
  if (e.hp! <= 0) { room.removeEnt(e); Object.assign(pool, { x: e.x, y: e.y }); room.explode(e.team, e.x, e.y, C.BOSS_BLAST.r, C.BOSS_BLAST.dmg); } // 合計の位置＝最後に壊れたコア（決着演出の場所）
  room.damageBoss(pool, cores(room, e.team).length ? d : pool.hp, p);
}
// Bot の担当のコア: 外側（上・下）から。陣営の中の順番で振り分ける（アシストは一番近いコア）。返すのは合計（room.bosses）にコアの位置を載せたもの
export function pick(room: GameRoom, team: number, p: Player): Boss {
  const pool = room.bosses[team], cs = cores(room, team).sort((u, v) => Number(u.i === K.mid) - Number(v.i === K.mid) || u.i - v.i);
  if (!cs.length) return pool;
  const mates = [...room.players.values()].filter((q) => q.team === p.team && !q.assist).map((q) => q.id).sort();
  const c = p.assist || !mates.includes(p.id) ? [...cs].sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y))[0] : cs[mates.indexOf(p.id) % cs.length];
  return { ...pool, x: c.x, y: c.y };
}

// 復活する場所のコア: 選んだコア → 中 → 残っているどれか（無ければ undefined）
export const spawnCore = (room: GameRoom, p: Player) => { const cs = cores(room, p.team); return cs.find((c) => c.i === p.spawn) ?? cs.find((c) => c.i === K.mid) ?? cs[0]; };
const beside = (room: GameRoom, c: Pt, team: number) => pushOut(c.x + (team === 0 ? -1 : 1) * (C.BOSS_RADIUS + C.PLAYER_RADIUS + 4), c.y + C.PLAYER_RADIUS * 2, C.PLAYER_RADIUS, room.obstacles()); // コアの自陣側の斜め下（タレットと重ならない所）
export const spawnAt = (room: GameRoom, p: Player): Pt => { const c = spawnCore(room, p); return c ? beside(room, c, p.team) : C.SPAWNS[p.team]; };
// アシストの出る所: 残っているコアのどれか
export function assistFrom(room: GameRoom, team: number): Pt {
  const cs = cores(room, team);
  return cs.length ? cs[Math.floor(Math.random() * cs.length)] : room.bosses[team];
}

// タレット: 近づいた敵（アシスト優先・近い順）を攻撃する。値は大将の反撃と同じ。守っているコアの HP が減るほど強くなる。その場から動かない（はじかれても戻る）。コアが壊れたら無くなる
const coreOf = (room: GameRoom, e: Ent) => room.ents.find((c) => c.kind === 'core' && c.team === e.team && c.i === e.i);
ENTS.turret = {
  fog: true,
  update(room: GameRoom, e: Ent) {
    const co = coreOf(room, e);
    if (!co) return room.removeEnt(e);
    e.x = e.hx; e.y = e.hy;
    if (room.now < e.cooldownUntil) return;
    const H = C.BOSS_INTENSITY.hp, k = H.min + (H.max - H.min) * Math.max(0, 1 - co.hp! / (C.BOSS_HP / K.cores.length)) ** H.curve;
    const obs = room.obstacles(), d = (q: Player) => Math.hypot(q.x - e.x, q.y - e.y);
    const t = [...room.players.values()].filter((q) => q.team !== e.team && q.alive && !room.effect(q, 'hidden') && d(q) <= C.BOSS_RANGE && lineOfSight(e.x, e.y, q.x, q.y, obs)).sort((u, v) => Number(v.assist) - Number(u.assist) || d(u) - d(v))[0];
    if (!t) return;
    e.cooldownUntil = room.now + C.BOSS_COOLDOWN / k;
    room.damagePlayer(t, C.BOSS_DAMAGE * C.BOSS_DAMAGE_MULT * (t.assist ? C.BOSS_ASSIST_MULT : 1) * k, null, false, 'タレットの攻撃');
  },
  // HP が0: 停止（狙えない・攻撃しない）。turret.down 秒で HP 満タンで戻る
  down(room: GameRoom, e: Ent) { room.ents.push(Object.assign(e, { kind: 'turretDown', body: null, hp: 0, until: room.now + K.turret.down, v: K.turret.down })); },
};
ENTS.turretDown = {
  fog: true,
  update(room: GameRoom, e: Ent) {
    if (!coreOf(room, e)) return room.removeEnt(e);
    e.v = Math.ceil(e.until - room.now); // 描画用: 戻るまでの秒
    if (room.now >= e.until) Object.assign(e, { kind: 'turret', body: 'unit', hp: K.turret.hp, v: undefined, cooldownUntil: 0 });
  },
};

// 相手コアに当てた: 攻めた側の徳を減らし（ダメージ比例。アシストは減らない）、減らしたのと同じ量の資材を守る側の陣にばら撒く
export function coreHit(room: GameRoom, core: Boss, dmg: number, p: Player) {
  if (p.assist || dmg <= 0) return;
  room.addToku(p.team, p, 'core', undefined, dmg);
  room.coreDrop[core.team] += -C.TOKU.core * dmg;
  for (; room.coreDrop[core.team] >= C.TOKU.material; room.coreDrop[core.team] -= C.TOKU.material) dropMaterial(room, core.team);
}

// 守る側の陣の部屋（給湯室・反省部屋を除く。廊下・中央は除く）の床に資材を1個（+TOKU.material）
const DROP_SKIP = ['kitchen', 'study', 'path', ...MAP.rooms.filter((r) => r.type === 'center').map((r) => r.id)];
function dropMaterial(room: GameRoom, team: number) {
  for (let i = 0; i < 200; i++) {
    const tx = Math.floor(Math.random() * (MAP.width / 2)) + (team === 0 ? 0 : Math.ceil(MAP.width / 2)), ty = Math.floor(Math.random() * MAP.height), kind = roomKindAt(tx, ty);
    if (room.tiles[ty]?.[tx] !== '.' || kind === null || DROP_SKIP.includes(kind)) continue;
    const x = tx * T + T / 2, y = ty * T + T / 2;
    if (room.materials.some((m) => Math.hypot(m.x - x, m.y - y) < C.MATERIAL_GAP)) continue;
    room.materials.push({ id: room.nextId++, x, y, hi: false, core: true });
    return;
  }
}

// 物資イベント: 残り時間が来る warn 秒前に場所を決めて予告し、時刻に物資の箱（中立。どちらの陣営も殴れる）が降ってくる。箱の HP を0にすると開いて物資（荷物）が出る。場所は中立エリア（コバコの巡回の部屋）のどこか
export function updateSupply(room: GameRoom) {
  const S = K.supply, i = room.supplyN;
  if (!room.supply && i < room.supplyAt.length && room.timeLeft <= room.supplyAt[i] + S.warn) {
    const R = C.COURIER_ROUTE[Math.floor(Math.random() * C.COURIER_ROUTE.length)], A = R.area, spots: Pt[] = [];
    for (let k = 0; k < 400 && !spots.length; k++) {
      const tx = Math.floor((A.x + Math.random() * A.w) / T), ty = Math.floor((A.y + Math.random() * A.h) / T), x = tx * T + T / 2, y = ty * T + T / 2;
      if (room.tiles[ty]?.[tx] === '.' && inRect(x, y, A)) spots.push({ x, y });
    }
    room.supply = { at: room.now + Math.max(0, room.timeLeft - room.supplyAt[i]), room: R.room, spots, n: S.n[i] };
    room.supplyN++;
    for (const c of room.clients) c.send('supply', { room: R.room, at: room.elapsed });
  }
  const s = room.supply;
  if (!s || room.now < s.at) return;
  for (const q of s.spots) room.ents.push({ id: room.nextId++, kind: 'supplyBox', team: -1, owner: '', x: q.x, y: q.y, r: S.box.r, hp: S.box.hp, body: 'unit', n: s.n });
  room.supply = null;
}
// 物資の箱: 開くと中身が箱の場所とその左右・上下（床の所）に出る。1個＝通常の荷物、3個＝全員パワーアップ箱・アシスト★箱・通常の荷物
ENTS.supplyBox = {
  fog: false,
  update() {},
  down(room: GameRoom, e: Ent) {
    const g = K.supply.gap, normal = () => `box_${Object.keys(C.COURIER.box)[lottery(Object.values(C.COURIER.box))]}`;
    const kinds = e.n > 1 ? ['box_all', 'box_star', ...Array.from({ length: e.n - 2 }, normal)] : [normal()];
    const at = [[0, 0], [-g, 0], [g, 0], [0, -g], [0, g]].map(([dx, dy]) => ({ x: e.x + dx, y: e.y + dy })).filter((q) => room.tiles[Math.floor(q.y / T)]?.[Math.floor(q.x / T)] === '.');
    kinds.forEach((kind, k) => { const q = at[k] ?? e; room.items.push({ id: room.nextId++, kind, team: -1, x: q.x, y: q.y, supply: true }); });
    room.addFx({ x: e.x, y: e.y, team: -1 }, 'aura', { r: 40, color: 'ult' });
  },
};
const lottery = (w: number[]) => { let r = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return i; return w.length - 1; };

// Bot: 物資（予告中の場所・箱・出た物資）へ向かう先。陣営ごとに近い順 botSupply 人まで（アシストは除く）。向かわないなら null。箱はそばに立って殴る（通常攻撃は近い対象へ自動）
export function botSupply(room: GameRoom, p: Player): (Pt & { box?: boolean }) | null {
  const box = room.ents.find((e) => e.kind === 'supplyBox');
  const to = room.supply?.spots[0] ?? (box ? { x: box.x, y: box.y, box: true } : room.items.find((i) => i.supply));
  if (!to || p.assist) return null;
  const near = [...room.players.values()].filter((q) => q.team === p.team && q.bot && q.alive && !q.assist).sort((u, v) => Math.hypot(u.x - to.x, u.y - to.y) - Math.hypot(v.x - to.x, v.y - to.y)).slice(0, K.botSupply);
  return near.includes(p) ? to : null;
}
