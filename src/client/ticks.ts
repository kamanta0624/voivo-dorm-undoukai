// 数字が見える残り時間（tick1）: 「受け取った残り − 受け取ってからの時間」が、届く間隔の揺れで秒の境目を行き来しないように、バフ欄（buffsec.ts）と同じ考え方で出す
// 一度下がった秒は、実際に延びた時（前のフレームより BUFF_EXTEND 秒を超えて延びた）以外は上げない。所ごとに覚える値を分け、出さなくなったら捨てる
import { buffSec, buffSecPrune, type BuffSecSt } from './buffsec';
export { buffSecPrune };
// 一覧の倒された味方の復活秒（鍵はキャラの id。生き返って一覧から数字が消えたら buffSecPrune で捨てる）
export const respawnText = (st: BuffSecSt, seen: Set<string>, id: string, left: number) => (seen.add(id), String(Math.max(0, buffSec(st, id, left))));
// 技のクールタイム（cd は 0 で止めた残り）。戻り値の 0 が OK。鍵はキャラ（キャラが変わったら前の値を捨てる）
export function skillSec(st: BuffSecSt, key: string, cd: number) {
  for (const k of st.keys()) if (k !== key) st.delete(k);
  return buffSec(st, key, cd);
}
// 試合の終わりの秒読み（left は 0 で止めた残り）。戻り値の 0 は出さない。試合中でなくなったら捨てる
export function endCount(st: BuffSecSt, playing: boolean, left: number, max: number) {
  if (!playing) { st.clear(); return 0; }
  const n = buffSec(st, 'end', left);
  return n > 0 && n <= max ? n : 0;
}
// 開幕の 3・2・1（v は倍速を掛けた残り）。カウントの段階でなくなったら捨てる
export function cntNum(st: BuffSecSt, on: boolean, v: number) {
  if (!on) { st.clear(); return 0; }
  return Math.max(1, buffSec(st, 'cnt', v));
}
// ロビーの「あと N 秒で出撃」。猶予が無くなったら捨てる
export function lobbyText(st: BuffSecSt, lobbyLeft: number | null | undefined, since: number) {
  if (lobbyLeft == null) { st.clear(); return ''; }
  return `あと ${Math.max(0, buffSec(st, 'lobby', lobbyLeft - since))} 秒で出撃`;
}
