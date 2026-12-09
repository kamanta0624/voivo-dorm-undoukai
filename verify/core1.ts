// コアブレイク（handoff_core1）の画面の確認: 実クライアントを Playwright で操作し、スクショと録画を verify/evidence/<日時>/ に残す
// 前提: E2E_HOOKS=1 で dev を起動（GAME_PORT・CLIENT_PORT を合わせる）。実行: GAME_PORT=… CLIENT_PORT=… npx tsx verify/core1.ts
// 試合1: 待機画面でモードを選ぶ → コア・タレット・出入口 → 相手コアへの攻撃（徳・ばら撒き）→ 注目度の星 → 全滅のドクロ → 物資（予告・3個）→ 時間切れ
// 試合2: 相手コアを倒して決着（録画）
import { chromium, Page } from 'playwright-core';
import { CONFIG as C, coreStars } from '../src/shared/config';
import { CLIENT_PORT, OUT, RUN, log, check, failures, sleep } from './lib';

const C_TEXT = C.TOKU_TEXT.core;
const send = (p: Page, type: string, m: any = {}) => p.evaluate(([t, x]) => (window as any).room.send(t, x), [type, m] as const);
const snap = (p: Page): Promise<any> => p.evaluate(() => (window as any).snap);
const me = async (p: Page) => { const s = await snap(p); return s.players.find((q: any) => q.id === s.me); };
const until = async (p: Page, f: (s: any) => boolean, ms: number) => { const t = Date.now(); while (Date.now() - t < ms) { if (f(await snap(p))) return true; await sleep(50); } return false; };
// HP を戻し、倒されていたら復活を待って (x, y) へ戻る
const stay = async (p: Page, x: number, y: number) => { if (!(await me(p))?.alive) { await until(p, (s) => s.players.find((q: any) => q.id === s.me)?.alive, 40000); await send(p, 'e2eTeleport', { x, y }); } await send(p, 'e2eChar', { char: 'aru' }); };
const shot = async (p: Page, name: string) => { await p.screenshot({ path: `${OUT}/${name}.png` }); log(`  screenshot: ${OUT}/${name}.png`); };

async function open(b: any, room: string, video = false) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, ...(video ? { recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } } : {}) });
  const p: Page = await ctx.newPage();
  p.on('pageerror', (e) => log('pageerror', e.message));
  await p.goto(`http://localhost:${CLIENT_PORT}/?e2e=${RUN}${room}`);
  await p.waitForFunction(() => (window as any).snap);
  await p.evaluate(() => { const w = window as any; w.tokuFx = []; w.matIds = new Map(); w.room.onMessage('s', (s: any) => { for (const f of s.fx ?? []) if (f.kind === 'toku') w.tokuFx.push([f.text, f.d]); for (const m of s.materials ?? []) w.matIds.set(m.id, m.x); }); }); // 徳の増減の表示と、出た資材の id を記録
  return p;
}
// 待機画面でコアブレイクを選び、出撃して GAME START まで
async function start(p: Page, char: string) {
  await send(p, 'mode', { mode: 'core' });
  await send(p, 'e2eBossGuard', { on: true }); // Bot はコアを削らない（確認の途中で中のコアが壊れてタレットがいなくならないように）
  check('e2e の部屋をコアブレイクにできる', await until(p, (s) => s.mode === 'core', 3000));
  await sleep(300); await shot(p, `c02_lobby_core_${char}`);
  await p.click(`.card[data-k="${char}"]`); await p.click('#okbtn'); await p.click('#okbtn');
}

const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
{
  log('=== 試合1: モード選択・コア・タレット・徳・星・ドクロ・物資・時間切れ');
  const A = await open(b, 'a');
  await shot(A, 'c01_lobby_boss');
  await start(A, 'aru');
  check('出入口が開いている（壊れた壁として10マス届く）', (await snap(A)).broken.length === 10);
  await until(A, (s) => s.phase === 'intro', 8000);
  await sleep(1500); await shot(A, 'c03_intro_enemy_core');
  await sleep(2500); await shot(A, 'c04_intro_own_core');
  await send(A, 'e2eSkipIntro'); await until(A, (s) => s.phase === 'playing', 5000);
  await send(A, 'e2eBossGuard', { on: true }); await send(A, 'e2eNoAuto', { on: true }); await send(A, 'e2eSlotMiss', { on: true });
  let s = await snap(A);
  const my = (await me(A)).team, own = s.bosses.find((x: any) => x.team === my);
  const owns = s.bosses.filter((x: any) => x.team === my);
  check('コアは上・中・下の3つ・HP は3等分で満タン', owns.length === 3 && owns.every((x: any) => Math.abs(x.hp - C.BOSS_HP / 3) < 0.01) && s.bossRooms.join() === C.CORE.cores.join() && s.teams[my].bossHpRatio === 1);
  check('タレットが各コアの左右に1基ずつ（自陣は見える）', s.ents.filter((e: any) => e.kind === 'turret' && e.team === my).length === 3 * C.CORE.turret.n && owns.every((o: any) => s.ents.filter((e: any) => e.kind === 'turret' && e.team === my && e.i === o.base).length === C.CORE.turret.n));
  // 自陣のコア・タレット・出入口
  await send(A, 'e2eTeleport', { x: own.x - 90 * (my === 0 ? 1 : -1), y: own.y + 40 }); await sleep(900);
  await shot(A, 'c05_own_core_turret');
  const dx = ((my === 0 ? C.CORE.door.x[0] + C.CORE.door.x[1] : 2 * 193 - C.CORE.door.x[0] - C.CORE.door.x[1]) / 2 + 0.5) * C.TILE, dy = C.CORE.door.y * C.TILE;
  await send(A, 'e2eTeleport', { x: dx, y: dy - 30 }); await sleep(500);
  await A.keyboard.down('s'); await sleep(900); await A.keyboard.up('s'); await sleep(200);
  check('出入口を歩いて通れる（給湯室からサービス室へ）', (await me(A)).y > dy + C.TILE, { y: (await me(A)).y, door: dy });
  await shot(A, 'c06_door');
  // 相手コア: タレットの攻撃を受ける・コアへの攻撃で徳が減り、相手の陣に資材が増える
  await send(A, 'e2eReveal', { on: true }); await sleep(200);
  s = await snap(A);
  const foe = s.bosses.find((x: any) => x.team !== my), fg = s.ents.filter((e: any) => e.kind === 'turret' && e.team !== my && e.i === foe.base).sort((u: any, v: any) => (u.x - v.x) * (my === 0 ? 1 : -1))[0]; // 中のコアの、マップ中央の側のタレット
  const maxId0: number = await A.evaluate(() => Math.max(...(window as any).matIds.keys())); await A.evaluate(() => ((window as any).tokuFx = []));
  await send(A, 'e2eChar', { char: 'aru' }); await send(A, 'e2eTeleport', { x: fg.x + 30 * (my === 0 ? -1 : 1), y: fg.y + 30 }); await sleep(200);
  const hp0 = (await me(A)).hp;
  await sleep(1300);
  check('タレットが近づいた敵を攻撃する', (await me(A)).hp < hp0, { before: hp0, after: (await me(A)).hp });
  await shot(A, 'c07_turret_attack');
  // タレットを倒す: 行動不能 → 満タンで戻る
  const gx = fg.x + 45 * (my === 0 ? -1 : 1); // コアと反対側・コアが射程に入らない距離（コアは体が大きく、近いと照準がコアへ行く）
  await stay(A, gx, fg.y); await send(A, 'e2eTeleport', { x: gx, y: fg.y }); await send(A, 'aim', { mode: 'nearest' }); await send(A, 'e2eNoAuto', { on: false });
  let downed = false;
  for (let i = 0; i < 400 && !downed; i++) { await sleep(250); await stay(A, gx, fg.y); await send(A, 'e2eTeleport', { x: gx, y: fg.y }); downed = (await snap(A)).ents.some((e: any) => e.id === fg.id && e.kind === 'turretDown'); }
  await send(A, 'e2eNoAuto', { on: true });
  check('タレットは HP 0 で止まる', downed, await A.evaluate(() => { const x = (window as any).snap; return { ents: x.ents.filter((e: any) => e.kind !== 'core').map((e: any) => [e.kind, e.team, Math.round(e.hp ?? -1)]), cores: x.bosses.map((b: any) => [b.team, b.base, Math.round(b.hp)]), me: x.players.filter((q: any) => q.id === x.me).map((q: any) => [Math.round(q.x), Math.round(q.y), q.alive, q.aim]) }; }));
  await sleep(300); await shot(A, 'c09_turret_down');
  check('止まったタレットは turret.down 秒で HP 満タンで戻る', await until(A, (x) => x.ents.some((e: any) => e.id === fg.id && e.kind === 'turret' && e.hp === C.CORE.turret.hp), (C.CORE.turret.down + 3) * 1000));
  // 復活する場所: ミニマップを押すと拡大、自陣のコアを押すと選べる。倒されるとそのコアの横に復活する
  check('復活する場所の既定は中のコア', (await snap(A)).spawn === C.CORE.mid);
  const mmBox = async () => (await A.locator('.mm').boundingBox())!;
  let bb = await mmBox(); await A.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(300);
  const bb2 = await mmBox(), vp = A.viewportSize()!;
  check('ミニマップを押すと画面の半分ほどに拡大する', bb2.width > bb.width * 2 && Math.abs(bb2.width - vp.width / 2) < vp.width * 0.1, { before: bb.width, after: bb2.width, vp: vp.width });
  const up = owns.find((o: any) => o.base === 0);
  await A.mouse.click(bb2.x + (up.x / C.MAP_W) * bb2.width, bb2.y + ((up.y - 30) / C.MAP_H) * bb2.height);
  check('拡大したミニマップで自陣のコアを押すと復活する場所になる', await until(A, (x) => x.spawn === 0, 3000), { spawn: (await snap(A)).spawn });
  await sleep(300); await shot(A, 'c10_minimap_big');
  { const q = { x: bb2.x + bb2.width * 0.5, y: bb2.y + bb2.height * 0.5 }; await A.mouse.move(q.x, q.y); await A.mouse.down(); await sleep(400);
    const cam = await A.evaluate(() => { const c = (window as any).game.scene.scenes[0].cameras.main.worldView; return { x: c.centerX, y: c.centerY }; });
    check('拡大したミニマップを押している間は視点がそこへ動く', Math.hypot(cam.x - C.MAP_W / 2, cam.y - C.MAP_H / 2) < 40, cam);
    await A.mouse.up(); await sleep(400);
    const cam2 = await A.evaluate(() => { const c = (window as any).game.scene.scenes[0].cameras.main.worldView; return { x: c.centerX, y: c.centerY }; }), m2 = await me(A);
    check('生きている間は離すと自キャラへ戻る', Math.hypot(cam2.x - m2.x, cam2.y - m2.y) < 200, { cam2, me: [m2.x, m2.y] }); }
  await send(A, 'e2eKill', { sec: 8 }); await sleep(C.RESPAWN_BASE * 1000 + 500); // 反省を8秒にする（撃破の演出の後に視点を動かせる時間を作る）
  { const q = { x: bb2.x + bb2.width * 0.5, y: bb2.y + bb2.height * 0.5 }; await A.mouse.move(q.x, q.y); await A.mouse.down(); await sleep(300); await A.mouse.up(); await sleep(500);
    const cam = await A.evaluate(() => { const c = (window as any).game.scene.scenes[0].cameras.main.worldView; return { x: c.centerX, y: c.centerY }; });
    check('反省中は離しても動かした先のまま', Math.hypot(cam.x - C.MAP_W / 2, cam.y - C.MAP_H / 2) < 40 && !(await me(A)).alive, cam); }
  await A.mouse.click(5, vp.height - 5); await sleep(200);
  check('外を押すと拡大を閉じる', (await mmBox()).width < bb2.width / 2);
  check('選んだコアの横に復活する', await until(A, (x) => { const q = x.players.find((p: any) => p.id === x.me); return q.alive && Math.hypot(q.x - up.x, q.y - up.y) < 120; }, 60000), { me: await me(A), up });
  await A.evaluate(() => ((window as any).tokuFx = [])); s = await snap(A); const hpB = s.bosses.filter((x: any) => x.team !== my).reduce((a: number, x: any) => a + x.hp, 0); // タレットを倒す間の巻き添えの分を除いて測る
  const cx = foe.x - 60 * (my === 0 ? 1 : -1), cy = foe.y + 10;
  await stay(A, cx, cy); await send(A, 'e2eTeleport', { x: cx, y: cy }); await send(A, 'aim', { mode: 'boss' }); await send(A, 'e2eNoAuto', { on: false });
  for (let i = 0; i < 30; i++) { await sleep(250); await stay(A, cx, cy); } // HP を戻しながらコアを殴る（壊しきらない長さ）
  await send(A, 'e2eNoAuto', { on: true });
  s = await snap(A);
  const lost = hpB - s.bosses.filter((x: any) => x.team !== my).reduce((a: number, x: any) => a + x.hp, 0);
  check('コアを殴ると HP が減る', lost > 0, { lost });
  const tfx: [string, number][] = await A.evaluate(() => (window as any).tokuFx), coreD = tfx.filter(([t]) => t === C_TEXT).reduce((a, [, d]) => a + d, 0);
  check('コアへの攻撃で徳が減る（ダメージ1あたり TOKU.core）', Math.abs(coreD - C.TOKU.core * lost) < 0.02, { shown: coreD, want: C.TOKU.core * lost });
  check('攻撃が当たるだけの徳の減りは無い', !tfx.some(([t]) => t === C.TOKU_TEXT.hit), tfx.slice(0, 3));
  const newMats: number = await A.evaluate(([id, mine]) => [...(window as any).matIds].filter(([k, x]: [number, number]) => k > id && (mine === 0 ? x > 1552 : x < 1552)).length, [maxId0, my] as const);
  check('減らした徳と同じ量の資材が相手の陣に出る', newMats >= Math.floor((-C.TOKU.core * lost) / C.TOKU.material) && newMats > 0, { newMats, want: (-C.TOKU.core * lost) / C.TOKU.material });
  { const f2 = s.bosses.find((x: any) => x.key === foe.key); check('コアは動かない', !!f2 && f2.x === foe.x && f2.y === foe.y); }
  await shot(A, 'c08_core_attack');
  await send(A, 'e2eReveal', { on: false });
  // 注目度の星
  await send(A, 'e2eTeleport', { x: own.x, y: own.y + 70 }); await send(A, 'e2eChar', { char: 'aru' });
  await send(A, 'e2eBad', { v: 10.5 }); await sleep(400);
  const star = await A.locator('#fx .me .bd span').innerText();
  check('悪行は注目度の星で出る（10.5 → ★3）', coreStars(10.5) === 3 && star === '注目度 ★★★☆☆', star);
  await shot(A, 'c10_stars');
  // 全滅のドクロ: 全滅ペナルティ（+WIPE.sec）を受けた人に、復活するまで付く（一覧に出る）
  for (let n = 0; n < 4; n++) { // Bot 同士の戦いで誰かが倒れている・復帰の無敵の最中だと全員同時には倒せないので、そろうまでやり直す
    await until(A, (x) => x.players.filter((q: any) => q.team === my && !q.assist).every((q: any) => q.alive && !q.st?.safe), 60000);
    await send(A, 'e2eStage', { wipe: true }); await sleep(400);
    s = await snap(A);
    if (s.roster.filter((r: any) => r.team === my).every((r: any) => r.skull)) break;
  }
  check('全滅でドクロが付く（陣営の全員）', s.roster.filter((r: any) => r.team === my).every((r: any) => r.skull));
  await shot(A, 'c11_wipe_skull_list');
  check('復活する（全滅の +10 秒の後）', await until(A, (x) => x.players.find((q: any) => q.id === x.me)?.alive, 40000));
  check('復活でドクロが消える', !(await snap(A)).roster.find((r: any) => r.id === s.me).skull);
  // 物資: 残り3分の予告と1個、残り1分の3個
  await send(A, 'e2eSupplyAt', { at: C.CORE.supply.at }); await send(A, 'e2eTimeLeft', { sec: C.CORE.supply.at[0] + C.CORE.supply.warn - 2 });
  check('物資の予告が出る', await until(A, (x) => !!x.supply, 4000));
  s = await snap(A);
  await send(A, 'e2eTeleport', { x: s.supply.spots[0].x - 50, y: s.supply.spots[0].y + 30 }); await sleep(700);
  await shot(A, 'c13_supply_warn');
  // 箱が降ってくる → 殴って開ける → 物資が出る
  const openBox = async (name: string) => { // 上から殴る（物資は箱の場所と左右に出る。出た瞬間に拾わない位置）
    const ok = await until(A, (x) => x.ents.some((e: any) => e.kind === 'supplyBox') && !x.supply, 4000);
    const bx = (await snap(A)).ents.find((e: any) => e.kind === 'supplyBox');
    if (bx) { await stay(A, bx.x, bx.y - 34); await send(A, 'e2eTeleport', { x: bx.x, y: bx.y - 34 }); await sleep(500); await shot(A, name); await send(A, 'aim', { mode: 'nearest' }); await send(A, 'e2eNoAuto', { on: false }); }
    return ok;
  };
  await send(A, 'e2eTimeLeft', { sec: C.CORE.supply.at[0] });
  check('時刻に物資の箱が降ってくる（まだ物資は出ない）', (await openBox('c14_supply_box')) && !(await snap(A)).items.some((i: any) => i.supply));
  check('箱を攻撃して開けると物資が1個出る（残り3分）', await until(A, (x) => !x.ents.some((e: any) => e.kind === 'supplyBox') && x.items.filter((i: any) => i.supply).length === 1, 20000));
  await send(A, 'e2eNoAuto', { on: true }); await sleep(300); await shot(A, 'c14_supply_1');
  await send(A, 'e2eTimeLeft', { sec: C.CORE.supply.at[1] });
  await openBox('c15_supply_box2');
  check('残り1分の箱からは3個（全員パワーアップ・アシスト★★★以上・通常）', await until(A, (x) => { const k = x.items.filter((i: any) => i.supply).map((i: any) => i.kind); return k.includes('box_all') && k.includes('box_star') && k.length >= 3; }, 20000));
  await send(A, 'e2eNoAuto', { on: true });
  s = await snap(A);
  const all = s.items.find((i: any) => i.kind === 'box_all');
  await shot(A, 'c15_supply_3');
  await send(A, 'e2eTeleport', { x: all.x, y: all.y }); await sleep(600);
  check('全員パワーアップの物資を拾うと陣営の全員がパワーアップ', (await snap(A)).roster.filter((r: any) => r.team === my).every((r: any) => r.ult !== null || !r.alive));
  await shot(A, 'c16_supply_all_power');
  // 時間切れ
  await send(A, 'e2eTimeLeft', { sec: 1 });
  check('時間切れで決着する', await until(A, (x) => x.phase === 'ended', 20000));
  await sleep(500); await shot(A, 'c17_timeout_result');
  await A.click('.rsbtn').catch(() => {}); await sleep(600); await shot(A, 'c18_result_graph');
  await A.context().close();
}
{
  log('=== 試合2: 相手コアを倒して決着（録画）');
  const A = await open(b, 'b', true);
  await start(A, 'aru');
  await until(A, (s) => s.phase === 'intro', 8000);
  await until(A, (s) => s.phase === 'playing', 30000); // 開幕演出も録画に入れる
  await send(A, 'e2eReveal', { on: true }); await sleep(200);
  const my = (await me(A)).team;
  await send(A, 'aim', { mode: 'boss' }); await send(A, 'e2eSpeed', { k: 3 });
  // 残っている相手コアを1つずつ壊す（中 → 上 → 下）。1つ・2つ壊しただけでは決着しない
  let done = false, at = '', left = 3, early = false;
  for (let i = 0; i < 900 && !done; i++) {
    await sleep(300); await send(A, 'e2eChar', { char: 'aru' });
    const x = await snap(A), foe = x.bosses.find((q: any) => q.team !== my), alive = x.players.find((q: any) => q.id === x.me)?.alive;
    done = x.phase !== 'playing';
    const n = x.bosses.filter((q: any) => q.team !== my).length;
    if (n < left) { left = n; if (n > 0 && done) early = true; if (n === 2) { await send(A, 'e2eSpeed', { k: 1 }); await sleep(400); await shot(A, 'c19_core_1_down'); await send(A, 'e2eSpeed', { k: 3 }); } }
    if (done || !foe) continue;
    if (!alive) { await until(A, (y) => y.players.find((q: any) => q.id === y.me)?.alive, 30000); at = ''; }
    if (at !== foe.key) { at = foe.key; await send(A, 'e2eTeleport', { x: foe.x - 60 * (my === 0 ? 1 : -1), y: foe.y + 10 }); }
  }
  check('コアを1つ・2つ壊しただけでは決着しない', !early && left === 0, { left });
  await send(A, 'e2eSpeed', { k: 1 });
  check('相手コアを倒すと決着の演出に入る', done);
  check('コア撃破で試合が終わる（倒した側の勝ち）', await until(A, (x) => x.phase === 'ended' && x.teams[1 - x.winner]?.bossHpRatio === 0, 30000), (await snap(A)).teams.map((t: any) => t.bossHpRatio));
  await sleep(1500); await shot(A, 'c20_corekill_result');
  const v = A.video();
  await A.context().close();
  if (v) log(`  video: ${await v.path()}`);
}
{
  log('=== 試合3: そらの分身（チャージ最大でコア全部を撃つ）・HP バー');
  const A = await open(b, 'c');
  await start(A, 'sora');
  await until(A, (s) => s.phase === 'intro', 8000); await send(A, 'e2eSkipIntro'); await until(A, (s) => s.phase === 'playing', 5000);
  const bar = () => A.evaluate(`(() => { const q = (k) => Number(/scaleX\\(([\\d.]+)\\)/.exec(document.querySelector('.me .hb ' + k).style.transform)[1]); return { i: q('i'), u: q('u') }; })()`) as Promise<{ i: number; u: number }>;
  await sleep(500); const b0 = await bar();
  await send(A, 'e2eReveal', { on: true }); await sleep(300);
  const my = (await me(A)).team, foe = (await snap(A)).ents.find((e: any) => e.kind === 'turret' && e.team !== my);
  await send(A, 'e2eNoAuto', { on: true }); await send(A, 'e2eTeleport', { x: foe.x + 30 * (my === 0 ? -1 : 1), y: foe.y + 30 });
  let b1 = b0, hit = false; for (let i = 0; i < 200 && !hit; i++) { await sleep(25); b1 = await bar(); hit = b1.i < 1; } await shot(A, 'c21_hp_bar');
  check('残りHPのバー: 満タンで全部、被弾で縮み、減った分が暗い色で残る', b0.i === 1 && hit && b1.i < 1 && b1.u > b1.i, { b0, b1 });
  const home = C.SPAWNS[my]; await send(A, 'e2eTeleport', home); await sleep(2500);
  const b2 = await bar(); check('暗い色の分は少し待ってから今のHPまで縮む', Math.abs(b2.u - b2.i) < 0.02, b2);
  await send(A, 'e2eReady', { charge: 286 }); await sleep(300);
  await A.keyboard.press('r'); await sleep(700);
  const sv = (await me(A)).st?.solar; await shot(A, 'c22_sora_split');
  check('そら: チャージ最大で撃つと分身2人が出て、3本のビームが出る', sv?.subs?.length === 2 && sv.len > 0 && sv.subs.every((q: any) => q.len > 0), sv);
  check('3本のビームで相手のコアが全部壊れて決着する', await until(A, (x) => x.phase !== 'playing' && x.winner === my, 8000), (await snap(A)).bosses.map((q: any) => [q.team, Math.round(q.hp)]));
  await A.context().close();
}
await b.close();
log(failures() ? `FAIL ${failures()} 件` : 'PASS コアブレイクの画面の確認');
process.exit(failures() ? 1 : 0);
