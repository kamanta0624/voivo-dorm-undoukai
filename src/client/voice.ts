// キャラボイスの再生（voiceplay1）: 場面ごとの一覧 public/voice/<場面>.json（キャラ key → [{ src, text }]。sortie.json と同じ形）から1本ランダムに鳴らす。字幕は出さない
// 1本ずつ届いた順に（倒した側 → 倒された側）。他キャラの声は待ちが VO.lagSkip 秒を超えたら捨てる。音量は GainNode（iPhone は Audio 要素の volume が効かない）
import { CONFIG as C } from '../shared/config';

type Line = { src: string; text: string };
type Item = { buf: Promise<AudioBuffer | null>; vol: number; self: boolean; at: number };

export class CharVoice {
  private ctx: AudioContext | null = null;
  private tables = new Map<string, Promise<Record<string, Line[]>>>();
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private queue: Item[] = [];
  private busy = false;

  constructor(private cmOn: () => boolean) {
    const unlock = () => { this.ctx?.resume(); }; // 自動再生制限: 最初のタップ／クリック／キーで有効化
    addEventListener('pointerdown', unlock, { capture: true });
    addEventListener('keydown', unlock, { capture: true });
  }

  // char の場面 ev のセリフを鳴らす。self: 自キャラ、d: 自キャラの視界の半径に対する距離（0〜1）
  async say(char: string, ev: string, self: boolean, d = 0) {
    const t: Promise<Record<string, Line[]>> = this.tables.get(ev) ?? fetch(`voice/${ev}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    this.tables.set(ev, t);
    const ctx = (this.ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)());
    if (ev === 'aa' && (this.busy || this.queue.length)) return; // AAボイスは他の声を待たない（voiceplay1）
    const at = performance.now(); // 一覧を待つ前に並ぶ順を決める
    const item: Item = { buf: t.then((tb) => { const list = tb[char]; return list?.length ? this.load(ctx, list[Math.floor(Math.random() * list.length)].src) : null; }), vol: (this.cmOn() ? C.VO.cm : 1) * (self ? C.VO.self : C.VO.near + (C.VO.far - C.VO.near) * d), self, at };
    this.queue.push(item);
    if (!this.busy) this.next();
  }

  clear() { this.queue = []; }

  private load(ctx: AudioContext, src: string) {
    let b = this.bufs.get(src);
    if (!b) {
      b = fetch(src).then((r) => r.arrayBuffer()).then((data) => new Promise<AudioBuffer>((ok, ng) => ctx.decodeAudioData(data, ok, ng))).catch(() => null); // 古い Safari はコールバック形式
      this.bufs.set(src, b);
    }
    return b;
  }

  private async next(): Promise<void> {
    const it = this.queue.shift();
    if (!it || !this.ctx) { this.busy = false; return; }
    this.busy = true;
    const buf = await it.buf;
    if (!buf || (!it.self && performance.now() - it.at > C.VO.lagSkip * 1000)) return this.next();
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = buf;
    g.gain.value = it.vol;
    src.connect(g).connect(this.ctx.destination);
    src.onended = () => this.next();
    src.start();
  }
}
