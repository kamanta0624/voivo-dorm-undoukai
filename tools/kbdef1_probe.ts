// kbdef1 調査: kbdef 対 kobako で、守り役を置いてもコバコ狩りを止められない理由を探る（作戦・挙動は変えない。部屋のメソッドを包んで記録するだけ）
// 実行: npx tsx tools/kbdef1_probe.ts [--n 20] [--macro kbdef]  → logs/kbdef1_probe.json と表（標準出力）。キャラの選び方は botai.ts --plan kbdef1 と同じ
import { randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CONFIG as C } from '../src/shared/config';
import { GameRoom } from '../src/server/GameRoom';
import { kdInit } from '../src/server/bot';
import { PICKABLE, CHARS } from '../src/shared/chars';
import { roomAt } from '../src/server/commentary';

const MAC = (() => { const i = process.argv.indexOf('--macro'); return i > 0 ? process.argv[i + 1] : 'kbdef'; })(), N = (() => { const i = process.argv.indexOf('--n'); return i > 0 ? Number(process.argv[i + 1]) : 20; })(), DT = 1 / C.TICK_HZ;
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hyp = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y), r0 = (x: number) => Math.round(x);
const NEAR = C.ATTACK_RANGE + C.PLAYER_RADIUS; // コバコに「着いた」＝近接が届く距離
const AT_POST = 100; // 持ち場にいるとみなす距離
const melee = (ch: string) => (CHARS as any)[ch]?.aa?.[0]?.kind !== 'shot';

const hugT = { on: 0, all: 0 }, koPick: Record<string, number> = {}, escKo = { n: 0, withEsc: 0 }, amb = { kills: 0, deaths: 0 }, steals: Record<string, number> = {}, tokuRaw: Record<string, number> = {}, tokuEff: Record<string, number> = {}, assists: any[] = [], bossD: Record<string, number> = {}, kos: any[] = [], spawns: any[] = [], picks: any[] = [], duels: any[] = [], away: Record<string, number> = {}, awayH: Record<string, number> = {};
let pushT = 0, playT = 0, wins = 0;

async function match(seed: number, kdTeam: number) {
  const random = Math.random; Math.random = rng(seed); GameRoom.matchSeed = seed;
  try {
    const r: any = new (GameRoom as any)();
    r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
    Object.defineProperty(r, 'clients', { value: [] });
    r.onCreate(); r.notice = () => {};
    r.macros = kdTeam === 0 ? [MAC, 'kobako'] : ['kobako', MAC];
    r.startMatch();
    { // botai.ts --plan kbdef1 と同じ選び方
      const TOP = ['zunko', 'mochiko', 'whitecul', 'aru', 'sayo', 'metan', 'kiritan'], rest = PICKABLE.filter((c) => !TOP.includes(c));
      const draw = (a: string[], k: number) => { const b = [...a], o: string[] = []; while (o.length < k && b.length) o.push(b.splice(Math.floor(Math.random() * b.length), 1)[0]); return o; };
      const mix = Math.random() < 1 / 3 ? 1 + Math.floor(Math.random() * 2) : 0, cs = [...draw(TOP, 4 - mix), ...draw(rest, mix)];
      [...r.players.values()].filter((q: any) => q.team === kdTeam && !q.assist).forEach((q: any, i: number) => { q.char = cs[i]; q.sk = {}; q.st = {}; q.hp = r.maxHp(q); });
      kdInit(r, kdTeam);
    }
    const kbT = 1 - kdTeam, P = (id: string | null) => (id ? r.players.get(id) : null);
    const guards = () => (r.kd[kdTeam]?.guards ?? r.ke[kdTeam]?.esc ?? []) as (string | null)[], pushOn = () => !!(r.kd[kdTeam]?.push ?? r.tr[kdTeam]?.on), hunters = () => r.kb[kbT].hunters as (string | null)[];
    const roleOf = (q: any) => !q || q.assist ? 'assist' : q.team === kdTeam ? (guards().includes(q.id) ? 'guard' : 'kdOther') : (hunters().includes(q.id) ? 'hunter' : 'kbOther');
    const state = (q: any) => (!q ? 'none' : !q.alive ? 'dead' : r.rec.botState.get(q.id) ?? '?');
    const snap = (q: any, i: number, c: any, team: number) => q ? { char: q.char, alive: q.alive, state: state(q), post: r0(hyp(q, C.BOT_KOBAKO.spots[i])), toC: c ? r0(hyp(q, c)) : null, seesC: c ? r.visibleTo(team, c.x, c.y, r.obstacles()) : null } : null;
    let spawn: any = null, killer: any = null;
    // 記録の包み（挙動は変えない）
    const sp = r.spawnCourier.bind(r);
    r.spawnCourier = () => {
      sp(); const c = r.couriers[0], end = r.courierSpawnAt().end;
      const nearest = (ids: (string | null)[]) => Math.min(...ids.map(P).filter((q: any) => q?.alive).map((q: any) => hyp(q, c)), Infinity);
      spawn = { t: r.now, spot: end ? 'smoking' : 'entrance', guardD: r0(nearest(r.ke[kdTeam] ? [...r.players.values()].filter((q: any) => q.team === kdTeam && !q.assist).map((q: any) => q.id) : guards())), hunterD: r0(nearest(hunters())), guardAt: null as number | null, hunterAt: null as number | null, g: snap(P(guards()[end ? 1 : 0]), end ? 1 : 0, c, kdTeam), h: snap(P(hunters()[end ? 1 : 0]), end ? 1 : 0, c, kbT), push: pushOn() };
      spawns.push(spawn);
    };
    const rc = r.rec.courier.bind(r.rec); r.rec.courier = (room: any, p: any) => { killer = p; rc(room, p); };
    const ko = r.koCourier.bind(r);
    r.koCourier = (c: any, team: number) => {
      if (r.couriers.includes(c)) {
        if (team !== kdTeam && r.ke[kdTeam]) { escKo.n++; if (guards().some((id) => { const q = P(id); return q?.alive && hyp(q, c) <= C.BOT_KBESC.threat; })) escKo.withEsc++; }
        kos.push({ seed, t: r0(r.now), team: team === kdTeam ? 'kbdef' : 'kobako', role: roleOf(killer), char: killer?.char, melee: melee(killer?.char), room: roomAt(c.x, c.y), since: spawn ? Math.round((r.now - spawn.t) * 10) / 10 : null, spawnSpot: spawn?.spot ?? 'start', push: pushOn(),
          guards: guards().map((id, i) => snap(P(id), i, c, kdTeam)), hunters: hunters().map((id, i) => snap(P(id), i, c, kbT)) });
      }
      const n0 = r.items.length; ko(c, team); if (r.items.length > n0) dropBy.set(r.items[r.items.length - 1].id, team);
    };
    let inBox = false; const dropBy = new Map<number, number>();
    const ti = r.takeItem.bind(r); r.takeItem = (p: any, it: any) => { if (it.kind.startsWith('box_') && dropBy.get(it.id) === kbT) koPick[roleOf(p)] = (koPick[roleOf(p)] ?? 0) + 1; if (it.kind.startsWith('box_') && dropBy.has(it.id) && dropBy.get(it.id) !== p.team) steals[p.team === kdTeam ? 'kbdef' : 'kobako'] = (steals[p.team === kdTeam ? 'kbdef' : 'kobako'] ?? 0) + 1; if (it.kind.startsWith('box_')) picks.push({ team: p.team === kdTeam ? 'kbdef' : 'kobako', role: roleOf(p), kind: it.kind }); inBox = it.kind.startsWith('box_'); ti(p, it); inBox = false; };
    const sa = r.summonAssist.bind(r); r.summonAssist = (team: number, tier: number, ...a: any[]) => { assists.push({ team: team === kdTeam ? 'kbdef' : 'kobako', src: inBox ? '荷物' : 'スロット', star: tier + 1 }); return sa(team, tier, ...a); };
    // 徳: 要因ごとの増減（raw＝内部の値の増減、eff＝スロットの確率に使う 0〜10 に収めた値の増減）。addToku 以外（反省・チャンスアップの消費など）は tick ごとの残りを「その他」に
    const tm = (t: number) => (t === kdTeam ? 'kbdef' : 'kobako'), cl = (x: number) => Math.max(C.TOKU_MIN, Math.min(C.TOKU_MAX, x));
    const addT = (t: number, k: string, a: number, b: number) => { const key = `${tm(t)}:${k}`; tokuRaw[key] = (tokuRaw[key] ?? 0) + (b - a); tokuEff[key] = (tokuEff[key] ?? 0) + (cl(b) - cl(a)); };
    const at = r.addToku.bind(r); r.addToku = (team: number, p: any, key: string, ...a: any[]) => { const t0 = r.teams[team].toku; at(team, p, key, ...a); addT(team, key, t0, r.teams[team].toku); };
    const rb = r.rec.boss.bind(r.rec); r.rec.boss = (room: any, p: any, dmg: number) => { const k = `${p.team === kdTeam ? 'kbdef' : 'kobako'}:${p.assist ? 'アシスト' : p.ult && !p.ult.pending ? 'パワーアップ中のキャラ' : 'キャラ'}`; bossD[k] = (bossD[k] ?? 0) + dmg; rb(room, p, dmg); };
    const rk = r.rec.ko.bind(r.rec);
    r.rec.ko = (room: any, v: any, k: any) => {
      const a = roleOf(v), b = roleOf(k), inAmb = (q: any) => !!q && !!r.ke[kdTeam] && !r.couriers.length && r.ke[kdTeam].amb.some((g: string[]) => g.includes(q.id));
      if (inAmb(k) && v.team !== kdTeam) amb.kills++; if (inAmb(v) && k?.team !== kdTeam) amb.deaths++;
      if ((a === 'guard' && b === 'hunter') || (a === 'hunter' && b === 'guard')) duels.push({ winner: b, wChar: k.char, lChar: v.char, room: roomAt(v.x, v.y) });
      rk(room, v, k);
    };
    while (r.phase !== 'ended') {
      const tk0 = r.teams.map((x: any) => x.toku), raw0 = { ...tokuRaw }, eff0 = { ...tokuEff };
      r.tick(DT, false);
      if (r.teams.length) [0, 1].forEach((t) => { // addToku 以外の増減
        const sum = (m: Record<string, number>, m0: Record<string, number>) => Object.keys(m).filter((k) => k.startsWith(tm(t) + ':')).reduce((s, k) => s + m[k] - (m0[k] ?? 0), 0);
        const dr = r.teams[t].toku - (tk0[t] ?? r.teams[t].toku) - sum(tokuRaw, raw0), de = cl(r.teams[t].toku) - cl(tk0[t] ?? r.teams[t].toku) - sum(tokuEff, eff0);
        if (Math.abs(dr) > 1e-9 || Math.abs(de) > 1e-9) { const key = `${tm(t)}:その他（反省・スロット）`; tokuRaw[key] = (tokuRaw[key] ?? 0) + dr; tokuEff[key] = (tokuEff[key] ?? 0) + de; }
      });
      if (r.phase !== 'playing') continue;
      playT += DT; if (pushOn()) pushT += DT;
      if (r.ke[kdTeam] && r.couriers[0]) for (const id of r.ke[kdTeam].esc) { const q = P(id); if (!q?.alive) continue; hugT.all += DT; if (r.touches(q, r.couriers[0])) hugT.on += DT; }
      const c = r.couriers[0];
      if (c && spawn && r.now - spawn.t < 30) {
        if (spawn.guardAt === null && guards().map(P).some((q: any) => q?.alive && hyp(q, c) <= NEAR)) spawn.guardAt = Math.round((r.now - spawn.t) * 10) / 10;
        if (spawn.hunterAt === null && hunters().map(P).some((q: any) => q?.alive && hyp(q, c) <= NEAR)) spawn.hunterAt = Math.round((r.now - spawn.t) * 10) / 10;
      }
      guards().forEach((id, i) => { const q = P(id); if (!q) return; const k = !q.alive ? 'dead' : hyp(q, C.BOT_KOBAKO.spots[i]) <= AT_POST ? 'atPost' : state(q) === 'kbguard' ? (String(q.goal).startsWith('c:') ? 'kbguard:コバコを追う' : 'kbguard:持ち場へ戻る') : state(q); away[k] = (away[k] ?? 0) + DT; });
      hunters().forEach((id, i) => { const q = P(id); const k = !q ? 'none' : !q.alive ? 'dead' : hyp(q, C.BOT_KOBAKO.spots[i]) <= AT_POST ? 'atPost' : state(q) === 'kobako' ? (String(q.goal).startsWith('c:') ? 'kobako:コバコを追う' : 'kobako:持ち場へ戻る') : state(q); awayH[k] = (awayH[k] ?? 0) + DT; });
    }
    if (r.winner === kdTeam) wins++;
  } finally { Math.random = random; GameRoom.matchSeed = null; }
}

GameRoom.logFile = ''; GameRoom.matchlogDir = ''; GameRoom.matchlogSource = 'bot';
// 公開サーバーに人間・観戦者がいる間は回さない（botai.ts と同じ。試合の前に見る）
const busy = async () => { try { const s: any = await (await fetch(`http://localhost:${C.PORT}/status`, { signal: AbortSignal.timeout(3000) })).json(); return !!s.rooms?.some((r: any) => r.humans > 0 || r.spec > 0); } catch { return true; } };
for (let i = 0; i < N; i++) { while (await busy()) await new Promise((r) => setTimeout(r, 60000)); await match(randomInt(2 ** 32), i % 2); }
mkdirSync('logs', { recursive: true });
writeFileSync(`logs/kbdef1_probe_${MAC}.json`, JSON.stringify({ hugT, koPick, escKo, amb, steals, tokuRaw, tokuEff, assists, bossD, kos, spawns, picks, duels, away, awayH, pushT, playT, wins, n: N }));

// 表
const cnt = (a: any[], f: (x: any) => string) => { const m: Record<string, number> = {}; for (const x of a) m[f(x)] = (m[f(x)] ?? 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}（${Math.round((v / a.length) * 100)}%）`).join('、'); };
const pctT = (m: Record<string, number>) => { const s = Object.values(m).reduce((a, b) => a + b, 0); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round((v / s) * 100)}%`).join('、'); };
const avg = (a: number[]) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '-');
const out: string[] = [];
out.push(`${MAC} 試合 ${N}（${MAC} 勝ち ${wins}）、コバコ撃破 ${kos.length}`);
out.push(`倒した陣営: ${cnt(kos, (k) => k.team)}`);
out.push(`倒した役: ${cnt(kos, (k) => k.role)}`);
out.push(`倒した Bot の通常攻撃: ${cnt(kos, (k) => (k.melee ? '近接' : '弾'))}`);
out.push(`倒した場所: ${cnt(kos, (k) => k.room)}`);
for (const tm of ['kobako', 'kbdef']) { const a = kos.filter((k) => k.team === tm).map((k) => k.since).filter((x) => x !== null); out.push(`出現から撃破まで（${tm} が倒した）: 平均 ${avg(a)}秒、5秒以内 ${a.filter((x: number) => x <= 5).length}/${a.length}`); }
const gs = kos.flatMap((k) => k.guards.filter(Boolean).map((g: any) => ({ ...g, team: k.team }))), hs = kos.flatMap((k) => k.hunters.filter(Boolean).map((g: any) => ({ ...g, team: k.team })));
for (const [nm, a] of [['守り役', gs], ['狩り役', hs]] as const) for (const tm of ['kobako', 'kbdef']) {
  const b = a.filter((x: any) => x.team === tm), al = b.filter((x: any) => x.alive);
  out.push(`${tm} が倒した瞬間の${nm}（${b.length}人分）: 生存 ${al.length}、状態 ${cnt(b, (x) => x.state)}、持ち場まで 平均 ${avg(al.map((x: any) => x.post))}、コバコまで 平均 ${avg(al.map((x: any) => x.toC))}、コバコが見えていた ${al.filter((x: any) => x.seesC).length}`);
}
out.push(`倒した瞬間に kbdef が攻め上がり中: ${kos.filter((k) => k.push).length}/${kos.length}。試合時間のうち攻め上がり中 ${Math.round((pushT / playT) * 100)}%`);
out.push(`守り役の時間の内訳（持ち場100px以内＝atPost、それ以外は Bot の状態）: ${pctT(away)}`);
out.push(`狩り役の時間の内訳: ${pctT(awayH)}`);
if (hugT.all) out.push(`護衛がコバコに密着していた（荷物の拾い判定にコバコが入っていた）時間: ${Math.round((hugT.on / hugT.all) * 100)}%`);
out.push(`kobako が倒したコバコの荷物を拾った役（guard＝護衛・守り役、kdOther＝その他の味方、hunter・kbOther＝kobako 側）: ${cnt(Object.entries(koPick).flatMap(([k, v]) => Array(v).fill(k)), (x) => x)}`);
{ const ks = kos.filter((k) => k.team === 'kobako').map((k) => Math.min(...k.guards.filter((g: any) => g?.alive).map((g: any) => g.toC), Infinity)).filter(isFinite).sort((a, b) => a - b); if (ks.length) out.push(`kobako がコバコを倒した瞬間の、一番近い護衛（守り役）のコバコからの距離: 中央値 ${ks[Math.floor(ks.length / 2)]}px、24px以内 ${ks.filter((x) => x <= 24).length}/${ks.length}`); }
if (escKo.n) out.push(`護衛: kobako が倒したコバコ ${escKo.n}回のうち、護衛がコバコの近く（${C.BOT_KBESC.threat}px以内）に生きていた ${escKo.withEsc}回（${Math.round((escKo.withEsc / escKo.n) * 100)}%）`);
out.push(`待ち伏せ組（コバコが倒れている間）: 敵の撃破 1試合 ${(amb.kills / N).toFixed(2)}、倒された ${(amb.deaths / N).toFixed(2)}`);
out.push(`荷物の横取り（相手が倒したコバコの荷物を拾った、1試合平均）: kbdef ${((steals.kbdef ?? 0) / N).toFixed(2)}、kobako ${((steals.kobako ?? 0) / N).toFixed(2)}`);
out.push(`荷物を拾った陣営: ${cnt(picks, (p) => p.team)}。役: ${cnt(picks, (p) => p.role)}`);
for (const tm of ['kbdef', 'kobako']) {
  out.push(`荷物（${tm}、1試合平均）: パワーアップ ${(picks.filter((p) => p.team === tm && p.kind === 'box_ult').length / N).toFixed(2)}、アシスト ${(picks.filter((p) => p.team === tm && p.kind === 'box_assist').length / N).toFixed(2)}`);
  for (const src of ['荷物', 'スロット']) { const a = assists.filter((x) => x.team === tm && x.src === src); out.push(`アシスト（${tm}・${src}経由、1試合平均 ${(a.length / N).toFixed(2)}）: ★別 ${[1, 2, 3, 4].map((k) => `★${k} ${(a.filter((x) => x.star === k).length / N).toFixed(2)}`).join('、')}${a.some((x) => x.star > 4) ? `、★5以上 ${(a.filter((x) => x.star > 4).length / N).toFixed(2)}` : ''}`); }
  out.push(`大将ダメージ（${tm}、1試合平均）: ${['キャラ', 'パワーアップ中のキャラ', 'アシスト'].map((k) => `${k} ${((bossD[`${tm}:${k}`] ?? 0) / N).toFixed(0)}`).join('、')}`);
}
out.push(`守り役 対 狩り役 の撃破 ${duels.length}: 勝ち ${cnt(duels, (d) => d.winner)}。勝ったキャラ ${cnt(duels, (d) => `${d.winner}:${d.wChar}`)}`);
for (const s of ['entrance', 'smoking']) { const a = spawns.filter((x) => x.spot === s); out.push(`出現 ${s} ${a.length}回: 出現時の最寄り 守り役 ${avg(a.map((x) => x.guardD).filter(isFinite))}px／狩り役 ${avg(a.map((x) => x.hunterD).filter(isFinite))}px、到達 守り役 ${avg(a.map((x) => x.guardAt).filter((x) => x !== null))}秒（${a.filter((x) => x.guardAt !== null).length}回）／狩り役 ${avg(a.map((x) => x.hunterAt).filter((x) => x !== null))}秒（${a.filter((x) => x.hunterAt !== null).length}回）`); }
for (const [nm, k] of [['守り役', 'g'], ['狩り役', 'h']] as const) { const a = spawns.map((x) => x[k]).filter(Boolean), al = a.filter((x: any) => x.alive); out.push(`出現の瞬間、その出現場所の担当の${nm}（${a.length}回）: 持ち場100px以内 ${al.filter((x: any) => x.post <= AT_POST).length}、状態 ${cnt(a, (x) => (x.alive && x.post <= AT_POST ? 'atPost' : x.state))}、生存時の持ち場まで 平均 ${avg(al.map((x: any) => x.post))}px`); }
out.push(`出現の瞬間に kbdef が攻め上がり中: ${spawns.filter((x) => x.push).length}/${spawns.length}`);
for (const t of ['kbdef', 'kobako']) { const ks = [...new Set([...Object.keys(tokuRaw)].filter((k) => k.startsWith(t + ':')))].sort((a, b) => tokuRaw[a] - tokuRaw[b]); out.push(`徳の増減（${t}、1試合平均、内部の値／0〜10に収めた値）: ${ks.map((k) => `${k.split(':')[1]} ${(tokuRaw[k] / N).toFixed(1)}／${(tokuEff[k] / N).toFixed(1)}`).join('、')}`); }
console.log(out.join('\n'));
process.exit(0);
