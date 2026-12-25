#!/bin/sh
# Starts the co-workspace-next stack.
#   ./up.sh                 generate missing secrets, check, build, start
#   ./up.sh down [-v]       stop the stack (-v also removes its volumes)
# Settings: CO_WORKSPACE_NEXT_STATE (default ~/.co-workspace-next), LLM_BASE_URL and LLM_API_KEY
# for the first start. LOCAL_ISSUER=0 leaves the local OIDC issuer out (production).
set -eu
umask 077

HERE=$(cd "$(dirname "$0")" && pwd)
SERVICE=$(cd "$HERE/../.." && pwd)
STATE="${CO_WORKSPACE_NEXT_STATE:-$HOME/.co-workspace-next}"
ENV_FILE="$STATE/stack.env"
# A second copy (the contract run) uses its own project, ports, state folder and override.
PROJECT="${CO_WORKSPACE_NEXT_PROJECT:-co-workspace-next}"
export CO_WORKSPACE_NEXT_INSTANCE="$PROJECT"
SECRETS="CREDS_KEY CREDS_IV JWT_SECRET JWT_REFRESH_SECRET MONGO_ROOT_PASSWORD MONGO_APP_PASSWORD VALKEY_PASSWORD WORKSPACE_SERVICE_TOKEN WORKSPACE_LINK_KEY OIDC_CLIENT_SECRET"

fail() { echo "[FAIL] $1" >&2; exit 1; }
value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }
compose() {
  files="-f $HERE/docker-compose.yml"
  [ "${LOCAL_ISSUER:-1}" != 1 ] || files="$files -f $HERE/docker-compose.local-issuer.yml"
  [ -z "${CO_WORKSPACE_NEXT_OVERRIDE:-}" ] || files="$files -f $CO_WORKSPACE_NEXT_OVERRIDE"
  # shellcheck disable=SC2086
  docker compose -p "$PROJECT" --env-file "$ENV_FILE" $files "$@"
}
case "$HERE${CO_WORKSPACE_NEXT_OVERRIDE:-}" in *" "*) fail "the paths of the compose files must not hold spaces" ;; esac

# Compose lets a shell variable replace the value of --env-file, which would pass a secret by the
# checks below. After the first start, stack.env is the only source.
forget_shell_secrets() {
  # shellcheck disable=SC2086
  unset $SECRETS LLM_BASE_URL LLM_API_KEY
}

if [ "${1:-}" = down ]; then
  shift
  [ -f "$ENV_FILE" ] || fail "no $ENV_FILE"
  forget_shell_secrets
  compose down "$@"
  exit 0
fi

command -v docker >/dev/null 2>&1 || fail "docker not found"
command -v openssl >/dev/null 2>&1 || fail "openssl not found"
command -v bun >/dev/null 2>&1 || fail "bun not found"
case "$STATE" in /*) ;; *) fail "CO_WORKSPACE_NEXT_STATE must be an absolute path" ;; esac
mkdir -p "$STATE"
case "$(cd "$STATE" && git rev-parse --is-inside-work-tree 2>/dev/null || true)" in
  true) git -C "$STATE" check-ignore -q . || fail "$STATE is inside a git work tree; secrets must stay outside git" ;;
esac

if [ ! -f "$ENV_FILE" ]; then
  [ -n "${LLM_BASE_URL:-}" ] && [ -n "${LLM_API_KEY:-}" ] || fail "set LLM_BASE_URL and LLM_API_KEY for the first start"
  {
    echo "LLM_BASE_URL=$LLM_BASE_URL"
    echo "LLM_API_KEY=$LLM_API_KEY"
    echo "CO_WORKSPACE_NEXT_DATA=${CO_WORKSPACE_NEXT_DATA:-$STATE/data}"
    for name in LIBRECHAT_PORT LINK_PORT ISSUER_PORT; do
      eval "v=\${$name:-}"
      [ -z "$v" ] || echo "$name=$v"
    done
    for name in $SECRETS; do
      case "$name" in
        CREDS_IV) echo "$name=$(openssl rand -hex 16)" ;;
        *) echo "$name=$(openssl rand -hex 32)" ;;
      esac
    done
  } > "$ENV_FILE"
  echo "[OK] wrote $ENV_FILE"
fi

forget_shell_secrets

for name in $SECRETS; do
  v=$(value "$name")
  [ ${#v} -ge 32 ] || fail "$name in $ENV_FILE is empty or too short"
  case "$v" in *change*|*sample*|*example*|'<'*) fail "$name in $ENV_FILE is a sample value" ;; esac
done
[ -n "$(value LLM_BASE_URL)" ] && [ -n "$(value LLM_API_KEY)" ] || fail "LLM_BASE_URL and LLM_API_KEY must be set in $ENV_FILE"

# A port or a project name that something else holds would mix this stack with another service.
foreign=$(docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Label "com.docker.compose.project.working_dir"}}' | sort -u | grep -v -x -F "$HERE" || true)
[ -z "$foreign" ] || fail "compose project $PROJECT already exists in another folder: $foreign"
own=$(docker ps --filter "label=com.docker.compose.project=$PROJECT" -q)
if [ -z "$own" ]; then
  for name in LIBRECHAT_PORT:9045 LINK_PORT:9046 ISSUER_PORT:9455; do
    port=$(value "${name%:*}")
    port=${port:-${name#*:}}
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then fail "port $port is in use (${name%:*})"; fi
  done
fi

# Pinned images, from the only place that names a version.
images=$(bun "$SERVICE/scripts/external-images.ts" env) || fail "external-deps.json has no usable pins"
sed -i.bak '/^[A-Z0-9_]*_IMAGE=.*@sha256:/d' "$ENV_FILE" && rm -f "$ENV_FILE.bak"
echo "$images" >> "$ENV_FILE"
# The one image that is built here: the workspace server, broker, local issuer and test mock.
sed -i.bak '/^WORKSPACE_IMAGE=/d' "$ENV_FILE" && rm -f "$ENV_FILE.bak"
echo "WORKSPACE_IMAGE=${WORKSPACE_IMAGE:-co-workspace-next:dev}" >> "$ENV_FILE"

data=$(value CO_WORKSPACE_NEXT_DATA)
mkdir -p "$data/teams" "$data/workspaces"
# The server and the tool containers run as uid 10000 and must read the bundles.
chmod 0755 "$data" "$data/teams"
if [ "$(uname)" = Linux ] && [ "$(id -u)" != 10000 ]; then
  echo "[WARN] on Linux give uid 10000 write access to $data (workspaces and the database)"
fi

"$SERVICE/docker/build-tools-image.sh"
compose build workspace
compose up -d --wait
bun "$SERVICE/scripts/librechat-ops.ts" service-account >/dev/null
echo "[OK] $PROJECT is up: http://127.0.0.1:$(value LIBRECHAT_PORT | grep . || echo 9045)"
