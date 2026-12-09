// コアブレイク: コアの部屋の侵食（コアのまわりと、壁ぎわから床へ広がるまだらな溜まり。組の色の綺麗な色）。マップの絵（canvas）に直接描く: 画像・描画命令を増やさない（render_policy）
// コアが壊れたら、main.ts がその範囲を元の部屋へ描き戻す（壁破壊と同じ部分転送）。形はコアの組・番号から決まる（毎回同じ）
import { CONFIG as C } from '../shared/config';
import MAP from '../shared/map.json';

const T = C.TILE, P = 2; // P: 1ドットの大きさ(px)
export type EroCore = { x: number; y: number; team: number; base: number };
type Rect = { x: number; y: number; w: number; h: number };
// 組ごとの色: 地の色3つ（濃い・中・差し色）、縁、筋
const PAL = [
  { body: ['#f08a2c', '#ffb25a', '#ff86b0'], edge: '#fff0c4', vein: '#ffe08a' },
  { body: ['#2fc27a', '#62e6b4', '#58c8ff'], edge: '#eafff2', vein: '#b6ffd8' },
];
const hash = (x: number, y: number, k: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };

// コアのいる部屋の範囲（px。壁のマスを含む）。侵食はこの中だけ
function roomOf(c: EroCore): Rect {
  const tx = Math.floor(c.x / T), ty = Math.floor(c.y / T);
  const r = (MAP.rooms as { rect: number[]; type: string }[]).filter((q) => q.type !== 'path' && tx >= q.rect[0] && tx <= q.rect[2] && ty >= q.rect[1] && ty <= q.rect[3]).sort((u, v) => (u.rect[2] - u.rect[0]) * (u.rect[3] - u.rect[1]) - (v.rect[2] - v.rect[0]) * (v.rect[3] - v.rect[1]))[0];
  return r ? { x: r.rect[0] * T, y: r.rect[1] * T, w: (r.rect[2] - r.rect[0] + 1) * T, h: (r.rect[3] - r.rect[1] + 1) * T } : { x: c.x - 160, y: c.y - 160, w: 320, h: 320 };
}
// 侵食の形: コアのまわりの溜まりと、壁ぎわから床へ広がるまだらな溜まり（なめらかな雑音で縁を揺らす）。値が正なら侵食の中、値は内側への深さ(px)の目安
const smooth = (x: number, y: number, k: number) => { // 0〜1 のなめらかな雑音（格子の値をなめらかにつなぐ）
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, k), b = hash(ix + 1, iy, k), c = hash(ix, iy + 1, k), d = hash(ix + 1, iy + 1, k);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
function field(c: EroCore, room: Rect, x: number, y: number) {
  const E = C.CORE.erosion, k = c.team * 10 + c.base, dist = Math.hypot(x - c.x, (y - c.y + 8) / 0.8);
  const n = smooth(x / 40, y / 40, k), n2 = smooth(x / 70, y / 70, k + 9), w = smooth(x / 10, y / 10, k + 5);
  const core = E.pool * (0.8 + 0.5 * n) - dist; // コアのまわり
  const dWall = Math.min(x - room.x, room.x + room.w - x, y - room.y, room.y + room.h - y), near = 1 - dist / E.reach;
  const wall = near > 0 ? E.wall * (2.2 * n2 - 0.9) * near - dWall : -Infinity; // 壁ぎわ（ところどころ途切れる。コアに近い壁ほど厚い）
  return Math.max(core, wall) + (w - 0.5) * 10;
}
// 侵食の範囲（px。描き戻す時・部分転送の矩形に使う）
export function erosionRect(c: EroCore): number[] {
  const room = roomOf(c), m = C.CORE.erosion.reach;
  const x0 = Math.max(room.x, c.x - m), y0 = Math.max(room.y, c.y - m), x1 = Math.min(room.x + room.w, c.x + m), y1 = Math.min(room.y + room.h, c.y + m);
  return [Math.floor(x0 / T) * T, Math.floor(y0 / T) * T, Math.ceil(x1 / T) * T, Math.ceil(y1 / T) * T];
}

// 侵食を描く。clip（px の [x0, y0, x1, y1]）があればその中だけ（壁が壊れて描き直した所へ重ね直す時）
export function paintErosion(g: CanvasRenderingContext2D, cores: EroCore[], clip?: number[]) {
  for (const c of cores) {
    const [rx0, ry0, rx1, ry1] = erosionRect(c), x0 = Math.max(rx0, clip?.[0] ?? -Infinity), y0 = Math.max(ry0, clip?.[1] ?? -Infinity), x1 = Math.min(rx1, clip?.[2] ?? Infinity), y1 = Math.min(ry1, clip?.[3] ?? Infinity);
    if (x1 <= x0 || y1 <= y0) continue;
    const room = roomOf(c), pal = PAL[c.team];
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    for (let y = Math.floor(y0 / P) * P; y < y1; y += P) for (let x = Math.floor(x0 / P) * P; x < x1; x += P) {
      const m = field(c, room, x + 1, y + 1);
      if (m <= 0) continue;
      const h = hash(x, y, 2), dist = Math.hypot(x - c.x, y - c.y);
      if (m < P * 1.5) { g.globalAlpha = 1; g.fillStyle = pal.edge; } // 縁の明るい線
      else if (h < 0.012) { g.globalAlpha = 1; g.fillStyle = '#ffffff'; } // きらめき
      else if (Math.abs(Math.sin(dist / 9 + hash(x >> 3, y >> 3, 3) * 2)) < 0.16) { g.globalAlpha = 0.95; g.fillStyle = pal.vein; } // コアを囲む筋
      else { g.globalAlpha = 0.86; g.fillStyle = pal.body[hash(x >> 2, y >> 2, 4) < 0.18 ? 2 : m > 9 ? 0 : 1]; } // 地（内側は濃く、縁の近くは明るく、ところどころ差し色）
      g.fillRect(x, y, P, P);
    }
    g.globalAlpha = 1;
    g.restore();
  }
}
