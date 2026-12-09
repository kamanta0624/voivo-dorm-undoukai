// コアブレイク: コアの部屋の侵食（仮の絵: 核を中心にした半透明の楕円。本人の素材が来たら shape と paintErosion の塗り方を差し替える）
// マップの絵（canvas）に直接描く: 画像・描画命令を増やさない（render_policy）。コアが壊れたら、main.ts がその範囲を元の部屋へ描き戻す（侵食ごと消える）
import { CONFIG as C } from '../shared/config';
import MAP from '../shared/map.json';

const T = C.TILE, P = 2; // P: 1ドットの大きさ(px)
export type EroCore = { x: number; y: number; team: number; base: number };
type Rect = { x: number; y: number; w: number; h: number };
// 組ごとの色: 地・縁
const PAL = [
  { body: '#e8862e', edge: '#fff0c4' },
  { body: '#2fb878', edge: '#eafff2' },
];

// コアのいる部屋の範囲（px。壁のマスを含む）。侵食はこの中だけ
function roomOf(c: EroCore): Rect {
  const tx = Math.floor(c.x / T), ty = Math.floor(c.y / T);
  const r = (MAP.rooms as { rect: number[]; type: string }[]).filter((q) => q.type !== 'path' && tx >= q.rect[0] && tx <= q.rect[2] && ty >= q.rect[1] && ty <= q.rect[3]).sort((u, v) => (u.rect[2] - u.rect[0]) * (u.rect[3] - u.rect[1]) - (v.rect[2] - v.rect[0]) * (v.rect[3] - v.rect[1]))[0];
  return r ? { x: r.rect[0] * T, y: r.rect[1] * T, w: (r.rect[2] - r.rect[0] + 1) * T, h: (r.rect[3] - r.rect[1] + 1) * T } : { x: c.x - 160, y: c.y - 160, w: 320, h: 320 };
}
// 侵食の範囲（px。描き戻す時・部分転送の矩形に使う）＝コアの部屋
export function erosionRect(c: EroCore): number[] {
  const r = roomOf(c);
  return [r.x, r.y, r.x + r.w, r.y + r.h];
}

// 形（仮。本人が素材を探している間のプレースホルダー）: 核を中心にした楕円1つ。内側かどうかの表をドットの格子（P px）で持つ
type Shape = { w: number; h: number; mask: Uint8Array };
const cache = new Map<string, Shape>();
function shape(c: EroCore): Shape {
  const key = `${c.team}:${c.base}:${c.x}:${c.y}`, hit = cache.get(key);
  if (hit) return hit;
  const room = roomOf(c), r = C.CORE.erosion.r, w = Math.ceil(room.w / P), h = Math.ceil(room.h / P), mask = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = room.x + i * P + 1, y = room.y + j * P + 1; if (Math.hypot(x - c.x, (y - c.y - 6) / 0.75) < r) mask[j * w + i] = 1; }
  const out = { w, h, mask };
  cache.set(key, out);
  return out;
}

// 侵食を描く。clip（px の [x0, y0, x1, y1]）があればその中だけ（壁が壊れて描き直した所へ重ね直す時）
export function paintErosion(g: CanvasRenderingContext2D, cores: EroCore[], clip?: number[]) {
  for (const c of cores) {
    const room = roomOf(c), s = shape(c), pal = PAL[c.team];
    const x0 = Math.max(room.x, clip?.[0] ?? -Infinity), y0 = Math.max(room.y, clip?.[1] ?? -Infinity), x1 = Math.min(room.x + room.w, clip?.[2] ?? Infinity), y1 = Math.min(room.y + room.h, clip?.[3] ?? Infinity);
    if (x1 <= x0 || y1 <= y0) continue;
    g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
    const on = (i: number, j: number) => i >= 0 && j >= 0 && i < s.w && j < s.h && s.mask[j * s.w + i] === 1;
    for (let j = Math.max(0, Math.floor((y0 - room.y) / P)); j < Math.min(s.h, Math.ceil((y1 - room.y) / P)); j++) for (let i = Math.max(0, Math.floor((x0 - room.x) / P)); i < Math.min(s.w, Math.ceil((x1 - room.x) / P)); i++) {
      if (!on(i, j)) continue;
      const edge = !on(i - 1, j) || !on(i + 1, j) || !on(i, j - 1) || !on(i, j + 1);
      g.globalAlpha = edge ? 1 : 0.55; g.fillStyle = edge ? pal.edge : pal.body; // 縁は明るい線、中は半透明
      g.fillRect(room.x + i * P, room.y + j * P, P, P);
    }
    g.globalAlpha = 1;
    g.restore();
  }
}
