#!/bin/sh
# Redeploy the co-workspace Docker stack from the CURRENT workspace checkout — the
# operator entry point for reflecting development into the running stack (design
# docs/designs/2026-10-02-coworkspace-docker-redeploy-design.md; environment-variables
# design 2026-12-19 §3 item 10 / §6 stage 4C).
#
#   ./rebuild.sh             rebuild the gateway image (src/web) and recreate containers
#   ./rebuild.sh --runtime   also rebuild the per-turn runtime image from the Hermes
#                            checkout (build-runtime-image.sh) and gate it
#
# Ordering (stage 4C): preflight docker/.env, build gateway image, build the runtime image
# under a candidate tag when --runtime is passed, run the in-image SQLite version gate inside
# the gateway image and the runtime candidate image, and only after both gates pass retag the
# runtime candidate to CO_WORKSPACE_RUNTIME_IMAGE and recreate containers. A failing build
# or gate exits nonzero and leaves the running containers and the published runtime tag
# unchanged (the candidate tag is discarded best-effort).
#
# Templates are NOT part of this: /workspace is a live bind mount, so template edits
# reach the next tenant provisioning without any rebuild. The operator's compose
# layering is preserved — this script only calls plain `docker compose`, which picks up
# COMPOSE_FILE from .env in this directory.
set -eu

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
cd "$SCRIPT_DIR"

RUNTIME=0
for arg in "$@"; do
    case "$arg" in
        --runtime) RUNTIME=1 ;;
        *) echo "[FAIL] unknown argument: $arg (usage: $0 [--runtime])" >&2; exit 2 ;;
    esac
done

command -v docker >/dev/null 2>&1 || { echo "[FAIL] docker not found" >&2; exit 1; }

ENV_FILE="$SCRIPT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
    echo "[FAIL] $ENV_FILE not found — copy .env.sample to .env and fill in the required values" >&2
    exit 1
fi

# host preflight: the gateway container cannot see docker/.env, so rebuild.sh checks that
# it is not group/world accessible (expected mode 0600). Portable stat for macOS/Linux.
case "$(uname -s 2>/dev/null || echo unknown)" in
    Darwin|*BSD) ENV_MODE=$(stat -f '%Lp' "$ENV_FILE") ;;
    *) ENV_MODE=$(stat -c '%a' "$ENV_FILE") ;;
esac
ENV_MODE_TAIL=$(printf '%s' "$ENV_MODE" | sed -n 's/.*\([0-7][0-7][0-7]\)$/\1/p')
if [ -z "$ENV_MODE_TAIL" ]; then
    echo "[FAIL] cannot determine the mode of $ENV_FILE (stat returned '$ENV_MODE')" >&2
    exit 1
fi
case "$ENV_MODE_TAIL" in
    [0-7]00) ;;
    *)
        echo "[FAIL] $ENV_FILE is group/world accessible (mode $ENV_MODE) — run: chmod 600 $ENV_FILE" >&2
        exit 1
        ;;
esac

# Last uncommented KEY=value assignment from .env (strip CR, quotes and trailing comments).
dotenv_value() {
    key="$1"
    line=$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)
    [ -n "$line" ] || return 0
    val=${line#*=}
    val=$(printf '%s' "$val" | tr -d '\r')
    case "$val" in
        \"*\") val=${val#\"}; val=${val%\"} ;;
        \'*\') val=${val#\'}; val=${val%\'} ;;
    esac
    printf '%s' "$val" | sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//'
}

# Env override wins over .env (compose interpolation has the same precedence).
if [ -n "${HERMES_TAG:-}" ]; then
    TAG="$HERMES_TAG"
else
    TAG=$(dotenv_value HERMES_TAG)
fi
if [ -z "$TAG" ]; then
    echo "[FAIL] HERMES_TAG is required — set a pinned tag or tag@sha256:digest in $ENV_FILE" >&2
    exit 1
fi
if [ "$TAG" = "latest" ]; then
    echo "[FAIL] HERMES_TAG must be a pinned tag or tag@sha256:digest, not 'latest' ($ENV_FILE)" >&2
    exit 1
fi

if [ -n "${CO_WORKSPACE_GATEWAY_IMAGE:-}" ]; then
    IMAGE_GATEWAY="$CO_WORKSPACE_GATEWAY_IMAGE"
else
    IMAGE_GATEWAY=$(dotenv_value CO_WORKSPACE_GATEWAY_IMAGE)
fi
[ -n "$IMAGE_GATEWAY" ] || IMAGE_GATEWAY="co-workspace-gateway:latest"

if [ -n "${CO_WORKSPACE_RUNTIME_IMAGE:-}" ]; then
    IMAGE_RUNTIME="$CO_WORKSPACE_RUNTIME_IMAGE"
else
    IMAGE_RUNTIME=$(dotenv_value CO_WORKSPACE_RUNTIME_IMAGE)
fi
[ -n "$IMAGE_RUNTIME" ] || IMAGE_RUNTIME="co-workspace-runtime:latest"

# Local candidate tag for the runtime image: registry/name:tag -> registry/name:gate-candidate-$$,
# registry/name (no tag) -> registry/name:gate-candidate-$$. The published tag is untouched
# until the SQLite gate passes on the candidate.
runtime_candidate_tag() {
    _img="$1"
    _last="${_img##*/}"
    case "$_last" in
        *:*) _repo="${_img%:*}" ;;
        *) _repo="$_img" ;;
    esac
    printf '%s:gate-candidate-%s' "$_repo" "$$"
}

echo "[preflight] $ENV_FILE is owner-only (mode $ENV_MODE); HERMES_TAG=$TAG"

echo "[build] Building images from the workspace checkout (gateway, plus the broker when the isolation layer is active)…"
docker compose build

if [ "$RUNTIME" = "1" ]; then
    IMAGE_RUNTIME_CANDIDATE=$(runtime_candidate_tag "$IMAGE_RUNTIME")
    echo "[runtime] Rebuilding the turn runtime image from the Hermes checkout (candidate $IMAGE_RUNTIME_CANDIDATE)…"
    CO_WORKSPACE_RUNTIME_IMAGE="$IMAGE_RUNTIME_CANDIDATE" "$SCRIPT_DIR/build-runtime-image.sh"
fi

echo "[gate] Running the in-image SQLite version gate (gateway image: $IMAGE_GATEWAY)…"
if [ "$RUNTIME" = "1" ]; then
    if ! docker run --rm --entrypoint bun -e HERMES_TAG="$TAG" "$IMAGE_GATEWAY" src/sqlite-version-gate.ts "$TAG"; then
        docker rmi "$IMAGE_RUNTIME_CANDIDATE" >/dev/null 2>&1 || true
        exit 1
    fi
else
    docker run --rm --entrypoint bun -e HERMES_TAG="$TAG" "$IMAGE_GATEWAY" src/sqlite-version-gate.ts "$TAG"
fi

if [ "$RUNTIME" = "1" ]; then
    echo "[gate] Running the in-image SQLite version gate (runtime candidate: $IMAGE_RUNTIME_CANDIDATE)…"
    if ! docker run --rm --entrypoint bun -e HERMES_TAG="$TAG" "$IMAGE_RUNTIME_CANDIDATE" src/sqlite-version-gate.ts "$TAG"; then
        docker rmi "$IMAGE_RUNTIME_CANDIDATE" >/dev/null 2>&1 || true
        echo "[FAIL] SQLite version gate failed for runtime candidate $IMAGE_RUNTIME_CANDIDATE; $IMAGE_RUNTIME is unchanged" >&2
        exit 1
    fi
    echo "[runtime] Gate passed — retagging $IMAGE_RUNTIME_CANDIDATE -> $IMAGE_RUNTIME"
    docker tag "$IMAGE_RUNTIME_CANDIDATE" "$IMAGE_RUNTIME"
    docker rmi "$IMAGE_RUNTIME_CANDIDATE" >/dev/null 2>&1 || true
fi

echo "[deploy] Recreating containers whose image or config changed…"
docker compose up -d --remove-orphans

if [ "$RUNTIME" != "1" ]; then
    echo "[note] Turn runtime image untouched — pass --runtime after changing the Hermes checkout or HERMES_TAG."
fi

echo "Done. Gateway serves http://127.0.0.1:9030 (or the CO_WORKSPACE_PUBLISH mapping)."
