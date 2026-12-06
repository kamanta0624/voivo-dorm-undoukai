// Bot の数値の自動改良ループ（kbdef1）。陣営ごとのチャンピオン（対策側 kbdefw・狩り側 kobako）の数値セットを logs/botloop/champion.json に持ち、
// 1周に1つの数値を1段動かした候補を、相手側のチャンピオンと戦わせて今のチャンピオンと比べる（同じ種で対にして分散を下げる）。
// 予選 PRE 対（候補・今の各 PRE 試合）→ 差 +5pt 以上なら本選 MAIN 対 → 差の95%区間の下限が0を超えたら採用（champion.json を更新してコミット。push しない）。
// 記録: logs/botloop/history.jsonl（1周1行）、run.log（標準出力）、m/（チャンピオン側の試合の記録部の jsonl。7日で消す）、docs/botloop_daily.md（毎周書き直す）
// 止まる: 公開サーバーに人・観戦者／e2e（試合を捨てて空くまで待ち、続きから）、公開側の botsim の最中。ゲームの仕様は変えない（Bot の数値だけ。src/server/bot.ts の teamPatch で陣営ごとに差し替え）
// 実行: caffeinate -i nohup nice -n 19 npx tsx tools/botloop.ts >> logs/botloop/run.log 2>&1 &（--cycles N: N周で終わる、--pre・--main: 対の数、--rest 分: 周の間の休み（既定20）、--day-max N: 1日の周の上限（既定12））
import { execFileSync, execSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { setPriority, homedir } from 'node:os';
import { CONFIG as C } from '../src/shared/config';
import { GameRoom } from '../src/server/GameRoom';
import { kdInit, teamPatch } from '../src/server/bot';
import { PICKABLE } from '../src/shared/chars';

const arg = (k: string, d: number) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const REST = arg('--rest', 20), DAY_MAX = arg('--day-max', 12); // 本体の温度対策（本人）: 周の間に REST 分休む、1日（ローカル日付）DAY_MAX 周まで（ルール改良の評価も含む）
const CYCLES = arg('--cycles', Infinity), PRE = arg('--pre', 60), MAIN = arg('--main', 200), PROMISE = 0.05, PORT = C.PORT, DT = 1 / C.TICK_HZ;
const DIR = 'logs/botloop', MDIR = `${DIR}/m`, CHAMP = `${DIR}/champion.json`, HIST = `${DIR}/history.jsonl`, DAILY = 'docs/botloop_daily.md';
const log = (s: string) => console.log(`${new Date().toISOString()} [botloop] ${s}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 探索する数値（側ごと）。path: CONFIG からの道、lo〜hi を step 刻み。Bot の思考の数値だけ
type P = { path: string; lo: number; hi: number; step: number };
const COMMON: P[] = [
  { path: 'BOT_RECALL_HP', lo: 0.1, hi: 0.6, step: 0.05 },
  { path: 'BOT_FLEE_RATIO', lo: 0.5, hi: 2, step: 0.25 },
  { path: 'BOT_COURIER_RANGE', lo: 40, hi: 200, step: 20 },
  { path: 'BOT_AGGRO_RANGE', lo: 150, hi: 400, step: 50 },
  { path: 'BOT_SKILL_SENSE', lo: 150, hi: 450, step: 50 },
];
const SPACE: Record<string, P[]> = {
  kbdefw: [
    { path: 'BOT_KBDEF.gankR', lo: 150, hi: 500, step: 50 },
    { path: 'BOT_KBDEF.leash', lo: 100, hi: 450, step: 50 },
    { path: 'BOT_KBDEF.variants.kbdefw.push', lo: 0.5, hi: 3, step: 0.5 },
    { path: 'BOT_KBDEF.variants.kbdefw.guards', lo: 1, hi: 3, step: 1 },
    ...COMMON,
  ],
  kobako: [...COMMON],
};
const SIDES = Object.keys(SPACE); // 交互に改良する側
type Set_ = Record<string, number>;
type Champ = { sides: Record<string, Set_>; past: Record<string, Set_[]>; cycle: number; macro?: Record<string, string> };
// ルール（コード）の改良案: logs/botloop/rules.json の [{ side, macro, note }]。その側の番が来たら数値の候補より先に、作戦名 macro（例 kobako+p）を同じ基準で評価する。採用ならその側の作戦を差し替え
const RULES = `${DIR}/rules.json`;
const mcOf = (champ: Champ, side: string) => champ.macro?.[side] ?? side;

const ref = (path: string): [any, string] => { const k = path.split('.'); let o: any = C; for (const x of k.slice(0, -1)) o = o[x]; return [o, k[k.length - 1]]; };
const base = (path: string) => { const [o, k] = ref(path); return o[k] as number; };
const patch = (s: Set_): [any, string, unknown][] => Object.entries(s).map(([path, v]) => { const [o, k] = ref(path); return [o, k, v]; });
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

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
async function waitFree() {
  let said = '';
  for (;;) {
    const b = liveBotsim() ? '公開側の botsim が動いている' : await busy();
    if (!b) { if (said) log('空いたので続ける'); return; }
    if (b !== said) { log(`待つ: ${b}`); said = b; }
    await sleep(60_000);
  }
}

const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// 1試合。macros[t]・sets[t]: 陣営 t の作戦と数値。勝った陣営（2＝引き分け）、人が来たら null（捨てる）
async function match(seed: number, macros: string[], sets: Set_[], rec: boolean): Promise<number | null> {
  const random = Math.random;
  Math.random = rng(seed); GameRoom.matchSeed = seed; GameRoom.matchlogDir = rec ? MDIR : '';
  teamPatch[0] = patch(sets[0]); teamPatch[1] = patch(sets[1]);
  try {
    const r: any = new (GameRoom as any)();
    r.setSimulationInterval = () => {}; r.lock = () => {}; r.unlock = () => {};
    Object.defineProperty(r, 'clients', { value: [] });
    r.onCreate(); r.notice = () => {};
    r.macros = [...macros];
    r.startMatch();
    // kobako でない陣営のキャラは勝率上位7から。3試合に1試合は上位外を1〜2人混ぜる（tools/botai.ts の kbdef1 と同じ）
    for (const [t, mc] of macros.entries()) if (mc.split('+')[0] !== 'kobako') {
      const TOP = ['zunko', 'mochiko', 'whitecul', 'aru', 'sayo', 'metan', 'kiritan'], rest = PICKABLE.filter((c) => !TOP.includes(c));
      const draw = (a: string[], k: number) => { const b = [...a], o: string[] = []; while (o.length < k && b.length) o.push(b.splice(Math.floor(Math.random() * b.length), 1)[0]); return o; };
      const mix = Math.random() < 1 / 3 ? 1 + Math.floor(Math.random() * 2) : 0;
      const cs = [...draw(TOP, 4 - mix), ...draw(rest, mix)];
      [...r.players.values()].filter((q: any) => q.team === t && !q.assist).forEach((q: any, i: number) => { q.char = cs[i]; q.sk = {}; q.st = {}; q.hp = r.maxHp(q); });
      kdInit(r, t);
    }
    let checkAt = performance.now() + 2000;
    while (r.phase !== 'ended') {
      r.tick(DT, false);
      if (performance.now() < checkAt) continue;
      if (await busy()) return null;
      checkAt = performance.now() + 2000;
    }
    return r.winner ?? 2;
  } finally { Math.random = random; GameRoom.matchSeed = null; GameRoom.matchlogDir = ''; teamPatch[0] = []; teamPatch[1] = []; }
}

// 対の評価: 種ごとに「候補 対 相手」と「今のチャンピオン 対 相手」を同じ種・同じ陣営・同じ相手で。陣営は種で交互、相手は5試合に1試合 std・1試合 相手側の過去のチャンピオン
let games = 0, gameSec = 0;
async function pairs(n: number, side: string, cand: Set_, champ: Champ, rec: boolean, candMc = mcOf(champ, side)) {
  const d: number[] = [], sc: number[][] = [];
  const opp = SIDES.find((s) => s !== side)!;
  for (let i = 0; i < n; i++) {
    const seed = randomInt(2 ** 32), me = i % 2, k = seed % 5, past = champ.past[opp] ?? [];
    const [om, os] = k === 0 ? ['std', {}] : k === 1 && past.length ? [mcOf(champ, opp), past[seed % past.length]] : [mcOf(champ, opp), champ.sides[opp]];
    const one = async (s: Set_, rc: boolean, mc: string) => {
      for (;;) {
        await waitFree();
        const ms = me ? [om, mc] : [mc, om], ss = me ? [os, s] : [s, os], t = performance.now();
        const w = await match(seed, ms, ss, rc);
        if (w === null) { log('人が来たので試合を捨てた'); continue; }
        games++; gameSec += (performance.now() - t) / 1000;
        return w === me ? 1 : w === 2 ? 0.5 : 0;
      }
    };
    const a = await one(cand, false, candMc), b = await one(champ.sides[side], rec, mcOf(champ, side));
    d.push(a - b); sc.push([a, b]);
  }
  const m = d.reduce((x, y) => x + y, 0) / n, sd = Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, n - 1));
  return { n, cand: sc.reduce((x, y) => x + y[0], 0) / n, champ: sc.reduce((x, y) => x + y[1], 0) / n, diff: m, lo: m - (1.96 * sd) / Math.sqrt(n), hi: m + (1.96 * sd) / Math.sqrt(n) };
}

// 候補: 側の数値から1つ選び、今の値から1段上か下（試した組は、チャンピオンが変わるまで避ける。全部試したら2段）
function candidate(side: string, champ: Champ, hist: any[]): { path: string; from: number; to: number } | null {
  const cur = champ.sides[side], tried = new Set(hist.filter((h) => h.side === side && h.champKey === JSON.stringify(cur)).map((h) => `${h.path}=${h.to}`));
  for (const steps of [1, 2]) {
    const opts: { path: string; from: number; to: number }[] = [];
    for (const p of SPACE[side]) {
      const from = cur[p.path] ?? base(p.path);
      for (const dir of [-1, 1]) { const to = r6(from + dir * steps * p.step); if (to >= p.lo - 1e-9 && to <= p.hi + 1e-9 && !tried.has(`${p.path}=${to}`)) opts.push({ path: p.path, from, to }); }
    }
    if (opts.length) return opts[randomInt(opts.length)];
  }
  return null;
}

const readHist = () => (existsSync(HIST) ? readFileSync(HIST, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) : []);
const therm = () => { try { return execSync('pmset -g therm', { encoding: 'utf8' }).split('\n').filter((l) => /Limit|level/i.test(l)).map((l) => l.trim()).join('; ') || 'なし'; } catch { return '読めない'; } };
const pct = (x: number) => `${(x * 100).toFixed(1)}%`, pt = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}pt`;

function daily(champ: Champ, hist: any[]) {
  const days = [...new Set(hist.map((h) => h.at.slice(0, 10)))].sort().reverse();
  const o = ['# Bot 自動改良ループの毎日のまとめ（tools/botloop.ts が毎周書き直す）', '', `更新 ${new Date().toISOString()}。周 ${champ.cycle}。予選 ${PRE} 対で差 +5pt 以上 → 本選 ${MAIN} 対で差の95%区間の下限 > 0 なら採用`, '', '## 今のチャンピオン（既定値からの変更だけ）', ''];
  for (const s of SIDES) o.push(`- ${s}（作戦 ${mcOf(champ, s)}）: ${Object.entries(champ.sides[s]).map(([k, v]) => `${k}=${v}（既定 ${base(k)}）`).join('、') || '既定値のまま'}`);
  for (const day of days) {
    const hs = hist.filter((h) => h.at.startsWith(day));
    o.push('', `## ${day}（${hs.length}周）`, '', '| 周 | 側 | 数値 | 変更 | 予選 候補／今 | 本選 候補／今 | 差の95%区間 | 結果 | 1試合の秒 |', '|---|---|---|---|---|---|---|---|---|');
    for (const h of hs) o.push(`| ${h.cycle} | ${h.side} | ${h.path} | ${h.from}→${h.to} | ${pct(h.pre.cand)}／${pct(h.pre.champ)} | ${h.main ? `${pct(h.main.cand)}／${pct(h.main.champ)}` : '-'} | ${h.main ? `${pt(h.main.lo)}〜${pt(h.main.hi)}` : '-'} | ${h.adopted ? '**採用**' : h.main ? '不採用' : '予選で落ち'} | ${h.secPerGame} |`);
  }
  const champSeries = hist.filter((h) => h.main).map((h) => `${h.cycle}:${h.side} ${pct(h.main.champ)}`);
  o.push('', '## 本選でのチャンピオンの勝率の推移（相手側のチャンピオン・std・過去のチャンピオン混ぜ）', '', champSeries.join('、') || 'まだなし');
  o.push('', '## 次の候補', '', ...SIDES.map((s) => { const c = candidate(s, champ, hist); return `- ${s}: ${c ? `${c.path} ${c.from}→${c.to}` : '試し尽くした'}`; }));
  writeFileSync(DAILY, o.join('\n') + '\n');
}

function commit(msg: string) {
  for (let i = 0; i < 5; i++) {
    try { execSync(`git add -f ${CHAMP} && git add ${DAILY}`, { stdio: 'pipe' }); execFileSync('git', ['commit', '-q', '-m', `${msg}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, '--', CHAMP, DAILY], { stdio: 'pipe' }); return; }
    catch (e: any) { if (!String(e.stderr ?? e).includes('index.lock')) { log(`コミットできない: ${String(e.stderr ?? e).slice(0, 200)}`); return; } execSync('sleep 3'); }
  }
}

function cleanOld() { // 試合の記録は7日で消す（自分の出した物だけ）
  if (!existsSync(MDIR)) return;
  for (const f of readdirSync(MDIR)) if (Date.now() - statSync(`${MDIR}/${f}`).mtimeMs > 7 * 86400_000) unlinkSync(`${MDIR}/${f}`);
}

try { setPriority(19); } catch {}
mkdirSync(MDIR, { recursive: true });
GameRoom.logFile = ''; GameRoom.matchlogSource = 'bot';
const champ: Champ = existsSync(CHAMP) ? JSON.parse(readFileSync(CHAMP, 'utf8')) : { sides: Object.fromEntries(SIDES.map((s) => [s, {}])), past: Object.fromEntries(SIDES.map((s) => [s, []])), cycle: 0 };
log(`始める: 周 ${champ.cycle} から、予選 ${PRE} 対・本選 ${MAIN} 対`);
const today = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD（ローカル）
for (let c = 0; c < CYCLES; c++) {
  if (c > 0) { log(`${REST}分休む`); await sleep(REST * 60_000); }
  for (;;) { const n = readHist().filter((h) => new Date(h.at).toLocaleDateString('sv') === today()).length; if (n < DAY_MAX) break; log(`今日は ${n} 周回ったので明日まで休む`); await sleep(30 * 60_000); }
  const hist = readHist(), side = SIDES[champ.cycle % SIDES.length], rules: any[] = existsSync(RULES) ? JSON.parse(readFileSync(RULES, 'utf8')) : [];
  const ri = rules.findIndex((r) => r.side === side), rule = ri >= 0 ? rules.splice(ri, 1)[0] : null;
  const cand = rule ? { path: `作戦:${rule.note}`, from: mcOf(champ, side) as any, to: rule.macro } : candidate(side, champ, hist);
  if (rule) writeFileSync(RULES, JSON.stringify(rules, null, 1));
  champ.cycle++;
  if (!cand) { log(`${side}: 候補なし（試し尽くした）`); writeFileSync(CHAMP, JSON.stringify(champ, null, 1)); continue; }
  const t0 = Date.now(), g0 = games, s0 = gameSec, champKey = JSON.stringify(champ.sides[side]);
  const set = rule ? { ...champ.sides[side] } : { ...champ.sides[side], [cand.path]: cand.to }, candMc = rule ? rule.macro : mcOf(champ, side);
  log(`周 ${champ.cycle}: ${side} の ${cand.path} ${cand.from}→${cand.to}`);
  const pre = await pairs(PRE, side, set, champ, true, candMc);
  log(`  予選 候補 ${pct(pre.cand)} 今 ${pct(pre.champ)} 差 ${pt(pre.diff)}`);
  const main = pre.diff >= PROMISE ? await pairs(MAIN, side, set, champ, true, candMc) : null;
  if (main) log(`  本選 候補 ${pct(main.cand)} 今 ${pct(main.champ)} 差 ${pt(main.diff)}（${pt(main.lo)}〜${pt(main.hi)}）`);
  const adopted = !!main && main.lo > 0;
  if (adopted) { (champ.past[side] ??= []).push(champ.sides[side]); champ.sides[side] = Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== base(k))); if (rule) (champ.macro ??= {})[side] = rule.macro; }
  const h = { at: new Date().toISOString(), cycle: champ.cycle, side, ...cand, champKey, pre, main, adopted, sec: Math.round((Date.now() - t0) / 1000), games: games - g0, secPerGame: games > g0 ? Math.round(((gameSec - s0) / (games - g0)) * 10) / 10 : null, therm: therm() };
  appendFileSync(HIST, JSON.stringify(h) + '\n');
  writeFileSync(CHAMP, JSON.stringify(champ, null, 1));
  daily(champ, [...hist, h]);
  log(`  ${adopted ? '採用' : '不採用'}（${h.sec}秒、${h.games}試合、1試合 ${h.secPerGame}秒、温度: ${h.therm}）`);
  if (adopted) commit(`botloop 周${champ.cycle}: ${side} の ${cand.path} を ${cand.from}→${cand.to} に（本選 候補 ${pct(main!.cand)}・今 ${pct(main!.champ)}、差 ${pt(main!.diff)}、95%区間 ${pt(main!.lo)}〜${pt(main!.hi)}）`);
  cleanOld();
}
log('終わり');
process.exit(0);
