# Delivery Truthfulness: Block-Level LOCAL-PATCH Coverage, In-Sync JSON Visibility, and the Composed-Body Canonical

- **Spec ID:** `2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage`
- **Status:** Implemented
- **Date:** 2026-12-09
- **Scope:** `scripts/lib/upgrade-policy.ts` v1.66.0,
  `scripts/helpers/local-patch-coverage.ts` v1.0.0 (new),
  `scripts/helpers/agent-frontmatter-equivalence.ts` v1.1.0,
  `scripts/upgrade-project.ts` v1.139.0, `scripts/fleet-script-parity.ts` v1.4.0,
  `scripts/mcp-upstream-server.ts` v1.21.0, `scripts/SCRIPTS.md`,
  delivered mirrors under `templates/common/scripts/`, tests
- **Related:** `docs/adr/0115-delivery-integrity.md` (the invariants this
  implements), `docs/designs/2026-12-09-fleet-delivery-integrity-design.md`
  (the F5 honesty check this extends), `docs/decisions/DEC-20261209-01.md`
  (the composed-body ruling), upstream `U-20261209-006` (a/b/c),
  `U-20261209-007` (C), `U-20261209-008` (see ADR-0116), ADR-0074 (Design Gate)

## 1. Problem

Three delivery surfaces could report less than the truth. Each defect is a
different way the engine's output was silent where it should have spoken.

### U-006a — a marker count is not coverage

The LOCAL-PATCH report printed one line per marker and a per-file protection
status. A file carrying **one** marker and **ten** evolved blocks looked fully
registered. The engine could not answer "how much intentional divergence has no
registration?" because it never compared markers to divergent blocks. The
instruction census already computes the divergent blocks (`EVOLVED_REGION` /
`TEMPLATE_AHEAD_REGION`); no consumer measured marker coverage against them.

### U-006b — an in-sync JSON file was invisible

The JSON_MERGE branch printed `OK … (json merge — in sync)` and `continue`d
without recording a decision. The delivery manifest's `decisions[]` therefore
carried no row for the file, and the upstream server's `deliveredFiles()` read
only `files[]` — the paths this run **wrote**. A file a prior run delivered and
an in-sync run left untouched read as *never delivered*.

### U-006c — the .gemini verdict overclaimed, and deny posture was unreported

The graft-check clean branch recorded `clean — no graft-era entries, trail
present`. That verdict is scoped to `mcpServers`; it said nothing about the rest
of the settings file, so a reader could take it as a whole-file clean bill of
health while a JSON_MERGE divergence sat elsewhere. Separately, permission-deny
posture was unclassified: a project that had **lost** a template deny entry (a
posture regression) produced no row, because the merge silently re-added it.

### U-007(C) — the composed-body canonical was unprovable

An extends-stub path resolves to one composed body. The stub delivery verdict
was `STUB_SKIP`, which says "the stub never delivers here" — it does **not** say
whether the project's body equals the canonical composed body. The decision log
could not distinguish a resolved-in-sync file from a drifted one, and the
semantic-equivalence guard that suppresses false same-version conflicts was
pinned to `agents/i18n-specialist.md` only.

## 2. Requirements

1. Report block-level LOCAL-PATCH coverage per marker-carrying file: marked /
   evolved blocks and lines, unregistered blocks and lines, and template-ahead
   blocks **separately**. Under-coverage is WARN and never blocks (only ERROR
   does).
2. An in-sync JSON_MERGE file records a decision row naming the path and the
   project-only entries the merge preserved. It is not added to `files[]`.
3. Upstream delivery provenance is `files[] ∪ baselines`, not `files[]` alone.
4. The `.gemini` graft verdict is scoped to `mcpServers`; file-level settings
   divergence is the JSON_MERGE census row's job.
5. Permission-deny posture is classified: project-only deny entries are INFO
   (hardening); a template deny entry absent from the project is WARN.
6. A composed stub path records `STUB_RESOLVED_IN_SYNC` (INFO) when the
   post-merge body equals the composed body, or `STUB_RESOLVED_DRIFT` (WARN,
   real line delta) when it does not. `STUB_SKIP` stays the delivery verdict.
7. The same-version semantic-equivalence guard applies to every composed stub
   agent, not only the i18n agent.
8. No existing row text or verdict changes beyond the stated additions. The
   existing D4 CONFLICT behaviour for project-authored agent bodies is untouched.

## 3. The invariant

> **A delivery claim is observable or it is not a claim. Coverage is measured
> per block, provenance is the union of writes and baselines, and a composed
> stub's body is canonical — the log says whether it holds.**

This design implements the U-006/U-007 half of the delivery-integrity invariants
recorded in ADR-0115; the #2508 half (F5 honesty, common-dir delivery, `.git`
membership, template-section guard) is recorded there and in
`docs/designs/2026-12-09-fleet-delivery-integrity-design.md`.

## 4. Chosen fixes

### U-006a — `censusDivergentBlocks` + `measureLocalPatchCoverage`

`censusInstructionRegions`'s hunk loop is extracted into a pure
`censusDivergentBlocks(projectContent, templateContent, rel): DivergentBlock[]`
returning `{kind, start, end, lines}` per out-of-zone block. `added` blocks are
project-authored (EVOLVED material); `removed` blocks are a zero-length
insertion point at the template's anchor. `censusInstructionRegions` builds its
rows from the same analysis, so row text is byte-identical (pinned by a
fixture test).

`scripts/helpers/local-patch-coverage.ts` maps those blocks onto markers:

```ts
measureLocalPatchCoverage(projectText, templateText, rel) → {
  markedBlocks, evolvedBlocks, evolvedLines, markedLines,
  unregisteredBlocks, unregisteredLines, templateAheadBlocks
}
```

A block is **marked** only if a `LOCAL-PATCH` marker is inside its line range or
on the two lines immediately above it. `TEMPLATE_AHEAD_REGION` is a separate
class and is never counted against marker compliance.

The upgrade report prints, per marker-carrying file:

```
scripts/lib/fleet.ts — 1 marker(s) cover 1/2 evolved block(s) (1/3 line(s)); 1 block(s)/2 line(s) unregistered; 0 template-ahead block(s) reported separately
```

and records one `LOCAL_PATCH_COVERAGE` (WARN) row per under-covered file.
`fleet-script-parity` keeps the `local-patch` label and adds
`unregistered-blocks=` to its per-repo summary. Parity never fails on it.

### U-006b — `JSON_IN_SYNC` + provenance union

The `!changed` JSON branch records `JSON_IN_SYNC` (INFO) naming the preserved,
deduped, capped project-only entries before `continue`; the path is deliberately
not added to `files[]`. `mcp-upstream-server.deliveredFiles()` returns
`new Set([...files, ...Object.keys(baselines ?? {})])`, so a path delivered by a
prior run and an in-sync run reports as delivered.

### U-006c — scoped graft verdict + deny posture

The JSON graft clean row reads:

```
clean — no graft-era MCP entries (mcpServers only); file-level settings divergence is reported by the JSON_MERGE census row
```

`missingTemplatePermissionDeny(template, project)` returns template deny entries
absent from the project (WARN — regression). Project-only deny entries are
recorded as INFO (hardening). Both run in the changed and in-sync JSON arms.

### U-007(C) — composed-body canonical

`composedBodyEquivalent(projectContent, composedContent)` compares BODIES only
(frontmatter stripped, CRLF normalized, trailing blanks dropped);
`composedBodyLineDelta` returns the multiset symmetric difference for the WARN
detail.

For `MERGE_MANAGED` `agents/pm.md` (the only MERGE-owned stub today), the
comparison runs on the **post-merge** `finalContent` inside
`mergeWorkspaceManaged` — equal → `STUB_RESOLVED_IN_SYNC` (INFO); different →
`STUB_RESOLVED_DRIFT` (WARN with the real line delta). The stub's delivery
verdict remains `STUB_SKIP`.

`equivalentComposedAgent` generalises the former i18n-only semantic-equivalence
guard; the i18n wrapper stays for its existing call sites/tests. The D4 CONFLICT
behaviour for genuinely project-authored agent bodies is unchanged (pinned by
the existing test).

**Ruling (DEC-20261209-01):** for extends-stub paths the composed body is
canonical; a project copy that equals it is in sync even when its frontmatter
field order or project-maintained dates differ. Real body divergence is reported,
never silently normalised.

## 5. Behaviour matrix

| Input | before | after |
|---|---|---|
| a marked file with 10 evolved blocks and 1 marker | "1 marker" (looks covered) | `1/10 block(s)` + `LOCAL_PATCH_COVERAGE` WARN |
| template-ahead content in a marked file | mixed into the marker count | reported separately, never a compliance failure |
| an in-sync `.claude/settings.json` | `OK` line, no decision row | `JSON_IN_SYNC` (INFO) naming preserved entries |
| upstream intake for a prior-delivered, in-sync path | `in_last_delivery=false` | `true` (baselines are provenance) |
| `.gemini` clean graft verdict | "clean — no graft-era entries, trail present" | scoped to `mcpServers`; settings divergence named by JSON_MERGE |
| project lost a template deny entry | silent re-add | WARN posture regression |
| project-only deny entries | unclassified | INFO (hardening) |
| `agents/pm.md` body == composed body | `STUB_SKIP` only | `STUB_SKIP` + `STUB_RESOLVED_IN_SYNC` |
| `agents/pm.md` body diverges | `STUB_SKIP` only | `STUB_SKIP` + `STUB_RESOLVED_DRIFT` (line delta) |
| a non-i18n composed stub with equivalent metadata order | false CONFLICT risk | semantic-equivalence guard applies |

## 6. Non-goals

- No change to the LOCAL-PATCH marker grammar or the MARKER_LOSS guard.
- No blocking gate on coverage; WARN never flips an exit code.
- No change to the D4 CONFLICT matrix for agents/ bodies.
- No new managed-zone marker syntax.
- No change to which paths are delivered by which pass.

## 7. Verification

Unit:

- `tests/unit/local-patch-coverage.test.ts` — `censusDivergentBlocks` block
  shapes; `censusInstructionRegions` row text pinned; coverage marked /
  two-lines-above / unregistered / template-ahead-separate; composed-body
  equivalence and line delta; `missingTemplatePermissionDeny`.
- `tests/unit/fleet-script-parity.test.ts` — `unregisteredBlocks` in the
  summary and never flipping parity.
- `tests/unit/mcp-delivered-files.test.ts` — `files[] ∪ baselines`, v1 manifest,
  unsupported schema, `SERVER_VERSION` pin.
- `tests/unit/upgrade-stub-composed.test.ts` — pm.md `STUB_RESOLVED_IN_SYNC` and
  `STUB_RESOLVED_DRIFT` (post-merge), existing D4 CONFLICT test unchanged.
- `tests/unit/upgrade-truthfulness.test.ts` — the coverage report line + WARN
  row; `JSON_IN_SYNC` on a settled settings file.

Gates: `bun scripts/audit.ts`, `bun scripts/typecheck.ts`,
`bun scripts/validate-templates.ts`.

## 8. Deviations and notes

- The composed-body comparison for `agents/pm.md` runs inside
  `mergeWorkspaceManaged` on the post-merge `finalContent` (not the agents/ pass,
  which reads the pre-merge on-disk copy in dry-run). This preserves dry-run /
  apply parity.
- A fixture that writes the composed pm body **without** the stub `extends:`
  frontmatter triggers the legacy stub-shape conversion, whose own marker guard
  reports MARKER_LOSS; real project copies keep `extends:` (scaffold shape), so
  the tests use that shape.
- `scripts/upgrade-project.ts` is a protected path (ADR-0105); this change lands
  as a PR that stays open for human merge.
