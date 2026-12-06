# External-Deps Image Type

- **Spec ID:** `2026-12-06-external-deps-image-type-design`
- **Status:** Implemented
- **Date:** 2026-12-06
- **Scope:** `scripts/lib/external-deps.ts`, `scripts/external-deps.ts`, `upgrade-project.ts` EXTERNAL DEPS pass, `validate-templates.ts` seed check; delivered to L1/L3 (external-deps is already `L0+L1`)
- **Related:** `docs/designs/2026-11-07-external-deps-standard-design.md` (N4 carve-out); `docs/designs/2026-11-07-external-deps-machinery-design.md`; `docs/decisions/DEC-20261206-02.md`; `DEC-20261119-02` (co-security ARTEX separate-service boundary)

## Summary

`external-deps.json` v2 tracked **git-repo clones only** (`repo` + `pin` + `install` + `install_dir`). Non-git sources were an explicit non-goal (standard N4). That left image-shaped dependencies — a published container image consumed as a sidecar/service, never cloned or rebuilt — with no machine-readable registry. co-security's ARTEX is exactly this shape: `ghcr.io/jiwoochris/artex-global:${ARTEX_TAG}`, consumer-only REST/SSE, upstream never modified.

This design adds a **`type: "image"` entry** to the same manifest and schema v2. It is additive: an entry without `type` is a git entry, so every existing manifest keeps its current meaning.

## Requirements

1. **Discriminator.** `type?: "git" | "image"`; absent = `git`. Image entries require schema v2.
2. **Image fields.** `id`, `type: "image"`, `image` (registry/namespace/name, lower case, **no tag and no scheme**), `pin` (container tag, **not `latest`**), optional `digest` (`sha256:<64 hex>`), `propagation`, `license`, `usage: "as-is"`, `adapter`, optional `license_decision`, `consumer`, `compatibility_test`, `market_scope`, `config`.
3. **No clone fields.** `repo`, `install`, `install_dir`, `commit`, `checksum`, `excluded_components` are rejected on an image entry; `image`/`digest` are rejected on a git entry.
4. **License policy carve-out.** An image runs as a separate service across a network boundary, so AGPL/GPL image licenses classify as `review-standalone` and require a `license_decision` (the co-security `DEC-20261119-02` boundary). Without a decision they fail. Nothing else about `EXTERNAL_DEP_LICENSE_POLICY` changes for git entries.
5. **Install.** `install` pulls `${image}:${pin}` via `docker pull` (argv array, no shell) and records the resolved `RepoDigests` digest as the advisory drift tripwire (the image analogue of `commit`).
6. **Verify.** Image entries run V1 (shape), V2 (license), V4 (adapter), V10 (market scope), V11 (config), V7 (pin resolves via `docker manifest inspect` when not `--manifest-only`), and V12 (digest recorded — WARN when absent). Clone-only checks V3/V3a/V5/V6/V8/V9 are skipped.
7. **Update pass.** `check-updates` verifies a pinned image tag resolves; automatic newer-tag discovery is **out of scope** for v1 (registry auth/tag pagination is a separate problem). The upgrade pass reports image entries as manual pin moves and never moves them.
8. **Delivery.** `external-deps.ts` and `lib/external-deps.ts` are already `L0+L1`; the templates seeds document the image shape in their `$comment`.
9. **No secrets.** The entry carries no credentials; registry auth stays in the operator's Docker config, never in the manifest.

## Schema Example

```jsonc
{
  "id": "artex",
  "type": "image",
  "image": "ghcr.io/jiwoochris/artex-global",
  "pin": "v0.3.15-global.1",
  "digest": "sha256:…",                     // optional; recorded by install
  "propagation": "never",
  "license": "AGPL-3.0",
  "usage": "as-is",
  "adapter": "services/assessment-service/src/services/artex-client.ts",
  "license_decision": "DEC-20261119-02",
  "compatibility_test": "bun scripts/compat-probe.ts"
}
```

## Acceptance Criteria

- AC-1: an image entry parses and round-trips `type`/`image`/`pin`/`digest`.
- AC-2: a tag or scheme inside `image`, `latest`, a malformed digest, a git-only field, or a missing required field is a parse error.
- AC-3: AGPL/GPL image entries without `license_decision` fail the license gate; with one they pass as `review-standalone`.
- AC-4: git entries keep their behavior (regression test).
- AC-5: `verify` skips clone-only checks for image entries and emits V7/V12; `install` pulls and records the digest.
- AC-6: `upgrade-project` never moves an image pin and reports it as manual.
- AC-7: templates seeds document the image shape.

## Test Plan

- Unit: `tests/unit/external-deps-image.test.ts` (13 cases: parse, field rules, license carve-out, pre-install gate).
- Regression: `tests/unit/external-deps.test.ts`, `external-deps-config.test.ts`, `external-deps-cli.test.ts`.
- Static: `bun scripts/typecheck.ts`, `bun scripts/audit.ts`, `bun scripts/validate-templates.ts`.

## Limits

- Image tag discovery is manual; `check-updates` only verifies the pinned tag resolves.
- Digest resolution requires Docker on the host; `--manifest-only` verify never calls Docker.
- A multi-arch image digest is the manifest-list digest Docker records; per-platform digests are out of scope.
- Live fleet adoption (e.g. adding ARTEX to co-security) is a separate, project-gated change.
