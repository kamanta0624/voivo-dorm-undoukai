// 魚群（gyogun2。見た目は gyogun1 の試作 v4）: キャラの群れが窓の端から端まで横切る。窓全体の演出専用 canvas に描く（ゲーム画面より手前、余白の立ち絵・反対側の枠・HUD より奥。並びは main.ts）
// 描く範囲（G6・G8・G12・G14）: 余白の全部＋ゲーム画面の中のチームの共有視界（霧と同じ形）の外（床・壁を含む）。抜くのは共有視界・HUD・ボタン・ミニマップ。字幕・キルログ域・バフ欄は出ている時だけ（大きさが 0 の時は抜かない）
// 表示類の位置は ResizeObserver の中だけで測る（演出の間だけ見る。毎フレーム読まない。render_policy 9）。出ていない間は canvas を消す（display:none）
import { CONFIG as C } from '../shared/config';

const G = C.GYOGUN; // 表示: 最初から埋まった群れを横に流し、fadeIn 秒で出て fadeOut 秒で消える（計 dur 秒）
const DOT = (k: string, f: string) => `assets/gen/dot/${k}/${f}.png`;
const HUD = '.bar, .timer, .tk, .tk .tv, .roster, .me, .buffs, .kills, .skill, .tb, .mm, .cmsub, .notes, .fever'; // #fx の中の表示類（.mm はミニマップの絵の上の DOM。.cmsub は字幕。.tk .tv は善悪ゲージの外に出る「反省中」の文）
const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
type Box = { left: number; top: number; width: number; height: number };
type View = { box: Box; zoom: number; wx: number; wy: number; polys: { x: number; y: number }[][] | null }; // box: ゲーム画面（CSS px）、zoom: 論理 px → CSS px、wx・wy・polys: カメラの左上（ワールド）と共有視界（ワールド。null は霧なし）

export class Gyogun {
  cv = document.createElement('canvas'); g = this.cv.getContext('2d')!;
  imgs = new Map<string, HTMLImageElement>();
  run: { t0: number; chars: string[]; w: number; h: number; vw: number; gap: number; out: { x: number; y: number; c: string; ph: number }[] } | null = null;
  rects: Box[] | null = null; // 表示類の位置（CSS px）。測るまで null
  ro = new ResizeObserver(() => { this.rects = [...this.hud].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0); });
  hud: HTMLElement[] = [];
  constructor(public fx: HTMLElement) { this.cv.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;display:none'; }

  // 始める: chars＝群れのキャラ（陣営のプレイヤー。1人だけの魚群は1人）。box・zoom はゲーム画面の位置と論理→CSS の倍率
  start(chars: string[], now: number, box: Box, zoom: number) {
    for (const c of chars) for (const f of ['walk1', 'walk2']) { const u = DOT(c, f); if (!this.imgs.has(u)) { const im = new Image(); im.src = u; this.imgs.set(u, im); } }
    const dpr = Math.min(2, devicePixelRatio || 1), cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
    if (this.cv.width !== cw || this.cv.height !== ch) { this.cv.width = cw; this.cv.height = ch; }
    // 並べ方（G10・G13）: 段は体の高さの pitch 倍ごと、上の段から順（奥から手前）、横は体の幅の gap 倍、ところどころ抜け。群れは最初から窓を埋め、dur 秒流れても途切れない長さ（窓幅＋dur 秒ぶん＋両端に gap）
    const vw = innerWidth, w = 32 * G.scale * zoom, h = 42 * G.scale * zoom, pitch = h * G.pitch, gap = w * G.gap, len = vw + (vw / G.cross) * G.dur + gap * 2, y0 = -h * 0.5, rowsN = Math.ceil((innerHeight - y0) / pitch);
    const out: { x: number; y: number; c: string; ph: number }[] = [];
    for (let r = 0; r < rowsN; r++) {
      const off = hash(r, 7) * gap; let skip = 0;
      for (let i = 0; i * gap < len; i++) {
        if (skip > 0) { skip--; continue; }
        const u = hash(r, i);
        if (u < 0.04) { skip = 1 + Math.floor(hash(i, r) * 3); continue; } // まとまった抜け
        if (u < 0.16) continue; // 単発の抜け
        out.push({ x: off + i * gap + (hash(i + 99, r) - 0.5) * gap * 0.3, y: y0 + r * pitch + (hash(r + 50, i) - 0.5) * h * 0.08, c: chars[Math.floor(hash(i, r + 3) * chars.length)], ph: (i + r) % 2 });
      }
    }
    this.run = { t0: now, chars, w, h, vw, gap, out };
    this.rects = null; this.hud = [...this.fx.querySelectorAll<HTMLElement>(HUD)];
    for (const e of this.hud) this.ro.observe(e);
    this.cv.style.display = 'block';
  }
  alive(now: number) { return !!this.run && now - this.run.t0 < G.dur * 1000; }
  stop() {
    if (!this.run) return;
    this.run = null; this.ro.disconnect(); this.hud = [];
    this.cv.style.display = 'none';
  }

  // 毎フレーム（カメラ・視界を動かした後）: 群れを描いて、共有視界と表示類を抜く
  draw(now: number, v: View) {
    const R = this.run;
    if (!R) return;
    if (!this.alive(now)) return this.stop();
    const g = this.g, d = this.cv.width / innerWidth, t = (now - R.t0) / 1000, V = R.vw / G.cross; // 速さ（CSS px/秒）: cross 秒で窓の端から端
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, this.cv.width, this.cv.height);
    if (!this.rects) return; // 表示類を測るまで（始めの1フレーム）は描かない
    g.setTransform(d, 0, 0, d, 0, 0); g.imageSmoothingEnabled = false; g.globalAlpha = Math.max(0, Math.min(1, t / G.fadeIn, (G.dur - t) / G.fadeOut)); // フェードで出入り（canvas の中の globalAlpha。DOM は書かない）
    for (const c of R.out) {
      const x = c.x - R.gap - V * t; // 最初から窓を埋めた状態で左へ流れる（左端の抜けが出ないよう gap ぶん左から）
      if (x < -R.w || x > R.vw) continue;
      const im = this.imgs.get(DOT(c.c, Math.floor(t * 10 + c.ph) % 2 ? 'walk2' : 'walk1'));
      if (im?.complete && im.naturalWidth) g.drawImage(im, Math.round(x), Math.round(c.y), R.w, R.h);
    }
    // 抜く（ゲーム画面の中だけ。視界は画面の外まで伸びる）: 共有視界と表示類を pad だけ太らせて消す
    const b = v.box, p = G.pad; g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = p * 2; g.lineJoin = 'round';
    g.save(); g.beginPath(); g.rect(b.left, b.top, b.width, b.height); g.clip();
    if (!v.polys) g.fillRect(b.left, b.top, b.width, b.height); // 霧が無い時（観戦・決着の演出）は余白だけ
    else for (const pl of v.polys) {
      g.beginPath();
      for (let i = 0; i < pl.length; i++) { const x = b.left + (pl[i].x - v.wx) * v.zoom, y = b.top + (pl[i].y - v.wy) * v.zoom; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.closePath(); g.fill(); g.stroke();
    }
    for (const r of this.rects) g.fillRect(r.left - p, r.top - p, r.width + p * 2, r.height + p * 2);
    g.restore(); g.globalCompositeOperation = 'source-over';
  }
}
