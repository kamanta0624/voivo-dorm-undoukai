# handoff_cmbtn1：実況のオン・オフと実況者を1つのボタンにまとめる／大将撃破の止めの文言を FINISHER に

## 本人の言葉（原文。2026-11-30 22:26）
1. 「実況オンオフと選択を同じボタンにして「7→ニア→なし→7」という感じでループさせる」
2. 「大将KOした時のキャラ上文章を「とどめを刺した」から「FINISHER」にして」（2026-11-30 22:33）

## 事実（Chat が main 24556cd で確認）
- 選択画面の右の設定ボタンは3つ：#cmbtn「実況 ON/OFF」・#sidebtn「立ち絵 右/左」・#cvbtn「実況 No.7／実況 琴詠ニア」（src/client/main.ts 635〜651 行あたり）
- 保存は localStorage の cmOff（'1' でオフ）と cmVoice（'no7'／'nia'）。読み書きは src/client/commentary.ts の setOn・setVoice
- 練習のときは #cmbtn・#cvbtn を隠している（main.ts の CSS `#lobby.practice #cmbtn,#lobby.practice #cvbtn{display:none}`）
- verify/e2e.ts 885 行が '#cmbtn'・'#cvbtn' を名指ししている

## やること
- 1つのボタンで、押すたびに No.7 → 琴詠ニア → なし → No.7 … と回す。なし＝今の「実況 OFF」と同じ（音声と字幕をまとめて切る）
- 立ち絵 右/左のボタンはそのまま
- 端末への保存は今の cmOff・cmVoice のまま使う（前の設定の人がそのまま引き継げること。cmOff='1' の人は「なし」と表示）
- 練習のときに隠すのは今と同じ

## Chat の解釈（本人の言葉より弱い。違えば本人の言葉に従う）
- 表示は「実況 No.7」「実況 琴詠ニア」「実況 なし」の仮案。なしの時の見た目は今の OFF の見た目（.off）を引き継ぐ。見た目の良し悪しは本人がスクショで判断する
- 「なし」の次は常に No.7（なしにした時の実況者は覚えない）

## 2の事実とやること
- 大将撃破の決着演出（stage killer）で、キャラ名の上の小さい文字 `<small>止めを刺した</small>`（src/client/main.ts 961 行あたり）を `FINISHER` に変える。文字だけ。大きさ・色・位置は今のまま
- 実況の「止めを刺したのは[A]！」（台本・音声）は変えない（本人の言葉は「キャラ上文章」だけ）

## 成功基準
- 大将撃破の決着でキャラ名の上に FINISHER と出る（スクショ）
- PC・webkit（スマホ相当）で、押すたびに表示と実際の実況（音声・字幕）が No.7 → ニア → なし → No.7 と変わる
- 読み直しても選んだ状態が残る。旧設定（cmOff='1'、cmVoice='nia' など）の端末で開いても壊れない
- typecheck・test:server・e2e が通る（e2e の '#cmbtn'・'#cvbtn' の名指しは新しいボタンに合わせる）
- 選択画面の前後のスクショ（PC・iPhone 相当）を報告に付ける

## 最後に（本人の確認後）
- 本人がスクショを見て了承したら、main へコミット → GitHub へ push → タグ live-YYYYMMDD-N → tools/deploy.sh <タグ>（関門で落ちたら CLAUDE.md どおり報告して止まる）
- 更新情報に1行（実況のボタンを1つにまとめた・大将撃破の表示を FINISHER に）
- 済んだら done/ へ git mv、QUEUE の行に「済」とタグ
