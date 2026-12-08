// EXボイス（公式の追加ボイス。本人が購入して ~/Desktop/exvoice に置く）をキャラボイスに取り込む（exvoice1）
//   npm run voice:ex   docs/voice/ex_voice.csv（列: キー,キャラ,場面キー,場面,番号,セリフ,ソース,EXファイル,メモ。EXファイルは exvoice からの相対）
//   → 前後の無音を削って mp3 に（出撃セリフと同じ形式）→ public/assets/voice_ex/<key>_<場面>_<番号>.mp3（素材の二次配布になるので git 管理外。tools/deploy.sh が公開側へ写す）
//   → 一覧 public/voice/<場面>.json（キャラ key → [{ src, text }]）。sortie.json は VOICEVOX の出撃セリフに、EX のあるキャラだけ差し替えて書く
//   npm run voice:audio で sortie.json を作り直した後は、もう一度 npm run voice:ex
//   EX の置き場所は環境変数 EXVOICE_DIR で変えられる
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const CSV = 'docs/voice/ex_voice.csv', EX = process.env.EXVOICE_DIR || join(homedir(), 'Desktop/exvoice');
const OUT = 'public/assets/voice_ex', JSON_DIR = 'public/voice', SCENES = ['sortie', 'skill', 'aa', 'kill', 'koed', 'respawn', 'win', 'lose'];
const RATE = 24000, BITRATE = '48k', TRIM_DB = -38; // tools/voice.ts と同じ（無音とみなす振幅 400/32768 ≒ -38dB）
// 前後の無音を削る（前を削る → 反転して前を削る → 戻す）
const TRIM = `silenceremove=start_periods=1:start_threshold=${TRIM_DB}dB,areverse,silenceremove=start_periods=1:start_threshold=${TRIM_DB}dB,areverse,loudnorm=I=-22:TP=-3`; // 音量はキャラ・収録でばらつくので揃える（VOICEVOX の出撃セリフと同じくらい）

if (!existsSync(EX)) throw new Error(`EXボイスの置き場所がない: ${EX}`);
const lines = readFileSync(CSV, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).slice(1);
const tables: Record<string, Record<string, { src: string; text: string }[]>> = Object.fromEntries(SCENES.map((s) => [s, {}]));
mkdirSync(OUT, { recursive: true });
lines.forEach((l, i) => {
  const c = l.split(',').map((x) => x.trim());
  if (c.length !== 9) throw new Error(`${CSV} ${i + 2}行目: 列が9つでない（${c.length}）: ${l}`);
  const [key, , scene, , no, text, src, file] = c;
  if (src !== 'ex') return;
  if (!tables[scene]) throw new Error(`${CSV} ${i + 2}行目: 場面キーが違う: ${scene}`);
  const wav = join(EX, file), name = `${key}_${scene}_${no}.mp3`;
  if (!existsSync(wav)) throw new Error(`${CSV} ${i + 2}行目: ファイルがない: ${wav}`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', TRIM, '-ar', String(RATE), '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', BITRATE, join(OUT, name)]);
  (tables[scene][key] ??= []).push({ src: `assets/voice_ex/${name}`, text });
});
for (const s of SCENES) {
  const path = `${JSON_DIR}/${s}.json`, base = s === 'sortie' && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  writeFileSync(path, JSON.stringify({ ...base, ...tables[s] }));
  console.log(`${path}: EX ${Object.values(tables[s]).flat().length}本（${Object.keys(tables[s]).join('・')}）`);
}
