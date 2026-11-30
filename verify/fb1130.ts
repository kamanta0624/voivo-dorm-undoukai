// fb1130 の試験（ブラウザなし）: 自分の欄の悪行の数字の書き換えの間引き（N16）
import { badText, BAD_TEXT_GAP } from '../src/client/badtext';

let fails = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info === undefined ? '' : ' ' + JSON.stringify(info)}`); if (!cond) fails++; };

console.log('--- 悪行の数字の書き換え（fb1130 N16）');
{
  // 反省中: 悪行が毎秒 0.45 減るのを 60fps で10秒。書き換えは毎秒1回まで
  const st = { s: null as string | null, at: 0 }, writes: number[] = [];
  let bad = 6;
  for (let f = 0; f <= 600; f++) { const now = 1000 + (f * 1000) / 60; if (f) bad = Math.max(0, bad - 0.45 / 60); if (badText(st, bad, true, now) !== null) writes.push(now); }
  const gaps = writes.slice(1).map((t, i) => t - writes[i]);
  ok(`反省中は毎秒1回まで（10秒で ${writes.length}回、間隔の最小 ${Math.min(...gaps).toFixed(0)}ms）`, gaps.every((g) => g >= BAD_TEXT_GAP - 1e-6) && writes.length <= 11 && writes.length >= 9, writes.length);
  // 反省中が終わった（減らなくなった）次の1回で正しい値
  const st4 = { s: null as string | null, at: 0 };
  badText(st4, 3, true, 0); const held = badText(st4, 2.9, true, 300), end = badText(st4, 2.8, false, 400); // 間引いている途中（1秒たつ前）に反省中が終わった
  ok(`反省中が終わった次の1回で正しい値（間引きの途中でも: ${held} → ${end}）`, held === null && end === '悪行 2.8', { held, end });
  // 悪行が増えた時は、直前に書いていてもすぐ書く
  const st2 = { s: null as string | null, at: 0 };
  badText(st2, 1, false, 0); const up = badText(st2, 1.5, false, 10);
  ok('悪行が増えた時は次の1回で正しい値（間引かない）', up === '悪行 1.5', up);
  // 反省中に増えた（倒されて反省中に、手配の分などで増えた）場合も、毎秒1回の間引きの中で次に書く時は今の値
  const st3 = { s: null as string | null, at: 0 };
  badText(st3, 3, true, 0); const mid = badText(st3, 2.9, true, 500), next = badText(st3, 2.8, true, 1000);
  ok('反省中の間引きの後に書く値は、その時の値', mid === null && next === '悪行 2.8', { mid, next });
  ok('同じ文字は書かない', badText(st3, 2.8, false, 5000) === null);
}

console.log(fails ? `FAILED ${fails}` : 'ALL PASS');
if (fails) process.exit(1);
