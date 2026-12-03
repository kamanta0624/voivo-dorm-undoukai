// 猫使ビィ（tune9b で作り直し）: 分身はビィのドットを水色で半透明に（向きは技の向き）。攻撃の輪はサーバーの aura（boom の色）
import type Phaser from 'phaser';
import type { ClientSkill } from './index';
import { CONFIG as C } from '../../shared/config';

const clones = new Map<number, { im: Phaser.GameObjects.Image; seen: number }>(); // 分身の id → 表示中の画像
const skill: ClientSkill = {
  ents: {
    biiClone: {
      layer: 'ground',
      draw(g, e, time) {
        let d = clones.get(e.id);
        if (!d) {
          const im = g.scene.add.image(e.x, e.y, 'bii_walk1').setOrigin(0.5, 0.85).setScale(C.DOT_SCALE).setFlipX(Math.cos(e.a) > 0.01).setAlpha(0.7).setTintFill(0x9ad0ff);
          clones.set(e.id, (d = { im, seen: time }));
        }
        d.seen = time;
        d.im.setPosition(Math.round(e.x), Math.round(e.y)).setDepth(10 + e.y / 10000 - 0.0001);
      },
    },
  },
  // 見えなくなった（消えた・視界の外）分身の画像を消す
  frame(_g, time) {
    for (const [id, d] of clones) if (time - d.seen > 100) { d.im.destroy(); clones.delete(id); }
  },
  colors: { boom: 0xff8040 },
};
export default skill;
