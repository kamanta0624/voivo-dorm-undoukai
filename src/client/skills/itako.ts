// 東北イタコ: 狐火（ヒトダマ風の火の玉。キツネの絵の代わりの仮置き）。通常攻撃（キツネ）は赤い火の玉が前方へ飛び出す（fb1130 N8）
import type Phaser from 'phaser';
import type { ClientSkill } from './index';
import { CONFIG as C } from '../../shared/config';

const BLUE = { core: 0xe8f6ff, flame: 0x7fc8ff, glow: 0x4a7dff }; // 技の狐火
const RED = { core: 0xfff2c8, flame: 0xff6a3a, glow: 0xff2a10 }; // 通常攻撃の火の玉（fb1130 N8）
const AA_R = 6 * 1.3; // 通常攻撃の火の玉の半径（元は 6。案: 6×1.3・6×1.6。本人が選ぶ）
// ヒトダマ: 丸い芯と、進む向きと逆へ揺れながら伸びる炎の尾。a: 尾の向き（尾は a の方向へ伸びる）
function hitodama(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number, a: number, time: number, al = 1, c = BLUE) {
  const { core: CORE, flame: FLAME, glow: GLOW } = c;
  const w = Math.sin(time / 90 + x * 0.05) * 0.35;
  for (let i = 4; i >= 1; i--) { // 尾: 先ほど細く薄い
    const d = (i / 4) * r * 2.2, b = a + w * (i / 4);
    g.fillStyle(FLAME, 0.22 * al * (1 - i / 5)).fillCircle(x + Math.cos(b) * d, y + Math.sin(b) * d, r * (1 - i / 6));
  }
  g.fillStyle(GLOW, 0.25 * al).fillCircle(x, y, r * 1.5);
  g.fillStyle(FLAME, 0.85 * al).fillCircle(x, y, r);
  g.fillStyle(CORE, al).fillCircle(x - r * 0.2, y - r * 0.2, r * 0.55);
}

const skill: ClientSkill = {
  ents: {
    foxfire: {
      layer: 'fx',
      // 回っている間は尾を上へ、ホーミング中は進む向きと逆へ。座標は体の高さ（サーバーの当たりと同じ位置に描く）
      draw(g, e, time) { hitodama(g, e.x, e.y, e.r, e.a ? e.a + Math.PI : -Math.PI / 2, time); },
    },
  },
  fx: {
    // 通常攻撃: 赤い火の玉が前方の射程まで飛び出して消える。敵に当たった時（hits: 当たった所）は、いちばん近い当たった所まで飛んで軽く弾ける
    kitsune: {
      ms: C.SLASH_MS * 1.5,
      draw(g, f, time, k) {
        const sx = f.x, sy = f.y - 8, h = (f.hits as number[][] | undefined)?.reduce((m, q) => (Math.hypot(q[0] - sx, q[1] - sy) < Math.hypot(m[0] - sx, m[1] - sy) ? q : m));
        const end = h ? Math.hypot(h[0] - sx, h[1] - sy) : f.r, d = f.r * k * 1.6, a = h ? Math.atan2(h[1] - sy, h[0] - sx) : f.a; // 当たった時は、当たった所へ向かって飛ぶ
        if (!h || d < end) { const dd = Math.min(d, end); hitodama(g, sx + Math.cos(a) * dd, sy + Math.sin(a) * dd, AA_R, a + Math.PI, time, h ? 1 : 1 - k * 0.8, RED); return; }
        // 弾ける: 当たった所から火の粉が8つ、まわりへ散って消える（当たってからの進み u: 0→1）
        const k0 = end / (f.r * 1.6), u = Math.min(1, (k - k0) / Math.max(0.05, 1 - k0)), al = 1 - u;
        g.fillStyle(RED.glow, 0.35 * al).fillCircle(h[0], h[1], AA_R * (1 + u));
        g.fillStyle(RED.flame, 0.8 * al).fillCircle(h[0], h[1], AA_R * (1 - u * 0.7));
        for (let i = 0; i < 8; i++) {
          const b = a + (i / 8) * Math.PI * 2, rr = AA_R * (0.6 + u * 2.2);
          g.fillStyle(i % 2 ? RED.core : RED.flame, al).fillCircle(h[0] + Math.cos(b) * rr, h[1] + Math.sin(b) * rr, AA_R * 0.28 * (1 - u * 0.5));
        }
      },
    },
  },
};
export default skill;
