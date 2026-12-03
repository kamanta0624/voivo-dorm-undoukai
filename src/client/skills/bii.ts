// 猫使ビィ（tune9b で作り直し）: 分身はビィのドットを水色で半透明に（向きは分身が出た時に決めた進む向き）。攻撃の輪はサーバーの aura（boom の色）
import type Phaser from 'phaser';
import type { ClientSkill } from './index';
import { CONFIG as C } from '../../shared/config';
import { CHARS, moveWalls } from '../../shared/chars';
import { moveBody } from '../../shared/geom';

const B = CHARS.bii.skill;
let ghost: { im: Phaser.GameObjects.Image; seen: number } | null = null; // 構えの影（1つを使い回す）
const clones = new Map<number, { im: Phaser.GameObjects.Image; seen: number }>(); // 分身の id → 表示中の画像
const skill: ClientSkill = {
  ents: {
    biiClone: {
      layer: 'ground',
      eye: () => B.step, // 分身の視界（bii3。サーバーの eye と同じ）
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
  // 構えの影（bii3）: 矢印を出している間、1体目が出る所（サーバーの use と同じ計算: 矢印の向きへ ahead px・壁の手前まで）に分身の影。本人の画面だけ
  aim(g, { me, a, walls, time }) {
    const q = moveBody(me.x, me.y, Math.cos(a) * B.ahead, Math.sin(a) * B.ahead, C.PLAYER_RADIUS, moveWalls('bii', walls), false);
    if (!ghost || !ghost.im.scene) ghost = { im: g.scene.add.image(0, 0, 'bii_walk1').setOrigin(0.5, 0.85).setScale(C.DOT_SCALE).setAlpha(0.35).setTintFill(0x9ad0ff), seen: time };
    ghost.seen = time;
    ghost.im.setVisible(true).setPosition(Math.round(q.x), Math.round(q.y)).setFlipX(Math.cos(a) > 0.01).setDepth(10 + q.y / 10000 - 0.0001);
  },
  // 見えなくなった（消えた・視界の外）分身の画像を消す。構えをやめたら影を隠す
  frame(_g, time) {
    for (const [id, d] of clones) if (time - d.seen > 100) { d.im.destroy(); clones.delete(id); }
    if (ghost && time - ghost.seen > 50) ghost.im.setVisible(false);
  },
  colors: { boom: 0xff8040 },
};
export default skill;
