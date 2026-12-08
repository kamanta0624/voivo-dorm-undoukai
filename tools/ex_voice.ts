// EXボイス（公式の追加ボイス。本人が購入して ~/Desktop/exvoice に置く）をキャラボイスに取り込む（exvoice1）
//   npm run voice:ex   docs/voice/ex_voice.csv（列: キー,キャラ,場面キー,場面,番号,セリフ,ソース,EXファイル,メモ。EXファイルは exvoice からの相対）
//   → 前後の無音を削って mp3 に（出撃セリフと同じ形式）→ public/assets/voice_ex/<key>_<場面>_<番号>.mp3（素材の二次配布になるので git 管理外。tools/deploy.sh が公開側へ写す）
//   → 一覧 public/voice/<場面>.json（キャラ key → [{ src, text }]）。sortie.json は VOICEVOX の出撃セリフに、EX のあるキャラだけ差し替えて書く
//   npm run voice:audio で sortie.json を作り直した後は、もう一度 npm run voice:ex
//   EX の置き場所は環境変数 EXVOICE_DIR で変えられる
//   場面キー idle（待機）・recall（帰還）・tap（立ち絵タッチ）も同じ形。call_<相手key>（呼びかけ）は <key>_call_<相手key>_<番号>.mp3 → public/voice/call.json（話すキャラ key → 相手キャラ key → [{ src, text }]）
//   ソースが file の行は EXファイル欄に ~/ からのパス（VOICEVOX で書き出した wav など。例: めたんの出撃）
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const CSV = 'docs/voice/ex_voice.csv', EX = process.env.EXVOICE_DIR || join(homedir(), 'Desktop/exvoice');
const OUT = 'public/assets/voice_ex', JSON_DIR = 'public/voice', SCENES = ['sortie', 'skill', 'aa', 'kill', 'koed', 'respawn', 'win', 'lose', 'idle', 'recall', 'tap'];
const RATE = 24000, BITRATE = '48k'; // tools/voice.ts と同じ形式
// 前後の無音を削ってから音量を揃える（キャラ・収録でばらつく。めたんは最大 -28dB と小さい）
// 無音とみなすのは最大振幅の 2%（-34dB）未満。固定のしきい値だと小さい収録は声ごと消える
// 音量は声の出ている所（50ms ごとの区間のうち最大振幅の3%以上）の平均を -23dB（VOICEVOX の出撃セリフの中央値）に、ただし最大振幅は -3dB まで
// 全体の RMS で揃えると、短い掛け声と語尾の伸びるセリフで聞こえ方が数 dB ずれる。ffmpeg の loudnorm は短い音声で効かないことがあるので自前
const TRIM_REL = 0.02, TRIM_PAD = 0.05, SPEECH = 10 ** (-23 / 20) * 32768, PEAK = 10 ** (-3 / 20) * 32767, WIN = RATE / 20, ACTIVE = 0.03;
function trim(s: Int16Array) {
  let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v));
  const th = peak * TRIM_REL, pad = Math.round(TRIM_PAD * RATE);
  let a = 0, b = s.length - 1;
  while (a < s.length && Math.abs(s[a]) < th) a++;
  while (b > a && Math.abs(s[b]) < th) b--;
  return s.slice(Math.max(0, a - pad), Math.min(s.length, b + pad + 1));
}
// キャラごとの上乗せ(dB)。数値上は揃っていても声質で小さく聞こえるキャラ用。上乗せ時は最大振幅 -1dB まで許す
const BOOST: Record<string, number> = { sora: 6 };
function level(s: Int16Array, db = 0) {
  let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v));
  const pw: number[] = [];
  for (let i = 0; i + WIN <= s.length; i += WIN) { let p = 0; for (let j = i; j < i + WIN; j++) p += s[j] * s[j]; pw.push(p / WIN); }
  const act = pw.filter((p) => p > (peak * ACTIVE) ** 2), use = act.length ? act : pw.length ? pw : [peak * peak];
  const g = Math.min(SPEECH * 10 ** (db / 20) / Math.sqrt(use.reduce((a, b) => a + b, 0) / use.length), (db ? PEAK * 10 ** (2 / 20) : PEAK) / peak);
  return s.map((v) => Math.round(v * g));
}

if (!existsSync(EX)) throw new Error(`EXボイスの置き場所がない: ${EX}`);
const lines = readFileSync(CSV, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim()).slice(1);
const tables: Record<string, Record<string, { src: string; text: string }[]>> = Object.fromEntries(SCENES.map((s) => [s, {}]));
const call: Record<string, Record<string, { src: string; text: string }[]>> = {};
mkdirSync(OUT, { recursive: true });
lines.forEach((l, i) => {
  const c = l.split(',').map((x) => x.trim());
  if (c.length !== 9) throw new Error(`${CSV} ${i + 2}行目: 列が9つでない（${c.length}）: ${l}`);
  const [key, , scene, , no, text, src, file] = c;
  if (src !== 'ex' && src !== 'file') return;
  const to = scene.startsWith('call_') ? scene.slice(5) : '';
  if (!tables[scene] && !to) throw new Error(`${CSV} ${i + 2}行目: 場面キーが違う: ${scene}`);
  const wav = src === 'file' ? join(homedir(), file.replace(/^~\//, '')) : join(EX, file), name = `${key}_${scene}_${no}.mp3`;
  if (!existsSync(wav)) throw new Error(`${CSV} ${i + 2}行目: ファイルがない: ${wav}`);
  const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-ar', String(RATE), '-ac', '1', '-f', 's16le', '-'], { maxBuffer: 1 << 28 });
  const s = level(trim(new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))), BOOST[key]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', '-', '-codec:a', 'libmp3lame', '-b:a', BITRATE, join(OUT, name)], { input: Buffer.from(s.buffer, s.byteOffset, s.byteLength) });
  ((to ? (call[key] ??= {}) : tables[scene])[to || key] ??= []).push({ src: `assets/voice_ex/${name}`, text });
});
for (const s of SCENES) {
  const path = `${JSON_DIR}/${s}.json`, base = s === 'sortie' && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  writeFileSync(path, JSON.stringify({ ...base, ...tables[s] }));
  console.log(`${path}: EX ${Object.values(tables[s]).flat().length}本（${Object.keys(tables[s]).join('・')}）`);
}
writeFileSync(`${JSON_DIR}/call.json`, JSON.stringify(call));
console.log(`${JSON_DIR}/call.json: EX ${Object.values(call).flatMap((t) => Object.values(t)).flat().length}本（${Object.entries(call).map(([k, t]) => `${k}→${Object.keys(t).join('・')}`).join(' / ')}）`);
