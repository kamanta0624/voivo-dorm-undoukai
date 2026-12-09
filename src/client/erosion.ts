// コアブレイク: コアの部屋の侵食（コアから床と壁へ広がる結晶の根。組の色の綺麗な色）。マップの絵（canvas）に直接描く: 画像・描画命令を増やさない（render_policy）
// コアが壊れたら、main.ts がその範囲を元の部屋へ描き戻す（壁破壊と同じ部分転送）。形はコアの組・番号から決まる（毎回同じ）
import { CONFIG as C } from '../shared/config';
import MAP from '../shared/map.json';

const T = C.TILE, P = 2, FP = 3; // P: 1ドットの大きさ(px)。FP: 化石の1ドット
export type EroCore = { x: number; y: number; team: number; base: number };
type Rect = { x: number; y: number; w: number; h: number };
// 組ごとの色: 地の色3つ（濃い・中・差し色）、縁、筋
const PAL = [
  { body: ['#f08a2c', '#ffb25a', '#ff86b0'], edge: '#fff0c4', vein: '#ffe08a', fossil: '#7a3410' },
  { body: ['#2fc27a', '#62e6b4', '#58c8ff'], edge: '#eafff2', vein: '#b6ffd8', fossil: '#0d5a46' },
];
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// 侵食に閉じ込められた化石（ドット。x＝濃い・o＝薄い）: ネギ・リンゴ・アイドル風の人型・男性風の人型
const FOSSIL = [
  ['x....x..', 'xx..xx..', '.x..x...', '.xx.x...', '..xxx...', '..xx....', '..xx....', '..oo....', '..oo....', '..oo....', '..oo....', '..oo....', '..oo....', '.oooo...', 'o.o.o...'],
  ['....x.....', '....xx.oo.', '.....xoo..', '.oxxxxxxo.', 'oxxxxxxxxo', 'xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxxxxxxx', '.xxxxxxxx.', '..xxx.xx..'],
  ['..........x.', '..ooooo..x..', '.ooxxxoo.x..', 'oo.xxx.oox..', 'o..xxx..x...', 'o...x..x....', '...xxxxx....', '..x.xxx.....', '....xxx.....', '...ooooo....', '..ooooooo...', '.ooooooooo..', '....x.x.....', '....x.x.....', '....x.x.....', '...xx.xx....'],
  ['...ooo...', '..ooooo..', '..xxxxx..', '...xxx...', 'oooxxxooo', 'ooooooooo', 'xooooooox', 'x.ooooo.x', 'x.ooooo.x', 'x.ooooo.x', '..xxxxx..', '..xx.xx..', '..xx.xx..', '..xx.xx..', '..xx.xx..', '.xxx.xxx.'],
];
const hash = (x: number, y: number, k: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

// コアのいる部屋の範囲（px。壁のマスを含む）。侵食はこの中だけ
function roomOf(c: EroCore): Rect {
  const tx = Math.floor(c.x / T), ty = Math.floor(c.y / T);
  const r = (MAP.rooms as { rect: number[]; type: string }[]).filter((q) => q.type !== 'path' && tx >= q.rect[0] && tx <= q.rect[2] && ty >= q.rect[1] && ty <= q.rect[3]).sort((u, v) => (u.rect[2] - u.rect[0]) * (u.rect[3] - u.rect[1]) - (v.rect[2] - v.rect[0]) * (v.rect[3] - v.rect[1]))[0];
  return r ? { x: r.rect[0] * T, y: r.rect[1] * T, w: (r.rect[2] - r.rect[0] + 1) * T, h: (r.rect[3] - r.rect[1] + 1) * T } : { x: c.x - 160, y: c.y - 160, w: 320, h: 320 };
}
// 侵食の形: 円の集まり（コアのまわりの大きな溜まり・そこから伸びる根・離れた小さな溜まり）と、根の先の結晶
function shape(c: EroCore) {
  const R = rng(c.team * 100 + c.base * 7 + 3), E = C.CORE.erosion, circles: number[][] = [[c.x, c.y - 8, E.pool]], shards: number[][] = [], fossils: number[][] = [];
  for (let k = 0; k < E.arms; k++) {
    let a = (k / E.arms) * Math.PI * 2 + (R() - 0.5) * 0.7, x = c.x, y = c.y - 8;
    const len = E.len[0] + R() * (E.len[1] - E.len[0]), n = Math.ceil(len / 9);
    for (let i = 1; i <= n; i++) {
      a += (R() - 0.5) * 0.5; x += Math.cos(a) * 9; y += Math.sin(a) * 9 * 0.8; // 0.8: 見下ろしの奥行き
      circles.push([x, y, Math.max(4, E.arm * (1 - i / (n + 2)) + (R() - 0.5) * 5)]);
      if (k % 2 === 0 && fossils.length < 4 && i === Math.round(n * 0.45)) { const f = (c.team + c.base + fossils.length) % 4; fossils.push([x, y, f]); circles.push([x, y, 36]); } // 化石と、それを包む溜まり（4本おきの根に1つ。種類は4つを順に）
      if (i % 4 === 0 && R() < 0.6) shards.push([x + (R() - 0.5) * 14, y + (R() - 0.5) * 8, 5 + R() * 6]);
    }
    shards.push([x, y, 7 + R() * 7]);
    if (R() < 0.7) circles.push([x + (R() - 0.5) * 40, y + (R() - 0.5) * 30, 7 + R() * 9]); // 離れた溜まり
  }
  return { circles, shards, fossils };
}
// 侵食の範囲（px。描き戻す時・部分転送の矩形に使う）
export function erosionRect(c: EroCore): number[] {
  const room = roomOf(c), m = C.CORE.erosion.len[1] + C.CORE.erosion.pool + 50;
  const x0 = Math.max(room.x, c.x - m), y0 = Math.max(room.y, c.y - m), x1 = Math.min(room.x + room.w, c.x + m), y1 = Math.min(room.y + room.h, c.y + m);
  return [Math.floor(x0 / T) * T, Math.floor(y0 / T) * T, Math.ceil(x1 / T) * T, Math.ceil(y1 / T) * T];
}

// 侵食を描く。clip（px の [x0, y0, x1, y1]）があればその中だけ（壁が壊れて描き直した所へ重ね直す時）
export function paintErosion(g: CanvasRenderingContext2D, cores: EroCore[], clip?: number[]) {
  for (const c of cores) {
    const [rx0, ry0, rx1, ry1] = erosionRect(c), x0 = Math.max(rx0, clip?.[0] ?? -Infinity), y0 = Math.max(ry0, clip?.[1] ?? -Infinity), x1 = Math.min(rx1, clip?.[2] ?? Infinity), y1 = Math.min(ry1, clip?.[3] ?? Infinity);
    if (x1 <= x0 || y1 <= y0) continue;
    const { circles, shards, fossils } = shape(c), pal = PAL[c.team];
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    for (let y = Math.floor(y0 / P) * P; y < y1; y += P) for (let x = Math.floor(x0 / P) * P; x < x1; x += P) {
      let m = -Infinity; // 一番近い円の内側への深さ(px)
      for (const q of circles) { const d = q[2] - Math.hypot(x + 1 - q[0], (y + 1 - q[1]) / 0.8); if (d > m) m = d; }
      m += (hash(x >> 2, y >> 2, 1) - 0.5) * 5; // 縁をぎざぎざに
      if (m <= 0) continue;
      const h = hash(x, y, 2), dist = Math.hypot(x - c.x, y - c.y);
      if (m < P * 1.5) { g.globalAlpha = 1; g.fillStyle = pal.edge; } // 縁の明るい線
      else if (h < 0.012) { g.globalAlpha = 1; g.fillStyle = '#ffffff'; } // きらめき
      else if (Math.abs(Math.sin(dist / 9 + hash(x >> 3, y >> 3, 3) * 2)) < 0.16) { g.globalAlpha = 0.95; g.fillStyle = pal.vein; } // コアを囲む筋
      else { g.globalAlpha = 0.86; g.fillStyle = pal.body[hash(x >> 2, y >> 2, 4) < 0.18 ? 2 : m > 9 ? 0 : 1]; } // 地（内側は濃く、縁の近くは明るく、ところどころ差し色）
      g.fillRect(x, y, P, P);
    }
    for (const [fx, fy, f] of fossils) { // 化石（琥珀に閉じ込められた影。地の色を濃くした色を半透明で）
      const m = FOSSIL[f], ox = Math.round(fx - m[0].length * FP / 2), oy = Math.round(fy - m.length * FP / 2);
      m.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] !== '.') { g.globalAlpha = row[i] === 'x' ? 0.95 : 0.7; g.fillStyle = pal.fossil; g.fillRect(ox + i * FP, oy + j * FP, FP, FP); } });
    }
    g.globalAlpha = 1;
    for (const [sx, sy, s] of shards) { // 根の先の結晶（ひし形。左半分を明るく）
      g.fillStyle = pal.body[1]; g.beginPath(); g.moveTo(sx, sy - s * 1.6); g.lineTo(sx + s * 0.6, sy - s * 0.4); g.lineTo(sx, sy + s * 0.3); g.lineTo(sx - s * 0.6, sy - s * 0.4); g.fill();
      g.fillStyle = pal.edge; g.beginPath(); g.moveTo(sx, sy - s * 1.6); g.lineTo(sx, sy + s * 0.3); g.lineTo(sx - s * 0.6, sy - s * 0.4); g.fill();
    }
    g.restore();
  }
}
