// 自分の欄（左上）の悪行の数字の書き換え（fb1130 N16）: 反省中（悪行が減り続ける間）は毎秒1回までに間引く（数字の書き換えはレイアウトを起こすため。perfgate の定義3）
// 反省中でない時（悪行が増えた・反省中が終わった）は、変わったらすぐ書く。戻り値: 書く文字（書かない時は null）
export const BAD_TEXT_GAP = 1000; // 反省中の書き換えの間隔（ms）
export function badText(st: { s: string | null; at: number }, bad: number, decaying: boolean, now: number): string | null {
  const s = `悪行 ${bad.toFixed(1)}`;
  if (s === st.s || (decaying && st.s !== null && now - st.at < BAD_TEXT_GAP)) return null;
  st.s = s; st.at = now; return s;
}
