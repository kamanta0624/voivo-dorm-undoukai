// 通常の `npm run dev` に対し、実クライアントを実キー入力で操作して完成基準を確認する
// 実行: npx tsx verify/e2e.ts   （証拠: verify/evidence/）
// サーバーは `E2E_HOOKS=1 npm run dev` で起動する（大将の逃亡・反撃の確認に使うテスト用の仕掛けを有効にする）
import { CONFIG as C, wallRects, roomLayout } from '../src/shared/config';
import { CHARS as DEFS, visionRadius } from '../src/shared/chars';
import { lineOfSight } from '../src/shared/geom';
import MAP from '../src/shared/map.json';
import { OUT, launch, Tab, log, check, failures, sleep, CLIENT_PORT, RUN } from './lib';
import CHARS from '../src/shared/chars.json';


const hudCoord = async (T: Tab) => { const m = await T.me(); return [Math.round(m.x), Math.round(m.y)]; }; // 左下のデバッグ表示は消したので、座標はスナップショットから（hud2）
const hudTime = async (T: Tab) => { const [m, s] = (await T.page.textContent('#fx .timer'))!.split(':').map(Number); return m * 60 + s; }; // 残り秒数は上のタイマー表示から
const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
// 区間ごとの所要時間
const T0 = Date.now();
let lap = T0;
const mark = (name: string) => { const n = Date.now(); log(`  [時間] ${name}: ${((n - lap) / 1000).toFixed(0)}秒（累計 ${((n - T0) / 1000).toFixed(0)}秒）`); lap = n; };
// 待機画面で出撃: キャラ（省略時は今選んでいるキャラ）にカーソルを乗せてクリック → OK? → 出撃
async function sortie(T: Tab, char?: string) {
  const s = await T.snap(), k = char ?? s.roster.find((r: any) => r.id === s.me).char;
  await T.page.click(`.card[data-k="${k}"]`); await T.page.click('#okbtn'); await T.page.click('#okbtn');
}
async function match1() {
  log('=== 試合1: タブA(人間) → 開始 → 途中でタブB参加。画面の表示だけを確認（ゲームの判定はサーバー単体テスト npm run test:server）');
  const b = await launch();
  const A = await Tab.open(b, 'A');
  const send = (T: Tab, type: string, m: any = {}) => T.page.evaluate(([t, x]) => (window as any).room.send(t, x), [type, m] as const);
  const alive = (T: Tab) => T.until((x) => x.players.find((p: any) => p.id === x.me)?.alive, 16000);
  const meOf = (x: any) => x.players.find((p: any) => p.id === x.me);

  // 待機画面 → 開始
  let s = await A.snap();
  log('待機画面の表示:', (await A.page.locator('#lobby').innerText()).replace(/\n/g, ' / '));
  await A.shot('1a_lobby');
  check('基準1 入室で待機画面', s.phase === 'waiting' && (await A.page.locator('#lobby').isVisible()));
  await send(A, 'e2eBossGuard', { on: true }); // Bot の攻撃で大将が減らない（確認の途中で決着しないように）
  await sortie(A, 'aru'); // 突撃の確認に使う（人間1人なので出撃で開始）
  await intro(A);
  s = await A.snap();
  await A.shot('1b_started');
  const mm: any = {};
  miniWatch(A, mm); // ミニマップの資材（HUD の確認で結果を見る）
  check('基準1 開始で待機画面が消える', s.phase === 'playing' && !(await A.page.locator('#lobby').isVisible()));
  mark('起動〜開始の演出');
  await sleep(C.GAME_START_MS); // GAME START の表示が消えてから
  await walkCheck(A);

  // 基準2 自キャラが動く・タイマー表示が減る（リコールと撤退中の視点の確認の間に進んだ分と比べる）
  const h0 = await hudCoord(A);
  await A.hold('w', 1000);
  await sleep(150);
  const h1 = await hudCoord(A);
  const [x0, y0] = h0, [x1, y1] = h1;
  check('基準2 Wを1秒押すと自キャラ座標が変わる', y1 < y0 - 100, { before: [x0, y0], after: [x1, y1] });
  await A.shot('2a_moved');
  const tm0 = await hudTime(A), w0 = Date.now();
  await recallCheck(A);
  await freeCamCheck(A);
  const tm1 = await hudTime(A), real = (Date.now() - w0) / 1000;
  check('基準2 タイマー表示が実時間どおり減る', Math.abs(tm0 - tm1 - real) <= 1.5, { before: tm0, after: tm1, real: real.toFixed(1) });
  mark('歩き・移動・リコール・撤退中の視点');

  // タブBが参加（ずんだもん軍のBotと入れ替わる。入れ替わりの判定はサーバー単体テスト）
  const B = await Tab.open(b, 'B');
  await B.page.waitForFunction(() => (window as any).hist.length > 0);
  await B.shot('5a_B_joined');
  mark('タブB参加');
  await seeThroughCheck(A, B);

  await slotCheck(A, B);
  await tokuCheck(A, B);
  mark('徳・スロット・指名手配');
  await courierCheck(A);
  await assistCheck(A, B);
  mark('コバコ・アシスト');
  await send(A, 'e2eSlotMiss', { on: true }); // ここからの技の検証中はスロットが当たらない（ウルト変身で技が出ないことによる揺らぎをなくす）
  await aruCheck(A);
  await aimStuckCheck(A);
  mark('アルの突撃');
  await soraCheck(A, B);
  mark('そらの予兆');
  await hanamaruCheck(A);
  mark('花丸');
  await bossCheck(A);
  mark('大将の第2形態');

  // HUD: 味方・敵の撤退（復活までの秒数・暗いアイコン）とキルログ。ミニマップの資材（Aの隣に置いて見える状態にする）
  await alive(A);
  await send(A, 'e2eMaterial'); await sleep(1200);
  await alive(B);
  for (const T of [B, A]) for (let i = 0; i < 3 && meOf(await T.snap()).alive; i++) { await send(T, 'e2eKill'); await sleep(150); } // ウルト中は1回目で元のキャラに戻るだけ
  await hudCheck(A, mm);
  mark('HUD');

  // 形勢・終了前の表示・リザルト
  await ending(A);
  await A.shot('o7_end_A');
  await result(A);
  await hudSide(B);
  mark('終了前〜リザルト');
  await backAndRematch(A, B);
  for (const T of [A, B]) await T.page.evaluate(() => (window as any).room.leave()); // タブを閉じたのと同じ（ブラウザごと閉じると pagehide が出ず、再接続待ちで部屋が残る）
  await b.close();
}

const bannerText = (T: Tab) => T.page.evaluate(() => { const el = document.querySelector<HTMLElement>('#fx .banner')!; return el.style.display === 'none' ? '' : el.querySelector('b')?.textContent ?? ''; });
const inR = (p: any, r: any) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// 開始の演出: INTRO_MODE で新旧を切り替え
const intro = (A: Tab) => (C.INTRO_MODE === 'old' ? introOld(A) : introNew(A));

// 新開幕: 入力ロックのまま、カメラがパンで 敵大将（↓やっつけろ！）→ 味方大将（↓まもれ！）→ 散らかった一角（徳を積め！）→ 味方全員（なかよくしろ！）→ 準備してね → 3,2,1,0
async function introNew(A: Tab) {
  // カメラの中心を毎フレーム記録（パンかカット切り替えかを見る）
  await A.page.evaluate(`(() => { const w = window, cam = w.game.scene.scenes[0].cameras.main; w.camLog = []; const f = () => { w.camLog.push([cam.midPoint.x, cam.midPoint.y]); if (w.snap.phase !== 'playing') requestAnimationFrame(f); }; requestAnimationFrame(f); })()`);
  const seen: { key: string; cam: number[]; zoom: number; view: any }[] = [], slots: string[] = [], zooms: number[] = [];
  await A.page.keyboard.down('d'); // 演出中は押していても動かない。カウント中は動ける（少し歩いて離す）
  let cntAt = 0; const digitAt: Record<string, number> = {};
  for (let i = 0; i < 400; i++) {
    const r = await A.page.evaluate(() => { const w = window as any, cam = w.game.scene.scenes[0].cameras.main, b = document.querySelector<HTMLElement>('#fx .banner')!;
      const lbl = [...document.querySelectorAll('#fx .lbl.introlbl')].map((e) => e.textContent)[0];
      return { key: lbl ?? (b.style.display === 'none' ? '' : b.querySelector('b')?.textContent ?? ''), cam: [cam.midPoint.x, cam.midPoint.y], zoom: cam.zoom, view: { x: cam.worldView.x, y: cam.worldView.y, width: cam.worldView.width, height: cam.worldView.height }, phase: w.snap.phase, sl: document.querySelector('#fx .tk .s0 .sl, #fx .tk .s0 .mfx-sl')?.innerHTML ?? '' }; }); // クラシック .sl／モダン .mfx-sl
    if (r.phase === 'countdown') { slots.push(r.sl); if (!cntAt) cntAt = Date.now(); else if (Date.now() - cntAt > 800) await A.page.keyboard.up('d'); }
    if (['3', '2', '1', '0'].includes(r.key) && !digitAt[r.key]) { digitAt[r.key] = Date.now(); if (r.key === '2') await A.shot('s3_countdown'); }
    zooms.push(r.zoom);
    if (r.key) { const last = seen[seen.length - 1]; if (last?.key === r.key) { Object.assign(last, r); if (!(last as any).shot && Date.now() - (last as any).at > C.INTRO2.panMs + 100) { (last as any).shot = true; await A.shot(`s1_intro_${seen.length}`); } } else seen.push({ ...r, at: Date.now() } as any); } // パンが終わってから撮る
    if (r.phase === 'playing' && seen.some((x) => x.key === '0')) break;
    await sleep(60);
  }
  await A.page.keyboard.up('d');
  const s = await A.snap(), me = s.players.find((p: any) => p.id === s.me);
  const keys = seen.map((x) => x.key);
  const want = ['↓やっつけろ！', '↓まもれ！', '徳を積め！', 'なかよくしろ！', '準備してね', '3', '2', '1', '0'];
  check(`新開幕: ${want.join(' → ')} の順に出る`, JSON.stringify(keys.filter((k) => want.includes(k))) === JSON.stringify(want), keys);
  const clampTo = (v: number, half: number, max: number) => Math.min(Math.max(v, half), max - half); // カメラはマップの外を映さない（端の部屋の大将は中心からずれる）
  const near = (x: any, p: any) => p && Math.hypot(x.cam[0] - clampTo(p.x, x.view.width / 2, C.MAP_W), x.cam[1] - clampTo(p.y - C.INTRO2.lift, x.view.height / 2, C.MAP_H)) < 40; // 大将は少し下寄りに映す
  const hi = (await A.hist()).find((x) => x.phase === 'intro'); // 試合開始後は敵大将が見えないので、開幕中の位置を使う
  const foe = hi.bosses.find((b: any) => b.team === 1), own = hi.bosses.find((b: any) => b.team === 0), allies = hi.players.filter((p: any) => p.team === 0 && !p.assist); // カウント中は Bot が動くので開幕中の位置
  const at = (k: string) => seen.find((x) => x.key === k)!;
  const fit = at('なかよくしろ！'), v = fit?.view;
  check('新開幕: カメラが敵大将・味方大将を映し、味方全員を収める', near(at('↓やっつけろ！'), foe) && near(at('↓まもれ！'), own) && !!v && allies.every((p: any) => (A as any) && p.x >= v.x && p.x <= v.x + v.width && p.y >= v.y && p.y <= v.y + v.height), { foe: at('↓やっつけろ！')?.cam, own: at('↓まもれ！')?.cam, v, allies: allies.map((p: any) => [Math.round(p.x), Math.round(p.y)]) });
  const log: number[][] = await A.page.evaluate(() => (window as any).camLog);
  const steps = log.slice(1).map((c, i) => Math.hypot(c[0] - log[i][0], c[1] - log[i][1])), far = Math.hypot(foe.x - own.x, foe.y - own.y);
  check(`新開幕: カメラはパンで動く（1フレームの移動は最大${Math.round(Math.max(...steps))}px、大将間${Math.round(far)}px）`, Math.max(...steps) < far * 0.35 && steps.filter((d) => d > 1).length > 20, { frames: log.length });
  const ih = (await A.hist()).filter((x) => x.phase === 'intro').map((x) => x.players.find((p: any) => p.id === x.me));
  const ch = (await A.hist()).filter((x) => x.phase === 'countdown').map((x) => x.players.find((p: any) => p.id === x.me));
  check('新開幕: 演出の間は入力ロック（キーを押しても動かない）', ih.length > 10 && ih.every((p: any) => p.x === ih[0].x && p.y === ih[0].y));
  check('新開幕: カウント中は入力ロックなし。開始部屋（食堂）の中を動ける', ch.length > 5 && ch[ch.length - 1].x > ih[0].x + 20 && ch.every((p: any) => inR(p, C.START_ROOMS[0])), { from: ih[0]?.x, to: ch[ch.length - 1]?.x });
  const gaps = ['2', '1', '0'].map((k, i) => (digitAt[k] - digitAt[['3', '2', '1'][i]]) / 1000);
  check('新開幕: 3,2,1 は1カウント1秒（実秒数）', gaps.every((g) => Math.abs(g - 1) < 0.3), gaps);
  check('新開幕: ズームなし（演出の間ずっと拡大率1）', zooms.length > 20 && zooms.every((z) => Math.abs(z - 1) < 1e-6), [Math.min(...zooms), Math.max(...zooms)]);
  await send(A, 'e2eTeleport', { x: ih[0].x, y: ih[0].y }); // カウント中に歩いた分を戻す（以降の確認は開幕の位置から）
  check('開始前（カウント中）のスロットは止まったまま表示', slots.length >= 2 && slots.every((x) => x && x === slots[0]), slots.length);
  await A.shot('s4_game_start');
  check('0 で試合タイマー開始、カメラは自キャラ追従（拡大は1）', s.phase === 'playing' && s.timeLeft > C.MATCH_TIME - 2 && Math.abs(await A.page.evaluate(() => (window as any).game.scene.scenes[0].cameras.main.zoom) - 1) < 0.05, { timeLeft: s.timeLeft, me: [me.x, me.y] });
}

// 旧開幕: 味方4人の横並び（万歳）→ 1人ずつカットイン（各2秒）→ カウント3（開始した部屋から出られない）→ GAME START
async function introOld(A: Tab) {
  const t0 = Date.now();
  await sleep(1000);
  await A.shot('s1_intro_lineup');
  let s = await A.snap();
  const allies = s.roster.filter((r: any) => r.team === 0).map((r: any) => r.char);
  // ゲーム画面上のスプライト: 味方4人が study の中に横一列、万歳。カメラは寄せている。中央の別表示のドットはない
  const v = await A.page.evaluate(() => { const sc = (window as any).game.scene.scenes[0], s = (window as any).snap; return { zoom: sc.cameras.main.zoom, extra: document.querySelectorAll('#fx .intro .line img').length, u: s.players.filter((p: any) => p.team === 0).map((p: any) => { const e = sc.units.get(p.id); return { tex: e?.s.texture.key, x: e?.s.x, y: e?.s.y }; }) }; });
  const row = v.u.every((u: any, i: number) => u.tex === `${allies[i]}_banzai` && inR(u, C.START_ROOMS[0]) && Math.abs(u.y - v.u[0].y) < 1 && (!i || Math.abs(u.x - v.u[i - 1].x - C.INTRO_GAP) <= 1));
  check('演出: 開始時の部屋（study）のゲーム画面上に味方4人が横並び・万歳、カメラが寄る（別表示のドットなし）', s.phase === 'intro' && v.u.length === 4 && row && Math.abs(v.zoom - C.INTRO_ZOOM) < 0.01 && v.extra === 0, v);
  // カットイン: 名前ロゴが味方の順に切り替わる（切り替わった時刻も記録）
  const seen: { name: string; t: number }[] = [];
  while ((await A.snap()).phase === 'intro') {
    const name = await A.page.evaluate(() => { const e = document.querySelector<HTMLElement>('#fx .intro .logo'); if (!e || e.dataset.seen) return null; e.dataset.seen = '1'; return e.textContent; }); // カットインごとに作り直される（同じキャラが続いても数える）
    if (name) { seen.push({ name, t: (Date.now() - t0) / 1000 }); await A.shot(`s2_intro_cutin${seen.length}`); }
    await sleep(100);
  }
  const names = allies.map((k: string) => (CHARS as any)[k].name);
  const gaps = seen.slice(1).map((x, i) => x.t - seen[i].t);
  check(`演出: 1人ずつ立ち絵と名前ロゴのカットイン（${C.INTRO_CUTIN}秒ずつ）`, JSON.stringify(seen.map((x) => x.name)) === JSON.stringify(names) && gaps.every((g) => Math.abs(g - C.INTRO_CUTIN) < 0.5)
    && (await A.page.locator('#fx .intro').evaluate((e) => (e as HTMLElement).style.display)) !== 'block', { seen, gaps, names });
  // カウント: 数字が出る。扉の方へ歩いても開始した部屋から出られない
  s = await A.snap();
  const zoomCnt = await A.page.evaluate(() => (window as any).game.scene.scenes[0].cameras.main.zoom);
  await A.shot('s3_countdown');
  const sl0 = await A.page.evaluate(() => document.querySelector('#fx .tk .s0 .sl')?.innerHTML); await sleep(200); const sl1 = await A.page.evaluate(() => document.querySelector('#fx .tk .s0 .sl')?.innerHTML);
  check('開始前（カウント中）のスロットは止まったまま表示', !!sl0 && sl0 === sl1);
  const cnt = await bannerText(A);
  await A.keys(1, 0); await sleep(Math.max(0, (s.phaseLeft - 0.4) * 1000)); await A.keys(0, 0);
  const inside = (await A.hist()).filter((x) => x.phase === 'countdown').every((x) => inR(x.players.find((p: any) => p.id === x.me), C.START_ROOMS[0]));
  check('カウント: 3・2・1 を表示し、開始した部屋から出られない', s.phase === 'countdown' && ['3', '2', '1'].includes(cnt) && inside, { cnt, inside, zoomCnt });
  check('カウント: カメラの拡大が通常（1）に戻る', await A.page.evaluate(() => (window as any).game.scene.scenes[0].cameras.main.zoom) === 1);
  const gs = await A.page.waitForFunction(() => { const el = document.querySelector<HTMLElement>('#fx .banner')!; return el.style.display !== 'none' && el.querySelector('b')?.textContent === 'GAME START'; }, null, { timeout: 3000 }).then(() => 'GAME START', () => '');
  await A.shot('s4_game_start');
  const tl = (await A.snap()).timeLeft;
  check('カウント0で GAME START を表示し、試合時間はここから数える', gs === 'GAME START' && tl > C.MATCH_TIME - 1, { banner: gs, timeLeft: tl });
}

// HUD: 味方4人（アイコン・名前・HP／撤退中は復活までの秒数）、敵4人（アイコン、撤退中は暗く）、キルログ、ミニマップの資材
// ミニマップの資材: 描いた黄色の点の数（直前のフレーム）と、味方の視界内の資材の数を比べる。試合中ずっと見張る
async function miniWatch(A: Tab, mm: any) {
  while (!mm.stop) {
    const r = await A.page.evaluate(() => {
      const w = window as any, s = w.snap, buf: number[] = w.game.scene.scenes[0].ui.commandBuffer;
      let mats = 0;
      for (let k = 0; k < buf.length - 1; k++) if (buf[k + 1] === 0xffd700 || buf[k + 1] === 0xff7ad9) mats++; // 通常（黄）と高ポイント（ピンク）
      return { mats, s: { me: s.me, phase: s.phase, players: s.players.map((p: any) => ({ id: p.id, team: p.team, alive: p.alive, x: p.x, y: p.y, char: p.char })), bosses: s.bosses, materials: s.materials, broken: s.broken } };
    });
    const s = r.s, me = s.players.find((p: any) => p.id === s.me);
    if (s.phase === 'playing' && me) {
      const eyes = [...s.players.filter((p: any) => p.team === me.team && p.alive), ...s.bosses.filter((b: any) => b.team === me.team)];
      const obs = wallsAt(s.broken);
      const vis = s.materials.filter((m: any) => eyes.some((e: any) => dist(e, m) <= visionRadius(e.char) && lineOfSight(e.x, e.y, m.x, m.y, obs))).length;
      if (r.mats === vis && vis > 0 && !mm.shown) { mm.shown = { drawn: r.mats, visible: vis, all: s.materials.length }; await A.shot('s5b_minimap_materials'); }
      if (r.mats === vis && s.materials.length > vis) mm.hidden = { drawn: r.mats, visible: vis, all: s.materials.length };
    }
    await sleep(500);
  }
}

async function hudCheck(A: Tab, mm: any) {
  let hud: any = null, reflect: string | null = null;
  for (let i = 0; i < 40; i++) {
    const r = await A.page.evaluate(() => {
      const w = window as any, s = w.snap, sc = w.game.scene.scenes[0];
      const allies = [...document.querySelectorAll('#fx .r0 .mem:not(.as)')].map((e) => ({ hp: !!e.querySelector('.hp'), rs: e.querySelector('.rs')?.textContent ?? null, dead: e.querySelector('.ic')!.classList.contains('dead') }));
      const foes = [...document.querySelectorAll('#fx .r1 .ic')].map((e) => e.classList.contains('dead'));
      const kills = document.querySelectorAll('#fx .kills > div').length;
      return { allies, foes, kills, snap: { roster: s.roster } };
    });
    const s = r.snap;
    const allyOk = r.allies.length === 4 && r.allies.every((a: any, k: number) => { const ro = s.roster.filter((x: any) => x.team === 0)[k]; return a.dead === !ro.alive && (ro.alive ? a.hp : /^\d+$/.test(a.rs ?? '')); });
    const foeOk = r.foes.length === 4 && r.foes.every((d: boolean, k: number) => d === !s.roster.filter((x: any) => x.team === 1)[k].alive);
    const deadAlly = r.allies.some((a: any) => a.rs), deadFoe = r.foes.some((d: boolean) => d);
    if (allyOk && foeOk && r.kills > 0 && !hud) { hud = { allies: r.allies, foes: r.foes, kills: r.kills }; await A.shot('s5_hud'); }
    if (deadAlly && !reflect) { reflect = await A.page.evaluate(() => document.querySelector('#fx .tk .s0 .rf')?.textContent ?? null); if (reflect) await A.shot('t6_reflect'); }
    if (allyOk && foeOk && r.kills > 0 && (deadAlly && deadFoe || i >= 30)) { hud = { allies: r.allies, foes: r.foes, kills: r.kills }; await A.shot('s5_hud'); break; }
    await sleep(500);
  }
  check('HUD: 味方4人（アイコン横並び・下部に体力、反省中はグレーに残り秒数）、敵4人（反省中はグレー）', !!hud, hud);
  check(`反省中: 徳のゲージの横に人数と徳の上昇（「${reflect}」）`, !!reflect && /^反省中×\d \+\d\.\d\d\/秒$/.test(reflect), reflect);
  check(`HUD: キルログ（${C.KILL_LOG_MAX}件まで）`, !!hud && hud.kills > 0 && hud.kills <= C.KILL_LOG_MAX, hud?.kills);
  mm.stop = true;
  check('HUD: ミニマップに味方の視界内の資材だけを表示（見えているものは描き、見えていないものは描かない）', !!mm.shown && !!mm.hidden, mm);
}

// 形勢（残り3分）・終了前の残り秒数（30秒）・終了カウント
async function ending(A: Tab) {
  const send = (sec: number) => A.page.evaluate((x) => (window as any).room.send('e2eTimeLeft', { sec: x }), sec);
  await send(C.SITUATION_AT[0] + 3); await sleep(300); // 形勢の最初の区切りの手前へ
  const tl = (await A.snap()).timeLeft, a = C.SITUATION_AT.find((x) => x < tl - 1)!; // まだ来ていない区切り
  await send(a + 0.5); await sleep(1300);
  const s = await A.snap(), d = s.teams[0].bossHpRatio - s.teams[1].bossHpRatio;
  const want = d >= C.SITUATION_DIFF ? '優勢' : d <= -C.SITUATION_DIFF ? '劣勢' : '接戦';
  const sit = await bannerText(A);
  await A.shot('s6_situation');
  check(`形勢: 残り${a / 60}分で両大将のHP割合の差から優勢／接戦／劣勢`, sit === want, { banner: sit, want, diff: d.toFixed(2) });
  await send(C.END_WARN_AT[0] + 0.5); await sleep(1300);
  const w = await bannerText(A);
  await A.shot('s7_end_warn');
  check(`終了前: 残り${C.END_WARN_AT[0]}秒の表示`, w === `残り${C.END_WARN_AT[0]}秒`, { banner: w });
  await send(C.END_COUNT + 0.6); await sleep(900);
  const c = await bannerText(A);
  await A.shot('s8_end_count');
  check('終了前: 3・2・1 のカウント', ['3', '2', '1'].includes(c), { banner: c });
}

// リザルト: 勝利／敗北／引き分けの表示（集合・部屋から出られないはサーバー単体テスト）
async function result(A: Tab) {
  await A.until((x) => x.phase === 'ended', 5000 + (C.FINALE.timeup + C.FINALE.win) * 1000); // 時間切れの決着演出（時間切れ → WIN）のあと
  await sleep(500);
  const s = await A.snap();
  const want = s.winner === 2 ? '引き分け' : s.winner === 0 ? '勝利' : '敗北';
  const res = await bannerText(A);
  await A.shot('s9_result');
  check('リザルト: 勝敗を表示', res === want, { banner: res, want });
  // 結果画面でも技（R）を使える。エフェクトは出るが壁は壊れない（部屋からは出られない）
  const b0 = s.broken.length;
  await A.page.keyboard.down('d'); await sleep(150); await A.press('r'); await sleep(100); await A.page.keyboard.up('d');
  const ch = await A.until((x) => !!x.players.find((p: any) => p.id === x.me)?.st.charge, 1500); await sleep(200); await A.shot('s9c_result_skill_windup');
  const da = await A.until((x) => !!x.players.find((p: any) => p.id === x.me)?.st.rush, 1500); await sleep(300); await A.shot('s9c_result_skill_dash');
  const s2 = await A.snap(), me2 = s2.players.find((p: any) => p.id === s2.me), room = roomLayout(s2.bossRooms).homes[0][s2.bosses.find((b: any) => b.team === 0).base];
  check('リザルト: 技を使える（エフェクトは出る）。壁は壊れず、部屋から出ない', ch && da && s2.broken.length === b0 && inR(me2, room), { ch, da, broken: [b0, s2.broken.length] });
}

const scene = (T: Tab, f: string) => T.page.evaluate(`(() => { const sc = window.game.scene.scenes[0], s = window.snap; return ${f}; })()`) as Promise<any>;
// 自キャラの画面上の位置（ページの座標）。技の矢印をマウスで向けるのに使う
const meScreen = (T: Tab) => scene(T, '(() => { const cam = sc.cameras.main, r = sc.game.canvas.getBoundingClientRect(), k = r.width / sc.scale.width; return { x: r.left + (sc.me.x - cam.worldView.x) * cam.zoom * k, y: r.top + (sc.me.y - cam.worldView.y) * cam.zoom * k }; })()') as Promise<{ x: number; y: number }>;
// 技の矢印（aim1）: how の入力を押したまま、マウスを自キャラから a の向きへ動かし、矢印の向き（クライアントの ctl.aim.a）を読んでから離す
// how: r=R キー、rc=フィールドの右クリック、btn=技ボタン（左クリック）。shot: 押している間のスクショ名
async function aimSkill(T: Tab, how: 'r' | 'rc' | 'btn', a: number, shot?: string) {
  let p = await meScreen(T);
  for (let i = 0; i < 40; i++) { await sleep(50); const q = await meScreen(T); if (Math.hypot(q.x - p.x, q.y - p.y) < 0.5) break; p = q; } // カメラの追従（移動直後）が止まるまで待つ
  const at = (d: number) => [p.x + Math.cos(a) * d, p.y + Math.sin(a) * d] as const;
  if (how === 'btn') { const bb = (await T.page.locator('#fx .skill').boundingBox())!; await T.page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await T.page.mouse.down(); }
  else if (how === 'rc') { await T.page.mouse.move(...at(40)); await T.page.mouse.down({ button: 'right' }); }
  else { await T.page.mouse.move(...at(40)); await T.page.keyboard.down('r'); }
  await sleep(80); await T.page.mouse.move(...at(160), { steps: 5 }); await sleep(150);
  let got = await scene(T, 'sc.ctl.aim && sc.ctl.aim.a');
  // カメラの追従の残りなどで自キャラの画面位置がずれて矢印の向きが狙いと違えば、今の位置からマウスを追い直す（最大3回）
  for (let i = 0; i < 3 && got !== null && angDiff(got, a) > 0.02; i++) { p = await meScreen(T); await T.page.mouse.move(...at(160), { steps: 2 }); await sleep(100); got = await scene(T, 'sc.ctl.aim && sc.ctl.aim.a'); }
  if (shot) await T.shot(shot);
  if (how === 'btn') await T.page.mouse.up(); else if (how === 'rc') await T.page.mouse.up({ button: 'right' }); else await T.page.keyboard.up('r');
  return got as number | null;
}
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const meSprite = (T: Tab) => scene(T, '(() => { const e = sc.units.get(s.me); return { tex: e.s.texture.key, flip: e.s.flipX, x: e.s.x, y: e.s.y }; })()');

// 歩き: walk1 ⇔ walk2 の交互（1コマ WALK_FRAME_MS）。左へはPSDのまま、右へは左右反転。止まったら idle
async function walkCheck(A: Tab) {
  const anim = await scene(A, `(() => { const a = sc.anims.get(s.players.find((p) => p.id === s.me).char + '_walk'); return { frames: a.frames.map((f) => f.textureKey.replace(/^.*_/, '')), ms: a.msPerFrame }; })()`);
  const seen: Record<string, Set<string>> = { a: new Set(), d: new Set() }, flips: Record<string, boolean[]> = { a: [], d: [] };
  for (const key of ['a', 'd']) {
    await A.page.keyboard.down(key);
    for (let i = 0; i < 10; i++) {
      await sleep(70); const m = await meSprite(A); seen[key].add(m.tex.replace(/^.*_/, '')); flips[key].push(m.flip);
      if (i === 5) { const z = (await A.page.evaluate(() => (window as any).game.scale.zoom)) as number, r = await A.page.evaluate(() => (window as any).game.canvas.getBoundingClientRect().toJSON()), c = await scene(A, '[sc.units.get(s.me).s.x - sc.cameras.main.worldView.x, sc.units.get(s.me).s.y - sc.cameras.main.worldView.y]');
        await A.page.screenshot({ path: `${OUT}/w_walk_${key === 'a' ? 'left' : 'right'}.png`, clip: { x: r.x + c[0] * z - 100, y: r.y + c[1] * z - 140, width: 200, height: 180 } }); log(`  screenshot: ${OUT}/w_walk_${key === 'a' ? 'left' : 'right'}.png`); }
    }
    await A.page.keyboard.up(key);
  }
  await sleep(300);
  const idle = (await meSprite(A)).tex.replace(/^.*_/, '');
  check(`歩き: walk1 ⇔ walk2 の交互（1コマ${C.WALK_FRAME_MS}ms）、止まったら idle`, JSON.stringify(anim.frames) === '["walk1","walk2"]' && Math.abs(anim.ms - C.WALK_FRAME_MS) < 1 && ['a', 'd'].every((k) => seen[k].has('walk1') && seen[k].has('walk2')) && ['idle', 'half', 'close'].includes(idle), { anim, seen: { a: [...seen.a], d: [...seen.d] }, idle });
  check('歩き: 左へはPSDのまま、右へは左右反転', flips.a.every((f) => !f) && flips.d.every((f) => f), flips);
}

// リコール: Q を3秒押し続けると自陣の annexN へ。溜め中はゲージ（短押し・離す・被弾はサーバー単体テスト）
async function recallCheck(A: Tab) {
  let mid: any = null, me: any = null;
  for (let i = 0; i < 3; i++) { // 被弾すると溜めが0に戻る（仕様）ので、そのときはやり直す
    await A.until((x) => x.players.find((p: any) => p.id === x.me)?.alive, 16000);
    const hp0 = (await A.me()).hp;
    await A.page.keyboard.down('q'); await sleep(1500);
    mid = await A.me(); await A.shot('r1_recall_gauge');
    await sleep((C.RECALL_HOLD - 1.5) * 1000 + 400); await A.page.keyboard.up('q'); await sleep(200);
    me = await A.me();
    if (inR(me, C.RECALL_ROOMS[0]) || (mid.hp >= hp0 && me.hp >= hp0)) break;
    log('  リコール中に被弾（やり直し）', { hp0, mid: mid.hp, end: me.hp });
  }
  check(`リコール: Q を${C.RECALL_HOLD}秒押し続けると自陣の給湯室へワープ（溜め中はゲージ）`, mid.recall > 0.3 && mid.recall < 1 && inR(me, C.RECALL_ROOMS[0]) && me.recall === null, { mid: mid.recall, at: [Math.round(me.x), Math.round(me.y)] });
  await A.shot('r2_recalled');
}

// 撤退中の視点: WASD でカメラだけ動く（壁に関係なく）。復活したら自キャラに戻る
async function freeCamCheck(A: Tab) {
  const cam = () => scene(A, '({ x: sc.cameras.main.scrollX, y: sc.cameras.main.scrollY, w: sc.cameras.main.width, h: sc.cameras.main.height })');
  let c0: any, m0: any, c1: any, m1: any;
  // 撃破の演出中（揺れ・大爆発・絞り。RESPAWN_BASE 秒）はカメラが自キャラの位置のまま。絞り切った後の反省中は WASD で視点だけ動く
  // 反省時間が RESPAWN_BASE ちょうど（激昂0）だと演出の直後に復活するので、視点移動は反省時間が足りるときだけ確かめる
  let still: any = null, free: any = null;
  for (let tries = 0; tries < 3 && !still; tries++) { // Bot に先に倒されていた場合などはやり直す
    await aliveOf(A);
    await A.page.evaluate(() => (window as any).room.send('e2eKill'));
    await A.until((x) => !x.players.find((p: any) => p.id === x.me).alive, 2000); await sleep(200);
    c0 = await cam(); m0 = await A.me();
    if (m0.alive || m0.ko > 0.5) { log('  撤退中の視点: 撃破の直後を測れない（再試行）', { alive: m0.alive, ko: m0.ko }); continue; }
    await A.hold('d', 800); await A.hold('s', 600);
    c1 = await cam(); m1 = await A.me();
    still = { from: c0, to: c1, ko: m1.ko };
    if (!m1.alive && m1.respawnIn > 1.8) {
      await A.until((x) => { const p = x.players.find((q: any) => q.id === x.me); return p.alive || p.ko >= C.RESPAWN_BASE; }, 3000);
      const c2 = await cam(); await A.hold('d', 800); await A.hold('s', 600); const c3 = await cam(); free = { from: c2, to: c3 };
    }
  }
  await A.shot('d1_free_camera');
  check('撃破の演出中（RESPAWN_BASE 秒）は WASD を押してもカメラが自キャラの位置のまま', !!still && Math.hypot(c1.x - c0.x, c1.y - c0.y) < 40 && m1.x === m0.x && m1.y === m0.y, still);
  if (free) check('演出の後の反省中は WASD で視点だけ動く（壁に関係なく）', free.to.x - free.from.x > 150 && free.to.y - free.from.y > 100, free);
  else log('  演出の後の視点移動: 反省時間が RESPAWN_BASE ちょうどで、演出の直後に復活したので確かめていない');
  await A.until((x) => x.players.find((p: any) => p.id === x.me).alive, 16000); await sleep(1500);
  const c2 = await cam(), m2 = await A.me();
  await A.shot('d2_respawn_camera');
  const want = { x: Math.max(0, Math.min(C.MAP_W - c2.w, m2.x - c2.w / 2)), y: Math.max(0, Math.min(C.MAP_H - c2.h, m2.y - c2.h / 2)) }; // マップの端ではカメラが止まる
  check('復活したらカメラが自キャラに戻る', Math.abs(c2.x - want.x) < 60 && Math.abs(c2.y - want.y) < 60, { cam: c2, want, me: [Math.round(m2.x), Math.round(m2.y)] });
}

const send = (T: Tab, type: string, m: any = {}) => T.page.evaluate(([t, x]) => (window as any).room.send(t, x), [type, m] as const);
const waitText = (T: Tab, sel: string, re: string, ms: number) => T.page.waitForFunction(([q, r]) => [...document.querySelectorAll(q)].map((e) => e.textContent ?? '').find((t) => new RegExp(r).test(t)) ?? false, [sel, re] as const, { timeout: ms }).then((h) => h.jsonValue() as Promise<string>, () => null);
const HALL = { x: 1552, y: 952 }; // 中央の hall の中（広いので突撃・アシストの確認に使う）
const LIBRARY = { x: 40 * 16, y: 19 * 16 }; // 自陣の図書室（敵が来にくい。コバコの確認に使う）
const aliveOf = (T: Tab) => T.until((x) => x.players.find((p: any) => p.id === x.me)?.alive, 16000);

// 徳のゲージとスロット（クラシック。handoff_tune5）: 保留4つ・色、自陣はリーチ（外れ）→ 罰の出目（×××、両陣営に通知）、敵陣の当選は両陣営にお知らせ（当てた陣営）
async function slotCheck(A: Tab, B: Tab) {
  if (C.SLOT_MODE === 'modern') return slotCheckModern(A, B);
  await A.shot('t0_slot_spin');
  const look = await A.page.evaluate(() => ({ reels: document.querySelectorAll('#fx .tk .s0 .mfx-ic').length, holds: [...document.querySelectorAll<HTMLElement>('#fx .tk .s0 .mfx-h:not(.cur)')].map((e) => e.style.background) }));
  const gauge = await A.page.evaluate(() => [...document.querySelectorAll('#fx .tk .tgr')].map((e) => ({ label: [...e.querySelectorAll('span')].map((x) => x.textContent).join('|'), tf: (e.querySelector('.tg i') as HTMLElement | null)?.style.transform ?? '', mid: !!e.querySelector('.tg b') }))); // 善悪ゲージ（fb1128）
  await send(A, 'e2eSlot', { team: 0, reach: true, chain: 0 });
  const r = await A.page.waitForFunction(() => !!document.querySelector('#fx .tk .s0 .mfx-sl.reach'), null, { timeout: (C.SLOT.spin + 2) * 1000 }).then(() => true, () => false);
  await A.shot('t1_slot_reach');
  // 罰の出目は SLOT.penHold の間しか出ないので、通知と同時に × の数を取る。前の（自然な罰の）通知と区別するため、今ある通知に印を付けて、印のない通知を待つ
  await Promise.all([A, B].map((T) => T.page.evaluate(() => document.querySelectorAll('#fx .notes div').forEach((e) => ((e as HTMLElement).dataset.old = '1')))));
  const pen = [A, B].map((T, k) => T.page.waitForFunction((k) => {
    const t = [...document.querySelectorAll<HTMLElement>('#fx .notes div')].find((e) => !e.dataset.old && /だいだい組に罰/.test(e.textContent ?? ''))?.textContent;
    const xs = document.querySelectorAll('#fx .tk .s0 .mfx-ic.pen').length;
    return t && (k || xs === 3) ? { t, xs } : false; // A は × が3つそろうまで（通知と出目の届く順は前後する）
  }, k, { timeout: (C.SLOT.spin + 3) * 1000, polling: 'raf' }).then((h) => h.jsonValue() as Promise<{ t: string; xs: number }>, () => null));
  await send(A, 'e2eSlot', { team: 0, pen: true });
  const [ea, eb] = await Promise.all(pen); await A.shot('t5_penalty');
  // 効果音（handoff_se1）: 再生した音の src と、再生できたか（play の Promise）を記録する
  await Promise.all([A, B].map((T) => T.page.evaluate(() => { const w = window as any, o = HTMLMediaElement.prototype.play; w.sePlayed = []; HTMLMediaElement.prototype.play = function () { const r = { src: this.src, ok: null as boolean | null }; w.sePlayed.push(r); const p = o.call(this); p.then(() => (r.ok = true), () => (r.ok = false)); return p; }; })));
  const cut = [A, B].map((T) => waitText(T, '#fx .scut', '大当たり！みどり組', (C.SLOT.spin + 3) * 1000)); // 自然に当たった別陣営のカットインと区別
  await send(A, 'e2eSlot', { team: 1, win: true, chain: 0 });
  const [ca, cb] = await Promise.all(cut); await Promise.all([A.shot('t2_slot_win_A'), B.shot('t2_slot_win_B')]);
  await B.page.waitForTimeout(300);
  const se = await Promise.all([A, B].map((T) => T.page.evaluate(() => (window as any).sePlayed.filter((r: any) => /nc356453/.test(r.src)))));
  const xs = ea?.xs ?? 0, pa = ea?.t ?? null, pb = eb?.t ?? null;
  check('徳: 時計の下に陣営別の善悪ゲージ（左＝自陣、右＝敵陣。左が悪・右が善、中央の印、振れは scaleX）', gauge.length === 2 && gauge.every((g) => g.label === '悪|善' && g.mid && /^scaleX\(-?[\d.]+\)$/.test(g.tf)), gauge);
  check(`スロット: 3リール・保留${C.SLOT_MODERN.holds}つ（色つき）、リーチ演出、当選は両陣営にカットイン`, look.reels === 3 && look.holds.length === C.SLOT_MODERN.holds && look.holds.every(Boolean) && r && !!ca && !!cb, { look, reach: r, ca, cb });
  check('スロットの罰: ×××の出目、両陣営に通知（陣営と罰の内容）', xs === 3 && !!pa && !!pb, { xs, pa, pb });
  check('当選音: 当てた陣営の端末だけで鳴る（素材の mp3 が再生できる）', se[0].length === 0 && se[1].length === 1 && se[1][0].ok === true, se);
}

// モダンのスロット（handoff_slot3）: 自陣はリーチ（外れ）→ 転落でペナルティのお知らせ、敵陣の当選は両陣営にお知らせ（当てた陣営）
async function slotCheckModern(A: Tab, B: Tab) {
  await A.shot('t0_slot_spin');
  const reels = await A.page.evaluate(() => document.querySelectorAll('#fx .tk .s0 .mfx-ic').length);
  const gauge = await A.page.evaluate(() => [...document.querySelectorAll('#fx .tk .tgr')].map((e) => ({ label: [...e.querySelectorAll('span')].map((x) => x.textContent).join('|'), tf: (e.querySelector('.tg i') as HTMLElement | null)?.style.transform ?? '', mid: !!e.querySelector('.tg b') }))); // 善悪ゲージ（fb1128）
  await send(A, 'e2eSlot', { team: 0, reach: true });
  const r = await A.page.waitForFunction(() => !!document.querySelector('#fx .tk .s0 .mfx-sl.reach'), null, { timeout: 6000 }).then(() => true, () => false);
  await A.shot('t1_slot_reach');
  const pen = waitText(A, '#fx .mfx-toast', 'ペナルティ（転落）', 8000);
  await send(A, 'e2eSlot', { team: 0, pen: true });
  const pa = await pen; await A.shot('t5_penalty');
  const cut = [waitText(A, '#fx .mfx-toast', 'みどり組.*大当たり', 8000), waitText(B, '#fx .mfx-toast', '^大当たり', 8000)];
  await send(A, 'e2eSlot', { team: 1, win: true });
  const [ca, cb] = await Promise.all(cut); await Promise.all([A.shot('t2_slot_win_A'), B.shot('t2_slot_win_B')]);
  check('徳: 時計の下に陣営別の善悪ゲージ（左＝自陣、右＝敵陣。左が悪・右が善、中央の印、振れは scaleX）', gauge.length === 2 && gauge.every((g) => g.label === '悪|善' && g.mid && /^scaleX\(-?[\d.]+\)$/.test(g.tf)), gauge);
  check('スロット（モダン）: 3リール、リーチ演出、当選は両陣営にカットイン、転落でペナルティのお知らせ', reels === 3 && r && !!ca && !!cb && !!pa, { reels, reach: r, ca, cb, pa });
}

// 頭上の徳の増減（資材を拾う）と、指名手配マーク（頭上と、敵のミニマップ）
async function tokuCheck(A: Tab, B: Tab) {
  await aliveOf(A);
  await send(A, 'e2eTeleport', HALL); await sleep(150); // 表側（中央）の資材: 通常
  await send(A, 'e2eMaterial');
  const pop = waitText(A, '#fx .pop.plus', `\\+${C.TOKU.material}`, 3000);
  await A.hold('d', 400);
  const txt = await pop; await A.shot('t3_toku_popup');
  check(`頭上に徳の増減だけ（「${txt}」）`, txt === `徳+${C.TOKU.material}`, txt);
  // 裏側（図書室）の資材: 高ポイント。地面の箱・ミニマップ・頭上の表示で区別できる
  await aliveOf(A); await send(A, 'e2eTeleport', LIBRARY); await sleep(150);
  await A.page.waitForFunction(() => !document.querySelector('#fx .notes div, #fx .mfx-toast, #fx .scut'), null, { timeout: 8000 }).catch(() => {}); // スクショ用: 通知・お知らせ・カットインが消えるまで
  await send(A, 'e2eMaterial'); await sleep(400);
  const look = await scene(A, '({ ground: sc.g.commandBuffer.includes(0xff7ad9), mini: sc.ui.commandBuffer.includes(0xff7ad9), hi: s.materials.filter((m) => m.hi).length })');
  await A.shot('t3b_material_hi');
  const pop2 = waitText(A, '#fx .pop.plus.hi', `^徳\\+${C.TOKU.materialBack}`, 3000);
  await A.hold('d', 400);
  const txt2 = await pop2; await A.shot('t3c_toku_popup_hi');
  check(`裏側の資材は高ポイント: 地面はピンクの光る箱、ミニマップもピンク、頭上はピンク（「${txt2}」）`, look.ground && look.mini && look.hi >= 1 && !!txt2, { look, txt2 });
  await send(A, 'e2eBad', { v: C.WANTED_MIN + 2 });
  await A.until((x) => x.teams[0].wanted === x.me, 2000);
  const lbl = await waitText(A, '#fx .lbl.wanted', '手配', 2000);
  await sleep(300);
  const mini = await scene(B, '(() => { const b = sc.ui.commandBuffer; let n = 0; for (const v of b) if (v === 0xff3030) n++; return n; })()');
  await A.shot('t4_wanted'); await B.shot('t4_wanted_B_minimap');
  check('指名手配: 頭上に手配マーク、敵の視界外でも敵のミニマップに位置', !!lbl && mini >= 1, { lbl, mini });
  await send(A, 'e2eBad', { v: 0 });
}

// 透過壁: サーバーの敵表示とクライアントの視界ポリゴンを両方確認。犬走り・サンルームの移動可能な床だけを使う
async function seeThroughCheck(A: Tab, B: Tab) {
  const send = (T: Tab, type: string, m: any = {}) => T.page.evaluate(([t, x]) => (window as any).room.send(t, x), [type, m] as const);
  const backA = await A.me(), backB = await B.me();
  try {
    for (const [name, ax, ay, bx, by] of [['dogrun_to_sunroom', 138, 20, 142, 14], ['sunroom_to_dogrun', 142, 14, 138, 20]] as const) {
      const x = ax * 16 + 8, y = ay * 16 + 8, enemyX = bx * 16 + 8, enemyY = by * 16 + 8;
      const alive = [await aliveOf(A), await aliveOf(B)]; // 反省中は e2eTeleport が効かないので、両者の復帰を待ってから移す
      await send(A, 'e2eTeleport', { x, y }); await send(B, 'e2eTeleport', { x: enemyX, y: enemyY });
      const floors = MAP.tiles[ay][ax] === '.' && MAP.tiles[by][bx] === '.';
      const seen = await A.until((s) => s.players.some((p: any) => p.id === backB.id && Math.hypot(p.x - enemyX, p.y - enemyY) < 4) && s.players.some((p: any) => p.id === backA.id && Math.hypot(p.x - x, p.y - y) < 4), 2000);
      await sleep(1500);
      const mask = await A.page.evaluate(({ x, y, enemyX, enemyY, id }) => {
        const scene = (window as any).game.scene.scenes[0], poly = scene.visPoly(x, y, 300);
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i], b = poly[j];
          if ((a.y > enemyY) !== (b.y > enemyY) && enemyX < (b.x - a.x) * (enemyY - a.y) / (b.y - a.y) + a.x) inside = !inside;
        }
        return { inside, shown: !!scene.units.get(id)?.s.visible };
      }, { x, y, enemyX, enemyY, id: backB.id });
      await A.shot(`g1_see_through_${name}`);
      const ok = floors && seen && mask.inside && mask.shown;
      const s = await A.snap(), at = (id: string) => { const p = s.players.find((q: any) => q.id === id); return p ? [Math.round(p.x), Math.round(p.y), p.alive] : null; };
      check(`透過壁（${name}）: 両者が移動可能な床に立ち、柵越しの敵を受信・表示する。敵の位置まで視界マスクが届く`, ok, ok ? '' : { alive, floors, seen, ...mask, A: at(backA.id), B: at(backB.id) });
    }
  } finally {
    await send(A, 'e2eTeleport', { x: backA.x, y: backA.y });
    await send(B, 'e2eTeleport', { x: backB.x, y: backB.y });
  }
}

// コバコ: 巡回している（位置が変わる）。攻撃すると1発でKOし、荷物を落とす
async function courierCheck(A: Tab) {
  await aliveOf(A);
  await send(A, 'e2eCourierGuard', { on: true }); // 測っている間に Bot がコバコを倒さないように
  await send(A, 'e2eTeleport', LIBRARY); await sleep(150);
  let c0: any = null, c1: any = null;
  for (let i = 0; i < 3 && !(c0 && c1 && c0.id === c1.id); i++) { // 測っている間に巻き込まれて倒れたら出し直す
    await send(A, 'e2eCourier', { dist: 120, box: 'assist' }); // ウルト箱だと拾ったとき変身して、あとの突撃の確認で技が使えない
    await A.until((x) => x.couriers.length > 0, 1000); await sleep(300); // 既にいると待たずに終わるので、出した後の位置が届くまで待ってから基準を取る（瞬間移動を巡回に数えない）
    c0 = (await A.snap()).couriers[0]; await sleep(500); c1 = (await A.snap()).couriers[0];
  }
  await A.shot('c1_courier_patrol');
  const aimTo = async (mode: string) => { for (let i = 0; i < 2 * C.AIM_MODES.length && (await A.me()).aim !== mode; i++) { await A.press('Tab'); await sleep(250); } }; // 1回ずつ、届くのを待って押す
  await aimTo('courier'); // 照準を「コバコ」へ（Tab で 一番近い敵 → HP → 大将優先 → コバコ。1回ずつ届くのを待つ）
  let ko = false;
  for (let i = 0; i < 6 && !ko; i++) {
    await aliveOf(A); if (i) { await send(A, 'e2eTeleport', LIBRARY); await sleep(100); } // Bot に倒されていたら復活を待って戻る
    await send(A, 'e2eCourier', { dist: 44, box: 'assist' }); await sleep(100);
    const c = (await A.snap()).couriers[0]; if (!c) continue;
    await A.face(c.x, c.y);
    // 近接の通常攻撃は相手の位置を巻き戻して判定するので、瞬間移動の前の位置に戻らなくなるまで待ってから、追いかけながら照準「コバコ」の自動攻撃で倒す
    const t0 = Date.now(), autoAt = t0 + C.NET_REWIND_MAX * 1000 + 100;
    let auto = false;
    while (Date.now() - t0 < 2500) {
      if (!auto && Date.now() >= autoAt) { await send(A, 'e2eNoAuto', { on: false }); auto = true; }
      const s = await A.snap();
      if (!s.couriers.length) { ko = auto; break; } // 足元で倒すとすぐ荷物を拾うので、KOだけを見る（落とした荷物はスクショで確認）
      const m = s.players.find((p: any) => p.id === s.me); if (!m?.alive) break;
      const q = s.couriers[0], d = Math.hypot(q.x - m.x, q.y - m.y) || 1;
      await A.keys(d > 30 ? (q.x - m.x) / d : 0, d > 30 ? (q.y - m.y) / d : 0); await sleep(30);
    }
    await A.keys(0, 0);
    await send(A, 'e2eNoAuto', { on: true });
  }
  await A.shot('c2_courier_drop');
  await aimTo('nearest'); // 照準を「一番近い敵」に戻す
  await send(A, 'e2eCourierGuard', { on: false });
  const moved = c0 && c1 ? Math.round(Math.hypot(c1.x - c0.x, c1.y - c0.y)) : 0;
  check('コバコ: 寮の中を巡回し、頭上に荷物のアイコン。攻撃すると1発でKOして荷物を落とす', moved > 20 && ko, { moved, ko });
}

// アシスト: 大将と同じ大きさ、召喚の通知、2回目の召喚は強化（通知・頭上の強さ）。両陣営のアシストは互いを最優先（予告 → 発動）
async function assistCheck(A: Tab, B: Tab) {
  await aliveOf(A); await aliveOf(B);
  await send(A, 'e2eTeleport', HALL); await send(B, 'e2eTeleport', { x: HALL.x + 220, y: HALL.y + 200 });
  await sleep(200);
  const had = (await A.snap()).players.find((p: any) => p.assist && p.team === 0); // コバコの確認で拾ったアシスト箱で、もう出ていることがある
  const note = had ? Promise.resolve('（既に出ていた）') : waitText(A, '#fx .notes div', 'だいだい組のアシスト: ', 3000);
  await send(A, 'e2eAssist', { char: 'kurono', tier: 1, dx: -40, dy: 0 });
  const tier1 = had ? Math.max(had.tier, 1) : 1; // 出ていれば上のレベルの時だけ上がる（slot5）
  await A.until((x) => x.players.some((p: any) => p.assist && p.team === 0), 2000); await sleep(150);
  const up = waitText(A, '#fx .notes div', 'アシスト強化', 3000);
  await send(A, 'e2eAssist', { char: 'kurono', tier: 3, dx: -40, dy: 0 }); // 2回目は上のレベル（MAX）で強化。同じ・下のレベルは回復だけ（slot5）
  const [n, u] = await Promise.all([note, up]); await sleep(200);
  const lbl = await A.page.evaluate(() => [...document.querySelectorAll('#fx .lbl')].map((e) => e.textContent).filter((t) => t?.startsWith('ASSIST')));
  const tags = await scene(A, `s.players.filter((p) => p.assist && p.team === 0).map((p) => sc.tags.get(p.id)?.visible ? sc.tags.get(p.id).frame.name : null)`); // 頭上の★の札（HP バーの右）
  await A.shot('a0_assist_up');
  const s0 = await A.snap(), mine = s0.players.filter((p: any) => p.assist && p.team === 0);
  const v = await scene(A, `(() => s.players.filter((p) => p.assist).map((p) => ({ char: p.char, scale: sc.units.get(p.id)?.s.scale })))()`);
  check(`アシスト: 大将と同じ大きさ（×${C.ASSIST.scale}）、召喚の通知（${n}）、同時1体で2回目は強化（${u}、頭上 ${lbl}・札 ${tags}）`, mine.length === 1 && tier1 < 3 && mine[0].tier === 3 && v.every((x: any) => x.scale === C.DOT_SCALE * C.ASSIST.scale) && !!n && !!u && lbl.includes('ASSIST') && tags.includes(C.ASSIST_TAGS[mine[0].tier]), { mine: mine.map((p: any) => p.tier), v, lbl });
  // 相手陣営（B）のアシストを近くに出す → 互いに向かって交戦。技はすぐ使える
  await send(B, 'e2eAssist', { char: 'aoyama', tier: 2, dx: -260, dy: -200, ready: true });
  await A.until((x) => x.players.filter((p: any) => p.assist).length >= 2, 2000);
  await sleep(500); await A.shot('a1_assist_vs_warn');
  await sleep(900); await A.shot('a2_assist_vs_fire');
  const h = await A.hist(), ids = (await A.snap()).players.filter((p: any) => p.assist).map((p: any) => p.id);
  const dmg = (id: string) => h.some((x, k) => k > 0 && (x.players.find((p: any) => p.id === id)?.hp ?? 1e9) < (h[k - 1].players.find((p: any) => p.id === id)?.hp ?? 0));
  const warned = h.some((x: any) => (x.warns ?? []).length > 0) || (await A.snap()).warns.length > 0;
  const as = (await A.snap()).players.filter((p: any) => p.assist), foeOf = (id: string) => as.find((p: any) => p.id !== id);
  check('アシスト同士: 両陣営のアシストが互いを最優先で交戦（予告 → 発動、両方が被弾。白上は大将しか攻撃しない）', ids.length >= 2 && ids.every((id: string) => dmg(id) || foeOf(id)?.char === 'shirakami'), { ids, warned, chars: as.map((p: any) => p.char) });
}

// ビィ: ねこパンチ（swap1。タメて離すと半透明の拳が直進し、壁を壊して貫通。タメで大きくなる）と花丸のパッシブ（壁へ押し込み続けると壊す）
// 花丸のパッシブを確かめる場所: 立つマス (x,y) と上下が床、西隣の縦3マスが壊れていない壁（外周以外）、東隣も床。自陣側（マップの左半分）で図書室に一番近いもの
function pushSpot(broken: number[][]) {
  const tile = (x: number, y: number) => (broken.some(([bx, by]) => bx === x && by === y) ? '.' : MAP.tiles[y]?.[x] ?? ' ');
  const perimeter = (x: number, y: number) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (MAP.tiles[y + dy]?.[x + dx] ?? ' ') === ' '));
  let best: { x: number; y: number } | null = null, bd = Infinity;
  for (let y = 1; y < MAP.height - 1; y++) for (let x = 2; x < MAP.width / 2; x++) {
    const ok = [-1, 0, 1].every((d) => tile(x, y + d) === '.' && tile(x - 1, y + d) === '#' && !perimeter(x - 1, y + d)) && tile(x + 1, y) === '.';
    const d = Math.hypot(x * 16 - LIBRARY.x, y * 16 - LIBRARY.y);
    if (ok && d < bd) { best = { x, y }; bd = d; }
  }
  return best!;
}

async function hanamaruCheck(A: Tab) {
  await aliveOf(A);
  const kitchen = { x: C.RECALL_ROOMS[0].x + C.RECALL_ROOMS[0].w / 2, y: C.RECALL_ROOMS[0].y + C.RECALL_ROOMS[0].h - 20 }; // 給湯室から、壁が壊れていない方（上か下）へ撃つ
  await send(A, 'e2eClearUlt'); // 前の確認で荷物を拾って変身していると技が封印される。変身を解き、落ちている箱も片付ける
  await send(A, 'e2eChar', { char: 'bii' }); await send(A, 'e2eTeleport', kitchen); await send(A, 'e2eReady'); await sleep(200); // swap1: 拳はビィのねこパンチ
  const snap0 = await A.snap(), b0 = snap0.broken.length;
  // 撃つ向き: 上下のうち、射程内の最初の壁が壊れていない（外周以外の）方（前の確認や Bot が壊していることがある）
  const intact = (dy: number) => {
    const tx = Math.floor(kitchen.x / 16);
    for (let ty = Math.floor(kitchen.y / 16) + dy; Math.abs(ty * 16 - kitchen.y) <= DEFS.bii.skill.range; ty += dy) {
      const c = snap0.broken.some(([bx, by]: number[]) => bx === tx && by === ty) ? '.' : MAP.tiles[ty]?.[tx] ?? ' ';
      if (c !== '.') return c === '#' && ![-1, 0, 1].some((ey) => [-1, 0, 1].some((ex) => (MAP.tiles[ty + ey]?.[tx + ex] ?? ' ') === ' '));
    }
    return false;
  };
  const key = intact(-1) ? 'w' : 's';
  // 拳が当たった壁は、壁の段階の合計で見る（割れ目のマスごとの段階 1〜2 ＋ 壊れた壁 × WALL_HITS）。無傷→小破・小破→中破・中破→破壊のどれでも 1 増える（拳の芯が触れない壁にも外側が触れれば段階が進む）
  // 割れ目のマスの数だけで見ると、もう小破の壁が中破に進んだ時に数が増えず落ちていた（testfix1）
  const cracks = () => A.page.evaluate((h) => { const sc = (window as any).game.scene.scenes[0]; let n = 0; for (const b of sc.cracks.values()) n += Number(b.frame.name); return n + h * (sc.snap?.broken?.length ?? 0); }, C.WALL_HITS), c0 = await cracks();
  await A.page.keyboard.down(key); await sleep(120); await A.page.keyboard.up(key); await A.press('r');
  const f0 = (await A.snap()).e2eFists ?? 0; // 拳はサーバーで出した回数で数える（近い壁に当たると1回の更新の間に消え、スナップショットに載らないことがある）
  const flying = await A.until((x) => (x.e2eFists ?? 0) > f0, 1500), drawn = ((await A.snap()).e2eFists ?? 0) - f0; await A.shot('h1_fist');
  await A.until((x) => !x.ents.some((e: any) => e.kind === 'fist'), 3000); await sleep(200);
  const b1 = (await A.snap()).broken.length, c1 = await cracks(); await A.shot('h2_fist_after');
  check('ねこパンチ（タメなし）: 拳が前方へ飛び、当たった壁が段階を進める（割れ目が付く・小破が中破になる。中破だった壁なら壊れてマップに反映）', flying && drawn > 0 && c1 > c0, { drawn, broken: [b0, b1], stages: [c0, c1] });
  // チャージ（aim1: CT 明けから自動）: 頭上のゲージ。最大（25秒分）でフィールドの右クリック長押し→マウスで上へ向けて離すと、溜め（1秒）の後に最大の拳が上へ。
  // レベル2（10秒分）で技ボタン（左クリック）→マウスで左へ向けて離すと、溜め（0.5秒）の後にレベル2の拳が左へ
  // 敵が来にくい自陣の図書室で行う。溜め中に敵 Bot の攻撃で倒されると不発になるので、被弾・撃破で中断された回だけ最大3回やり直す（中断なしの失敗はやり直さない）
  const meOf = (x: any) => x.players.find((p: any) => p.id === x.me), mineFist = (x: any) => x.ents.filter((e: any) => e.kind === 'fist' && e.team === meOf(x)?.team && Math.hypot(e.x - meOf(x).x, e.y - meOf(x).y) < 120); // 自分の拳（ほかの拳は除く。出た直後なので自分の近く）
  const H = DEFS.bii.skill, fistR = (lv: number) => (x: any) => mineFist(x).some((e: any) => Math.abs(e.r - H.r * H.lv[lv].size) < 1e-6);
  const fistA = async () => mineFist(await A.snap())[0]?.a;
  let gauge = false, wind = false, big = false, mid = false, tries = 0, aBig: number | undefined, aMid: number | undefined;
  const interrupted: string[] = [];
  for (tries = 1; tries <= 3; tries++) {
    await aliveOf(A); await send(A, 'e2eTeleport', LIBRARY); await send(A, 'e2eReady', { charge: H.lv[2].t + 1 }); await sleep(300);
    let hp0 = meOf(await A.snap())?.hp ?? 0;
    gauge = await A.until((x) => (meOf(x)?.st?.fistCharge?.t ?? 0) >= H.lv[2].t, 1000); await A.shot('h1b_charge_max');
    await aimSkill(A, 'rc', -Math.PI / 2, 'h1b_arrow_rclick');
    wind = await A.until((x) => !!meOf(x)?.st?.fistWind && !mineFist(x).length, 500); // 溜め中（味方の拳はまだない）
    big = await A.until(fistR(2), 2000); aBig = await fistA(); await A.shot('h1c_fist_max');
    let m = meOf(await A.snap());
    if (!big && (!m?.alive || m.hp < hp0)) { interrupted.push(`rc${tries}`); await A.until((x) => !x.ents.some((e: any) => e.kind === 'fist'), 4000); continue; }
    await A.until((x) => !x.ents.some((e: any) => e.kind === 'fist'), 4000);
    await aliveOf(A); await send(A, 'e2eTeleport', LIBRARY); await send(A, 'e2eReady', { charge: H.lv[1].t + 1 }); await sleep(300);
    hp0 = meOf(await A.snap())?.hp ?? 0;
    await aimSkill(A, 'btn', Math.PI);
    mid = await A.until(fistR(1), 1500); aMid = await fistA();
    m = meOf(await A.snap());
    if (!mid && (!m?.alive || m.hp < hp0)) { interrupted.push(`btn${tries}`); await A.until((x) => !x.ents.some((e: any) => e.kind === 'fist'), 4000); continue; }
    break;
  }
  if (interrupted.length) log('  ねこパンチの溜め: 敵の攻撃で中断してやり直した', { interrupted, tries: Math.min(tries, 3) });
  check(`ねこパンチ: CT 明けから自動でチャージ（頭上のゲージ）。${H.lv[2].t}秒分で右クリック長押し→マウスの向き（上）に溜め${H.lv[2].wind}秒の後に最大の拳（半径×${H.lv[2].size}）、${H.lv[1].t}秒分で技ボタン→マウスの向き（左）にレベル2（半径×${H.lv[1].size}）`,
    gauge && wind && big && mid && aBig !== undefined && angDiff(aBig, -Math.PI / 2) < 0.05 && aMid !== undefined && angDiff(aMid, Math.PI) < 0.05, { gauge, wind, big, mid, aBig, aMid, tries: Math.min(tries, 3), interrupted });
  // パッシブ: 自陣側で、今も壊れていない壁（外周以外、縦3マス）へ西向きに押し込む。前の確認や Bot が壊した壁は避ける（図書室に一番近い場所）
  await send(A, 'e2eChar', { char: 'hanamaru' }); // パッシブは花丸に残す
  const spot = pushSpot((await A.snap()).broken);
  await aliveOf(A); await send(A, 'e2eTeleport', { x: spot.x * 16 + 11, y: spot.y * 16 + 8 }); await sleep(150);
  const wall = (x: any) => x.broken.some(([bx, by]: number[]) => bx === spot.x - 1 && by === spot.y), p0 = wall(await A.snap()); // 押し込んだ西隣の壁（ほかの壁の破壊と混ぜない）
  await A.page.keyboard.down('a'); await sleep(DEFS.hanamaru.skill.push * 1000 + 500); await A.page.keyboard.up('a');
  await sleep(150); const p1 = wall(await A.snap()); await A.shot('h3_push');
  check(`花丸のパッシブ: 壁へ押し込むと壊す（${DEFS.hanamaru.skill.push}秒。触れてすぐ壊れないことはサーバー単体で確認）`, !p0 && p1, { p0, p1, spot });
  await send(A, 'e2eChar', { char: 'aru' }); // 結果画面の確認はアルで行う
}

// 大将: 拠点移動の予告（範囲表示）→ 広範囲攻撃 → 移動。移動後（第2形態）は範囲内の敵に1体ずつ弾を撃ち、着弾地点で爆発
async function bossCheck(A: Tab) {
  const BL = C.BOSS_BLAST, SH = C.BOSS_SHOT;
  await aliveOf(A);
  await A.page.evaluate(([br, sr]) => {
    const w = window as any; w.bossLog = [];
    w.room.onMessage('s', (s: any) => w.bossLog.push({ warn: s.warns.some((x: any) => x.boss), blast: s.fx.some((f: any) => f.kind === 'aura' && f.color === 'dash' && f.r === br), boom: s.fx.some((f: any) => f.kind === 'aura' && f.color === 'dash' && f.r === sr), shots: s.shots.filter((x: any) => x.team === 1).length }));
  }, [BL.r, SH.boom]);
  const log = () => A.page.evaluate(() => (window as any).bossLog as any[]);
  // from 番目以降の記録に key が出るまで待つ（描画フレームごとに確認し、出たらすぐ撮れるように）
  const waitLog = (key: string, ms: number, from = 0) => A.page.waitForFunction(([k, f]) => (window as any).bossLog.slice(f).some((e: any) => e[k]), [key, from] as const, { polling: 'raf', timeout: ms }).then(() => true, () => false);
  const foeBoss = async () => (await A.snap()).bosses.find((b: any) => b.team === 1);
  // 敵大将の隣へ → 拠点移動を起こす
  await send(A, 'e2eWarp'); await sleep(200);
  const b0 = await foeBoss();
  await send(A, 'e2eChar', { char: (await A.me()).char }); await send(A, 'e2eBossMove'); await sleep(150); // HPを戻し、大将の隣（必ず見える位置）で反撃と広範囲攻撃を受ける
  const warned = await waitLog('warn', 1000); await sleep(BL.warn * 500); await A.shot('b1_boss_warn');
  await send(A, 'e2eWarp'); // 広範囲攻撃の時点でも大将の隣（視界の内側）にいるように（vision1 で視界が 180 になり、離れていると見えない）
  const blasted = await waitLog('blast', BL.warn * 1000 + 1000); await A.shot('b2_boss_blast');
  await send(A, 'e2eReveal', { on: true }); await sleep(150); const b1 = await foeBoss(); await send(A, 'e2eReveal', { on: false });
  check(`大将の拠点移動: 予告（半径${BL.r}）→ 広範囲攻撃 → 別の拠点へ移動`, warned && blasted && !!b1 && (b1.x !== b0.x || b1.y !== b0.y), { warned, blasted, from: [b0.x, b0.y], to: b1 && [b1.x, b1.y] });
  // 第2形態: 移動先の大将の射程内（反撃の届かない距離）で弾と爆発を待つ
  // 倒されないよう e2eChar でHPを戻し、反撃の届かない距離で上下左右を試す（壁の陰だと撃たれない）
  let shotSeen = false, boomed = false; const t0 = (await log()).length;
  for (const [ox, oy] of [[-180, 0], [180, 0], [0, -180], [0, 180]]) {
    await aliveOf(A); await send(A, 'e2eChar', { char: (await A.me()).char }); await send(A, 'e2eTeleport', { x: b1.x + ox, y: b1.y + oy }); await sleep(100);
    shotSeen = await A.until((x) => x.shots.some((sh: any) => sh.team === 1 && Math.hypot(sh.x - b1.x, sh.y - b1.y) < SH.range), 4000);
    if (!shotSeen) continue;
    await A.shot('b3_boss_shots');
    boomed = await waitLog('boom', 3000, (await log()).length); await A.shot('b4_boss_boom');
    if (boomed) break;
  }
  check('大将の第2形態: 範囲内の敵に弾を撃ち、着弾地点で爆発（画面に表示）', shotSeen && boomed && (await log()).slice(t0).some((e) => e.shots > 0), { shotSeen, boomed });
}

// アルの突撃: 四方向（R を押したままマウスで矢印を向けて離す）。タメ中は進路の警告と白い点滅、突撃中は渦と煙。壁に当たったあとのマップ（割れ目・壊れた壁）
async function aruCheck(A: Tab) {
  const cracks = () => A.page.evaluate(() => (window as any).game.scene.scenes[0].cracks.size as number);
  await send(A, 'e2eClearAssists'); // アシストの確認で出したアシストが hall に残り、突撃中の自キャラを倒すので片付ける
  const want: Record<string, number> = { d: 0, a: Math.PI, w: -Math.PI / 2, s: Math.PI / 2 };
  const b0 = (await A.snap()).broken.length, c0 = await cracks(), got: any[] = [];
  for (const key of ['d', 'a', 'w', 's']) for (let tries = 0; tries < 2; tries++) {
    await aliveOf(A); await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.ult, (C.ULT_DURATION + 1) * 1000); // 自然に当たったスロットのウルト中は技が出ない
    await send(A, 'e2eTeleport', HALL); await send(A, 'e2eReady'); await sleep(150);
    const arrow = await aimSkill(A, 'r', want[key], `r0_arrow_${key}`);
    await sleep(300);
    const c = (await A.me()).st.charge; await A.shot(`r1_windup_${key}`);
    await A.until((x) => !!x.players.find((p: any) => p.id === x.me)?.st.rush, 1500); await sleep(300);
    const d = (await A.me()).st.rush; await A.shot(`r2_dash_${key}`);
    await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.st.rush, 2500);
    if (c && d || tries === 1) { got.push({ key, arrow: arrow === null ? null : +arrow.toFixed(2), charge: c && +c.a.toFixed(2), dash: d && +d.a.toFixed(2) }); break; }
    const m = await A.me(); log('  突撃が出なかった（再試行）', key, { alive: m.alive, mochi: m.st.mochi, ult: m.ult, skillCd: m.skillCd });
  }
  await A.shot('r3_after_wall');
  const b1 = (await A.snap()).broken.length, c1 = await cracks();
  check('アルの突撃: 四方向とも R を押したままマウスで向けた矢印の方向にタメ（警告）→ 突撃（渦と煙）', got.every((g) => g.arrow !== null && g.charge !== null && g.dash !== null && angDiff(g.dash, want[g.key]) < 0.05 && g.dash === g.charge), got);
  // タメ中に押し直して向きを変えると、変えた向きへ突撃
  // 1回目のタメが始まったのを確かめてから押し直す。撃破・スロットのウルトなどでタメが出なかった回と、タメは出たのに突撃が記録できなかった回はやり直す（最大2回）
  let ra: number | undefined;
  for (let tries = 0; tries < 2; tries++) {
    await aliveOf(A); await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.ult, (C.ULT_DURATION + 1) * 1000);
    await send(A, 'e2eTeleport', HALL); await send(A, 'e2eReady'); await sleep(150);
    await aimSkill(A, 'r', 0);
    const charged = await A.until((x) => !!x.players.find((p: any) => p.id === x.me)?.st.charge, 1000);
    if (!charged) { const m = await A.me(); log('  タメが出なかった（再試行）', { alive: m.alive, ult: m.ult, skillCd: m.skillCd }); await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.st.rush, 2500); continue; }
    await aimSkill(A, 'r', Math.PI / 2, 'r4_reaim');
    await A.until((x) => !!x.players.find((p: any) => p.id === x.me)?.st.rush, 1500); ra = (await A.me()).st.rush?.a;
    if (ra !== undefined || tries === 1) break;
    const m = await A.me(); log('  タメは出たが突撃が記録できなかった（再試行）', { alive: m.alive, ult: m.ult, skillCd: m.skillCd }); await A.until((x) => { const q = x.players.find((p: any) => p.id === x.me); return !q?.st.charge && !q?.st.rush; }, 3000); // 撃破などで突撃が出なかった回
  }
  check('アルの突撃: タメ中に R を押し直してマウスで向きを変えると、変えた向き（下）へ突撃', ra !== undefined && angDiff(ra, Math.PI / 2) < 0.05, { ra });
  await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.st.rush, 2500);
  check(`アルの突撃: 当たった壁が段階を進める（割れ目 ${c0} → ${c1} マス・壊れた壁 ${b0} → ${b1} マス）`, c1 > c0 || b1 > b0, { b0, b1, c0, c1 });
}

// 技の矢印が出っぱなしにならない（aimfix1）: 離した入力（up）を取りこぼす操作のあとでも、次の押下で技が出る。アルの矢印は表示だけの長さ（skill.arrow）
async function aimStuckCheck(A: Tab) {
  const cdp = await A.page.context().newCDPSession(A.page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const btn = async () => { const bb = (await A.page.locator('#fx .skill').boundingBox())!; return [bb.x + bb.width / 2, bb.y + bb.height / 2] as const; };
  const field = async () => { const p = await meScreen(A); return [p.x + 120, p.y - 80] as const; };
  const pressR = async () => { await A.page.keyboard.down('r'); await sleep(80); await A.page.keyboard.up('r'); };
  const rclick = async () => { await A.page.mouse.move(...(await field())); await A.page.mouse.down({ button: 'right' }); await sleep(80); await A.page.mouse.up({ button: 'right' }); };
  const cases: [string, () => Promise<void>, () => Promise<void>][] = [
    // R を押したままフォーカスが外れる（keyup が来ない）→ 右クリック
    ['R押下中にフォーカス喪失→右クリック', async () => { await A.page.keyboard.down('r'); await sleep(100); await A.page.evaluate(() => window.dispatchEvent(new Event('blur'))); }, async () => { await rclick(); }],
    // Mac の Ctrl+クリック（Phaser は右ボタン扱いで down、up は button 0）→ R
    ['フィールドでCtrl+クリック→R', async () => { await A.page.keyboard.up('r'); await A.page.mouse.move(...(await field())); await A.page.keyboard.down('Control'); await A.page.mouse.down(); await sleep(80); await A.page.mouse.up(); await A.page.keyboard.up('Control'); }, pressR],
    // 技ボタンを指で押したまま捕捉が外れ、ボタンの外で離す → 技ボタンをタップ
    ['技ボタンの指の捕捉が外れてボタン外で離す→タップ', async () => {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const [x, y] = await btn(), [fx, fy] = await field();
      await touch('touchStart', x, y); await sleep(100);
      await scene(A, 'sc.ctl.aim && document.querySelector("#fx .skill").releasePointerCapture(+[...sc.ctl.aim.srcs][0].slice(1))'); // 撃破などで矢印が出ていなければ解除しない（その回は技が出ず、やり直しになる）
      await touch('touchMove', fx, fy); await sleep(50); await touch('touchEnd');
    }, async () => { const [x, y] = await btn(); await touch('touchStart', x, y); await sleep(80); await touch('touchEnd'); }],
  ];
  const got: any[] = [];
  for (const [name, act, next] of cases) for (let tries = 0; tries < 2; tries++) { // 撃破・スロットのウルトで技が出なかった回だけやり直す（詰まりは left に残る）
    await aliveOf(A); await A.until((x) => { const m = x.players.find((p: any) => p.id === x.me); return !m.st.charge && !m.st.rush && !m.ult; }, (C.ULT_DURATION + 1) * 1000);
    await send(A, 'e2eTeleport', HALL); await send(A, 'e2eReady'); await sleep(300);
    await act(); await sleep(300);
    const left = await scene(A, 'sc.ctl.aim && [...sc.ctl.aim.srcs]');
    await send(A, 'e2eReady'); await sleep(300);
    await next();
    const fired = await A.until((x) => { const m = x.players.find((p: any) => p.id === x.me); return !!(m.st.charge || m.st.rush); }, 1500);
    await A.until((x) => !x.players.find((p: any) => p.id === x.me)?.st.rush, 4000);
    if ((left === null && fired) || tries === 1) { got.push({ name, left, fired, tries }); break; }
    const m = await A.me(); log('  技が出なかった（再試行）', name, { left, alive: m.alive, ult: m.ult, skillCd: m.skillCd });
  }
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  check('技の矢印: 離した入力を取りこぼしても矢印が残らず、次の押下で技が出る', got.every((g) => g.left === null && g.fired), got);
  const me = await A.me();
  check(`アルの矢印: 表示の長さは skill.arrow（${DEFS.aru.skill.arrow}px）`, me.skR === DEFS.aru.skill.arrow, { skR: me.skR });
}

// そら（aimfix2）: 発射から発生までの遅れの間、射線の予兆（細い線）が敵の画面に見え、ビームが出ると消える
async function soraCheck(A: Tab, B: Tab) {
  await aliveOf(A); await aliveOf(B);
  await send(A, 'e2eClearUlt'); await send(A, 'e2eChar', { char: 'sora' }); await send(A, 'e2eTeleport', HALL); await send(B, 'e2eTeleport', { x: HALL.x + 150, y: HALL.y }); await sleep(200); await send(A, 'e2eReady', { charge: 1 }); await sleep(400); // そらは替わった直後に CT（hitbox1）が始まるので、その後で CT を明ける（charge: koAt もそろえる）
  const aid = (await A.snap()).me;
  // B の画面: 毎フレーム、A のソーラーキャノンの状態（予兆の長さ・ビームの長さ）を記録
  await B.page.evaluate(`(() => { const w = window; w.solarLog = []; const f = () => { const v = w.snap?.players.find((p) => p.id === ${JSON.stringify(aid)})?.st?.solar; if (v) w.solarLog.push({ pre: v.pre, len: v.len }); if (w.solarLog.length < 600) requestAnimationFrame(f); }; requestAnimationFrame(f); })()`); // 文字列: 関数の中の関数は tsx の __name が付いてページで動かない
  const st = async () => { const m = await A.me(); return { char: m.char, alive: m.alive, x: Math.round(m.x), y: Math.round(m.y), cd: m.skillCd, ult: !!m.ult, st: Object.keys(m.st ?? {}) }; }, a0 = await st(); // 技が出なかったときの手がかり
  await send(A, 'skillUp', { a: 0 });
  const seenPre = await B.until((x) => x.players.find((p: any) => p.id === aid)?.st?.solar?.pre > 0, 1500); await B.shot('sora_pre_B');
  const seenBeam = await B.until((x) => x.players.find((p: any) => p.id === aid)?.st?.solar?.len > 0, 1500); await B.shot('sora_beam_B');
  const lg: any[] = await B.page.evaluate(() => (window as any).solarLog), firstBeam = lg.findIndex((v) => v.len > 0);
  check('そら: 遅れの間は射線の予兆が敵の画面に出て、ビームが出ると同時に消える', seenPre && seenBeam && lg[0]?.pre > 0 && firstBeam > 0 && lg.slice(firstBeam).every((v) => !v.pre) && lg.every((v) => !(v.pre && v.len)), { seenPre, seenBeam, n: lg.length, firstBeam, pre: lg[0]?.pre, ...(seenPre && seenBeam ? {} : { a0, a1: await st() }) });
}

// HUD: ずんだもん軍のプレイヤーでも左＝陣営0、右＝陣営1（大将HPバー・一覧）。一覧の自軍側は右
async function hudSide(B: Tab) {
  const r = await scene(B, `(() => { const q = (c) => document.querySelector(c); return { l: q('#fx .b0 i').style.background, lw: q('#fx .b0 i').style.width, rw: q('#fx .b1 i').style.width, ally: q('#fx .r1 .mem .ic').style.getPropertyValue('--c'), foe: q('#fx .r0 .ic').style.getPropertyValue('--c'), teams: s.teams.map((t) => t.bossHpRatio) }; })()`);
  await B.shot('h1_hud_zundamon_side');
  check('HUD: ずんだもん軍のプレイヤーでも左＝陣営0（大将HPバー・一覧）、右＝陣営1（自軍の一覧は右）', /255, 140, 40|#ff8c28/.test(r.l) && Math.abs(parseFloat(r.lw) - r.teams[0] * 100) < 0.5 && Math.abs(parseFloat(r.rw) - r.teams[1] * 100) < 0.5 && r.ally === '#3cc850' && r.foe === '#ff8c28', r);
}

// リザルトの「戻る」: 押した人数／全人数。人間全員が押したら待機画面へ。同じ部屋で次の試合を始められる
async function backAndRematch(A: Tab, B: Tab) {
  const txt = (T: Tab) => T.page.locator('#fx .back').textContent();
  const t0 = await txt(A);
  await A.page.click('#fx .back'); await sleep(500);
  const t1 = await txt(A), still = (await A.snap()).phase;
  await A.shot('b1_back_pressed');
  await B.page.click('#fx .back');
  const back = await A.until((x) => x.phase === 'waiting', 3000) && await B.until((x) => x.phase === 'waiting', 3000);
  await sleep(300); await A.shot('b2_back_lobby');
  check('リザルト: 「戻る」で押した人数／全人数（Botは押した扱い）。人間全員が押したら全員が待機画面へ', t0 === '戻る（6/8）' && t1 === '待機中 7/8' && still === 'ended' && back && await A.page.locator('#lobby').isVisible() && await B.page.locator('#lobby').isVisible(), { t0, t1, still });
  await sortie(A); await sortie(B); // 人間2人: 全員が出撃したら開始
  await A.until((x) => x.phase === 'intro', 3000);
  await A.page.evaluate(() => (window as any).room.send('e2eSkipIntro'));
  const ok = await A.until((x) => x.phase === 'playing', 3000); await sleep(1500);
  const s = await A.snap();
  await A.shot('b3_rematch');
  check('待機画面から同じ部屋で次の試合を始められる', ok && s.roster.length === 8 && s.roster.filter((r: any) => !r.bot).length === 2 && s.broken.length < 20 && s.timeLeft < C.MATCH_TIME && s.timeLeft > C.MATCH_TIME - 5 && s.teams.every((t: any) => Math.abs(t.toku - C.TOKU_INIT) < 2), { roster: s.roster.length, humans: s.roster.filter((r: any) => !r.bot).length, broken: s.broken.length, timeLeft: s.timeLeft, toku: s.teams.map((t: any) => t.toku) });
}

// その時点で壊れていた壁を反映した壁の一覧（ミニマップの資材の確認で使う）
const wallCache = new Map<number, any[]>();
function wallsAt(broken: number[][]) {
  if (!wallCache.has(broken.length)) {
    const t = [...(MAP.tiles as string[])];
    for (const [x, y] of broken) t[y] = t[y].slice(0, x) + '.' + t[y].slice(x + 1);
    wallCache.set(broken.length, wallRects(t));
  }
  return wallCache.get(broken.length)!;
}

// 基準4: 通信遅延ありで、他キャラの描画が1体につき1つだけ、位置が滑らかに動く（毎フレームのスプライトを記録）
async function verifySmooth(A: Tab) {
  const rec: any = await A.page.evaluate(`new Promise((res) => {
    const sc = window.game.scene.scenes[0], out = [], snaps = [];
    window.room.onMessage('s', (m) => snaps.push({ r: performance.now(), t: m.t, p: m.players.map((q) => [q.id, q.x, q.y]) }));
    function f() {
      const auras = new Set([...sc.units.values()].map((e) => e.aura)); // パワーアップ中の背後のドット（ユニット本体ではない）
      const sprites = sc.children.list.filter((o) => o.type === 'Sprite' && !auras.has(o)); // ずんだ餅の間は絵を隠すので、隠したものも数える
      const dying = new Set(window.snap.players.filter((p) => !p.alive).map((p) => p.id)); // 撃破の演出中（左右に揺れる）
      out.push({ t: performance.now(), T: sc.interp.renderTime(performance.now()), n: sprites.length, uniq: new Set([...sc.units.values()].map((e) => e.s)).size, units: sc.units.size, u: [...sc.units].filter(([id, e]) => !dying.has(id) && !(e.shakeUntil && sc.time.now < e.shakeUntil)).map(([id, e]) => [id, e.s.x, e.s.y]) });
      if (out.length < 480) requestAnimationFrame(f); else res({ out, snaps });
    }
    requestAnimationFrame(f);
  })`);
  const { out, snaps } = rec;
  let j = 0, ahead = 0;
  for (const f of out) { while (j < snaps.length && snaps[j].r <= f.t) j++; if (snaps[j - 1] && f.T > snaps[j - 1].t) ahead++; } // 届いていない時刻を描いた（推測した）フレーム
  const one = out.every((f: any) => f.n === f.units && f.uniq === f.units);
  const by: Record<string, any[]> = {};
  out.forEach((f: any, i: number) => f.u.forEach(([id, x, y]: any) => (by[id] ??= []).push({ i, x, y, dt: i ? f.t - out[i - 1].t : 1000 / 60 }))); // dt: フレーム間隔(ms)
  const rows: any[] = [];
  let bad = 0;
  for (const [id, a] of Object.entries(by)) {
    if (id === (await A.snap()).me) continue;
    let back = 0, maxStep = 0, pd: number[] | null = null;
    for (let k = 1; k < a.length; k++) {
      if (a[k].i !== a[k - 1].i + 1) { pd = null; continue; }
      const d = [a[k].x - a[k - 1].x, a[k].y - a[k - 1].y], m = Math.hypot(d[0], d[1]);
      if (m < C.NET_SNAP) maxStep = Math.max(maxStep, m / Math.max(1, a[k].dt / (1000 / 60))); // NET_SNAP 以上は復活などの正当な移動。フレームが止まった分は割り引く（60fps の1フレームあたりに直す）
      if (m >= 3 && pd && d[0] * pd[0] + d[1] * pd[1] < 0) back++; // 3px 以上の後戻り
      if (m > 0) pd = d;
    }
    // サーバーの位置そのものの方向転換の回数（Botが本当に向きを変えた分は後戻りに数えてよい）
    let turn = 0, p: any = null, q: number[] | null = null, fast = 0; // fast: サーバーでの1tickの移動の最大（はじき・突撃など技の速い移動。NET_SNAP 未満）
    for (const sn of snaps) { const e = sn.p.find((x: any) => x[0] === id); if (!e) { p = null; continue; } if (p) { const d = [e[1] - p[1], e[2] - p[2]], m = Math.hypot(d[0], d[1]); if (m < C.NET_SNAP) fast = Math.max(fast, m); if (q && d[0] * q[0] + d[1] * q[1] < 0 && m >= 3) turn++; if (d[0] || d[1]) q = d; } p = e; }
    if (back > turn + 2 || maxStep > Math.max(20, fast * 0.6)) bad++; // 歩きは1フレーム（60fps 換算）20px以下。技で速く動いた分はその速さまで
    rows.push({ id, frames: a.length, maxStep: +maxStep.toFixed(1), fast: +fast.toFixed(1), back, turn });
  }
  log('  他キャラの描画（遅延100ms±50ms、480フレーム）', rows);
  check('基準4 遅延100ms±50msで、他キャラの描画が1体につき1つだけ', one, { frames: out.length });
  check('基準4 遅延100ms±50msで、他キャラの位置が滑らか（推測描画なし・後戻りはサーバーの方向転換の分だけ・1フレーム20px以下、技の速い移動はその速さまで）', ahead <= out.length * 0.05 && bad === 0, { aheadFrames: ahead });
}

async function match2() {
  log('=== 試合2: 通信遅延ありのタブ1つで開始し、他キャラの描画を見る（Botだけの試合の決着はサーバー単体テスト）');
  const b = await launch();
  const A = await Tab.open(b, 'A2', [100, 50]); // 通信遅延 100ms・揺らぎ 50ms
  await sortie(A);
  await A.until((x) => x.phase === 'intro', 3000);
  await A.page.evaluate(() => (window as any).room.send('e2eSkipIntro')); // 開始の演出は試合1で確認済み
  await A.until((x) => x.phase === 'playing', 3000);
  await A.shot('m2a_start');
  await verifySmooth(A);
  await A.page.evaluate(() => (window as any).room.leave()); // 次の実行が残った部屋に入らないように
  await b.close();
}

// 試合3（touch1）: スマホ相当（Chromium・タッチ）で、touchmove の取り消しの有無を見る。iPhone は指が 0px でも touchmove を出し、取り消すとその指の click が出ない（Chromium では再現しないので、取り消すかどうかそのものを見る）
// 押して動く物（button・キャラのカード・組の切り替え・結果画面）の上では取り消さない。ゲームの画面と技のボタンでは今のまま取り消す
async function match3() {
  log('=== 試合3: スマホ相当で、押して動く物の上の touchmove を取り消さない（touch1）');
  const b = await launch();
  const page = await (await b.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })).newPage();
  page.on('pageerror', (e) => log('pageerror', 'T', e.message));
  await page.goto(`http://localhost:${CLIENT_PORT}/?e2e=${RUN}t`); await page.waitForFunction(() => (window as any).snap);
  // 合成した touchmove（cancelable）を要素に送り、取り消されたか（defaultPrevented）を返す
  const prevented = (sels: string[]) => page.evaluate((qs) => Object.fromEntries(qs.map((q) => {
    const el = document.querySelector(q) as HTMLElement | null; if (!el) return [q, null];
    const r = el.getBoundingClientRect(), t = new Touch({ identifier: 7, target: el, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    const e = new TouchEvent('touchmove', { cancelable: true, bubbles: true, touches: [t], targetTouches: [t], changedTouches: [t] }); el.dispatchEvent(e); return [q, e.defaultPrevented];
  })), sels);
  const want = (r: Record<string, boolean | null>, v: boolean) => Object.entries(r).every(([, x]) => x === v);
  const coarse = await page.evaluate(() => document.documentElement.classList.contains('touch'));
  const lobby = await prevented(['#lobby .card', '#okbtn', '#backsel', '#totitle', '#cmbtn', '#sidebtn', '#roster']);
  check('タッチ: キャラ選択のカード・OK?・↩️・タイトルへ・実況・立ち絵・組の切り替えの上では touchmove を取り消さない', coarse && want(lobby, false), { coarse, lobby });
  await page.click('.card[data-k="sayo"]'); await page.click('#okbtn'); await page.click('#okbtn');
  await page.waitForFunction(() => (window as any).snap?.phase !== 'waiting', null, { timeout: 15000 });
  await page.evaluate(() => (window as any).room.send('e2eSkipIntro')); await page.waitForFunction(() => (window as any).snap?.phase === 'playing', null, { timeout: 15000 });
  const field = await prevented(['canvas', '#fx .skill', '#fx .mm']), btns = await prevented(['#fx .prbtn', '#fx .rsbtn', '#fx .back', '#fx .totitle']);
  check('タッチ: ゲームの画面・技のボタン・ミニマップの上では今のまま取り消す', want(field, true), field);
  check('タッチ: 練習の引き出し・リザルト・戻る・タイトルへ（button）の上では取り消さない', want(btns, false), btns);
  await page.evaluate(() => (window as any).room.send('e2eTimeLeft', { sec: 0.5 }));
  await page.waitForFunction(() => (window as any).snap?.phase === 'ended' && getComputedStyle(document.querySelector('#fx .rsbtn')!).display === 'block', null, { timeout: 30000 });
  await page.tap('#fx .rsbtn'); await page.waitForFunction(() => document.querySelector('#result')?.getAttribute('style')?.includes('block'), null, { timeout: 5000 });
  const res = await prevented(['#result', '#result .tabs button[data-m="toku"]', '#result .tabs button[data-team]', '#result .x', '#result .tb']);
  check('タッチ: 結果画面（タブ・閉じる・表）の上では取り消さない', want(res, false), res);
  await page.tap('#result .tabs button[data-m="toku"]'); await sleep(200);
  check('タッチ: 結果画面のタブをタップで切り替え', await page.evaluate(() => document.querySelector('#result .tabs button[data-m="toku"]')!.classList.contains('on')));
  // 結果画面が画面より長い時に指で縦に動かせる（画面を低くして長くする）
  await page.setViewportSize({ width: 852, height: 140 }); await sleep(500);
  const sc0 = await page.evaluate(() => { const e = document.querySelector('#result') as HTMLElement; return { h: e.scrollHeight, ch: e.clientHeight, top: e.scrollTop }; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', { x: 300, y: 30, yDistance: -15, gestureSourceType: 'touch', speed: 300 }); await sleep(600); // 指で下から上へ少しなぞる（y は画面の上の方。下の方は Chromium が範囲外として受け付けない）
  const top = await page.evaluate(() => (document.querySelector('#result') as HTMLElement).scrollTop);
  check(`タッチ: 結果画面が画面より長い時は指で縦に動かせる（高さ ${sc0.h}／見える ${sc0.ch}、${sc0.top}→${top}px）`, sc0.h > sc0.ch && top > sc0.top, { sc0, top });
  await page.evaluate(() => (window as any).room.leave());
  await b.close();
}

const which = process.argv[2];
if (!which || which === '1') await match1();
mark('試合1 合計');
if (!which || which === '2') await match2();
mark('試合2 合計');
if (!which || which === '3') await match3();
mark('試合3 合計');
log(`  [時間] 全体 ${((Date.now() - T0) / 1000).toFixed(0)}秒`);
log(failures() ? `FAILED ${failures()}` : 'ALL PASS');
process.exit(failures() ? 1 : 0);
