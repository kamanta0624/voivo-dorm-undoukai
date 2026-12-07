// 満別花丸: 通常攻撃はハンマー（role1）。ピンポンダッシュ（swap1: ビィのオーバードライブの絵から。加速中は足元に光の輪、残像（おとり）は花丸のドットを水色で半透明に、当てた所に爆発の色の輪）
import type Phaser from 'phaser';
import type { ClientSkill } from './index';
import { CONFIG as C } from '../../shared/config';

const decoys = new Map<number, { im: Phaser.GameObjects.Image; seen: number }>(); // 残像の id → 表示中の画像
// 通常攻撃のハンマー（role1）: 円の中心（cx・cy）の真上から振り下ろし、叩いた所に衝撃の輪と土煙。仮の絵（図形）
const HAMMER = { ms: 360, hit: 0.4, up: 44, head: [18, 11], handle: 26 }; // 長さ（ms）・振り下ろしが当たる経過（0→1）・振り上げの高さ・頭の幅×高さ・柄の長さ
const skill: ClientSkill = {
  fx: {
    hammer: {
      ms: HAMMER.ms,
      draw(g, f, _time, k) {
        const cx = f.cx ?? f.x, cy = f.cy ?? f.y, R = f.cr ?? 30, H = HAMMER;
        if (k < H.hit) { // 振り下ろし: 柄の根元を軸に、上から円の中心へ回る
          const u = k / H.hit, ang = -Math.PI / 2 + (Math.PI / 2) * u * u, bx = cx - Math.cos(ang) * H.handle * 0.2, by = cy - H.up * (1 - u * u) - 6;
          const hx = bx + Math.cos(ang) * H.handle, hy = by + Math.sin(ang) * H.handle + H.up * (1 - u * u) * 0;
          g.lineStyle(4, 0x8a5a2b, 1).lineBetween(bx, by, hx, hy);
          g.fillStyle(0x9aa3ad, 1).fillRect(hx - H.head[0] / 2, hy - H.head[1] / 2, H.head[0], H.head[1]).lineStyle(2, 0x3a3f45, 1).strokeRect(hx - H.head[0] / 2, hy - H.head[1] / 2, H.head[0], H.head[1]);
          return;
        }
        const u = (k - H.hit) / (1 - H.hit); // 叩いた後: 頭が残り、衝撃の輪が円の大きさまで広がって消える
        g.fillStyle(0x9aa3ad, 1 - u).fillRect(cx - H.head[0] / 2, cy - H.head[1] - 2, H.head[0], H.head[1]);
        g.fillStyle(0xffe9a8, 0.35 * (1 - u)).fillCircle(cx, cy, R * (0.5 + 0.5 * u)).lineStyle(3, 0xffffff, 0.9 * (1 - u)).strokeCircle(cx, cy, R * (0.6 + 0.4 * u));
        for (let i = 0; i < 6; i++) { const b = (i / 6) * Math.PI * 2, d = R * (0.4 + 0.7 * u); g.fillStyle(0xc8b08a, 0.8 * (1 - u)).fillCircle(cx + Math.cos(b) * d, cy + Math.sin(b) * d * 0.5, 3 * (1 - u * 0.5)); } // 土煙
      },
    },
  },
  status: {
    overload: {
      mark(g, { x, y, time }) {
        const k = 0.5 + 0.5 * Math.sin(time / 60);
        g.lineStyle(2, 0x9ad0ff, 0.6 + 0.4 * k).strokeEllipse(x, y, 26 + 4 * k, 10 + 2 * k);
      },
    },
  },
  ents: {
    // 残像: 置いた位置に花丸のドット（向きは置いたときの向き）。消えたら frame で片付ける
    biiDecoy: {
      layer: 'ground',
      draw(g, e, time) {
        let d = decoys.get(e.id);
        if (!d) {
          const im = g.scene.add.image(e.x, e.y, 'hanamaru_walk1').setOrigin(0.5, 0.85).setScale(C.DOT_SCALE).setFlipX(Math.cos(e.a) > 0.01).setAlpha(0.55).setTintFill(0x9ad0ff).setDepth(10 + e.y / 10000 - 0.0001);
          decoys.set(e.id, (d = { im, seen: time }));
        }
        d.seen = time;
        d.im.setPosition(Math.round(e.x), Math.round(e.y));
      },
    },
  },
  // 見えなくなった（消えた・視界の外）残像の画像を消す
  frame(_g, time) {
    for (const [id, d] of decoys) if (time - d.seen > 100) { d.im.destroy(); decoys.delete(id); }
  },
  colors: { boom: 0xff8040 },
};
export default skill;
