// buff1 の試験（ブラウザなし）: バフ欄の残り秒が、スナップショットの届く間隔の揺れで秒の境目を行き来しない事
import { buffSec, buffSecPrune, type BuffSecSt } from '../src/client/buffsec';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };

// 形: サーバーは 0.05秒ごとに残り（L0 − 経過）を送る。届いた残りの端数が 0〜0.1（秒の境目がすぐ来る）の時、次から 120ms 止めて順番どおりまとめて届く。
// 画面は 60fps で「最後に届いた残り − 届いてからの時間」を出す。fix: false は直す前（Math.ceil をそのまま）、true は buffSec
const run = (fix: boolean, L0: number, secs: number, bump?: { at: number; add: number }) => {
  const arr: { at: number; left: number }[] = []; let hold = 0;
  for (let k = 0; k * 0.05 <= secs + 1; k++) {
    const t = k * 0.05, left = L0 - t + (bump && t >= bump.at ? bump.add : 0), at = Math.max(t + 0.01, hold);
    arr.push({ at, left }); const f = left - Math.floor(left);
    if (f > 0 && f < 0.1 && at >= hold) hold = at + 0.12;
  }
  const st: BuffSecSt = new Map(), shown: string[] = []; let j = -1;
  for (let fr = 0; fr * (1 / 60) <= secs; fr++) {
    const now = fr / 60; while (j + 1 < arr.length && arr[j + 1].at <= now) j++;
    if (j < 0) continue;
    const left = arr[j].left - (now - arr[j].at), s = String(fix ? buffSec(st, 'k', left) : Math.ceil(left));
    if (shown[shown.length - 1] !== s) shown.push(s);
  }
  return shown;
};
const ups = (a: string[]) => a.slice(1).filter((s, i) => Number(s) > Number(a[i])).length;

console.log('--- 秒の境目での行き来（perfgate のスロット 罰: 残り 18.0秒から5秒）');
{
  const before = run(false, 18.0, 5), after = run(true, 18.0, 5);
  ok(`直す前は同じ要素への書き込みが増える（${before.length}回・秒が上がる ${ups(before)}回）`, before.length > 6 && ups(before) > 0, before);
  ok(`直した後は増えない（${after.length}回・秒が上がる ${ups(after)}回）`, after.length <= 6 && ups(after) === 0, after);
  ok('直した後は 18 から1つずつ下がる', after[0] === '18' && after.every((x, k) => Number(x) === 18 - k), after);
}
console.log('--- 掛け直し');
{
  const a = run(true, 10.0, 6, { at: 3, add: 8 }); // 3秒目に残りが8秒延びた
  const i = a.indexOf('15');
  ok(`掛け直しで秒がすぐ上がる（${a.join(',')}）`, a.slice(0, 4).join(',') === '10,9,8,7' && a[4] === '15' && ups(a) === 1, a);
  ok('掛け直しの後も行き来しない', i > 0 && a.slice(i).every((s, k, x) => !k || Number(s) < Number(x[k - 1])), a.slice(i));
  const st: BuffSecSt = new Map(); buffSec(st, 'k', 5.95); buffSec(st, 'k', 4.98); const small = buffSec(st, 'k', 5.3), big = buffSec(st, 'k', 6.2); // 4.98→5.3 は 0.32秒、5.3→6.2 は 0.9秒の延び
  ok(`延びが 0.5秒以下なら上げない・超えたら上げる（${small}・${big}）`, small === 5 && big === 7, { small, big });
}
console.log('--- 項目が消えた時');
{
  const st: BuffSecSt = new Map(); buffSec(st, 'k', 3.95); buffSec(st, 'k', 2.9); buffSecPrune(st, new Set()); const again = buffSec(st, 'k', 3.2); // 捨てなければ 0.3秒の延びで 3 のまま
  ok(`消えた項目の覚えた値は捨てる（もう一度付いた時は ${again}）`, again === 4 && st.size === 1, again);
  const st2: BuffSecSt = new Map(); buffSec(st2, 'a', 3); buffSec(st2, 'b', 3); buffSecPrune(st2, new Set(['a']));
  ok('欄に残っている項目は覚えたまま', st2.has('a') && !st2.has('b'));
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
if (fails) process.exit(1);
