# 余白の立ち絵のまばたき・口パクのコマを、PSD のレイヤーの表示・非表示だけで合成する（blink1。描き足し・切り取り・変形・色変えはしない）
# find: 取り込み済みの立ち絵（<OUT>/<key>/{select,r<i>}.png）ごとに、それと一致する PSD のレイヤーの組み合わせを探して tools/blink_tachie.json に書く
# build: tools/blink_tachie.json の組み合わせから、目（半目・閉じ）と口（口パクの開き）を差し替えたコマを合成し、元の絵と違う矩形だけを <OUT>/<key>/<slot>_<コマ>.png に書き、位置を <OUT>/<key>/blink.json に書く
# PSD: Moiky氏 <MOIKY_DIR>/<dir>/*.psd、psdtool のキャラ（めたん）は <TANI_DIR>/<dir>/<psdtool>。素材フォルダには書き込まない
import json, os, sys, unicodedata as u
import numpy as np
from PIL import Image
from psd_tools import PSDImage

N = lambda s: u.normalize('NFC', s)
D = os.path.dirname(os.path.abspath(__file__))
CHARS = {k: v for k, v in json.load(open(f'{D}/../src/shared/chars.json')).items() if k != '_'}
SPEC_PATH = os.environ.get('BLINK_SPEC') or f'{D}/blink_tachie.json'

def psd_path(c):
    if c.get('psdtool'): return os.path.join(os.path.expanduser(os.environ['TANI_DIR']), c['dir'], c['psdtool'])
    M = os.path.expanduser(os.environ['MOIKY_DIR'])
    d = os.path.join(M, {N(x): x for x in os.listdir(M)}[N(c['dir'])])
    return os.path.join(d, c.get('psd') or next(f for f in sorted(os.listdir(d)) if f.endswith('.psd')))

def pm(im):  # 乗算済みの RGBA（0〜1）
    a = np.asarray(im.convert('RGBA')).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    return a

class Tree:
    def __init__(self, path):
        self.psd = PSDImage.open(path)
        self.W, self.H = self.psd.size
        self.leaves = []  # (layer, path, 乗算済みの画素, (x0, y0, x1, y1))
        def walk(g, pre):
            for l in g:
                p = pre + [l.name]
                if l.is_group(): walk(l, p)
                else:
                    im = l.topil()
                    if im is None: continue
                    x0, y0 = l.offset
                    name = '/'.join(p); seen[name] = seen.get(name, 0) + 1
                    if seen[name] > 1: name += f'#{seen[name]}'  # 同じ名前の層は2つ目から #2, #3
                    self.leaves.append((l, name, pm(im), (x0, y0, x0 + im.width, y0 + im.height)))
        seen = {}
        walk(self.psd, [])
        self.idx = {id(l): i for i, (l, *_ ) in enumerate(self.leaves)}

    def comp(self, vis, box):  # vis: 葉ごとの表示（グループは全部表示とみなす）。box の範囲だけ重ねる
        X0, Y0, X1, Y1 = box
        def rec(g):
            out = np.zeros((Y1 - Y0, X1 - X0, 4), np.float32)
            for l in g:
                if l.is_group(): src = rec(l); mode = 'NORMAL'
                else:
                    i = self.idx.get(id(l))
                    if i is None or not vis[i]: continue
                    _, _, px, (x0, y0, x1, y1) = self.leaves[i]
                    ax0, ay0, ax1, ay1 = max(x0, X0), max(y0, Y0), min(x1, X1), min(y1, Y1)
                    if ax0 >= ax1 or ay0 >= ay1: continue
                    src = np.zeros_like(out); src[ay0 - Y0:ay1 - Y0, ax0 - X0:ax1 - X0] = px[ay0 - y0:ay1 - y0, ax0 - x0:ax1 - x0]
                    mode = str(l.blend_mode).split('.')[-1]
                sa = src[..., 3:]
                if mode == 'MULTIPLY':  # 乗算: 重なる所は src*dst、ほかは通常と同じ
                    da = out[..., 3:].copy()
                    out = src * (1 - da) + out * (1 - sa) + src * out
                    out[..., 3:] = sa + da - sa * da
                else:
                    out = src + out * (1 - sa)
            return out
        return rec(self.psd)

    def render(self, vis):  # psd_tools で合成（本番の出力はこちら）
        for g in self.psd.descendants():
            g.visible = True if g.is_group() else False
        for i, (l, *_ ) in enumerate(self.leaves): l.visible = bool(vis[i])
        return self.psd.composite(force=True)

TH = 8 / 255  # 一致とみなす差（乗算済みの 0〜1）

def slots(c):  # 余白に出す絵: 通常（select）と反応の差分 r<i>
    return ['select'] + [f'r{i}' for i in range(len(c.get('react', {}).get('diffs', [])))]

def find(T, target):
    """target（乗算済み）と一致する葉の表示を探す。1つずつの切り替え → 同じグループの中の入れ替え、を変わらなくなるまで"""
    L = T.leaves
    def eff(l):
        v = l.visible; p = l.parent
        while p is not None and p is not T.psd: v = v and p.visible; p = p.parent
        return v
    vis = [eff(l) for l, *_ in L]
    def err(box):
        x0, y0, x1, y1 = box
        return int((np.abs(T.comp(vis, box) - target[y0:y1, x0:x1]).max(2) > TH).sum())
    clip = lambda b: (max(0, b[0]), max(0, b[1]), min(T.W, b[2]), min(T.H, b[3]))
    union = lambda a, b: (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
    sib = {}
    for i, (l, *_ ) in enumerate(L): sib.setdefault(id(l.parent), []).append(i)
    for _ in range(8):
        changed = False
        for i, (_, _, _, b) in enumerate(L):
            b = clip(b)
            if b[0] >= b[2] or b[1] >= b[3]: continue
            e0 = err(b); vis[i] = not vis[i]
            if err(b) < e0: changed = True
            else: vis[i] = not vis[i]
        for g in sib.values():
            for i in [j for j in g if vis[j]]:
                for j in [j for j in g if not vis[j]]:
                    b = clip(union(L[i][3], L[j][3])); e0 = err(b)
                    vis[i], vis[j] = False, True
                    if err(b) < e0: changed = True; break
                    vis[i], vis[j] = True, False
        if not changed: break
    return vis, err((0, 0, T.W, T.H))

def cmd_find(out, keys):
    spec = json.load(open(SPEC_PATH)) if os.path.exists(SPEC_PATH) else {}
    for k in keys:
        c = CHARS[k]; T = Tree(psd_path(c)); spec.setdefault(k, {})
        for s in slots(c):
            p = f'{out}/{k}/{s}.png'
            if not os.path.exists(p): continue
            vis, e = find(T, pm(Image.open(p)))
            spec[k][s] = {'layers': [L[1] for L, v in zip(T.leaves, vis) if v], 'err': e}
            print(k, s, 'err', e, flush=True)
        json.dump(spec, open(SPEC_PATH, 'w'), ensure_ascii=False, indent=1)

import re
EYE_OPEN = ('普通', '普通目', '通常', '普通の目', '標準', 'ハイライトあり')  # ハイライトあり: アル・ビィの通常の目
EYE_HALF = ('半目', '半閉じ', '薄い目')
EYE_SHUT = ('閉じた目', '閉じ', '閉じた', '線')
MOUTH_PAIR = {  # 番号の付いていない口パク: 閉じ → [少し開き, 開き]（同じ名前の層は #2）
    '普通・閉じ': ['普通・開き', '普通・開き#2'], '笑い・閉じ': ['笑い・開き', '笑い・開き#2'], '歪み・閉じ': ['歪み・開き', '歪み・大開き'],  # ずん子・ずんだもん
    '通常': ['え', 'あ'], '強気\u3000通常': ['え', 'あ'], '微笑': ['え', 'あ'],  # めたん（谷裕司氏 PSD。母音の口）
    'にっこり': ['口パク笑い.1', '口パク笑い.2'],  # ひまり（閉じた笑顔の口 → 笑いの口パク）
    '普通の口': ['普通に開けた口'] * 2, '笑顔の口': ['笑顔で開けた口'] * 2, '不満げな口': ['不満げに開けた口'] * 2, 'さけぶ前の口': ['さけぶ口'] * 2,  # SORA
}
bare = lambda n: n.split('/')[-1].lstrip('*')
grp = lambda n: n.split('/')[-2].lstrip('!！') if '/' in n else ''

def frames(names, vis):
    """見えている目・口から、差し替えのコマ（[(消す層, 出す層)] を2つずつ）を決める。ないものは None"""
    on = [n for n, v in zip(names, vis) if v]
    sib = lambda n, b: next((m for m in names if m.rsplit('/', 1)[0] == n.rsplit('/', 1)[0] and bare(m.split('#')[0]) == b.split('#')[0] and (m.count('#') == b.count('#') and (not '#' in b or m.endswith(b[b.index('#'):])))), None)
    eye = mouth = None
    for n in on:
        if grp(n) == '目' and bare(n) in EYE_OPEN:
            h = next((sib(n, x) for x in EYE_HALF if sib(n, x)), None); c = next((sib(n, x) for x in EYE_SHUT if sib(n, x)), None)
            if h and c: eye = [(n, h), (n, c)]
        if grp(n) == '口':
            b = bare(n); m = re.match(r'(.*)([.,])0$', b)
            want = [f'{m[1]}{m[2]}1', f'{m[1]}{m[2]}2'] if m else MOUTH_PAIR.get(b)
            if want and all(sib(n, w) for w in want): mouth = [(n, sib(n, w)) for w in want]
    return {'e': eye, 'm': mouth}

def cmd_build(out, keys):
    spec = json.load(open(SPEC_PATH))
    for k in keys:
        if k not in spec: continue
        c = CHARS[k]; T = Tree(psd_path(c)); names = [L[1] for L in T.leaves]; meta = {}
        for s, v in spec[k].items():
            vis = [n in set(v['layers']) for n in names]
            base = T.comp(vis, (0, 0, T.W, T.H)); ref = pm(Image.open(f'{out}/{k}/{s}.png'))
            miss = np.abs(base - ref).max(2) > TH  # PSD の合成と取り込んだ絵が違う画素（コマの矩形の中にあればそのコマは作らない）
            f = frames(names, vis); meta[s] = {}
            for kind in ('e', 'm'):
                if not f[kind]: continue
                rects = []; got = []
                for i, (off, on) in enumerate(f[kind]):
                    v2 = list(vis); v2[names.index(off)] = False; v2[names.index(on)] = True
                    fr = T.comp(v2, (0, 0, T.W, T.H)); ys, xs = np.nonzero(np.abs(fr - base).max(2) > 1 / 255)
                    if not len(xs): print(k, s, kind + str(i + 1), '見た目が変わらない（隠れている）。作らない'); break
                    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
                    bad = int(miss[y0:y1, x0:x1].sum())
                    if bad > 4: print(k, s, kind + str(i + 1), 'PSD と絵が矩形の中で違う（', bad, 'px）。作らない'); break
                    a = fr[y0:y1, x0:x1].copy(); a[..., :3] /= np.maximum(a[..., 3:], 1e-6)
                    Image.fromarray(np.round(a * 255).clip(0, 255).astype(np.uint8), 'RGBA').save(f'{out}/{k}/{s}_{kind}{i + 1}.png')
                    over = fr[y0:y1, x0:x1] + base[y0:y1, x0:x1] * (1 - fr[y0:y1, x0:x1, 3:])  # 元の絵に重ねた時の、コマとのずれ（半透明の所）
                    worst = float(np.abs(over - fr[y0:y1, x0:x1]).max())
                    rects.append([round(x0 / T.W, 5), round(y0 / T.H, 5), round((x1 - x0) / T.W, 5), round((y1 - y0) / T.H, 5)])
                    print(k, s, kind + str(i + 1), bare(off), '→', bare(on), (x1 - x0, y1 - y0), 'ずれ', round(worst * 255))
                if len(rects) == len(f[kind]): meta[s][kind] = rects
        json.dump(meta, open(f'{out}/{k}/blink.json', 'w'), ensure_ascii=False)

if __name__ == '__main__':
    mode, out = sys.argv[1], sys.argv[2]
    keys = sys.argv[3:] or [k for k in CHARS if CHARS[k].get('boss') is None]
    {'find': cmd_find, 'build': cmd_build}[mode](out, keys)
