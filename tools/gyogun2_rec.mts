// 魚群（gyogun2）の試合中の録画・静止画。開発サーバーを別ポートで立ててから: E2E_HOOKS=1 GAME_PORT=2611 CLIENT_PORT=5211 npm run dev → CLIENT_PORT=5211 npx tsx tools/gyogun2_rec.mts [場面...]
// 場面: mobile_ally・mobile_solo・pc_ally・pc_solo（スマホ 852×393・PC 1280×720 × 味方が画面にいる・いない）。1つの場面で順に: 通常の魚群（字幕・キルログ・バフ欄なし）→ 1人だけの魚群（自キャラ）→ 通常の魚群（字幕・キルログ・バフ欄あり）
// 出すもの（verify/evidence/gyogun2/）: <場面>_<件>.mp4（Chromium の画面の配信 CDP Page.startScreencast のコマを ffmpeg でつなぐ。Playwright の録画は ffmpeg の取り込みが要るので使わない）、<場面>_<件>_t075.png（始まりから 0.75秒＝全部埋まっている時）
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
const port = process.env.CLIENT_PORT ?? '5211', OUT = 'verify/evidence/gyogun2';
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const VP = { mobile: { width: 852, height: 393 }, pc: { width: 1280, height: 720 } };
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ['mobile_ally', 'mobile_solo', 'pc_ally', 'pc_solo'];
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
for (const tag of scenes) {
  const [view, scene] = tag.split('_') as ['mobile' | 'pc', 'ally' | 'solo'], mob = view === 'mobile', vp = VP[view];
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: mob, hasTouch: mob });
  await ctx.addInitScript(() => { try { localStorage.setItem('cmOff', '1'); } catch {} (window as any).__name = (f: any) => f; }); // 実況は切る（字幕は「出ている時」だけ自分で出す）
  const page = await ctx.newPage(), errs: string[] = [], cdp = await ctx.newCDPSession(page);
  let frames: { t: number; data: string }[] | null = null;
  cdp.on('Page.screencastFrame', (f: any) => { frames?.push({ t: f.metadata.timestamp, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${port}/?e2e=gy2${tag}${Date.now()}`); await page.waitForFunction(() => (window as any).snap && (window as any).room, null, { timeout: 60000 });
  const send = (t: string, d: any = {}) => page.evaluate(([t, d]) => (window as any).room.send(t, d), [t, d] as const);
  await send('e2eBossGuard', { on: true }); await send('e2eSlotMiss', { on: true }); await send('go', { char: 'kiritan' });
  for (let i = 0; i < 60 && (await page.evaluate(() => (window as any).snap.phase)) !== 'playing'; i++) { await send('e2eSkipIntro'); await sleep(250); }
  await sleep(3000);
  const st = () => page.evaluate(() => { const S = (window as any).snap, me = S.players.find((p: any) => p.id === S.me); return { alive: me.alive, team: me.team, me: { x: me.x, y: me.y }, o: [...S.players.filter((p: any) => p.team === me.team && p.id !== S.me && p.alive), ...S.bosses.filter((x: any) => x.team === me.team)].map((p: any) => ({ x: p.x, y: p.y })) }; });
  // 場面を作る（gyogun1 の tools/gyogun_bg.mts と同じ）: ally＝味方の横 220、solo＝味方・大将から遠い所
  const place = async () => {
    for (let tries = 0; tries < 40; tries++) {
      const m = await st();
      if (scene === 'ally') { const a = m.o[0]; await send('e2eTeleport', { x: a.x + 220, y: a.y }); } else await send('e2eTeleport', { x: 300 + ((tries * 733) % 2400), y: 300 + ((tries * 457) % 1400) });
      await sleep(1200);
      const n = await st(), near = n.o.filter((p) => Math.abs(p.x - n.me.x) < 560 && Math.abs(p.y - n.me.y) < 400).length;
      if (n.alive && (scene === 'ally' ? n.o.some((p) => Math.abs(p.x - n.me.x) < 300 && Math.abs(p.y - n.me.y) < 160) : near === 0)) return true;
    }
    return false;
  };
  const team = (await st()).team;
  // 1件: 次の回転を演出つきに差し替え、魚群が出たら 0.75秒で撮る。出たフレームの時刻（録画の秒）を覚える
  const one = async (name: string, slot: any, before?: () => Promise<void>) => {
    if (!(await place())) console.error(`${tag} ${name}: 場面が作れなかった（そのまま撮る）`);
    frames = []; await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: vp.width * 2, maxHeight: vp.height * 2, everyNthFrame: 1 }); await sleep(600);
    await page.evaluate(() => { (window as any).__gyAt = 0; const f = () => { if (((window as any).mfxActs ?? []).some((a: string) => a === 'fish' || a === 'fishSp')) (window as any).__gyAt = performance.now(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await send('e2eSlot', { team, act: 'fish', ...slot });
    if (before) { await sleep(1500); await before(); } // リーチ（魚群）は回転の始めから 2秒で始まる。キルログの1行は2秒で消えるので、その少し前に出す
    await page.waitForFunction(() => (window as any).__gyAt > 0, null, { timeout: 30000 });
    const at = Date.now();
    await sleep(Math.max(0, 750 - (Date.now() - at)));
    await page.screenshot({ path: `${OUT}/${tag}_${name}_t075.png` });
    await sleep(2000);
    await cdp.send('Page.stopScreencast'); const fr = frames; frames = null;
    // コマをつなぐ（コマの間の時間はコマの時刻の差）
    const dir = `${OUT}/_tmp/${tag}_${name}`; mkdirSync(dir, { recursive: true });
    let list = '';
    fr.forEach((f, i) => { writeFileSync(`${dir}/${i}.jpg`, Buffer.from(f.data, 'base64')); list += `file '${i}.jpg'\nduration ${((fr[i + 1]?.t ?? f.t + 1 / 30) - f.t).toFixed(4)}\n`; });
    writeFileSync(`${dir}/list.txt`, list + `file '${fr.length - 1}.jpg'\n`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-ss', Math.max(0, at / 1000 - 0.5 - fr[0].t).toFixed(3), '-t', '3', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-r', '60', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '20', `${OUT}/${tag}_${name}.mp4`]);
    console.log(tag, name, 'frames', fr.length, 'fps', (fr.length / (fr[fr.length - 1].t - fr[0].t)).toFixed(1));
  };
  await one('fish', { win: false }, async () => { await page.evaluate(() => { document.querySelector('#fx .kills')!.replaceChildren(); }); });
  await one('one', { win: true, me: true, chain: 1 }); // 自キャラのパワーアップ・チャンスアップが全部通る（Lv MAX）→ 自キャラだけの群れ
  await sleep(4000); // 払い出し（パワーアップ。バフ欄に出る）を待つ
  // 字幕・キルログを出す（実際の表示の部品で）: キルログは hud.ts の killLog、字幕は .cmsub に文を出す（実況は切っているので、ここで出した文だけ）
  const shown = async () => {
    await page.evaluate(async () => {
      const hud = await import('/src/client/hud.ts'), sc = (window as any).game.scene.scenes.find((x: any) => x.visDrawn !== undefined);
      hud.killLog(sc, 'zundamon', 1, 'kiritan', 0); hud.killLog(sc, 'itako', 0, 'metan', 1);
      const s = document.querySelector<HTMLElement>('#fx .cmsub')!; s.textContent = 'ずんだもん、コツコツ徳を積んでいます'; s.style.display = 'block';
    });
  };
  await one('shown', { win: false }, shown);
  const buffs = await page.evaluate(() => document.querySelector('#fx .buffs')!.textContent);
  console.log(tag, 'buffs', JSON.stringify(buffs), 'errors', errs.join(' / ') || 'なし');
  await ctx.close();
}
if (!process.env.KEEP) rmSync(`${OUT}/_tmp`, { recursive: true, force: true });
await b.close(); process.exit(0);
