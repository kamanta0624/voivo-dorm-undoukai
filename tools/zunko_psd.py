# ずん子の立ち絵の差分を PSD のレイヤーの表示・非表示だけで合成する（zunko2。描き足し・変形・色変えはしない）
# 出力: <OUT>/zunko/{select,ko,koed}.png と r<添字>.png のうち、chars.json の名前が tools/zunko_psd.json にあるもの（ほかは import_tachie.py が写す）
# PSD: <MOIKY_DIR>/<dir>/<chars.json の psd>。素材フォルダには書き込まない。使ったレイヤー名は zunko_psd.json の layers（合成後に一致を確かめる）
import json, os, sys
from psd_tools import PSDImage

D = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
c = json.load(open(f'{D}/../src/shared/chars.json'))['zunko']
SPEC = json.load(open(f'{D}/zunko_psd.json'))
psd = PSDImage.open(os.path.join(os.path.expanduser(os.environ['MOIKY_DIR']), c['dir'], c['psd']))

def find(path):
    g = psd
    for name in path.split('/'): g = next(l for l in g if l.name == name)
    return g

BASE = {'outfit': '制服', 'mouth': '笑い・閉じ', 'eye': '普通目', 'brow': '普通', 'cheek': None, 'handL': None, 'handR': None, 'fx': None}
OUTFITS = ['金ビキニ', '牛柄ビキニ', 'バニー', 'チャイナ', 'パイロットスーツ', 'ブカブカパーカー', '公式水着', 'ダボシャツ', '制服', '和服']

def render(name, path):
    s = {**BASE, **SPEC[name]['spec']}
    for o in OUTFITS: find(o).visible = o == s['outfit']
    arm = ['背後の帯', '胴体'] + (['あげる左腕'] if s['handL'] else ['降ろした左手']) + (['右上腕部'] if s['handR'] else ['腰に当てる右手'])
    for l in find(s['outfit']): l.visible = l.name in arm
    for grp, key in (('顔/口', 'mouth'), ('顔/目', 'eye'), ('顔/眉', 'brow'), ('顔/顔色', 'cheek')):
        ls = list(find(grp))
        for l in ls: l.visible = False
        if s[key]: [l for l in ls if l.name == s[key].split('#')[0]][int(s[key].split('#')[1]) if '#' in s[key] else 0].visible = True
    for side, key, arm2 in (('顔の前の手＿左', 'handL', '前腕部'), ('顔の前の手＿右', 'handR', '左上腕部')):
        g = find(side); g.visible = bool(s[key])
        for l in g: l.visible = bool(s[key]) and l.name in (arm2, s[key])
    fx = find('エフェクト・アクセサリ'); fx.visible = bool(s['fx'])
    for l in fx: l.visible = l.name == s['fx']
    vis = [l.name for l in psd.descendants() if l.is_visible() and not l.is_group()]
    assert vis == SPEC[name]['layers'], (name, vis)
    psd.composite(force=True).save(path)

os.makedirs(f'{OUT}/zunko', exist_ok=True)
for slot in ('select', 'ko', 'koed'):
    if c[slot] in SPEC: render(c[slot], f'{OUT}/zunko/{slot}.png')
for i, name in enumerate(c.get('react', {}).get('diffs', [])):
    if name in SPEC: render(name, f'{OUT}/zunko/r{i}.png')
print('zunko (PSD)', c['ko'], c['koed'], len(c['react']['diffs']))
