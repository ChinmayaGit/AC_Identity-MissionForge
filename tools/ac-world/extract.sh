#!/usr/bin/env bash
# Extract AC Identity scenes (geometry + textures) for the MissionForge viewport (ADR-009). Output stays on this machine.
# usage: tools/ac-world/extract.sh <AC Identity Unity cache dir> [output dir]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="${1:?usage: extract.sh <unity cache dir> [output dir]}"
out="${2:-$HOME/Library/Application Support/dev.missionforge.desktop/worlds}"
[ -d "$here/.venv" ] || python3 -m venv "$here/.venv"
"$here/.venv/bin/pip" install -q "UnityPy==1.*" "numpy==2.*" "Pillow>=10"
"$here/.venv/bin/python" -I "$here/extract.py" --self-test
"$here/.venv/bin/python" -I "$here/extract.py" "$cache" "$out"
echo "Worlds written to: $out"
