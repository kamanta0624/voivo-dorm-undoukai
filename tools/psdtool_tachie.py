# PSDTool 形式の PSD の立ち絵を、表情ごとにレイヤーの表示・非表示だけで合成する（metan2。描き足し・切り取り・変形・色変えはしない）
# 対象: src/shared/chars.json で psdtool（PSD のファイル名）を持つキャラ。PSD: <TANI_DIR>/<dir>/<psdtool>
# 表情: tools/psdtool_tachie.json の <key>.<表情名> = {グループ名: レイヤー名}（先頭の ! ！ * は省く。書かないグループは PSD を開いた時の表示のまま）
# 出力: <OUT>/<key>/{select,ko,koed}.png と r<添字>.png（react.diffs の順。git 管理外）
import json, os, sys
from psd_tools import PSDImage

if not os.environ.get('TANI_DIR'): sys.exit('TANI_DIR が未設定。谷裕司氏の立ち絵フォルダを指定する: export TANI_DIR=<立ち絵フォルダ>')
D = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1]
SPEC = json.load(open(f'{D}/psdtool_tachie.json'))
chars = {k: v for k, v in json.load(open(f'{D}/../src/shared/chars.json')).items() if k != '_' and v.get('psdtool')}
for key, c in chars.items():
    psd = PSDImage.open(os.path.join(os.path.expanduser(os.environ['TANI_DIR']), c['dir'], c['psdtool']))
    groups = {l.name.lstrip('!！'): l for l in psd if l.is_group()}
    base = {g: next(l.name for l in groups[g] if l.visible) for g in groups}
    def render(name, path):
        for g, want in {**base, **{g: '*' + v for g, v in SPEC[key][name].items()}}.items():
            assert any(l.name == want for l in groups[g]), (key, name, g, want)
            for l in groups[g]: l.visible = l.name == want
        psd.composite(force=True).save(path)
    os.makedirs(f'{OUT}/{key}', exist_ok=True)
    for slot in ('select', 'ko', 'koed'):
        if c[slot]: render(c[slot], f'{OUT}/{key}/{slot}.png')
    for i, name in enumerate(c.get('react', {}).get('diffs', [])): render(name, f'{OUT}/{key}/r{i}.png')
    print(key, '(PSDTool)', c['select'], c['ko'], c['koed'] or '-', len(c.get('react', {}).get('diffs', [])))
