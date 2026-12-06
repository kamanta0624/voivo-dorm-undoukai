// スロットの保留の色・保留変化・先バレ（slot5）の試合中の録画。開発サーバーを別ポートで立ててから: E2E_HOOKS=1 GAME_PORT=2615 CLIENT_PORT=5215 npm run dev → CLIENT_PORT=5215 npx tsx tools/slot5_rec.mts
// 流れ: 保留を 白・青・緑・赤 に → 先頭の保留が虹へ（保留変化・両方の演出）→ 3つ目に先バレ（★・枠の光・音）。回転は外れに固定（e2eSlotMiss）
// 出すもの（verify/evidence/slot5/）: holds.mp4（CDP の画面の配信のコマを ffmpeg でつなぐ。gyogun2_rec と同じ）、holds_<場面>.png（スロットの欄の拡大）
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
const port = process.env.CLIENT_PORT ?? '5215', OUT = 'verify/evidence/slot5', vp = { width: 1280, height: 720 };
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { try { localStorage.setItem('cmOff', '1'); } catch {} (window as any).__name = (f: any) => f; });
const page = await ctx.newPage(), errs: string[] = [], cdp = await ctx.newCDPSession(page);
const frames: { t: number; data: string }[] = []; let rec = false;
cdp.on('Page.screencastFrame', (f: any) => { if (rec) frames.push({ t: f.metadata.timestamp, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://localhost:${port}/?e2e=slot5rec${Date.now()}`); await page.waitForFunction(() => (window as any).snap && (window as any).room, null, { timeout: 60000 });
const send = (t: string, d: any = {}) => page.evaluate(([t, d]) => (window as any).room.send(t, d), [t, d] as const);
await send('e2eBossGuard', { on: true }); await send('e2eSlotMiss', { on: true }); await send('go', { char: 'kiritan' });
for (let i = 0; i < 60 && (await page.evaluate(() => (window as any).snap.phase)) !== 'playing'; i++) { await send('e2eSkipIntro'); await sleep(250); }
await sleep(2000);
const team = await page.evaluate(() => { const S = (window as any).snap; return S.players.find((p: any) => p.id === S.me).team; });
await send('e2eToku', { team, v: 0 }); // 保留変化が勝手に起きないように（徳5未満は起きない）
const box = async () => { const r = await page.locator(`.tk .s${team}`).boundingBox(); return r ? { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 } : undefined; };
const shot = async (name: string) => page.screenshot({ path: `${OUT}/holds_${name}.png`, clip: await box() });
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: vp.width * 2, maxHeight: vp.height * 2, everyNthFrame: 1 }); rec = true;
await send('e2eHolds', { team, colors: [0, 0, 0, 0] }); await sleep(800);
await send('e2eHolds', { team, colors: [0, 1, 2, 3] }); await sleep(900); await shot('1_colors');
await send('e2eHolds', { team, up: { i: 0, color: 4, fx: 'both' } }); await sleep(250); await shot('2_up_rainbow'); await sleep(900);
await send('e2eHolds', { team, saki: 2 }); await sleep(150); await shot('3_saki'); await sleep(1300);
rec = false; await cdp.send('Page.stopScreencast');
const dir = `${OUT}/_tmp`; mkdirSync(dir, { recursive: true });
let list = '';
frames.forEach((f, i) => { writeFileSync(`${dir}/${i}.jpg`, Buffer.from(f.data, 'base64')); list += `file '${i}.jpg'\nduration ${((frames[i + 1]?.t ?? f.t + 1 / 30) - f.t).toFixed(4)}\n`; });
writeFileSync(`${dir}/list.txt`, list + `file '${frames.length - 1}.jpg'\n`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-r', '30', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '22', `${OUT}/holds.mp4`]);
console.log('frames', frames.length, 'errors', errs.join(' / ') || 'なし');
rmSync(dir, { recursive: true, force: true });
await b.close(); process.exit(0);
