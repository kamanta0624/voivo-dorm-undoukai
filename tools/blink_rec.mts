// 余白の立ち絵のまばたき・口パク（blink1）の試合中の録画。開発サーバーを別ポートで立ててから: E2E_HOOKS=1 GAME_PORT=2617 CLIENT_PORT=5217 npm run dev → CLIENT_PORT=5217 npx tsx tools/blink_rec.mts <キャラ>...
// 流れ: キャラごとに出撃 → 通常の絵のまま数秒（まばたき）→ 立ち絵の顔をタップ（反応の絵とタップのボイスで口パク）→ 出撃のボイス
// 出すもの（verify/evidence/blink1/）: <キャラ>.mp4（余白の所だけ切り出し。CDP の画面の配信のコマを ffmpeg でつなぐ）、<キャラ>_frames.png（コマの見本）
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
const port = process.env.CLIENT_PORT ?? '5217', OUT = 'verify/evidence/blink1', vp = { width: 2000, height: 720 };
const chars = process.argv.slice(2).length ? process.argv.slice(2) : ['kiritan'];
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
for (const ch of chars) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { localStorage.setItem('cmOff', '1'); } catch {} (window as any).__name = (f: any) => f; });
  const page = await ctx.newPage(), errs: string[] = [], cdp = await ctx.newCDPSession(page);
  const frames: { t: number; data: string }[] = []; let rec = false;
  cdp.on('Page.screencastFrame', (f: any) => { if (rec) frames.push({ t: f.metadata.timestamp, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://localhost:${port}/?e2e=blink${Date.now()}`); await page.waitForFunction(() => (window as any).snap && (window as any).room, null, { timeout: 60000 });
  const send = (t: string, d: any = {}) => page.evaluate(([t, d]) => (window as any).room.send(t, d), [t, d] as const);
  await send('e2eBossGuard', { on: true }); await send('go', { char: ch });
  for (let i = 0; i < 60 && (await page.evaluate(() => (window as any).snap.phase)) !== 'playing'; i++) { await send('e2eSkipIntro'); await sleep(250); }
  await sleep(1500);
  const r = (await page.locator('#side').boundingBox())!, face = (await page.locator('#side .face').boundingBox())!;
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: vp.width * 2, maxHeight: vp.height * 2, everyNthFrame: 1 }); rec = true;
  await sleep(9000); // まばたき（約4秒ごと）
  await page.mouse.click(face.x + face.width / 2, face.y + face.height * 0.2); await sleep(3500); // 顔のタップ: 反応の絵＋タップのボイス
  await page.mouse.click(face.x + face.width / 2, face.y + face.height * 0.2); await sleep(3500);
  rec = false; await cdp.send('Page.stopScreencast');
  const dir = `${OUT}/_tmp`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  let list = '';
  frames.forEach((f, i) => { writeFileSync(`${dir}/${i}.jpg`, Buffer.from(f.data, 'base64')); list += `file '${i}.jpg'\nduration ${((frames[i + 1]?.t ?? f.t + 1 / 30) - f.t).toFixed(4)}\n`; });
  writeFileSync(`${dir}/list.txt`, list + `file '${frames.length - 1}.jpg'\n`);
  const f = (v: number, d: number) => (v / d).toFixed(4), crop = `crop=iw*${f(r.width, vp.width)}:ih*${f(r.height, vp.height)}:iw*${f(r.x, vp.width)}:ih*${f(r.y, vp.height)},scale=trunc(iw/2)*2:trunc(ih/2)*2`; // 配信のコマは画面より小さいことがあるので割合で切る
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-vf', crop, '-r', '30', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '20', `${OUT}/${ch}.mp4`]);
  console.log(ch, 'frames', frames.length, 'errors', errs.join(' / ') || 'なし');
  rmSync(dir, { recursive: true, force: true });
  await ctx.close();
}
await b.close(); process.exit(0);
