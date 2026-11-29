#!/bin/sh
# 公開版を前の版へ戻す: tools/rollback.sh <タグ>   例: tools/rollback.sh live-20261129-1
# 本番で使うのは本人の「戻せ」がある時だけ（CLAUDE.md）。手作業の段は無い
# - その版の tools/deploy.sh の手順で反映する（一時のフォルダに、その版の deploy.sh と素材を置いて動かす。開発側の作業ツリーは変えない）
# - 関門（perfgate）は通さない（PERFGATE_SKIP=1。戻す時は今の基準で古い版を測らない）
# - マップチップの元の PNG を読む版（src/client/mapchip/pack.ts が無い版。mapcrypt1 の前）へ戻す時は、元の PNG を素材に足す
#   置き場: MAPCHIP_KEEP（既定 ~/kiritan_zunda_proto_keep/20261129/public/assets/mapchip）、無ければ MAPCHIP_SRC（既定 ~/MCP_Learning の元素材）
# 環境変数は deploy.sh と同じ（LIVE_DIR・PORT・LABEL・FORCE）。TEST_LABEL は外す
set -u
TAG=${1:?使い方: tools/rollback.sh <タグ>}
DEV=$(cd "$(dirname "$0")/.." && pwd)
KEEP=${MAPCHIP_KEEP:-${HOME}/kiritan_zunda_proto_keep/20261129/public/assets/mapchip}
SRC=${MAPCHIP_SRC:-${HOME}/MCP_Learning/nimonooki_マップチップ素材基本セット01_}
git -C "${DEV}" rev-parse -q --verify "refs/tags/${TAG}" >/dev/null || { echo "タグがない: ${TAG}"; exit 1; }
git -C "${DEV}" cat-file -e "${TAG}:tools/deploy.sh" 2>/dev/null || { echo "中止: ${TAG} に tools/deploy.sh が無い"; exit 1; }

ST=$(mktemp -d "${TMPDIR:-/tmp}/rollback.XXXXXX") || { echo "中止: 一時のフォルダを作れない"; exit 1; }
mkdir -p "${ST}/tools" "${ST}/public/assets"
git -C "${DEV}" show "${TAG}:tools/deploy.sh" > "${ST}/tools/deploy.sh"
rsync -a --exclude mapchip/ "${DEV}/public/assets/" "${ST}/public/assets/" || { echo "中止: 素材を写せない"; rm -rf "${ST}"; exit 1; }
if git -C "${DEV}" cat-file -e "${TAG}:src/client/mapchip/pack.ts" 2>/dev/null; then
  # 包みを読む版: 包みが要る（開発側に無ければ作る）
  [ -f "${ST}/public/assets/mapchip.bin" ] || { (cd "${DEV}" && npm run -s mapchip) && cp "${DEV}/public/assets/mapchip.bin" "${ST}/public/assets/"; } || { echo "中止: マップチップの包みを作れない"; rm -rf "${ST}"; exit 1; }
else
  # 元の PNG を読む版: 退避先から（無ければ元素材から）写す
  mkdir -p "${ST}/public/assets/mapchip"
  if [ -f "${KEEP}/BaseChip_nimono.png" ]; then cp "${KEEP}"/*.png "${ST}/public/assets/mapchip/"
  else cp "${SRC}/BaseChip_nimono.png" "${SRC}"/オートタイル/Auto_A02.png "${SRC}"/オートタイル/Auto_B03.png "${SRC}"/オートタイル/Auto_B04.png "${SRC}"/オートタイル/Auto_C08.png "${ST}/public/assets/mapchip/"; fi
  [ "$(ls "${ST}/public/assets/mapchip"/*.png 2>/dev/null | wc -l | tr -d ' ')" = 5 ] || { echo "中止: マップチップの元の PNG（5枚）が揃わない（${KEEP} も ${SRC} も見た）"; rm -rf "${ST}"; exit 1; }
fi
echo "戻す: ${TAG}（その版の deploy.sh、関門なし）"
env -u TEST_LABEL PERFGATE_SKIP=1 sh "${ST}/tools/deploy.sh" "${TAG}"; RC=$?
rm -rf "${ST}"
exit ${RC}
