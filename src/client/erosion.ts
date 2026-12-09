// コアブレイク: コアの部屋の侵食。忘れられた物（コアの影）を核に結晶化し、そこから床と壁へ結晶の根を張り、根どうしを蜘蛛の巣のような細い筋がつなぎ、近くの結晶と融合して一塊になっている（全部が核とつながる）
// マップの絵（canvas）に直接描く: 画像・描画命令を増やさない（render_policy）。コアが壊れたら、main.ts がその範囲を元の部屋へ描き戻す（根ごと消える）。形はコアの組・番号から決まる（毎回同じ）
import { CONFIG as C } from '../shared/config';
import MAP from '../shared/map.json';

const T = C.TILE, P = 2; // P: 1ドットの大きさ(px)
export type EroCore = { x: number; y: number; team: number; base: number };
type Rect = { x: number; y: number; w: number; h: number };
// 組ごとの色: 地・明るい面・縁
const PAL = [
  { body: '#e8862e', lite: '#ffc27a', edge: '#fff0c4' },
  { body: '#2fb878', lite: '#8af0c4', edge: '#eafff2' },
];
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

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

// 形: 核のまわりの融合した塊・根（核から壁まで。途中で枝分かれ）・根どうしをつなぐ筋（蜘蛛の巣）・根の分かれ目と先の小さな結晶
type Shape = { w: number; h: number; mask: Uint8Array; gems: number[][] };
const cache = new Map<string, Shape>();
function shape(c: EroCore): Shape {
  const key = `${c.team}:${c.base}:${c.x}:${c.y}`, hit = cache.get(key);
  if (hit) return hit;
  const room = roomOf(c), E = C.CORE.erosion, R = rng(c.team * 100 + c.base * 7 + 3), gems: number[][] = [];
  const inside = (x: number, y: number) => x > room.x + 4 && x < room.x + room.w - 4 && y > room.y + 4 && y < room.y + room.h - 4;
  const roots: number[][][] = [], lines: number[][][] = []; // 根ごとの点の並び（核から）・描く線（根と枝）
  const grow = (x: number, y: number, a: number, len: number, w0: number, depth: number) => {
    const pts: number[][] = [[x, y, w0]];
    for (let d = 0; d < len; d += 8) {
      a += (R() - 0.5) * 0.45; const nx = x + Math.cos(a) * 8, ny = y + Math.sin(a) * 8 * 0.8; // 0.8: 見下ろしの奥行き
      if (!inside(nx, ny)) { // 壁に着いたら壁づたいに少し這う
        const along = Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) ? [0, Math.sign(Math.sin(a) || 1)] : [Math.sign(Math.cos(a) || 1), 0];
        for (let k = 0; k < 4 + R() * 5; k++) { x += along[0] * 8; y += along[1] * 8; if (!inside(x, y)) break; pts.push([x, y, Math.max(1.5, w0 * 0.3)]); }
        break;
      }
      x = nx; y = ny; pts.push([x, y, Math.max(1.5, w0 * (1 - d / len))]);
      if (depth < 1 && d > len * 0.3 && d < len * 0.7 && R() < 0.06) { const s = R() < 0.5 ? -1 : 1; gems.push([x, y, 6 + R() * 3]); grow(x, y, a + s * (0.5 + R() * 0.4), (len - d) * 0.6, w0 * (1 - d / len) * 0.8, depth + 1); }
    }
    gems.push([pts[pts.length - 1][0], pts[pts.length - 1][1], 5 + R() * 4]);
    lines.push(pts); if (depth === 0) roots.push(pts);
  };
  const strands: number[][][] = [];
  const cx = c.x, cy = c.y + 6;
  for (let i = 0; i < E.roots; i++) grow(cx, cy, (i / E.roots) * Math.PI * 2 + (R() - 0.5) * 0.5, E.len * (0.75 + R() * 0.5), E.root, 0);
  for (const r of E.web) for (let i = 0; i < roots.length; i++) { // 蜘蛛の巣: 隣の根の、核から同じくらいの所どうしを、少し核の側へたわませてつなぐ
    const at = (pts: number[][]) => pts.find((p) => Math.hypot(p[0] - cx, p[1] - cy) >= r), p = at(roots[i]), q = at(roots[(i + 1) % roots.length]);
    if (!p || !q || Math.hypot(p[0] - q[0], p[1] - q[1]) > r * 1.6) continue;
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    strands.push([p, [mx + (cx - mx) * 0.15, my + (cy - my) * 0.15], q]);
    gems.push([p[0], p[1], 4 + R() * 3]);
  }
  // 形をドットの格子（P px）に描いて、内側かどうかの表を作る
  const w = Math.ceil(room.w / P), h = Math.ceil(room.h / P), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!;
  g.scale(1 / P, 1 / P); g.translate(-room.x, -room.y); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#000';
  g.beginPath(); g.ellipse(cx, cy, E.base, E.base * 0.75, 0, 0, Math.PI * 2); g.fill(); // 核のまわりの融合した塊
  for (const pts of lines) for (let k = 1; k < pts.length; k++) { g.lineWidth = pts[k][2] * 2; g.beginPath(); g.moveTo(pts[k - 1][0], pts[k - 1][1]); g.lineTo(pts[k][0], pts[k][1]); g.stroke(); }
  g.lineWidth = E.strand;
  for (const [p, m, q] of strands) { g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(m[0], m[1], q[0], q[1]); g.stroke(); }
  for (const [x, y, s] of gems) { g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); } // 小さな結晶の足もと（根と融合）
  const d = g.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  const out = { w, h, mask, gems };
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
      g.globalAlpha = edge ? 1 : 0.9; g.fillStyle = edge ? pal.edge : !on(i - 2, j - 2) ? pal.lite : pal.body; // 縁は明るい線、左上の面は明るく
      g.fillRect(room.x + i * P, room.y + j * P, P, P);
    }
    g.globalAlpha = 1;
    for (const [x, y, z] of s.gems) { // 小さな結晶（細長いひし形。左半分を明るく）
      g.fillStyle = pal.body; g.beginPath(); g.moveTo(x, y - z * 1.8); g.lineTo(x + z * 0.6, y - z * 0.5); g.lineTo(x, y + z * 0.3); g.lineTo(x - z * 0.6, y - z * 0.5); g.fill();
      g.fillStyle = pal.lite; g.beginPath(); g.moveTo(x, y - z * 1.8); g.lineTo(x, y + z * 0.3); g.lineTo(x - z * 0.6, y - z * 0.5); g.fill();
    }
    g.restore();
  }
}
