#!/usr/bin/env sh
# Compresses the Blender output (models_src/built) into the files the game loads (models/chars),
# with meshoptimizer through gltf-transform (pure JavaScript).   sh tools/compress_models.sh
set -e
GT=${GT:-"npx --yes @gltf-transform/cli@4.1.1"}
T=${TMPDIR:-/tmp}
mkdir -p models/chars
for f in boy girl; do
  $GT dedup models_src/built/$f.glb $T/$f.d.glb
  $GT meshopt $T/$f.d.glb models/chars/$f.glb --level medium
done
$GT resample models_src/built/anims.glb $T/anims.r.glb
$GT meshopt $T/anims.r.glb models/chars/anims.glb --level medium
ls -la models/chars
