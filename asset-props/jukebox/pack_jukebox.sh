#!/bin/zsh
# I due jukebox di Meshy (image-to-3d, 28 novembre 2026) per il circolo. Gli originali (138 e 62 MB, 3,5 e 1,4 milioni di
# triangoli, texture 4096) stanno in asset-meshy/jukebox/ (fuori dal repository); qui si semplificano a ~30 mila
# triangoli, texture a 1024 in webp, compressione meshopt. Uso: zsh asset-props/jukebox/pack_jukebox.sh
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
G() { npx --yes @gltf-transform/cli@4 "$@" 2>&1 | grep -vE "quantize: Skipping|deprecated" || true; }
TRI=30000
for f in rocket classic; do
  N=$(npx --yes @gltf-transform/cli@4 inspect asset-meshy/jukebox/$f.glb 2>/dev/null | grep -oE "TRIANGLES │ 1 +│ [0-9,]+" | grep -oE "[0-9,]+$" | tr -d ,)
  R=$(python3 -c "print(min(1, $TRI / $N))")
  G weld asset-meshy/jukebox/$f.glb $T/$f-1.glb
  G simplify $T/$f-1.glb $T/$f-2.glb --ratio $R --error 0.002
  G resize $T/$f-2.glb $T/$f-3.glb --width 1024 --height 1024
  G webp $T/$f-3.glb $T/$f-4.glb --quality 82
  G meshopt $T/$f-4.glb circolo-game/assets/jukebox_$f.glb
done
rm -rf $T
ls -la circolo-game/assets/jukebox_*.glb
