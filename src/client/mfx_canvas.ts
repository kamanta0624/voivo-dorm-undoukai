// モダンのスロットの演出（リーチ・全回転）を Phaser の canvas に描く（mfxarea1・62）。見た目は slot_modern_fx.ts の reach（DOM）と同じ位置・大きさ・動き
// 範囲は霧と同じ視界のマスク（反転）で切り抜く（視界の外。ちびキャラは画面の下にしか出ないのでキルログ域とは重ならない。62-3 A）。DOM のマスク（SVG）の作り直しは無くした
// 魚群（fish・fishSp）は窓全体の演出専用 canvas（gyogun.ts。gyogun2）に描く。ここでは出ている演出の一覧（mfxActs）と消す時だけ受け持つ
// 試合だけで使う。slot.html は今の DOM（slot_modern_fx.ts の reach）のまま
import Phaser from 'phaser';
import { CONFIG as C } from '../shared/config';
import { Gyogun } from './gyogun';

const H = C.VIEW_H, STEP = 1000 / 6; // STEP: 歩きのコマの切り替え（DOM の mfxwalk と同じ 1/6 秒）
const RB = ['#f33', '#fd3', '#3f6', '#3cf', '#a3f', '#f33']; // 全回転の「!!」の虹（DOM の linear-gradient と同じ色）
// CSS の keyframes（線形）: [割合, opacity] の点の間を線形に
const kf = (pts: number[][], p: number) => { for (let i = 1; i < pts.length; i++) if (p <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return b === a ? y : x + ((y - x) * (p - a)) / (b - a); } return pts[pts.length - 1][1]; };
const RB_KF = [null, [[0, 0], [0.25, 1], [0.75, 1], [0.7501, 0], [1, 0]], [[0, 0], [0.25, 0], [0.5, 1], [0.75, 1], [0.7501, 0], [1, 0]], [[0, 0], [0.5, 0], [0.75, 1], [1, 0]]]; // mfxrb1〜3
const easeOut = (p: number) => { const bz = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t; let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2; if (bz(t, 0, 0.58) < p) lo = t; else hi = t; } return bz((lo + hi) / 2, 0, 1); }; // CSS の ease-out（cubic-bezier(0,0,.58,1)）

type Item = { objs: Phaser.GameObjects.GameObject[]; upd(now: number): boolean; act: string }; // upd: false を返したら消す。act: 演出の種類（rb＝全回転）

export class MfxCanvas {
  items: Item[] = [];
  layN: Phaser.GameObjects.Layer; // 演出の層。マスクは霧と同じ物を層に1回だけ付ける（同じマスクが続くと Phaser は掛け直さず、霧と一緒に描くので drawcall が増えない）
  constructor(public scene: Phaser.Scene, mask: Phaser.Display.Masks.GeometryMask, public depth: number, public gy: Gyogun) {
    this.layN = scene.add.layer().setDepth(depth).setMask(mask);
  }

  active() { return this.items.length > 0; }
  // 歩くドット: walk1 と walk2 を 1/6 秒ごとに切り替える（ph: 半コマずらす）。left・top・w・h は論理解像度（DOM の .mfx-w と同じ箱）
  private walker(k: string, left: number, top: number, w: number, h: number, ph: boolean, flip = false) {
    const im = this.scene.make.image({ x: left, y: top, key: `${k}_walk1` }, false).setOrigin(0).setDisplaySize(w, h).setScrollFactor(0).setFlipX(flip); this.layN.add(im);
    return { im, frame: (now: number, t0: number) => { const f = (Math.floor((now - t0) / STEP) + (ph ? 1 : 0)) % 2 ? `${k}_walk2` : `${k}_walk1`; if (im.texture.key !== f) im.setTexture(f); } };
  }
  private add(objs: Phaser.GameObjects.GameObject[], upd: (now: number) => boolean, act: string) {
    this.items.push({ objs, upd: (now) => { const ok = upd(now); if (!ok) objs.forEach((o) => o.destroy()); return ok; }, act });
    this.mark();
  }
  private mark() { (window as any).mfxActs = this.items.map((it) => it.act); } // 出ている演出（perfgate の場面の目印）

  // リーチ演出（sec 秒）。char: リーチの絵柄のキャラ。win: 当否。chars: 魚群のキャラ（陣営のプレイヤー）。rb: 全回転（7）の代わりのちびキャラ（「!!」を虹色に）。one: 1人だけの魚群のキャラ（サーバーの fishOne）
  // box・zoom: 魚群を描くゲーム画面の位置（CSS px）と論理 px → CSS px の倍率
  reach(act: string, char: string, sec: number, win: boolean, chars: string[], rb = false, one: string | null = null, box?: { left: number; top: number; width: number; height: number }, zoom = 1) {
    const t0 = performance.now();
    if (act === 'chibi') { // ちびキャラ: 左下の隅をトコトコ歩いて、止まって何かを見つける
      const w = this.walker(char, -34, H - 44, 32, 42, false, true), walk = sec * 0.6 * 1000, objs: Phaser.GameObjects.GameObject[] = [w.im];
      let stopAt = 0, bang: Phaser.GameObjects.Text[] = [];
      this.add(objs, (now) => {
        const p = now - t0;
        if (!stopAt) {
          if (p < walk) { w.im.x = -34 + (60 * p) / walk; w.frame(now, t0); return true; }
          stopAt = now; w.im.x = -34 + 60; w.im.setTexture(`${char}_${win ? 'banzai' : 'idle'}`);
          bang = this.bang(rb ? '!!' : win ? '!!' : '?', rb ? null : win ? '#ffd700' : '#bbb', rb); objs.push(...bang);
        }
        const q = now - stopAt;
        if (q >= sec * 1000) return false;
        this.bangStep(bang, q, rb);
        return true;
      }, rb ? 'rb' : 'chibi');
    } else if ((act === 'fish' || act === 'fishSp') && box) { // 魚群（gyogun2）: 陣営のキャラ（1人だけの魚群はそのキャラ）の群れが窓の端から端まで横切る。特別な魚群（fishSp）も見た目は同じ（Q4 の推し）
      this.gy.stop(); this.items = this.items.filter((it) => it.act !== 'fish' && it.act !== 'fishSp');
      this.gy.start(one ? [one] : chars, t0, box, zoom);
      this.add([], (now) => this.gy.alive(now), act);
    }
    // plain（リーチのみ）は HUD の「リーチ！」だけ
  }
  allSpinFx(char: string, sec: number, chars: string[]) { this.reach('chibi', char, sec, true, chars, true); }

  // 「!!」「?」（DOM の .mfx-bang と同じ: 太字16px・黒の縁取り、左上 (30, H−64)、出る時に 2.5倍→1倍・透明→不透明を0.3秒）。虹は4枚重ね（色を1/4周ずつずらし、上の3枚の opacity で流す）
  private bang(text: string, color: string | null, rb: boolean) {
    const n = rb ? 4 : 1, ts: Phaser.GameObjects.Text[] = [];
    for (let j = 0; j < n; j++) {
      const t = this.scene.make.text({ x: 0, y: 0, text, style: { fontFamily: 'sans-serif', fontStyle: '900', fontSize: '16px', color: color ?? '#fff', stroke: '#000', strokeThickness: 1.2 } }, false).setScrollFactor(0); this.layN.add(t); // 層の中は足した順に描く（虹の4枚は後のものが上）
      if (rb) { // 幅 Tw の文字に、幅 2Tw の虹（繰り返し）を位置 p（0・150・100・50%）で敷く
        const Tw = t.width, off = [0, 1.5, 1, 0.5][j] * Tw, g = t.context.createLinearGradient(-off, 0, -off + 4 * Tw, 0);
        for (let k = 0; k < 2; k++) RB.forEach((c, i) => g.addColorStop(Math.min(1, (k * 5 + i) / 10), c));
        t.setFill(g);
      }
      t.setOrigin(0.5).setPosition(30 + t.width / 2, H - 64 + t.height / 2);
      ts.push(t);
    }
    return ts;
  }
  private bangStep(ts: Phaser.GameObjects.Text[], q: number, rb: boolean) {
    const p = Math.min(1, q / 300), e = easeOut(p), s = 2.5 + (1 - 2.5) * e;
    ts.forEach((t, j) => { t.setScale(s); t.setAlpha(e * (rb && j ? kf(RB_KF[j]!, (q % 800) / 800) : 1)); });
  }

  // 毎フレーム: 動かす・時間が来たら消す
  update(now: number) {
    if (!this.items.length) return;
    const n = this.items.length;
    this.items = this.items.filter((it) => it.upd(now));
    if (this.items.length !== n) this.mark();
  }
  clear() { for (const it of this.items) it.objs.forEach((o) => o.destroy()); this.items = []; this.gy.stop(); this.mark(); }
}
