#!/bin/bash
# Rebuilds every baked asset of The Polar Night, about an hour on two cores.
#   PYTHONPATH=<folder holding bpy, numpy, scipy, PIL> scripts/bake/polar/run.sh <scratch folder>
# Distances and directions come from src/floors/polar/layout.js, so run it again after moving things there:
# the moon or the ship need all of it, leads, ridges and trails only field.py and ship_bake.py.
set -e
here=$(cd "$(dirname "$0")" && pwd); out=$here/../../../src/assets/polar; tmp=${1:?scratch folder}; mkdir -p "$tmp" "$out"
python3 "$here/textures.py" "$tmp" "$out"          # snow, ice and wood tiles
python3 "$here/field.py" "$tmp" "$out"             # snow depth over the ice
python3 "$here/mountains_height.py" "$tmp"         # eroded massifs
python3 "$here/mountains_render.py" "$tmp" "$out"  # their light, path traced
python3 "$here/bergs.py" "$tmp" "$out" 28
python3 "$here/mattes.py" "$tmp" "$out" 84
python3 "$here/ship_bake.py" "$tmp" "$out"         # ship geometry with her lantern light
