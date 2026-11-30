// tick1 の試験（ブラウザなし）: 数字が見える残り時間（復活秒・技のクールタイムと OK・試合の終わりの秒読み・開幕の 3・2・1・ロビーの出撃までの秒・バフ欄の終わり際）が、
// スナップショットの届く間隔の揺れで行き来しない事。延びた時はすぐ上がる事
import { buffSec, type BuffSecSt } from '../src/client/buffsec';
import { respawnText, skillSec, endCount, cntNum, lobbyText, buffSecPrune } from '../src/client/ticks';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };

// 形（buff1 と同じ）: サーバーは 0.05秒ごとに残り（L0 − 経過、bump があればその時刻から延びる）を送る。届いた残りの端数が 0〜0.1 の時、次から 120ms 止めて順番どおりまとめて届く。
// 画面は 60fps で view(最後に届いた残り, 届いてからの時間) を出し、出す文字が変わった時の並びを返す
type Bump = { at: number; add: number };
const run = (L0: number, secs: number, view: (v: number, since: number) => string, bump?: Bump) => {
  const arr: { at: number; v: number }[] = []; let hold = 0;
  for (let k = 0; k * 0.05 <= secs + 1; k++) {
    const t = k * 0.05, v = L0 - t + (bump && t >= bump.at ? bump.add : 0), at = Math.max(t + 0.01, hold);
    arr.push({ at, v }); const f = v - Math.floor(v);
    if (f > 0 && f < 0.1 && at >= hold) hold = at + 0.12;
  }
  const shown: string[] = []; let j = -1;
  for (let fr = 0; fr * (1 / 60) <= secs; fr++) {
    const now = fr / 60; while (j + 1 < arr.length && arr[j + 1].at <= now) j++;
    if (j < 0) continue;
    const s = view(arr[j].v, now - arr[j].at);
    if (shown[shown.length - 1] !== s) shown.push(s);
  }
  return shown;
};
// 行き来: 一度出した文字にもう一度戻った回数（並びの中で同じ文字が2回以上出た分）。正しい並び want と比べる
const back = (a: string[]) => a.length - new Set(a).size;
const spot = (name: string, L0: number, secs: number, before: (v: number, d: number) => string, after: () => (v: number, d: number) => string, want: string[], bump?: { b: Bump; want: string[] }) => {
  console.log(`--- ${name}`);
  const b = run(L0, secs, before), a = run(L0, secs, after());
  ok(`直す前は行き来する（${b.length}回・戻り ${back(b)}回）`, back(b) > back(want), b);
  ok(`直した後は行き来しない（${a.length}回）`, a.join(',') === want.join(','), a);
  if (bump) { const e = run(L0, secs, after(), bump.b); ok(`延びた時はすぐ上がる（${bump.b.at}秒目に +${bump.b.add}秒）`, e.join(',') === bump.want.join(','), e); }
};

// 一覧の倒された味方の復活秒（hud.ts rosterHud）。延びる例: 倒された味方の復活の時間がもう一度設定された
spot('一覧の倒された味方の復活秒', 5.0, 5.5,
  (v, d) => String(Math.max(0, Math.ceil(v - d))),
  () => { const st: BuffSecSt = new Map(); return (v, d) => { const seen = new Set<string>(); const t = respawnText(st, seen, 'a', v - d); buffSecPrune(st, seen); return t; }; },
  ['5', '4', '3', '2', '1', '0'], { b: { at: 2.5, add: 3 }, want: ['5', '4', '3', '6', '5', '4', '3'] });
{
  const st: BuffSecSt = new Map(), seen = new Set<string>(); respawnText(st, seen, 'a', 3.95); respawnText(st, seen, 'a', 2.9);
  buffSecPrune(st, new Set()); const again = respawnText(st, new Set(), 'a', 3.2);
  ok(`生き返って一覧から消えた分は捨てる（次に倒された時は ${again}）`, again === '4', again);
}
// 技のクールタイムの数字と OK（main.ts upHud・upFx）。延びる例: 技をもう一度使った（CT は一番短い技でも 4.8秒）
spot('技のクールタイムの数字と OK', 3.0, 4.5,
  (v, d) => { const cd = Math.max(0, v - d); return cd > 0 ? String(Math.ceil(cd)) : 'OK'; },
  () => { const st: BuffSecSt = new Map(); return (v, d) => { const n = skillSec(st, 'kiritan', Math.max(0, v - d)); return n > 0 ? String(n) : 'OK'; }; },
  ['3', '2', '1', 'OK'], { b: { at: 3.5, add: 5 }, want: ['3', '2', '1', 'OK', '5', '4'] });
{
  const st: BuffSecSt = new Map(); skillSec(st, 'kiritan', 3.95); skillSec(st, 'kiritan', 2.9); const other = skillSec(st, 'zunda', 3.2);
  ok(`キャラが変わったら前の値を捨てる（${other}）`, other === 4 && st.size === 1, other);
}
// 試合の終わりの秒読み（hud.ts staging）。延びる例: 練習の時間がまた満タンになった（3より大きいので出さない）、試験は 1.2秒→2.9秒
spot('試合の終わりの秒読み', 5.0, 5.5,
  (v, d) => { const l = Math.max(0, v - d); return l > 0 && l <= 3 ? String(Math.ceil(l)) : ''; },
  () => { const st: BuffSecSt = new Map(); return (v, d) => { const n = endCount(st, true, Math.max(0, v - d), 3); return n ? String(n) : ''; }; },
  ['', '3', '2', '1', ''], { b: { at: 3.8, add: 1.7 }, want: ['', '3', '2', '3', '2'] });
{
  const st: BuffSecSt = new Map(); endCount(st, true, 0, 3); endCount(st, false, 0, 3); const n = endCount(st, true, 2.5, 3);
  ok(`試合中でなくなったら捨てる（次の試合の秒読みは ${n}）`, n === 3, n);
}
// 開幕の 3・2・1（hud.ts staging）。延びる例: カウントの段階に入り直した
spot('開幕の 3・2・1', 3.0, 3.5,
  (v, d) => String(Math.max(1, Math.ceil(v - d))),
  () => { const st: BuffSecSt = new Map(); return (v, d) => String(cntNum(st, true, v - d)); },
  ['3', '2', '1'], { b: { at: 1.5, add: 2 }, want: ['3', '2', '4', '3', '2'] });
{
  const st: BuffSecSt = new Map(); cntNum(st, true, 0.5); cntNum(st, false, 0); const n = cntNum(st, true, 2.95);
  ok(`カウントの段階でなくなったら捨てる（次は ${n}）`, n === 3, n);
}
// ロビーの「あと N 秒で出撃」（main.ts）。延びる例: 猶予が無くなってから最初の出撃でまた 15秒
spot('ロビーの「あと N 秒で出撃」', 4.0, 4.5,
  (v, d) => `あと ${Math.ceil(Math.max(0, v - d))} 秒で出撃`,
  () => { const st: BuffSecSt = new Map(); return (v, d) => lobbyText(st, v, d); },
  ['あと 4 秒で出撃', 'あと 3 秒で出撃', 'あと 2 秒で出撃', 'あと 1 秒で出撃', 'あと 0 秒で出撃'],
  { b: { at: 2.5, add: 11 }, want: ['あと 4 秒で出撃', 'あと 3 秒で出撃', 'あと 2 秒で出撃', 'あと 13 秒で出撃', 'あと 12 秒で出撃', 'あと 11 秒で出撃'] });
{
  const st: BuffSecSt = new Map(); lobbyText(st, 0.5, 0); const off = lobbyText(st, null, 0), n = lobbyText(st, 1.5, 0);
  ok(`猶予が無くなったら捨てる（${off === '' ? '出さない' : off} → ${n}）`, off === '' && n === 'あと 2 秒で出撃', n);
}
// バフ欄の終わり際（hud.ts buffHud: 秒が 0 になった項目は出さない）。延びる例: 効果の掛け直し
spot('バフ欄の終わり際（項目が出るか）', 2.0, 2.5,
  (v, d) => (v - d > 0 ? `出る ${Math.ceil(v - d)}` : '消える'),
  () => { const st: BuffSecSt = new Map(); return (v, d) => { const n = buffSec(st, 'slow', v - d); return n > 0 ? `出る ${n}` : '消える'; }; },
  ['出る 2', '出る 1', '消える'], { b: { at: 2.1, add: 6 }, want: ['出る 2', '出る 1', '消える', '出る 6'] });

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
if (fails) process.exit(1);
