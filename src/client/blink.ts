// 余白の立ち絵のまばたき・口パク（blink1）。コマは tools/blink_tachie.py が PSD のレイヤーの表示・非表示だけで合成した、元の絵と違う矩形だけの画像
// <key>/blink.json: 絵（select・r<i>）→ { e: [半目, 閉じ], m: [少し開き, 開き] }。各コマは [左, 上, 幅, 高さ]（絵の幅・高さに対する割合）。コマの画像は <key>/<絵>_e1.png など
// まばたきは CSS の animation で opacity だけ（render_policy 8）。口パクは自キャラのボイスの音量に合わせて opacity を、段が変わった時だけ書く
const last = new WeakMap<HTMLElement, Record<string, string>>();
const setCss = (el: HTMLElement, k: string, v: string) => { let m = last.get(el); if (!m) last.set(el, (m = {})); if (m[k] !== v) { m[k] = v; el.style.setProperty(k, v); } }; // 同じ値は書かない（dom1）

type Rect = [number, number, number, number];
type Frames = { e?: Rect[]; m?: Rect[] };
const NAMES = ['e1', 'e2', 'm1', 'm2'] as const;
const ENV_HZ = 30; // 音量を見る細かさ（1秒あたり）

export class Blink {
  readonly el = document.createElement('div');
  private imgs: Record<string, HTMLImageElement> = {};
  private data = new Map<string, Promise<Record<string, Frames>>>();
  char: string | null = null; // 余白に出している自キャラ（口パクはこのキャラの声だけ）
  private cur = ''; // 今出している「key/絵」
  private level = 0;

  constructor() {
    this.el.className = 'face';
    for (const n of NAMES) { const im = document.createElement('img'); im.className = n; im.alt = ''; this.el.append(im); this.imgs[n] = im; }
  }

  private table(key: string) {
    let t = this.data.get(key);
    if (!t) { t = fetch(`assets/gen/tachie/${key}/blink.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})); this.data.set(key, t); }
    return t;
  }

  // コマの画像を先に読む（自キャラの分だけ）
  preload(key: string) {
    this.table(key).then((t) => { for (const [slot, f] of Object.entries(t)) for (const n of NAMES) if (f[n[0] as 'e' | 'm']?.[+n[1] - 1]) new Image().src = `assets/gen/tachie/${key}/${slot}_${n}.png`; });
  }

  // 絵を切り替えた時: その絵のコマを置く（ない所は出さない）
  pose(key: string | null, slot: string) {
    const id = key ? `${key}/${slot}` : '';
    if (id === this.cur) return;
    this.cur = id;
    for (const n of NAMES) setCss(this.imgs[n], 'display', 'none');
    if (!key) return;
    this.table(key).then((t) => {
      if (this.cur !== id) return;
      const f = t[slot] ?? {};
      for (const n of NAMES) {
        const r = f[n[0] as 'e' | 'm']?.[+n[1] - 1], im = this.imgs[n];
        if (!r) continue;
        im.src = `assets/gen/tachie/${key}/${slot}_${n}.png`;
        Object.assign(im.style, { left: `${r[0] * 100}%`, top: `${r[1] * 100}%`, width: `${r[2] * 100}%`, height: `${r[3] * 100}%` });
        setCss(im, 'display', 'block');
      }
    });
  }

  // 口の開き（0=閉じ 1=少し 2=開き）。段が変わった時だけ書く
  mouth(lv: number) {
    if (lv === this.level) return;
    this.level = lv;
    setCss(this.imgs.m1, 'opacity', lv === 1 ? '1' : '0');
    setCss(this.imgs.m2, 'opacity', lv === 2 ? '1' : '0');
  }

  // 自キャラのボイスの再生に合わせた口パク。buf の音量の包絡線（ENV_HZ ごと）を1回だけ作って使い回す
  private envs = new WeakMap<AudioBuffer, Uint8Array>();
  private talkId = 0;
  talk(ctx: AudioContext, buf: AudioBuffer, t0: number) {
    let env = this.envs.get(buf);
    if (!env) {
      const d = buf.getChannelData(0), step = Math.max(1, Math.floor(buf.sampleRate / ENV_HZ)), n = Math.ceil(d.length / step), rms = new Float32Array(n);
      let max = 0;
      for (let i = 0; i < n; i++) { let s = 0; const e = Math.min(d.length, (i + 1) * step); for (let j = i * step; j < e; j++) s += d[j] * d[j]; rms[i] = Math.sqrt(s / (e - i * step)); max = Math.max(max, rms[i]); }
      env = new Uint8Array(n);
      for (let i = 0; i < n; i++) env[i] = rms[i] > max * 0.45 ? 2 : rms[i] > max * 0.15 ? 1 : 0;
      this.envs.set(buf, env);
    }
    const id = ++this.talkId, e = env;
    const tick = () => {
      if (id !== this.talkId) return;
      const i = Math.floor((ctx.currentTime - t0) * ENV_HZ);
      if (i >= e.length) { this.mouth(0); return; }
      this.mouth(i < 0 ? 0 : e[i]);
      requestAnimationFrame(tick);
    };
    tick();
  }
  hush() { this.talkId++; this.mouth(0); }
}

// まばたき: 約4秒ごとに 半目 → 閉じ → 半目（各コマ約40〜80ms）。口のコマは opacity 0 から
export const BLINK_CSS = `#side .face{position:absolute;z-index:1;pointer-events:none}#side .face img{position:absolute;display:none}
#side .face .e1{animation:bk1 4.1s step-end infinite}#side .face .e2{animation:bk2 4.1s step-end infinite}#side .face .m1,#side .face .m2{opacity:0}
@keyframes bk1{0%{opacity:0}96%{opacity:1}97%{opacity:0}99%{opacity:1}100%{opacity:0}}
@keyframes bk2{0%{opacity:0}97%{opacity:1}99%{opacity:0}}`;
