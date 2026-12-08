// Bot のマクロの比較（handoff_botai2。botai1 の総当たり・adv・常駐の guard は botai2 で廃止。botai1 の結果は logs/botai と docs/botai_report.md）。botsim と同じく通信なしで早回しし、記録部が logs/botai2/YYYYMMDD_bot.jsonl へ書く
// 実行: npx tsx tools/botai.ts [--n 20] [--extend] [--port 2567]（--n: 組み合わせごとの試合数。陣営を入れ替えて半分ずつ。途中から再開できる＝出力済みの試合数を数えて残りだけ回す。--extend: 勝率の95%区間が50%をまたぐ組だけ 2倍の試合数まで足す）
// 始めない・途中で止める: botsim と同じ（公開サーバーに人間・観戦者／e2e）。公開側の botsim が動いている間は待つ
import { execSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { setPriority, homedir } from 'node:os';
import { CONFIG as C } from '../src/shared/config';
import { GameRoom } from '../src/server/GameRoom';
import { kdInit } from '../src/server/bot';
import { PICKABLE } from '../src/shared/chars';

const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const PLANNAME = process.argv.includes('--plan') ? process.argv[process.argv.indexOf('--plan') + 1] : 'botai2'; // botai2 / botai3
const N = arg('--n', 20), PORT = arg('--port', C.PORT), DIR = `logs/${PLANNAME}`, DT = 1 / C.TICK_HZ, EXTEND = process.argv.includes('--extend');
const log = (s: string) => console.log(`${new Date().toISOString()} [botai] ${s}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 組み合わせ: [陣営Aの フィジカル/マクロ, 陣営Bの フィジカル/マクロ]
type Side = { phys: string; macro: string };
const S = (phys: string, macro: string): Side => ({ phys, macro });
// 全部を今の本番（中・std）と戦わせる（総当たりはしない。本人）。物理はすべて中
const KBDEF = ['kbdef', 'kbdefw', 'kbdef2', 'kbdefn', 'kbtoku', 'kbtokuf', 'tkrush', 'tkrushc', 'kbesc', 'kbescm'], ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null; // kbdef1: コバコ狩り対策の行動案（CONFIG.BOT_KBDEF.variants）
const VS: [string, string][] = PLANNAME === 'kbdef1' // kbdef1: 行動案と基準の std を kobako（コバコ狩り）と戦わせる
  ? [...KBDEF, 'std'].filter((m) => !ONLY || m === ONLY).map((m): [string, string] => [m, 'kobako']) // --only <作戦>: その案だけ回す（本測定の追加）
  : PLANNAME.startsWith('botai5') // botai5（botai5b は引き継ぎの往復を直した後の取り直し）: kobako（コバコ狩り）対 既存の作戦
  ? ['std', 'rush', 'farm', 'steal', 'counter', 'split'].map((o): [string, string] => ['kobako', o])
  : PLANNAME === 'botai4' // [自分, 相手]。botai4: soracannon 対 rush・rush+w・std・steal、基準のそら入り std（std+s）対 rush、じゃんけん（counter 対 rush・std、rush 対 std。各 JANKEN 試合）
  ? [['soracannon', 'rush'], ['soracannon', 'rush+w'], ['soracannon', 'std'], ['soracannon', 'steal'], ['std+s', 'rush'], ['counter', 'rush'], ['counter', 'std'], ['rush', 'std']]
  : PLANNAME === 'botai3' // botai3: 対 rush と 対 std（handoff_botai3）
  ? [...['steal', 'counter', 'counter+w', 'split', 'rush+w', 'std', 'farm'].map((m): [string, string] => [m, 'rush']), ...['steal', 'counter', 'counter+w', 'split', 'rush+w'].map((m): [string, string] => [m, 'std'])]
  : ['std+uae', 'rush', 'rush+uae', 'farm', 'farm+uae', 'std+u', 'std+a', 'std+e'].map((m): [string, string] => [m, 'std']);
const PLAN: [string, Side, Side][] = VS.map(([m, o]): [string, Side, Side] => [`${m} vs ${o}`, S('mid', m), S('mid', o)]);
const key = (a: Side, b: Side) => `${a.phys}/${a.macro}|${b.phys}/${b.macro}`;

async function busy(): Promise<string | null> {
  try { execSync('pgrep -f verify/e2e', { stdio: 'ignore' }); return 'e2e が動いている'; } catch {}
  for (let i = 0; i < 3; i++) {
    try {
      const s: any = await (await fetch(`http://localhost:${PORT}/status`, { signal: AbortSignal.timeout(3000) })).json();
      const r = s.rooms?.find((r: any) => r.humans > 0 || r.spec > 0);
      return r ? `部屋${r.no}に人間（${r.humans}人・観戦${r.spec}人）` : null;
    } catch { await sleep(1000); }
  }
  return `/status が読めない（ポート${PORT}）`;
}
const liveBotsim = () => existsSync(`${homedir()}/kiritan_zunda_proto_live/logs/botsim.lock`);

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// 1試合。t0・t1 は陣営0・1の設定。人間が来たら false（試合は捨てる）
async function match(seed: number, t0: Side, t1: Side): Promise<boolean> {
  const random = Math.random;
  Math.random = rng(seed); GameRoom.matchSeed = seed;
  try {
    const r: any = new (GameRoom as any)();
    r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
    Object.defineProperty(r, 'clients', { value: [] });
    r.onCreate(); r.notice = () => {};
    r.macros = [t0.macro, t1.macro];
    r.startMatch();
    for (const p of r.players.values()) { const ph = (p.team ? t1 : t0).phys; if (ph !== 'mid') p.phys = ph; }
    // botai4: soracannon と std+s（そら入りの std）の陣営に九州そらがいなければ、1人を九州そらに替える（実験のスクリプトだけ）
    for (const [t, sd] of [t0, t1].entries()) if (sd.macro.startsWith('soracannon') || sd.macro.split('+')[1]?.includes('s')) {
      const team = [...r.players.values()].filter((q: any) => q.team === t && !q.assist);
      if (!team.some((q: any) => q.char === 'sora')) { const q = team[0]; q.char = 'sora'; q.sk = {}; q.st = {}; q.hp = r.maxHp(q); }
    }
    // kbdef1: kobako でない陣営のキャラを勝率上位（live-20261206-3 の400試合の全体勝率で上位7）から選ぶ。3試合に1試合は上位外を1〜2人混ぜる（強い組み合わせを探す）
    if (PLANNAME === 'kbdef1') for (const [t, sd] of [t0, t1].entries()) if (sd.macro !== 'kobako') {
      const TOP = ['zunko', 'mochiko', 'whitecul', 'aru', 'sayo', 'metan', 'kiritan'], rest = PICKABLE.filter((c) => !TOP.includes(c));
      const draw = (a: string[], k: number) => { const b = [...a], o: string[] = []; while (o.length < k && b.length) o.push(b.splice(Math.floor(Math.random() * b.length), 1)[0]); return o; };
      const mix = Math.random() < 1 / 3 ? 1 + Math.floor(Math.random() * 2) : 0;
      const cs = [...draw(TOP, 4 - mix), ...draw(rest, mix)];
      [...r.players.values()].filter((q: any) => q.team === t && !q.assist).forEach((q: any, i: number) => { q.char = cs[i]; q.sk = {}; q.st = {}; q.hp = r.maxHp(q); });
      kdInit(r, t); // 守り役の選び直し（botRole のキャラを除くため）
    }
    let checkAt = performance.now() + 2000;
    while (r.phase !== 'ended') {
      r.tick(DT, false);
      if (performance.now() < checkAt) continue;
      const b = await busy();
      if (b) { log(`試合を捨てて止める: ${b}`); return false; }
      checkAt = performance.now() + 2000;
    }
    return true;
  } finally { Math.random = random; GameRoom.matchSeed = null; }
}

// 出力済みの試合数（組み合わせ・陣営ごと）
function done() {
  const n = new Map<string, number>();
  if (!existsSync(DIR)) return n;
  for (const f of readdirSync(DIR).filter((f) => f.endsWith('.jsonl'))) for (const l of readFileSync(`${DIR}/${f}`, 'utf8').split('\n')) {
    if (!l.trim()) continue;
    const m = JSON.parse(l), ph = (t: number) => m.chars.find((c: any) => c.team === t)?.phys ?? 'mid';
    const k = key(S(ph(0), m.teams[0].macro), S(ph(1), m.teams[1].macro));
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return n;
}

try { setPriority(10); } catch {}
GameRoom.logFile = ''; GameRoom.matchlogDir = DIR; GameRoom.matchlogSource = 'bot';
const why = await busy();
if (why) { log(`始めない: ${why}`); process.exit(0); }
const have = done();
const wilson = (w: number, n: number) => { const z = 1.96, p = w / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; };
// --extend: 出力済みの結果で 95%区間が 50% をまたぐ組だけ、試合数を 2倍に
const JANKEN = 100; // botai4: じゃんけんの3組の試合数（20試合ルールより優先）
const janken = (a: Side, b: Side) => PLANNAME === 'botai4' && ['counter|rush', 'counter|std', 'rush|std'].includes(`${a.macro}|${b.macro}`);
const target = (a: Side, b: Side) => {
  if (janken(a, b)) return JANKEN;
  if (!EXTEND) return N;
  let w = 0, n = 0;
  for (const l of existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(`${DIR}/${f}`, 'utf8').split('\n').filter((x) => x.trim())) : []) {
    const m = JSON.parse(l), ms = [m.teams[0].macro, m.teams[1].macro];
    const at = ms[0] === a.macro && ms[1] === b.macro ? 0 : ms[1] === a.macro && ms[0] === b.macro ? 1 : -1;
    if (at < 0) continue;
    n++; w += m.winner === at ? 1 : m.winner === 2 ? 0.5 : 0;
  }
  const ci = n ? wilson(w, n) : [0, 1];
  return ci[0] > 0.5 || ci[1] < 0.5 ? N : N * 2;
};
let ran = 0;
const t0 = Date.now();
for (const [name, a, b] of PLAN) { const goal = target(a, b); for (const [x, y] of [[a, b], [b, a]]) {
  for (let i = have.get(key(x, y)) ?? 0; i < goal / 2; i++) {
    while (liveBotsim()) await sleep(5000); // 公開側の定期 Bot 戦と同時に回さない
    if (!(await match(randomInt(2 ** 32), x, y))) process.exit(0);
    ran++;
  }
  log(`${name}（${x.phys}/${x.macro} が陣営0）: ${goal / 2}試合そろった（累計 ${ran}試合、${Math.round((Date.now() - t0) / 1000)}秒）`);
} }
log(`完了: ${ran}試合`);
process.exit(0);
