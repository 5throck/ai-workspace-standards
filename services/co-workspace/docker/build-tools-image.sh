#!/bin/sh
# Build the tool image that the workspace server starts for each script, code and file call.
# Usage: ./build-tools-image.sh [image-ref]   (default: co-workspace-tools:dev)
set -eu

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
IMAGE="${1:-${CO_WORKSPACE_TOOL_IMAGE:-co-workspace-tools:dev}}"

command -v docker >/dev/null 2>&1 || { echo "[FAIL] docker not found" >&2; exit 1; }
docker build -f "$SCRIPT_DIR/Dockerfile.tools" -t "$IMAGE" "$SCRIPT_DIR/tools"
echo "[OK] built $IMAGE (set CO_WORKSPACE_TOOL_IMAGE=$IMAGE for the broker and the workspace server)"
