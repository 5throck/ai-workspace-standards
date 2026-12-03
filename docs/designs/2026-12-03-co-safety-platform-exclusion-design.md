# Co-safety platform skill exclusions

Status: Implemented
Date: 2026-12-03

## Problem

The co-safety template contains five `mirror: false` skills under four platform discovery directories. These 20 tracked copies are identical to their canonical `skills/` files, but platform discovery can expose skills intended for agent dispatch only. Nightly scaffold validation reports each copy as variant-mirror-parity drift.

## Decision

Remove only the 20 byte-identical platform copies; keep every canonical skill under `templates/co-safety/skills/`. The existing sync-skills distribution rule already excludes these skills and does not recreate them when absent. Preserve all other platform files and avoid making a generic project-side deletion rule: existing project mirrors can contain user changes and require provenance-aware adjudication. These five skills are `mirror: false`; this finding does not establish that they are `security-gate: true` or that credentials were exposed.

## Acceptance criteria

1. Every co-safety skill flagged `mirror: false` or `security-gate: true` is absent from all five template platform discovery directories.
2. All five canonical skills remain present, and sync-skills does not regenerate a flagged skill on a fresh mirror.
3. The nightly variant-mirror-parity check no longer reports these 20 copies. Other warnings are reported independently.
4. WS-03 checks the canonical skill instead of requiring a platform mirror only when valid canonical YAML explicitly declares `mirror: false` or `security-gate: true`. Missing, unreadable, or malformed frontmatter remains subject to the existing mirror requirement.
