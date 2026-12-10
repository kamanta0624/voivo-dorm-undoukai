// 対戦中の歯車の設定（set1）の確認: 歯車が余白の左上に出る・開くと実況・立ち絵のボタン・押すと選択画面と同じ値が変わる・閉じる
// 前提: E2E_HOOKS=1 で dev を起動。実行: GAME_PORT=… CLIENT_PORT=… npx tsx verify/set1.ts
import { chromium, Page } from 'playwright-core';
import { CLIENT_PORT, OUT, RUN, log, check, failures, sleep } from './lib';

const send = (p: Page, type: string, m: any = {}) => p.evaluate(([t, x]) => (window as any).room.send(t, x), [type, m] as const);
const snap = (p: Page): Promise<any> => p.evaluate(() => (window as any).snap);
const until = async (p: Page, f: (s: any) => boolean, ms: number) => { const t = Date.now(); while (Date.now() - t < ms) { if (f(await snap(p))) return true; await sleep(50); } return false; };
const shot = async (p: Page, name: string) => { await p.screenshot({ path: `${OUT}/${name}.png` }); log(`  screenshot: ${OUT}/${name}.png`); };
const vis = (p: Page, sel: string) => p.evaluate((q) => { const e = document.querySelector(q) as HTMLElement; return !!e && getComputedStyle(e).display !== 'none'; }, sel);

const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
for (const vp of [{ width: 1280, height: 720, n: 'pc' }, { width: 852, height: 393, n: 'phone' }]) {
  const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => log('pageerror', e.message));
  await p.goto(`http://localhost:${CLIENT_PORT}/?e2e=${RUN}${vp.n}`);
  await p.waitForFunction(() => (window as any).snap);
  check(`${vp.n}: 選択画面では歯車を出さない`, !(await vis(p, '#gear')));
  await p.click('.card[data-k="aru"]'); await p.click('#okbtn'); await p.click('#okbtn');
  await until(p, (s) => s.phase === 'intro' || s.phase === 'playing', 8000);
  await send(p, 'e2eSkipIntro'); await until(p, (s) => s.phase === 'playing', 5000); await sleep(800);
  check(`${vp.n}: 対戦中は歯車を出す`, await vis(p, '#gear'));
  const r = await p.evaluate(() => { const g = document.getElementById('gear')!.getBoundingClientRect(), c = (window as any).game.canvas.getBoundingClientRect(); return { g: g.right, c: c.left }; });
  check(`${vp.n}: 歯車は左の余白に収まる（右端 ${r.g.toFixed(0)} ≤ 画面の左端 ${r.c.toFixed(0)}）か、余白が無い時は画面の中`, r.c < 52 || r.g <= r.c);
  await shot(p, `s1_${vp.n}_gear`);
  await p.click('#gear'); await sleep(200);
  check(`${vp.n}: 押すと設定が開く`, await vis(p, '#optp'));
  await shot(p, `s2_${vp.n}_open`);
  const cm0 = await p.textContent('#cmbtn2'), sd0 = await p.textContent('#sidebtn2');
  await p.click('#cmbtn2'); await p.click('#cmbtn2'); await p.click('#sidebtn2'); await sleep(700);
  const st = await p.evaluate(() => ({ cm: localStorage.getItem('cmOff'), side: localStorage.getItem('sideLeft'), lob: document.getElementById('cmbtn')!.textContent, lobS: document.getElementById('sidebtn')!.textContent, c2: document.getElementById('cmbtn2')!.textContent, s2: document.getElementById('sidebtn2')!.textContent }));
  check(`${vp.n}: 実況 ${cm0} → 2回押して なし（cmOff=1）`, st.cm === '1' && st.c2 === '実況 なし');
  check(`${vp.n}: 立ち絵 ${sd0} → 左（sideLeft=1）`, st.side === '1' && st.s2 === '立ち絵 左');
  check(`${vp.n}: 選択画面のボタンの表示もそろう`, st.lob === st.c2 && st.lobS === st.s2);
  const sl = await p.evaluate(() => { const s = document.getElementById('side')!.getBoundingClientRect(), c = (window as any).game.canvas.getBoundingClientRect(); return s.right <= c.left + 1; });
  check(`${vp.n}: 立ち絵が左の余白に移る`, sl);
  await shot(p, `s3_${vp.n}_changed`);
  await p.click('#optp .close'); await sleep(200);
  check(`${vp.n}: 閉じる`, !(await vis(p, '#optp')));
  await shot(p, `s4_${vp.n}_closed`);
  await ctx.close();
}
await b.close();
log(failures() ? `失敗 ${failures()}` : '全部合格');
process.exit(failures() ? 1 : 0);
