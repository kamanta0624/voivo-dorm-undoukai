// バフ欄の残り秒（buff1）: 「受け取った残り − 受け取ってからの時間」は、スナップショットの届く間隔が揺れると秒の境目で「17→18→17」と行き来する
// 一度下がった秒は、残りが実際に延びた時（掛け直し: 前のフレームの残りより BUFF_EXTEND 秒を超えて延びた）以外は上げない。延びた時はすぐ正しい値。戻り値: 出す秒
export const BUFF_EXTEND = 0.5;
export type BuffSecSt = Map<string, { sec: number; left: number }>;
export function buffSec(st: BuffSecSt, key: string, left: number): number {
  const sec = Math.ceil(left), p = st.get(key);
  const out = !p || sec <= p.sec || left - p.left > BUFF_EXTEND ? sec : p.sec;
  st.set(key, { sec: out, left });
  return out;
}
// 欄から消えた項目の覚えた値を捨てる
export function buffSecPrune(st: BuffSecSt, seen: Set<string>) { for (const k of st.keys()) if (!seen.has(k)) st.delete(k); }
