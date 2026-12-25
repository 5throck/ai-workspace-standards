# co-newbiz web production image (ADR-0069 stack: Next.js Route Handlers +
# App Router on the Bun runtime — db/client.ts imports bun:sqlite, so the
# server MUST run under bun, never bare Node).
#
# Build context is the REPOSITORY ROOT, not app/web-next/ — the app imports
# the shared SQLite layer from ../../db AND parts of the root scripts/ tree
# (build-time imports plus runtime spawns like report.ts / newbiz.ts
# calibrate), so the image carries scripts/ and root node_modules too.
# The build therefore always runs as:
#   docker build -f docker/Dockerfile -t co-newbiz-web .
# (docker-compose.yml and .github/workflows/docker.yml already pass these.)

# BUN_VERSION mirrors toolchain.json `bun` (ADR-0109 Amendment 1); kept equal by `bun scripts/toolchain-check.ts --sync`.
ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /repo
# Root workspace deps — runtime-spawned scripts under scripts/ import these.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
# App deps — build stage needs devDependencies (typescript, prisma CLI).
COPY app/web-next/package.json app/web-next/package.json
COPY app/web-next/bun.lock app/web-next/bun.lock
# --ignore-scripts: the slim oven/bun image has no node-gyp toolchain, and
# better-sqlite3's install script (prebuild-install || node-gyp rebuild) is
# the one dep that wants one. Nothing in the app imports better-sqlite3 or
# @prisma/adapter-better-sqlite3 at runtime — db/client.ts uses bun:sqlite —
# and no remaining dependency needs a postinstall (verified by the boot +
# /api/health smoke test after every build).
RUN cd app/web-next && bun install --frozen-lockfile --ignore-scripts

FROM deps AS build
# Governance trees the app reads at build (page-data collection / static JSON
# imports) and at runtime (proc-resolve / _committees.yaml / flow.spec.yaml /
# docs/adr admin route / docs/wiki/<locale>/images PNG route) — walk-up locators
# expect them under /repo. Copy only the runtime/build docs subset so client
# drafts (docs/reports/), evidence, media, designs, and runbooks never enter
# the image.
COPY db ./db
COPY scripts ./scripts
COPY procedures ./procedures
COPY process ./process
COPY docs/adr ./docs/adr
COPY docs/governance/governance-registry.generated.json ./docs/governance/governance-registry.generated.json
COPY docs/wiki/ko/images ./docs/wiki/ko/images
COPY docs/wiki/en/images ./docs/wiki/en/images
COPY docs/wiki/ja/images ./docs/wiki/ja/images
COPY mcp ./mcp
COPY packages ./packages
COPY glossary ./glossary
# glossary-lint (admin glossary console) scans the skill documents.
COPY skills ./skills
COPY config ./config
COPY app/web-next ./app/web-next
# prisma.config.ts reads app/web-next/.env only when DATABASE_URL is unset —
# provide a build-time value so `prisma generate` never needs a (gitignored,
# absent) .env file inside the image build.
ENV DATABASE_URL="file:/tmp/prisma-build.db"
RUN cd app/web-next && bun run prisma:generate && bun run build

FROM oven/bun:${BUN_VERSION} AS runtime
# Source repository URL for the image label; empty unless the build passes it.
ARG CO_NEWBIZ_IMAGE_SOURCE=""
LABEL org.opencontainers.image.source=${CO_NEWBIZ_IMAGE_SOURCE}
LABEL org.opencontainers.image.description="co-newbiz web + API (Next.js on Bun)"
# Which commit this image was built from. Stamped at build time so "which
# commit is deployed?" is answerable from metadata alone: CI passes GITHUB_SHA,
# scripts/deploy-web.ts --build passes `git rev-parse HEAD`, and
# docker-compose.yml forwards CO_NEWBIZ_REVISION (default "unknown"). An image
# labelled "unknown" predates 2026-12-08 — identify it with the content check
# in docs/runbooks/deployment.md §8 instead.
ARG CO_NEWBIZ_REVISION=unknown
LABEL org.opencontainers.image.revision=${CO_NEWBIZ_REVISION}
ENV NODE_ENV=production
# Bound the HTTP request-receive phase (stalled uploads) on every server the
# runtime creates — design 2026-12-19-web-assessment-final-residuals §1.
ENV BUN_OPTIONS="--preload /repo/app/web-next/lib/http-timeout-preload.cjs"
# Boot applies pending migrations and bootstraps the first admin account
# automatically (app/web-next/instrumentation.ts). Do NOT point
# CO_NEWBIZ_DB_PATH outside the repo layout: db/client.ts derives DB_DIR
# (and the migrations location) as the parent of the DB's parent, so the
# volume is mounted at the app's own <repo>/db/data directory instead.
ENV CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/db ./db
COPY --from=build /repo/db/data/base-rates /opt/co-newbiz/reference/base-rates
COPY --from=build /repo/scripts ./scripts
COPY --from=build /repo/procedures ./procedures
COPY --from=build /repo/process ./process
COPY --from=build /repo/docs/adr ./docs/adr
COPY --from=build /repo/docs/governance/governance-registry.generated.json ./docs/governance/governance-registry.generated.json
COPY --from=build /repo/docs/wiki/ko/images ./docs/wiki/ko/images
COPY --from=build /repo/docs/wiki/en/images ./docs/wiki/en/images
COPY --from=build /repo/docs/wiki/ja/images ./docs/wiki/ja/images
COPY --from=build /repo/mcp ./mcp
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/glossary ./glossary
COPY --from=build /repo/skills ./skills
COPY --from=build /repo/config ./config
COPY --from=build /repo/app/web-next/node_modules ./app/web-next/node_modules
COPY --from=build /repo/app/web-next/.next ./app/web-next/.next
COPY --from=build /repo/app/web-next/public ./app/web-next/public
COPY --from=build /repo/app/web-next/package.json ./app/web-next/package.json
COPY --from=build /repo/app/web-next/next.config.ts ./app/web-next/next.config.ts
# Two docker-exec-side import surfaces reach into app/web-next source that the
# selective app COPYs above omit, and BOTH must resolve inside the image
# (guarded by tests/unit/dockerfile-next-config-imports.test.ts):
#   1. next.config.ts imports ./lib/dev-origins.ts at server start;
#   2. the docker-exec scheduler (scripts/co-newbiz/schedule-tick.ts,
#      run-job.ts, job-worker.ts and every handler under jobs/) statically
#      imports lib/** at process start — schedule/cron.ts, dart-client, llm,
#      the analysis pipeline — plus i18n/config and the locales JSON data.
# lib/, i18n/ and locales/ are copied wholesale so any new import edge stays
# covered. 2026-11-29: prod ticks had been crashing since ~Nov 20 on the
# missing schedule/cron.ts (ADR-0189); this COPY set is that incident's fix.
COPY --from=build /repo/app/web-next/lib ./app/web-next/lib
COPY --from=build /repo/app/web-next/i18n ./app/web-next/i18n
COPY --from=build /repo/app/web-next/locales ./app/web-next/locales
# Optional Monte Carlo engine layer (python/sim_engine). SIM_GPU selects what
# the image carries — it is a BUILD argument, so GPU variants are separate
# images:
#   none (default)  no Python at all: the app uses its in-process TS simulator
#   cpu             Python + numpy engine, no torch
#   cuda|rocm|xpu   cpu + the matching accelerator extra (python/requirements-gpu-<x>.txt)
# Build:  docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .
# (mps is macOS-only and cannot be built into a Linux image.) The GPU must be
# passed through at run time (e.g. `docker run --gpus all` for cuda); without a
# visible device the engine falls back to CPU. The venv lives at /repo/.venv,
# where app/web-next/lib/sim-engine.ts looks for it. Runs as root, no sudo:
# apt installs the interpreter, then scripts/co-newbiz/setup-python-env.ts does the rest.
ARG SIM_GPU=none
COPY python ./python
RUN case "$SIM_GPU" in \
      none) echo "SIM_GPU=none: skipping the Python engine layer" ;; \
      cpu|cuda|rocm|xpu) \
        apt-get update \
        && apt-get install -y --no-install-recommends python3 python3-venv python3-pip \
        && rm -rf /var/lib/apt/lists/* \
        && if [ "$SIM_GPU" = "cpu" ]; then GPU_FLAG=none; else GPU_FLAG="$SIM_GPU"; fi \
        && bun scripts/co-newbiz/setup-python-env.ts --gpu="$GPU_FLAG" ;; \
      *) echo "invalid SIM_GPU=$SIM_GPU (none|cpu|cuda|rocm|xpu)" >&2; exit 2 ;; \
    esac
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh \
  && mkdir -p /repo/db/data /backups \
  && chown -R bun:bun /repo /backups
USER bun
VOLUME /repo/db/data
EXPOSE 7749
WORKDIR /repo/app/web-next
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["bun", "--bun", "next", "start", "-p", "7749"]
