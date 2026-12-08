# Bot 自動改良ループの毎日のまとめ（tools/botloop.ts が毎周書き直す）

更新 2026-12-07T22:45:05.459Z。周 34。予選 60 対で差 +5pt 以上 → 本選 200 対で差の95%区間の下限 > 0 なら採用

## 今のチャンピオン（既定値からの変更だけ）

- kbdefw（作戦 kbdefw）: 既定値のまま
- kobako（作戦 kobako）: BOT_AGGRO_RANGE=200（既定 250）、BOT_SKILL_SENSE=350（既定 300）

## 2026-12-07（12周）

| 周 | 側 | 数値 | 変更 | 予選 候補／今 | 本選 候補／今 | 差の95%区間 | 結果 | 1試合の秒 |
|---|---|---|---|---|---|---|---|---|
| 23 | kbdefw | BOT_RECALL_HP | 0.3→0.35 | 71.7%／65.0% | 65.0%／68.5% | -12.1pt〜+5.1pt | 不採用 | 4.1 |
| 24 | kobako | BOT_COURIER_RANGE | 90→70 | 36.7%／33.3% | - | - | 予選で落ち | 2.2 |
| 25 | kbdefw | BOT_KBDEF.leash | 250→200 | 65.0%／75.0% | - | - | 予選で落ち | 2.6 |
| 26 | kobako | BOT_RECALL_HP | 0.3→0.25 | 38.3%／38.3% | - | - | 予選で落ち | 2.5 |
| 27 | kbdefw | BOT_RECALL_HP | 0.3→0.25 | 63.3%／65.0% | - | - | 予選で落ち | 2.7 |
| 28 | kobako | BOT_SKILL_SENSE | 300→350 | 45.0%／40.0% | 38.0%／33.0% | +0.0pt〜+10.0pt | **採用** | 2.7 |
| 29 | kbdefw | BOT_KBDEF.variants.kbdefw.push | 1→1.5 | 80.0%／71.7% | 69.5%／73.0% | -11.3pt〜+4.3pt | 不採用 | 3 |
| 30 | kobako | BOT_SKILL_SENSE | 350→300 | 40.0%／41.7% | - | - | 予選で落ち | 3.4 |
| 31 | kbdefw | BOT_AGGRO_RANGE | 250→200 | 83.3%／70.0% | 71.5%／70.0% | -7.1pt〜+10.1pt | 不採用 | 3.7 |
| 32 | kobako | BOT_COURIER_RANGE | 90→70 | 40.0%／35.0% | 40.0%／37.5% | -2.6pt〜+7.6pt | 不採用 | 5.7 |
| 33 | kbdefw | BOT_COURIER_RANGE | 90→70 | 76.7%／76.7% | - | - | 予選で落ち | 2.1 |
| 34 | kobako | BOT_FLEE_RATIO | 1→0.75 | 43.3%／46.7% | - | - | 予選で落ち | 2.2 |

## 2026-12-06（22周）

| 周 | 側 | 数値 | 変更 | 予選 候補／今 | 本選 候補／今 | 差の95%区間 | 結果 | 1試合の秒 |
|---|---|---|---|---|---|---|---|---|
| 1 | kbdefw | BOT_KBDEF.gankR | 300→350 | 81.7%／78.3% | - | - | 予選で落ち | 1.4 |
| 2 | kobako | BOT_RECALL_HP | 0.3→0.35 | 31.7%／30.0% | - | - | 予選で落ち | 1.7 |
| 3 | kbdefw | BOT_AGGRO_RANGE | 250→300 | 85.0%／75.0% | 64.0%／77.5% | -21.7pt〜-5.3pt | 不採用 | 1.6 |
| 4 | kobako | 作戦:r1 狩り役2人組（次の出現場所で2人で待つ） | kobako→kobako+p | 45.0%／35.0% | 43.5%／40.0% | -6.0pt〜+13.0pt | 不採用 | 1.8 |
| 5 | kbdefw | BOT_KBDEF.gankR | 300→250 | 65.0%／63.3% | - | - | 予選で落ち | 1.9 |
| 6 | kobako | BOT_SKILL_SENSE | 300→350 | 35.0%／35.0% | - | - | 予選で落ち | 1.8 |
| 7 | kbdefw | BOT_KBDEF.variants.kbdefw.push | 1→0.5 | 70.0%／71.7% | - | - | 予選で落ち | 2 |
| 8 | kobako | BOT_AGGRO_RANGE | 250→200 | 53.3%／23.3% | 40.5%／31.0% | +1.4pt〜+17.6pt | **採用** | 2 |
| 9 | kbdefw | BOT_KBDEF.leash | 250→300 | 71.7%／68.3% | - | - | 予選で落ち | 1.6 |
| 10 | kobako | BOT_COURIER_RANGE | 90→110 | 36.7%／35.0% | - | - | 予選で落ち | 1.9 |
| 11 | kbdefw | BOT_SKILL_SENSE | 300→250 | 80.0%／80.0% | - | - | 予選で落ち | 1.7 |
| 12 | kobako | BOT_FLEE_RATIO | 1→0.75 | 43.3%／41.7% | - | - | 予選で落ち | 1.9 |
| 13 | kbdefw | BOT_COURIER_RANGE | 90→110 | 75.0%／76.7% | - | - | 予選で落ち | 1.6 |
| 14 | kobako | BOT_FLEE_RATIO | 1→1.25 | 28.3%／26.7% | - | - | 予選で落ち | 1.9 |
| 15 | kbdefw | BOT_KBDEF.variants.kbdefw.guards | 2→1 | 65.0%／66.7% | - | - | 予選で落ち | 1.9 |
| 16 | kobako | BOT_SKILL_SENSE | 300→250 | 38.3%／38.3% | - | - | 予選で落ち | 1.8 |
| 17 | kbdefw | BOT_SKILL_SENSE | 300→350 | 68.3%／68.3% | - | - | 予選で落ち | 1.8 |
| 18 | kobako | BOT_AGGRO_RANGE | 200→250 | 46.7%／33.3% | 33.0%／41.0% | -16.8pt〜+0.8pt | 不採用 | 2 |
| 19 | kbdefw | BOT_KBDEF.variants.kbdefw.guards | 2→3 | 68.3%／68.3% | - | - | 予選で落ち | 1.9 |
| 20 | kobako | BOT_AGGRO_RANGE | 200→150 | 38.3%／36.7% | - | - | 予選で落ち | 2 |
| 21 | kbdefw | BOT_FLEE_RATIO | 1→1.25 | 70.0%／58.3% | 68.5%／72.5% | -10.2pt〜+2.2pt | 不採用 | 2.3 |
| 22 | kobako | BOT_RECALL_HP | 0.3→0.35 | 36.7%／43.3% | - | - | 予選で落ち | 2.4 |

## 本選でのチャンピオンの勝率の推移（相手側のチャンピオン・std・過去のチャンピオン混ぜ）

3:kbdefw 77.5%、4:kobako 40.0%、8:kobako 31.0%、18:kobako 41.0%、21:kbdefw 72.5%、23:kbdefw 68.5%、28:kobako 33.0%、29:kbdefw 73.0%、31:kbdefw 70.0%、32:kobako 37.5%

## 次の候補

- kbdefw: BOT_FLEE_RATIO 1→0.75
- kobako: BOT_COURIER_RANGE 90→110
