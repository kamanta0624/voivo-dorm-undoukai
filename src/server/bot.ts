// Bot とアシストの思考（refac2 で GameRoom.ts から切り出し。中身は変えていない）。形は skills と同じ「関数(room, …)」
import { CONFIG as C, Rect, Pt } from '../shared/config';
import { moveWalls } from '../shared/chars';
import { lineOfSight, inRect } from '../shared/geom';
import { SKILLS } from './skills';
import { findPath } from './pathfind';
import { type Player, type Thing, type GameRoom } from './GameRoom';
import * as Core from './core';

// 陣営ごとの Bot の数値の差し替え（tools/botloop.ts の自動改良の実験用。普段は空）: [対象の物, キー, 値] の並び。その陣営の Bot の思考の間だけ CONFIG の値を書き換え、終わったら戻す
export const teamPatch: [any, string, unknown][][] = [[], []];
function withTeam<T>(t: number, f: () => T): T {
  const P = teamPatch[t];
  if (!P.length) return f();
  const old = P.map(([o, k]) => o[k]);
  P.forEach(([o, k, v]) => (o[k] = v));
  try { return f(); } finally { for (let i = P.length - 1; i >= 0; i--) P[i][0][P[i][1]] = old[i]; }
}

export function updateBots(room: GameRoom) {
  const obs = room.obstacles();
  for (const t of [0, 1]) { // マクロ counter・split: 敵が trigger 人以上撤退中なら逆襲へ。逆襲は戻らず、味方が全滅したら構えに戻る
    const mc = room.macros[t].split('+')[0];
    if (mc !== 'counter' && mc !== 'split') continue;
    const dead = (tm: number) => [...room.players.values()].filter((q) => q.team === tm && !q.assist && !q.alive).length, n = (tm: number) => [...room.players.values()].filter((q) => q.team === tm && !q.assist).length;
    if (room.counterMode[t] === 'hold' && dead(1 - t) >= C.BOT_COUNTER.trigger) { room.counterMode[t] = 'attack'; room.counterN[t]++; }
    else if (room.counterMode[t] === 'attack' && dead(t) === n(t)) room.counterMode[t] = 'hold';
  }
  for (const t of [0, 1]) withTeam(t, () => { room.scUpdate(t); antiKobako(room, t); kdUpdate(room, t); trUpdate(room, t); keUpdate(room, t); });
  for (const p of room.players.values()) if (p.bot && p.alive && !(room.practice && p.id === 'foe' && room.foeMode === 'stand')) room.botThink(p, obs); // 練習の棒立ちは考えない（動かない）
}

// コバコ狩り対策（integ1b。kobako 以外の作戦）: コバコが倒されてから、復活して BOT_ANTI_KOBAKO.chase 秒たつまでの間、1人が復活地点へ向かう
// 選ぶのは、その時に復活地点に一番近い、生きていてパワーアップしていない Bot（役割の決まったキャラ botRole は除く）。倒されたり・パワーアップしたら選び直す
function antiKobako(room: GameRoom, t: number) {
  const mc = room.macros[t].split('+')[0], on = mc !== 'kobako' && !C.BOT_KBDEF.variants[mc] && !mc.startsWith('tkrush') && !mc.startsWith('kbesc') && room.courierKo && (room.couriers.length === 0 || room.now < room.courierAt + C.BOT_ANTI_KOBAKO.chase);
  if (!on) { room.akb[t] = null; return; }
  const ok = (q?: Player) => !!q && q.team === t && q.bot && !q.assist && q.alive && !q.ult && !SKILLS[q.char]?.botRole;
  if (ok(room.players.get(room.akb[t] ?? ''))) return;
  const at = room.courierSpawnAt().at;
  room.akb[t] = [...room.players.values()].filter((q) => ok(q)).sort((u, v) => Math.hypot(u.x - at.x, u.y - at.y) - Math.hypot(v.x - at.x, v.y - at.y))[0]?.id ?? null;
}

// マクロ kbdef（kbdef1）の初期化: 役割の決まったキャラ（botRole）とアシスト以外から先頭 guards 人を守り役に（持ち場 BOT_KOBAKO.spots の順）
export function kdInit(room: GameRoom, t: number) { return withTeam(t, () => kdInit0(room, t)); }
function kdInit0(room: GameRoom, t: number) {
  const v = C.BOT_KBDEF.variants[room.macros[t].split('+')[0]];
  if (!v) { room.kd[t] = null; return; }
  const g = [...room.players.values()].filter((q) => q.team === t && q.bot && !q.assist && !SKILLS[q.char]?.botRole).slice(0, v.guards).map((q) => q.id);
  room.kd[t] = { guards: C.BOT_KOBAKO.spots.map((_, i) => g[i] ?? null), push: false, pushN: 0, gank: null, gankN: 0, handN: 0 };
}

// マクロ kbdef: 守り役の引き継ぎ、攻め上がりと救援先を決める
function kdUpdate(room: GameRoom, t: number) {
  const kd = room.kd[t], v = C.BOT_KBDEF.variants[room.macros[t].split('+')[0]];
  if (!kd || !v) return;
  const all = [...room.players.values()], K = C.BOT_KBDEF;
  // 引き継ぎ（kbdef1 2回目）: 守り役が倒れた・パワーアップした（または空き）なら、持ち場に一番近い、生きていてパワーアップしていない守り役でない味方（botRole・アシスト除く）が継ぐ。いなければ空き
  C.BOT_KOBAKO.spots.forEach((s, i) => {
    const q = room.players.get(kd.guards[i] ?? '');
    if (q && q.alive && !(q.ult && !q.ult.pending)) return;
    const next = all.filter((u) => u.team === t && u.bot && !u.assist && u.alive && !u.ult && !kd.guards.includes(u.id) && !SKILLS[u.char]?.botRole).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
    if (!next && !q) return;
    if (next) kd.handN++;
    kd.guards[i] = next?.id ?? null;
  });
  const power = (tm: number) => all.filter((q) => q.team === tm && q.alive).reduce((s, q) => s + (q.assist ? K.assistW[Math.min(q.tier, K.assistW.length - 1)] : 1), 0);
  const adv = power(t) - power(1 - t); // 全員の攻め上がりは戦力差だけ（パワーアップしたキャラは本人だけ攻め上がる。本人）
  const mine = all.filter((q) => q.team === t && !q.assist && !kd.guards.includes(q.id));
  if (!kd.push && adv >= v.push) { kd.push = true; kd.pushN++; }
  else if (kd.push && (v.wipe ? mine.every((q) => !q.alive) : adv < v.push)) kd.push = false;
  // 救援先: 敵が近くに見える持ち場（コバコが倒れていれば復活地点に近い方）＞ 守り役が倒れている持ち場
  const obs = room.obstacles(), spots = C.BOT_KOBAKO.spots;
  const foeNear = (s: Pt) => all.some((e) => e.team !== t && !e.assist && e.alive && !room.effect(e, 'hidden') && Math.hypot(e.x - s.x, e.y - s.y) <= K.gankR && room.visibleTo(t, e.x, e.y, obs));
  const at = room.couriers.length ? null : room.courierSpawnAt().at, dd = (s: Pt) => (at ? Math.hypot(s.x - at.x, s.y - at.y) : 0);
  const g = spots.filter((s) => foeNear(s)).sort((a, b) => dd(a) - dd(b))[0] ?? spots.find((_, i) => { const q = room.players.get(kd.guards[i] ?? ''); return !q || !q.alive; }) ?? null;
  if (g && g !== kd.gank) kd.gankN++;
  kd.gank = g;
}

// マクロ kbesc（kbdef1 5回目）: コバコの護衛2人と、コバコが倒れている間の待ち伏せ組（2人ずつ）を決める。生きていてパワーアップしていない、botRole・アシスト以外の味方から
function keUpdate(room: GameRoom, t: number) {
  const ke = room.ke[t];
  if (!ke) return;
  const ok = (q?: Player) => !!q && q.team === t && q.bot && !q.assist && q.alive && !(q.ult && !q.ult.pending) && !SKILLS[q.char]?.botRole;
  const cands = [...room.players.values()].filter((q) => ok(q)), c = room.couriers[0], S = C.BOT_KOBAKO.spots;
  if (c) {
    ke.amb = [[], []];
    ke.esc = ke.esc.map((id) => (ok(room.players.get(id ?? '')) ? id : null));
    for (let i = 0; i < ke.esc.length; i++) if (!ke.esc[i]) ke.esc[i] = cands.filter((q) => !ke.esc.includes(q.id)).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0]?.id ?? null;
    return;
  }
  ke.esc = [null, null];
  const d = (q: Player, i: number) => Math.hypot(q.x - S[i].x, q.y - S[i].y), sorted = [...cands].sort((a, b) => d(a, 0) - d(a, 1) - (d(b, 0) - d(b, 1))), h = Math.ceil(sorted.length / 2);
  ke.amb = [sorted.slice(0, h).map((q) => q.id), sorted.slice(h).map((q) => q.id)]; // 玄関に近い順に半分ずつ
}

// マクロ tkrush（kbdef1 4回目）: ラッシュの開始・集合・出発・終了と記録
function trUpdate(room: GameRoom, t: number) {
  const tr = room.tr[t];
  if (!tr) return;
  const all = [...room.players.values()], W = C.BOT_KBDEF.assistW, R = C.BOT_TKRUSH, boss = room.bosses[1 - t];
  const power = (tm: number) => all.filter((q) => q.team === tm && q.alive).reduce((s, q) => s + (q.assist ? W[Math.min(q.tier, W.length - 1)] : 1), 0);
  const adv = power(t) - power(1 - t) >= 1, ults = all.filter((q) => q.team === t && !q.assist && q.alive && q.ult && !q.ult.pending);
  const dmg = () => room.bossDmg[t].player + room.bossDmg[t].assist;
  if (!tr.on) {
    if (!adv || !ults.length) return;
    const u = ults.sort((a, b) => Math.hypot(a.x - boss.x, a.y - boss.y) - Math.hypot(b.x - boss.x, b.y - boss.y))[0];
    Object.assign(tr, { on: true, go: false, t0: room.now, rally: { x: u.x, y: u.y }, members: all.filter((q) => q.team === t && q.bot && !q.assist && q.alive && !SKILLS[q.char]?.botRole).map((q) => q.id), b0: dmg() });
    tr.n++;
    return;
  }
  for (const id of [...tr.members]) if (!room.players.get(id)?.alive) { tr.members = tr.members.filter((x) => x !== id); tr.deaths++; } // 倒れた参加者は抜ける
  tr.bossDmg += dmg() - tr.b0; tr.b0 = dmg();
  const end = room.macros[t].split('+')[0] === 'tkrushc' ? !adv && !ults.length : !tr.members.length;
  if (end || !tr.members.length) { tr.on = false; if (!tr.go) tr.gatherSec += room.now - tr.t0; return; }
  if (!tr.go) {
    const near = tr.members.every((id) => { const q = room.players.get(id)!; return Math.hypot(q.x - tr.rally.x, q.y - tr.rally.y) <= R.gather; });
    if (near || room.now - tr.t0 >= R.wait) { tr.go = true; tr.gatherSec += room.now - tr.t0; if (!near) tr.timeoutN++; }
  }
}

// Botが技を使う価値があるか（技の範囲内に対象がいるか）
export function botSkillUseful(room: GameRoom, p: Player): boolean {
  return SKILLS[p.char]?.botUse(room, p) ?? false;
}

// Bot の技の判定用: 半径 r 内に ok を満たす敵の対象がいて、遮られていないか
export function nearFoe(room: GameRoom, p: Player, r: number, ok: (t: Thing) => boolean) {
  return room.inCircle(p, p.x, p.y, r).some((t) => ok(t) && room.targetable(t) && room.reach(p, t));
}

// 詰まり判定: 戦闘中でないのに一定時間ほとんど動いていなければ、今の目的地を一時的に避ける
export function botStuck(room: GameRoom, p: Player, fighting: boolean) {
  if (fighting || Math.hypot(p.x - p.stuckX, p.y - p.stuckY) > C.BOT_STUCK_RADIUS) {
    Object.assign(p, { stuckX: p.x, stuckY: p.y, stuckSince: room.now });
    return;
  }
  if (room.now - p.stuckSince < C.BOT_STUCK_TIME || !p.goal) return;
  p.penalty.set(p.goal, room.now + C.BOT_PENALTY_TIME);
  p.path = []; p.pathAt = -Infinity;
  if (p.goal.startsWith('room:')) { p.visited.push(p.raidBase); p.raidBase = -1; }
  Object.assign(p, { stuckX: p.x, stuckY: p.y, stuckSince: room.now });
}

export function botThink(room: GameRoom, p: Player, obs: Rect[]) { return withTeam(p.team, () => think(room, p, obs)); }
function think(room: GameRoom, p: Player, obs: Rect[]) {
  if (p.assist) return room.assistThink(p, obs);
  if (room.sc[p.team] && !room.sc[p.team]!.abort && !SKILLS[p.char]?.botRole && room.scThink(p, obs)) return; // マクロ soracannon（botai4）。役割が決まっているキャラ（botRole）は加わらない
  const ph = p.phys ? C.BOT_PHYS[p.phys] : undefined; // フィジカル（中は undefined＝今の値）
  const dist = (o: Pt) => Math.hypot(o.x - p.x, o.y - p.y);
  // 近い順。同じくらい近い候補はランダムに選ぶ。詰まった目的地（penalty）は避ける（全部避けるべきなら避けない）
  const avoid = (key: string) => (p.penalty.get(key) ?? 0) > room.now;
  const best = <X extends Pt>(a: X[], key: (x: X) => string) => {
    const ok = a.filter((x) => !avoid(key(x)));
    const list = (ok.length ? ok : a).map((x) => ({ x, d: Math.round(dist(x) / C.GRID_CELL), r: Math.random() })).sort((u, v) => u.d - v.d || u.r - v.r);
    return list[0]?.x;
  };
  const go = (to: Pt, key: string) => { p.goal = key; room.botGoto(p, to, obs); };
  let foes = [...room.players.values()].filter((e) => e.team !== p.team && e.alive && !room.effect(e, 'hidden') && dist(e) <= (ph?.aggro ?? C.BOT_AGGRO_RANGE) && room.visibleTo(p.team, e.x, e.y, obs));
  if (ph?.react) { // 反応の遅い Bot: 敵が見えてから react 秒たつまで気付かない（移動・経路はいつもどおり）
    const seen = (p.seenAt ??= new Map()), ids = new Set(foes.map((e) => e.id));
    for (const k of [...seen.keys()]) if (!ids.has(k)) seen.delete(k);
    for (const e of foes) if (!seen.has(e.id)) seen.set(e.id, room.now);
    foes = foes.filter((e) => room.now - seen.get(e.id)! >= ph.react);
  }
  // リコール: HPが低いとき（給湯室にいるときは使わない）。脅威あり（近くに見える敵／直近の被弾）の間は始めず、溜め中なら中断。給湯室に着いたら、HPが満タンになるまでご飯を食べる
  const fl = room.macros[p.team].split('+')[1] ?? '', L = C.BOT_LAYER;
  const allIn = fl.includes('w') && [...room.players.values()].some((q) => q.team === p.team && !q.assist && !q.alive); // 層 w: 味方が撤退中の間は帰還・逃げをせず攻め切る
  const low = !allIn && !room.atBase(p) && p.hp < room.maxHp(p) * (ph?.recallHp ?? C.BOT_RECALL_HP), threat = foes.length > 0 || room.now - p.hitAt < C.BOT_RECALL_SAFE;
  if (threat) { if (p.recallAt !== null) room.cancelRecall(p); }
  else if (low && p.recallAt === null && room.now >= p.recallBanUntil) p.recallAt = room.now;
  if (p.recallAt !== null) { room.rec.bot(p, 'recall'); room.setInput(p.id, 0, 0); return; } // 溜め中は止まる（移動・技で中断するため）
  if (p.eating && (p.hp >= room.maxHp(p) || !room.atBase(p))) p.eating = false;
  // 0. 技: CTが明けていて範囲内に対象がいれば使う
  // パワーアップ中（pending でない）は、敵大将が BOT_SKILL_SENSE 以内に見えていれば技を大将の向きへ（技の照準 skillAim が指名手配の敵より大将を選ぶ。kbdef1 ループ前の修正b）
  const ub = p.ult && !p.ult.pending && !p.assist ? room.bossFor(1 - p.team, p) : null, ubA = ub && Math.hypot(ub.x - p.x, ub.y - p.y) <= C.BOT_SKILL_SENSE && room.visibleTo(p.team, ub.x, ub.y, obs) ? Math.atan2(ub.y - p.y, ub.x - p.x) : undefined;
  if (room.phase === 'playing' && !room.calm && room.now >= p.skillReadyAt + (ph?.skillDelay ?? 0) && !room.effect(p, 'noSkill') && !(room.practice && p.id === 'foe' && room.foeMode !== 'bot') && room.botSkillUseful(p)) room.skill(p.id, ubA); // 練習の攻撃なしは技も使わない
  // マクロ kbtoku（kbdef1 3回目）: 陣営の徳が keep 未満の間、守り役・パワーアップ中・攻め上がり中でない者は徳を減らす行動を控える（自分から敵を追わない＝自陣側の敵・自分を最近撃った敵・指名手配の敵だけと戦う、盗み食いしない、救援・敵アシストの処理をしない）
  const kd = room.kd[p.team], kv = C.BOT_KBDEF.variants[room.macros[p.team].split('+')[0]], gi = kd ? kd.guards.indexOf(p.id) : -1;
  const save = !!kd && !!kv && kv.keep !== undefined && room.teams[p.team].toku < kv.keep && gi < 0 && !(p.ult && !p.ult.pending) && !kd.push;
  const ownSide = (x: number) => (p.team === 0 ? x < C.MAP_W / 2 : x > C.MAP_W / 2);
  if (save) { foes = foes.filter((e) => e.id === room.teams[1 - p.team].wanted || ownSide(e.x) || room.now - (p.lastHitBy.get(e.id) ?? -Infinity) < C.BOT_RECALL_SAFE); p.eating = false; }
  // マクロ tkrush: ラッシュの参加者。集合中は集合点へ、出発後は集団の中心から離れていれば寄り、敵キャラを狙わずに敵大将へ（下の役割 raid の処理。大将が見えたら攻撃）
  const tr = room.tr[p.team], rush = !!tr?.on && tr.members.includes(p.id);
  if (rush && !tr!.go) { room.rec.bot(p, 'rush'); if (Math.hypot(p.x - tr!.rally.x, p.y - tr!.rally.y) > 24) return go(tr!.rally, 'rally'); return room.setInput(p.id, 0, 0); }
  if (rush) {
    const ms = tr!.members.map((id) => room.players.get(id)!).filter((q) => q.alive), cx = ms.reduce((s, q) => s + q.x, 0) / ms.length, cy = ms.reduce((s, q) => s + q.y, 0) / ms.length;
    if (Math.hypot(p.x - cx, p.y - cy) > C.BOT_TKRUSH.spread) { room.rec.bot(p, 'rush'); return go({ x: cx, y: cy }, 'rushc'); }
    foes = [];
  }
  // 1. 近くの敵を攻撃（指名手配中の敵を優先）
  const wanted = foes.find((e) => e.id === room.teams[1 - p.team].wanted);
  const enemy = wanted ?? (ph?.focusLow ? [...foes].sort((u, v) => u.hp / room.maxHp(u) - v.hp / room.maxHp(v))[0] : best(foes, (e) => `p:${e.id}`));
  botStuck(room, p, !!enemy || !!p.tgt);
  // 低HPで脅威あり: 狙う敵の残りHPが自分以下なら攻撃、それ以外（見える敵がいない被弾を含む）は自陣の給湯室へ逃亡（射程内の敵には通常攻撃が自動で出る）。決定は BOT_FLEE_COMMIT 秒維持
  if (low && threat) {
    if (room.now >= p.lowUntil) { p.lowFight = !!enemy && enemy.hp <= p.hp * (ph?.fleeRatio ?? C.BOT_FLEE_RATIO); p.lowUntil = room.now + C.BOT_FLEE_COMMIT; }
    if (!p.lowFight || !enemy) { const r = C.RECALL_ROOMS[p.team]; room.rec.bot(p, 'flee'); return go({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, 'flee'); }
  }
  // マクロ kbesc（kbdef1 5回目）: 荷物の横取り＞護衛（コバコに近づく敵を2人で1人ずつ倒す・コバコの資材を拾う・付いて歩く）／待ち伏せ（復活地点の持ち場の敵を倒す）
  const ke = room.ke[p.team], KE = C.BOT_KBESC;
  if (ke && !rush && !(p.ult && !p.ult.pending) && !SKILLS[p.char]?.botRole) {
    const hug = room.macros[p.team].split('+')[0] === 'kbescm'; // kbescm（kbdef1 6回目。本人案）: 護衛はコバコに密着し、荷物へは近ければ経路を待たず直進
    const straight = (o: Pt) => room.setInput(p.id, o.x - p.x, o.y - p.y);
    const bx = best(room.items.filter((i) => i.kind.startsWith('box_') && dist(i) <= KE.box && room.visibleTo(p.team, i.x, i.y, obs)), (i) => `item:${i.id}`);
    if (bx) { room.rec.bot(p, 'item'); if (hug && dist(bx) <= KE.hugNear && lineOfSight(p.x, p.y, bx.x, bx.y, obs)) { p.goal = `item:${bx.id}`; return straight(bx); } return go(bx, `item:${bx.id}`); }
    const cc = room.couriers[0], vis = (e: Player) => e.team !== p.team && !e.assist && e.alive && !room.effect(e, 'hidden') && room.visibleTo(p.team, e.x, e.y, obs);
    if (cc && ke.esc.includes(p.id)) {
      room.rec.bot(p, 'escort');
      if (hug) { // 密着: 荷物の拾い判定（足元から上へ PICKUP_BOX.up）に入るよう、コバコの少し下（画面の y+）に立つ。敵は射程内なら通常攻撃が自動で出る（追わない）
        const at = { x: cc.x + (ke.esc.indexOf(p.id) ? 1 : -1) * KE.hugDx, y: cc.y + KE.hugDy }, d = dist(at);
        p.goal = 'hug';
        if (d <= 2) return room.setInput(p.id, 0, 0);
        if (d <= KE.hugNear && lineOfSight(p.x, p.y, at.x, at.y, obs)) return straight(at);
        return go(at, 'hug');
      }
      const th = [...room.players.values()].filter((e) => vis(e) && Math.hypot(e.x - cc.x, e.y - cc.y) <= KE.threat).sort((a, b) => Math.hypot(a.x - cc.x, a.y - cc.y) - Math.hypot(b.x - cc.x, b.y - cc.y))[0];
      if (th) { p.goal = `p:${th.id}`; return botFight(room, p, th, C.PLAYER_RADIUS, obs); }
      const m = best(room.materials.filter((q) => q.big && Math.hypot(q.x - cc.x, q.y - cc.y) <= KE.threat), (q) => `mat:${q.id}`);
      if (m) return go(m, `mat:${m.id}`);
      if (dist(cc) > KE.follow) return go(cc, 'escort');
      return room.setInput(p.id, 0, 0);
    }
    const ai = cc ? -1 : ke.amb.findIndex((g) => g.includes(p.id));
    if (ai >= 0) {
      const s = C.BOT_KOBAKO.spots[ai];
      room.rec.bot(p, 'kbguard');
      if (dist(s) > KE.leash) return go(s, 'amb');
      const th = [...room.players.values()].filter((e) => vis(e) && Math.hypot(e.x - s.x, e.y - s.y) <= KE.leash).sort((a, b) => dist(a) - dist(b))[0];
      if (th) { p.goal = `p:${th.id}`; return botFight(room, p, th, C.PLAYER_RADIUS, obs); }
      if (dist(s) > 24) return go(s, 'amb');
      return room.setInput(p.id, 0, 0);
    }
  }
  // マクロ kbdef（kbdef1 2回目）: 守り役は持ち場から leash より離れたら、交戦・コバコ・荷物をやめて戻る（撤退後の食事中は除く）
  if (kv && gi >= 0 && !p.eating && dist(C.BOT_KOBAKO.spots[gi]) > C.BOT_KBDEF.leash) { room.rec.bot(p, 'kbguard'); return go(C.BOT_KOBAKO.spots[gi], 'kbguard'); }
  if (kv?.noCourier && gi >= 0) { // kbtoku: 守り役は持ち場の近く（leash 以内）の荷物を最優先で拾う（敵が倒したコバコの荷物の横取り）
    const s = C.BOT_KOBAKO.spots[gi], bx = best(room.items.filter((i) => i.kind.startsWith('box_') && Math.hypot(i.x - s.x, i.y - s.y) <= C.BOT_KBDEF.leash && room.visibleTo(p.team, i.x, i.y, obs)), (i) => `item:${i.id}`);
    if (bx) { room.rec.bot(p, 'item'); return go(bx, `item:${bx.id}`); }
  }
  if (SKILLS[p.char]?.botPlan?.(room, p, obs)) return; // キャラ専用の動き（ユーレイちゃん: 指名手配の敵へ向かって撃ち、離れる）
  if (enemy) { room.rec.bot(p, 'fight'); return botFight(room, p, enemy, C.PLAYER_RADIUS, obs); }
  if (p.eating) { const f = best(room.items.filter((i) => i.kind === 'heal' && inRect(i.x, i.y, C.RECALL_ROOMS[p.team])), (i) => `item:${i.id}`); if (f) { room.rec.bot(p, 'eat'); return go(f, `item:${f.id}`); } }
  // マクロ kobako（botai5・kobako1）: 狩り役2人がコバコの出現場所（BOT_KOBAKO.spots＝玄関・ウッドデッキ）に1人ずつ待ち、コバコを狩り続ける。パワーアップを受けたら（68-1 A）大将へ向かい、一番近い、生きていてパワーアップしていない狩り役でない味方へその持ち場を引き継ぐ（68-2 A。戻らない。いなければ空けて、次に条件を満たした味方が継ぐ）。役割の決まったキャラ（botRole、ユーレイちゃん）は狩り役にしない（kbdef1 ループ前の修正a）
  const kb = room.kb[p.team];
  let spot = -1;
  if (kb && p.bot) {
    spot = kb.hunters.indexOf(p.id);
    if (spot < 0 && p.alive && !p.ult && !SKILLS[p.char]?.botRole && (spot = kb.hunters.indexOf(null)) >= 0) { kb.hunters[spot] = p.id; p.role = 'kobako'; }
    if (spot >= 0 && p.ult && !p.ult.pending) {
      const next = [...room.players.values()].filter((q) => q.team === p.team && q.bot && !q.assist && q.alive && !q.ult && !kb.hunters.includes(q.id) && !SKILLS[q.char]?.botRole).sort((u, v) => dist(u) - dist(v))[0];
      kb.handoffs.push({ t: Math.round(room.now * 10) / 10, spot, from: p.id, to: next?.id ?? null });
      kb.hunters[spot] = next?.id ?? null; p.role = 'raid'; if (next) next.role = 'kobako'; spot = -1;
    }
  }
  // 2. コバコ: 落とした荷物をすぐ拾える位置にいるときだけ攻撃する
  const c = kv?.noCourier || rush || ke ? undefined : room.couriers[0]; // kbtoku: コバコを攻撃しない
  if (c && dist(c) <= C.BOT_COURIER_RANGE && room.visibleTo(p.team, c.x, c.y, obs)) {
    p.goal = `c:${c.id}`; room.rec.bot(p, 'courier');
    if (dist(c) <= C.ATTACK_RANGE + C.PLAYER_RADIUS - 4 && lineOfSight(p.x, p.y, c.x, c.y, obs)) { room.setInput(p.id, 0, 0); return room.attack(p.id, Math.atan2(c.y - p.y, c.x - p.x), true); }
    return room.botGoto(p, c, obs);
  }
  // 3. 見えている荷物を拾いに行く（触れると拾う）
  const box = rush ? undefined : best(room.items.filter((i) => i.kind.startsWith('box_') && room.visibleTo(p.team, i.x, i.y, obs)), (i) => `item:${i.id}`);
  if (box) { room.rec.bot(p, 'item'); return go(box, `item:${box.id}`); }
  // コアブレイク: 削られた自陣のコアへ近い Bot が守りに戻り、コアの近く（defendR 以内）の見える敵を迎え撃つ（本人 12/9「最低限」）
  if (room.core && !rush) { const dc = Core.botDefend(room, p); if (dc) {
    const d2 = (e: Pt) => Math.hypot(e.x - dc.x, e.y - dc.y), atk = [...room.players.values()].filter((e) => e.team !== p.team && e.alive && !room.effect(e, 'hidden') && d2(e) <= L.defendR && room.visibleTo(p.team, e.x, e.y, obs)).sort((u, v) => d2(u) - d2(v))[0];
    room.rec.bot(p, 'guard');
    if (atk) return botFight(room, p, atk, C.PLAYER_RADIUS, obs);
    if (dist(dc) > C.BOSS_RADIUS * 3) return go(dc, 'guard');
    return room.setInput(p.id, 0, 0);
  } }
  // コアブレイク（handoff_core1）: 物資（予告中の場所・箱・出た物資）へ、陣営ごとに近い Bot が向かう。箱は殴って開ける
  if (room.core && !rush) { const sp = Core.botSupply(room, p); if (sp) { room.rec.bot(p, 'item'); if (sp.box && dist(sp) <= C.ATTACK_RANGE + C.CORE.supply.box.r - 4 && lineOfSight(p.x, p.y, sp.x, sp.y, obs)) { room.setInput(p.id, 0, 0); return room.attack(p.id, Math.atan2(sp.y - p.y, sp.x - p.x), true); } if (sp.box || dist(sp) > 24) return go(sp, 'supply'); return room.setInput(p.id, 0, 0); } }
  // マクロ kbdef（kbdef1）: 守り役は常に持ち場でコバコを追う（持ち場から leash 以内）／待つ。徳稼ぎ（パワーアップ中を除く）は攻め上がり中でなければ敵アシストの処理＞救援＞資材
  const ulting = !!p.ult && !p.ult.pending;
  if (kd && kv && !SKILLS[p.char]?.botRole) {
    if (gi >= 0) {
      room.rec.bot(p, 'kbguard');
      if (c && room.visibleTo(p.team, c.x, c.y, obs) && Math.hypot(c.x - C.BOT_KOBAKO.spots[gi].x, c.y - C.BOT_KOBAKO.spots[gi].y) <= C.BOT_KBDEF.leash) {
        p.goal = `c:${c.id}`;
        if (dist(c) <= C.ATTACK_RANGE + C.PLAYER_RADIUS - 4 && lineOfSight(p.x, p.y, c.x, c.y, obs)) { room.setInput(p.id, 0, 0); return room.attack(p.id, Math.atan2(c.y - p.y, c.x - p.x), true); }
        return room.botGoto(p, c, obs);
      }
      const at = C.BOT_KOBAKO.spots[gi];
      if (dist(at) > 24) return go(at, 'kbguard');
      return room.setInput(p.id, 0, 0);
    }
  }
  if (kd && kv && !kd.push && !ulting && !save && !SKILLS[p.char]?.botRole) {
    const ea = enemyAssist(room, p);
    if (ea) { room.rec.bot(p, 'gank'); p.goal = `p:${ea.id}`; return botFight(room, p, ea, C.PLAYER_RADIUS, obs); }
    if (kd.gank) { room.rec.bot(p, 'gank'); if (dist(kd.gank) > 24) return go(kd.gank, 'gank'); return room.setInput(p.id, 0, 0); }
  }
  // 狩り役（kobako）・コバコ狩り対策（antikb。integ1b）: 見えているコバコを追って倒す。いなければ持ち場（狩り役）か次の出現場所（対策）で待つ。見えた敵とは上の 1. で戦う
  const helper = !!kb && fl.includes('h') && p.role === 'gather' && !SKILLS[p.char]?.botRole; // 層 h（kobako+h。botloop のルール改良 r2）: 資材集めの1人も次の出現場所へ行き、そこの狩り役と2人で守り役に数的有利を作る（持ち場は2つとも埋めたまま）
  const anti = room.akb[p.team] === p.id || helper;
  if ((kb && spot >= 0) || anti) {
    const st = anti && !helper ? 'antikb' : 'kobako';
    room.rec.bot(p, st);
    if (c && room.visibleTo(p.team, c.x, c.y, obs)) {
      p.goal = `c:${c.id}`;
      if (dist(c) <= C.ATTACK_RANGE + C.PLAYER_RADIUS - 4 && lineOfSight(p.x, p.y, c.x, c.y, obs)) { room.setInput(p.id, 0, 0); return room.attack(p.id, Math.atan2(c.y - p.y, c.x - p.x), true); }
      return room.botGoto(p, c, obs);
    }
    const at = anti || fl.includes('p') ? room.courierSpawnAt().at : C.BOT_KOBAKO.spots[spot]; // 層 p（kobako+p。botloop のルール改良 r1）: 狩り役2人とも次の出現場所で待つ（持ち場1人ずつでなく2人組で守り役に数的有利を作る）
    if (dist(at) > 24) return go(at, st);
    return room.setInput(p.id, 0, 0);
  }
  // 4. 役割: 資材集め（一番近い資材）か、敵陣の見回り
  // マクロの層（botai2。層のない std は今の役割のまま）: e 終盤リードで守り ＞ u パワーアップ中は攻め ＞ a アシストに同行 ＞ 土台の役割
  let role: string = p.role;
  if (role === 'counter') role = room.counterMode[p.team] === 'attack' ? 'raid' : 'guard'; // counter: 構えは守り、逆襲は攻め
  if (room.sc[p.team]?.abort) role = [...room.players.values()].filter((q) => q.team === p.team && !q.assist).indexOf(p) % 2 === 0 ? 'gather' : 'raid'; // soracannon をやめた後は std の役割
  if (allIn) role = 'raid';
  else if (rush) role = 'raid'; // tkrush のラッシュ
  else if ((kd && kv || tr) && !!p.ult && !p.ult.pending) role = 'ultraid'; // kbdef: パワーアップしたキャラは本人だけ攻め上がる（本人）
  else if (kd?.push) role = 'raid'; // kbdef の攻め上がり
  else if (fl) {
    const pct = (t: number) => room.bosses[t].hp / C.BOSS_HP;
    if (fl.includes('e') && room.timeLeft <= L.endSec && pct(p.team) > pct(1 - p.team)) { role = 'guard'; room.endDefend[p.team] = true; }
    else if (fl.includes('u') && p.ult && !p.ult.pending) role = 'ultraid';
    else if (fl.includes('a') && escorts(room, p.team).includes(p)) role = 'escort';
  }
  role = SKILLS[p.char]?.botRole ?? role; // 作戦・層に関係ない役割（ユーレイちゃんは徳回収）
  if (role === 'guard') { // 守り: 自陣の大将の近く（defendR 以内）にいる見える敵を迎え撃つ。いなければ大将のそばで待つ
    const own = room.bossFor(p.team, p), d2 = (e: Pt) => Math.hypot(e.x - own.x, e.y - own.y);
    const atk = [...room.players.values()].filter((e) => e.team !== p.team && e.alive && !room.effect(e, 'hidden') && d2(e) <= L.defendR && room.visibleTo(p.team, e.x, e.y, obs)).sort((u, v) => d2(u) - d2(v))[0];
    room.rec.bot(p, 'guard');
    if (atk) return botFight(room, p, atk, C.PLAYER_RADIUS, obs);
    if (dist(own) > C.BOSS_RADIUS * 3) return go(own, 'guard');
    return room.setInput(p.id, 0, 0);
  }
  if (role === 'escort') { // 同行: 味方のアシストのそばにつき、アシストの近く（escortFight 以内）の見える敵と戦う
    const a = room.teamAssist(p.team)!, d2 = (e: Pt) => Math.hypot(e.x - a.x, e.y - a.y);
    const atk = [...room.players.values()].filter((e) => e.team !== p.team && e.alive && !room.effect(e, 'hidden') && d2(e) <= L.escortFight && room.visibleTo(p.team, e.x, e.y, obs)).sort((u, v) => d2(u) - d2(v))[0];
    room.rec.bot(p, 'escort');
    if (atk) return botFight(room, p, atk, C.PLAYER_RADIUS, obs);
    if (dist(a) > L.escortNear) return go(a, 'escort');
    return room.setInput(p.id, 0, 0);
  }
  if (role === 'gather') {
    room.rec.bot(p, 'gather');
    const enemySide = (x: number) => (p.team === 0 ? x > C.MAP_W / 2 : x < C.MAP_W / 2), pri = room.macros[p.team].startsWith('steal') ? room.materials.filter((q) => q.big || (q.hi && enemySide(q.x))) : []; // steal: コバコの資材・敵陣の裏側の資材を優先
    const m = best(pri.length ? pri : room.materials, (m) => `mat:${m.id}`);
    return m ? go(m, `mat:${m.id}`) : go({ x: C.MAP_W / 2, y: C.MAP_H / 2 }, 'center');
  }
  const boss = room.bossFor(1 - p.team, p);
  room.rec.bot(p, role === 'ultraid' ? 'ultraid' : rush ? 'rush' : kd?.push ? 'push' : 'raid');
  if (room.visibleTo(p.team, boss.x, boss.y, obs)) { p.goal = 'boss'; room.rec.bot(p, role === 'ultraid' ? 'ultraid' : 'boss'); return botFight(room, p, boss, C.BOSS_RADIUS, obs); }
  const bs = room.bases[1 - p.team];
  // 未見回りの部屋のうち近い部屋（同じくらいならランダム、詰まった部屋は避ける）
  const next = () => best(bs.map((b, i) => ({ ...b, i })).filter((b) => !p.visited.includes(b.i)), (b) => `room:${b.i}`)!.i;
  if (p.raidBase < 0) { if (p.visited.length >= bs.length) p.visited = []; p.raidBase = next(); }
  if (dist(bs[p.raidBase]) < 40) { // 見えないので次の拠点へ
    p.visited.push(p.raidBase);
    if (p.visited.length >= bs.length) p.visited = [p.raidBase];
    p.raidBase = next();
  }
  const b = bs[p.raidBase];
  if (SKILLS[p.char]?.botMove?.(room, p, b, obs)) return;
  go(b, `room:${p.raidBase}`);
}

// アシスト: 敵大将へ経路探索で前進し、着いたら攻撃する（途中の敵は射程内ならオートアタック、前進は止めない）
// 両陣営のアシストが出ているときは、互いを最優先の目標にする（相手が倒れたら敵大将への前進に戻る）
export function assistThink(room: GameRoom, p: Player, obs: Rect[]) {
  const foe = enemyAssist(room, p);
  if (foe) { p.goal = `p:${foe.id}`; return botFight(room, p, foe, C.PLAYER_RADIUS, obs); }
  if (room.macros[p.team].split('+')[1]?.includes('a')) { // マクロの層 a: 同行役が全員 assistWait より遠い間は進まずに待つ（単騎で攻め込んで倒されないように）
    const es = escorts(room, p.team);
    if (es.length && es.every((e) => Math.hypot(e.x - p.x, e.y - p.y) > C.BOT_LAYER.assistWait)) return room.setInput(p.id, 0, 0);
  }
  const boss = room.bossFor(1 - p.team, p);
  p.goal = 'boss';
  botFight(room, p, boss, C.BOSS_RADIUS, obs);
}

export function enemyAssist(room: GameRoom, p: Player) {
  return [...room.players.values()].find((q) => q.assist && q.alive && q.team !== p.team);
}

// 射程まで近づく（攻撃はオートアタック）
export function botFight(room: GameRoom, p: Player, t: Pt, tr: number, obs: Rect[]) {
  const d = Math.hypot(t.x - p.x, t.y - p.y);
  if (d <= room.atkRange(p) + tr - 6 && lineOfSight(p.x, p.y, t.x, t.y, obs.filter((o) => !inRect(t.x, t.y, o)))) {
    room.setInput(p.id, 0, 0);
    p.face = Math.atan2(t.y - p.y, t.x - p.x);
  } else room.botGoto(p, t, obs);
}

export function botGoto(room: GameRoom, p: Player, to: Pt, obs: Rect[]) {
  if (room.now - p.pathAt >= C.BOT_REPATH || !p.path.length) {
    p.path = findPath(p, to, moveWalls(p.char, obs), moveWalls(p.char, room.walls));
    p.pathAt = room.now;
  }
  const reach = Math.max(6, room.speedOf(p) / C.TICK_HZ); // 6px 以内、または1tick の移動量以内なら着いた（速いキャラが経由点を行き過ぎて往復しないように）
  while (p.path.length && Math.hypot(p.path[0].x - p.x, p.path[0].y - p.y) < reach) p.path.shift();
  const n = p.path[0];
  if (n) room.setInput(p.id, n.x - p.x, n.y - p.y);
  else room.setInput(p.id, 0, 0);
}

// マクロの層 a の同行役: 味方のアシストが出ている間、アシストに近い生存中の Bot（アシスト以外）から BOT_LAYER.escort 人
export function escorts(room: GameRoom, team: number): Player[] {
  const a = room.teamAssist(team);
  if (!a) return [];
  return [...room.players.values()].filter((q) => q.team === team && q.bot && !q.assist && q.alive).sort((u, v) => Math.hypot(u.x - a.x, u.y - a.y) - Math.hypot(v.x - a.x, v.y - a.y)).slice(0, C.BOT_LAYER.escort);
}
