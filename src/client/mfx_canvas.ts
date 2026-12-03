// モダンのスロットの演出（リーチ・全回転）を Phaser の canvas に描く（mfxarea1・62）。見た目は slot_modern_fx.ts の reach（DOM）と同じ位置・大きさ・動き
// 範囲は霧と同じ視界のマスク（反転）で切り抜く: 通常の演出は「視界＋キルログ域」の外、特別な演出（fishSp）は視界の外。DOM のマスク（SVG）の作り直しは無くした
// 試合だけで使う。slot.html は今の DOM（slot_modern_fx.ts の reach）のまま
import Phaser from 'phaser';
import { CONFIG as C } from '../shared/config';

const M = C.SLOT_MODERN, W = C.VIEW_W, H = C.VIEW_H, STEP = 1000 / 6; // STEP: 歩きのコマの切り替え（DOM の mfxwalk と同じ 1/6 秒）
const RB = ['#f33', '#fd3', '#3f6', '#3cf', '#a3f', '#f33']; // 全回転の「!!」の虹（DOM の linear-gradient と同じ色）
// CSS の keyframes（線形）: [割合, opacity] の点の間を線形に
const kf = (pts: number[][], p: number) => { for (let i = 1; i < pts.length; i++) if (p <= pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return b === a ? y : x + ((y - x) * (p - a)) / (b - a); } return pts[pts.length - 1][1]; };
const RB_KF = [null, [[0, 0], [0.25, 1], [0.75, 1], [0.7501, 0], [1, 0]], [[0, 0], [0.25, 0], [0.5, 1], [0.75, 1], [0.7501, 0], [1, 0]], [[0, 0], [0.5, 0], [0.75, 1], [1, 0]]]; // mfxrb1〜3
const easeOut = (p: number) => { const bz = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t; let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2; if (bz(t, 0, 0.58) < p) lo = t; else hi = t; } return bz((lo + hi) / 2, 0, 1); }; // CSS の ease-out（cubic-bezier(0,0,.58,1)）

type Item = { objs: Phaser.GameObjects.GameObject[]; upd(now: number): boolean; act: string }; // upd: false を返したら消す。act: 演出の種類（rb＝全回転）

export class MfxCanvas {
  items: Item[] = [];
  layN: Phaser.GameObjects.Layer; layS: Phaser.GameObjects.Layer; // 通常・特別の演出の層。マスクは層に1回だけ付ける（絵ごとに付けると、絵ごとに視界の形を描き直して draw が増える）
  constructor(public scene: Phaser.Scene, maskN: Phaser.Display.Masks.GeometryMask, maskS: Phaser.Display.Masks.GeometryMask, public depth: number) {
    this.layN = scene.add.layer().setDepth(depth).setMask(maskN);
    this.layS = scene.add.layer().setDepth(depth).setMask(maskS);
  }

  active() { return this.items.length > 0; }
  // 歩くドット: walk1 と walk2 を 1/6 秒ごとに切り替える（ph: 半コマずらす）。left・top・w・h は論理解像度（DOM の .mfx-w と同じ箱）
  private walker(k: string, left: number, top: number, w: number, h: number, ph: boolean, sp: boolean, flip = false) {
    const im = this.scene.make.image({ x: left, y: top, key: `${k}_walk1` }, false).setOrigin(0).setDisplaySize(w, h).setScrollFactor(0).setFlipX(flip); (sp ? this.layS : this.layN).add(im);
    return { im, frame: (now: number, t0: number) => { const f = (Math.floor((now - t0) / STEP) + (ph ? 1 : 0)) % 2 ? `${k}_walk2` : `${k}_walk1`; if (im.texture.key !== f) im.setTexture(f); } };
  }
  private add(objs: Phaser.GameObjects.GameObject[], upd: (now: number) => boolean, act: string) {
    this.items.push({ objs, upd: (now) => { const ok = upd(now); if (!ok) objs.forEach((o) => o.destroy()); return ok; }, act });
    this.mark();
  }
  private mark() { (window as any).mfxActs = this.items.map((it) => it.act); } // 出ている演出（perfgate の場面の目印）

  // リーチ演出（sec 秒）。char: リーチの絵柄のキャラ。win: 当否。chars: 魚群のキャラ（陣営のプレイヤー）。rb: 全回転（7）の代わりのちびキャラ（「!!」を虹色に）
  reach(act: string, char: string, sec: number, win: boolean, chars: string[], rb = false) {
    const t0 = performance.now(), end = t0 + sec * 1000;
    if (act === 'chibi') { // ちびキャラ: 左下の隅をトコトコ歩いて、止まって何かを見つける
      const w = this.walker(char, -34, H - 44, 32, 42, false, false, true), walk = sec * 0.6 * 1000, objs: Phaser.GameObjects.GameObject[] = [w.im];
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
    } else if (act === 'fish') { // 魚群: 陣営のキャラの群れが下の端を横切る
      const F = M.fish, ws = Array.from({ length: F.n }, (_, i) => this.walker(chars[i % chars.length], W + i * F.gap, H - 42 - (i % 2) * 10, 32, 42, i % 2 === 1, false));
      this.add(ws.map((x) => x.im), (now) => { if (now >= end) return false; const p = (now - t0) / 1000; ws.forEach((x, i) => { x.im.x = W + i * F.gap - F.speed * p; x.frame(now, t0); }); return true; }, 'fish');
    } else if (act === 'fishSp') { // 特別な魚群（special）: 大きな群れが画面全体の視界外（上下2列）を横切る
      const F = M.fishSp, sz = [32 * F.scale, 42 * F.scale];
      const ws = F.rows.flatMap((y, r) => Array.from({ length: F.n }, (_, i) => ({ i, r, ...this.walker(chars[(i + r) % chars.length], 0, y - sz[1] / 2 + (i % 2) * 8, sz[0], sz[1], i % 2 === 1, true, r === 1) })));
      this.add(ws.map((x) => x.im), (now) => { if (now >= end) return false; const p = (now - t0) / 1000; ws.forEach((x) => { x.im.x = x.r ? -sz[0] - x.i * F.gap + F.speed * p : W + x.i * F.gap - F.speed * p; x.frame(now, t0); }); return true; }, 'fishSp');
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
  clear() { for (const it of this.items) it.objs.forEach((o) => o.destroy()); this.items = []; this.mark(); }
}
