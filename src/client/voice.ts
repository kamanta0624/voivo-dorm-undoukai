// キャラボイスの再生（voiceplay1）: 場面ごとの一覧 public/voice/<場面>.json（キャラ key → [{ src, text }]。sortie.json と同じ形）から1本ランダムに鳴らす。字幕は出さない
// 1本ずつ届いた順に（倒した側 → 倒された側）。他キャラの声は待ちが VO.lagSkip 秒を超えたら捨てる。音量は GainNode（iPhone は Audio 要素の volume が効かない）
import { CONFIG as C } from '../shared/config';

type Line = { src: string; text: string };
type Item = { buf: Promise<AudioBuffer | null>; vol: number; self: boolean; at: number; char: string };

export class CharVoice {
  private tables = new Map<string, Promise<Record<string, Line[]>>>();
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private queue: Item[] = [];
  private busy = false;

  // AudioContext は実況と共有（2つ作ると端末の音声の処理が2本動き続ける。自動再生制限の解除も実況側。voiceplay1）
  // onPlay・onStop: 声の鳴り始め・止めた時（余白の立ち絵の口パク。blink1）
  constructor(private cm: { on: boolean; ctx: AudioContext | null }, private onPlay?: (char: string, ctx: AudioContext, buf: AudioBuffer, t0: number) => void, private onStop?: (char: string) => void) {}
  private get ctx() { return this.cm.ctx; }

  private table(ev: string): Promise<Record<string, any>> {
    const t = this.tables.get(ev) ?? fetch(`voice/${ev}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    this.tables.set(ev, t);
    return t;
  }

  // char の場面 ev のセリフを鳴らす。self: 自キャラ、d: 自キャラの視界の半径に対する距離（0〜1）
  // to: 相手のキャラ。呼びかけ（call.json: 話すキャラ → 相手 → 一覧）を使う。撃破・倒されたは呼びかけがあれば代わりに使う
  say(char: string, ev: string, self: boolean, d = 0, to?: string) {
    const ctx = (this.cm.ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)());
    if ((ev === 'aa' || ev === 'tap') && (this.busy || this.queue.length)) return; // AA・立ち絵タップのボイスは他の声を待たない
    if (ev === 'koed' && self) this.stopAll(); // 自キャラが倒された: 鳴っている・待っている声を全部捨てて撤退ボイス
    const at = performance.now(); // 一覧を待つ前に並ぶ順を決める
    const pick = async (): Promise<Line[] | undefined> => {
      const call: Line[] | undefined = to ? (await this.table('call'))[char]?.[to] : undefined;
      return call?.length ? call : (await this.table(ev))[char];
    };
    const item: Item = { buf: pick().then((list) => (list?.length ? this.load(ctx, list[Math.floor(Math.random() * list.length)].src) : null)), vol: (this.cm.on ? C.VO.cm : 1) * (self ? C.VO.self : C.VO.near + (C.VO.far - C.VO.near) * d), self, at, char };
    this.queue.push(item);
    if (!this.busy) this.next();
  }

  clear() { this.queue = []; }

  private cur: AudioBufferSourceNode | null = null;
  private curChar = '';
  private gen = 0; // 全部止めた回数（止める前に待っていた next を捨てる）
  private stopAll() {
    this.queue = []; this.gen++; this.busy = false;
    if (this.cur) { this.cur.onended = null; try { this.cur.stop(); } catch {} this.cur = null; this.onStop?.(this.curChar); }
  }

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
    const gen = this.gen, buf = await it.buf;
    if (gen !== this.gen) return; // 待っている間に全部止めた
    if (!buf || (!it.self && performance.now() - it.at > C.VO.lagSkip * 1000)) return this.next();
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = buf;
    g.gain.value = it.vol;
    src.connect(g).connect(this.ctx.destination);
    src.onended = () => { this.cur = null; this.next(); };
    this.cur = src; this.curChar = it.char;
    const t0 = this.ctx.currentTime;
    src.start(t0);
    if (it.self) this.onPlay?.(it.char, this.ctx, buf, t0); // 自キャラの声だけ
  }
}
