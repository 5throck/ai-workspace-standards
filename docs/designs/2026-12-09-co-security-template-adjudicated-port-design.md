# co-security Template Adjudicated Port — Phase-4 Patch Layout and the Machine-Checked DG-AUTH-01 Gate

- **Spec ID:** `2026-12-09-co-security-template-adjudicated-port-design`
- **Status:** implemented
- **Date:** 2026-12-09
- **Owner:** architect (adjudication and design) + automation-engineer (execution)
- **Scope:** `templates/co-security/docs/phase-definitions.md` and `templates/co-security/decisions/gates.yaml` only. No `Projects/co-security` change lands in this task, and no other project or variant is touched.
- **Related:** `U-20261208-004` (phantom Phase-4 patch layout), `U-20261208-009` (narrative-only DG-AUTH-01), `docs/designs/2026-10-27-sync-overwrite-policy-design.md` §6 (adjudicated-port procedure), `DEC-20261111-01` (overwrite protection / marker-loss block), `docs/designs/2026-12-05-project-preserving-upgrade-dispositions-design.md` (keep-project review and its marker-loss exclusion), `docs/designs/2026-12-08-r4-readiness-conflict-dispositions-design.md` (co-security R4 deferral).

## 1. Summary

The owner approved the §6 adjudicated-port path for the two co-security files that keep the project from upgrading: `docs/phase-definitions.md` (upstream request `U-20261208-004`) and `decisions/gates.yaml` (upstream request `U-20261208-009`). This design records the adjudication, the per-delta inventory, the exact content ported template-side, and the marker disposition that lets the later co-security upgrade reach zero ERROR rows.

The template keeps both files marker-free. The project-side `LOCAL-PATCH` markers are **resolved by this port** and must be deleted on the project side before the re-upgrade; leaving them in place converts the delivery into a `MARKER_LOSS` block that no `keep-project` grant can waive.

## 2. Context — why the project cannot upgrade today

Verified with `bun scripts/upgrade-project.ts Projects/co-security --dry-run --yes` (zero-write, template `0.33.1`, project delivered `0.33.0`). The run reports **4 delivery conflicts (ERROR)**:

| Path | Pass | Class | Cause |
|---|---|---|---|
| `docs/phase-definitions.md` | DOCS_OVERWRITE | CONFLICT | project-evolved + template changed; carries `U-20261208-004` |
| `decisions/gates.yaml` | VARIANT ASSET DIRS | CONFLICT / MARKER_LOSS | project-evolved + template changed; carries `U-20261208-009` |
| `scripts/merge-gate.ts` | SYNC_IF_NEWER: scripts/ | CONFLICT | project copy v1.2.0 vs template v1.5.1 (stale drift) |
| `.env.sample` | ENV_SAMPLE SYNC | CONFLICT | region-neutral project vs template merge base |

This port adjudicates the first two. `scripts/merge-gate.ts` and `.env.sample` are not marker-carrying and are not template-content defects; they are separate dispositions (§7 step 4).

The two ported files cannot be resolved with a keep grant today. A `keep-project=decisions/gates.yaml` dry-run turns the row into `MARKER_LOSS` ("delivery would lower the LOCAL-PATCH marker count 1 → 0 … lost id: U-20261208-009"), because `markerLossBlocks()` runs before any keep acceptance and requirement 7 of the keep design explicitly excludes marker loss.

## 3. Inventory — every project-only delta classified (§6 steps 2–3)

Baseline for the diff is the template copy at the current `templates/VERSION` (`0.33.1`). `Projects/co-security` is at its last delivered template version `0.33.0`; the audit report `Projects/co-security/docs/reports/2026-12-08-template-drift-audit.md` supplies the divergence direction per file.

### 3.1 `docs/phase-definitions.md`

| Project-only delta | Classification | Disposition |
|---|---|---|
| Phase 4: `authors one Ansible playbook per finding at playbooks/PATCH-NNNN.yml` (replaces "develops remediation scripts and Ansible playbooks") | Correction — the agent definition is the executing authority | **ACCEPT (ported)** |
| Phase 4: output `docs/patches/PATCH_LOG.md` plus the "created at engagement time, not shipped" clause (replaces root `PATCH_LOG.md`) | Correction — removes a phantom root artifact | **ACCEPT (ported)** |
| PM Facilitation row 4: `docs/patches/PATCH_LOG.md` | Same correction | **ACCEPT (ported)** |
| `On-demand*` markers plus the common-agent-wave footnote | Documentation improvement for the three on-demand common specialists | **ACCEPT (ported)** |
| `<!-- LOCAL-PATCH(upstream-request: U-20261208-004) … -->` comment line | Transitional project-side registration | **REJECT for the template** (project-side marker, removed on the project side) |

After the port, the template copy equals the project copy minus the marker line, so removing that one line makes the file byte-identical.

### 3.2 `decisions/gates.yaml`

| Project-only delta | Classification | Disposition |
|---|---|---|
| `DG-AUTH-01` title: machine-checked gate, document/registry mode, names `scripts/verify-authorization-gate.ts` and the concrete evidence documents | Correction — U-20261208-009's reusable form | **ACCEPT (ported, one normalization)** — the project-internal "until upstream follow-up B" tracking phrase is dropped, because the template's own `pm-dispatch-gate` hook already consumes the artifact |
| `DG-AUTH-01` inputs: `docs/authorization.md`, `docs/scope.md`, `docs/authorization-registry.md` | Correction — concrete evidence paths | **ADAPT** — the gate schema (`decision-model.schema.json`, DEG-D-06) requires every input to be a declared `output_type`, and the skill-graph invariant fails on a file path. The inputs become the registered types `authorization_record`, `engagement_scope` and the new external `authorization_registry`; the concrete paths stay in the title and criterion 1, so nothing is lost |
| `DG-AUTH-01` criterion 1: gate script exits 0 at dispatch, artifact 24 h fresh / hash-pinned / window-bounded | Correction — the executable criterion | **ACCEPT (ported)** with the three evidence paths named inline |
| `DG-AUTH-01` criteria 2–3 | Already identical in the template | no change |
| Template-only line removed: criterion "Apply any additional project-specific authorization requirements." | Not a pass/fail criterion (the gate schema requires evaluable statements), and the project's complete gate replaces it | **DROP (accepted)** — the concrete criteria are now fully evaluable |
| `# LOCAL-PATCH(upstream-request: U-20261208-009) …` comment block | Transitional project-side registration | **REJECT for the template** (project-side marker, removed on the project side) |
| `DG-DELEGATION-CHANGE-01` adoption comment block | Project bookkeeping for the 0.33.1 drift audit | **REJECT** — project-local audit trail; the template already ships the gate |
| `DG-NETWORK-01` comment block and project body (`docker-compose.yml` input, loopback default, `DEC-20261121-02` `app:6636` carve-out) | Deliberate project decision bound to a project DEC and the project's compose file | **REJECT** — stays a reviewed project divergence; porting it would put a project DEC name and a nonexistent template input into every variant |

The template's `DG-NETWORK-01` therefore keeps its generic loopback wording, which the 2026-12-06 generalized gate deliberately chose. The residual divergence (the two comment blocks, `DG-NETWORK-01`, and the inputs/title normalization above) is resolved later by a hash-pinned `keep-project` grant (§7 step 3), not silently.

## 4. Decision — what lands template-side

1. **`templates/co-security/docs/phase-definitions.md`** — adopt the project's Phase-4 artifact layout (playbook per finding at `playbooks/PATCH-NNNN.yml`; log at `docs/patches/PATCH_LOG.md`; both created at engagement time and not shipped), align the PM Facilitation row, and carry the common-agent footnote. No `ansible/` tree and no root `PATCH_LOG.md` claim remain. This matches `agents/patch-engineer.md`, the executing authority.
2. **`templates/co-security/decisions/gates.yaml`** — replace the narrative `DG-AUTH-01` with the project's machine-checked form: the gate script named in the title, an executable first criterion (exit 0, 24 h fresh, hash-pinned, window-bounded over the three evidence documents), and the fail-closed blocking criterion. `DG-DELEGATION-CHANGE-01`, `DG-NETWORK-01` and `DG-SECURITY-01` stay as written. The evidence inputs are the registered types `authorization_record`, `engagement_scope` and `authorization_registry`, because the gate schema (DEG-D-06) and the skill-graph invariant require declared `output_type` references; the concrete paths ride in the title and criteria.
3. **`templates/co-security/procedures/_output-types.yaml`** — declare `authorization_registry` (`owner_agent: external`, `docs/authorization-registry.md`) so the registry evidence the gate consumes is a registered type, matching the existing `engagement_scope` / `change_request_payload` external-evidence pattern.
4. **No `LOCAL-PATCH` marker is introduced template-side.** The marker names a project-side upstream request; the template is the destination of a port, per §6 step 6 (the template side is the write target) and ADR-0097 (markers register pending work, they do not travel with promoted content).
5. **No `templates/VERSION` bump.** Both files are delivered by hash/content passes (DOCS_OVERWRITE and VARIANT ASSET DIRS), not by a version gate, so no release is required for the port to reach a project. Per the release-cut rule (`T-20261129-010`) the change rides `templates/CHANGELOG.md` `[Unreleased]` and the next release cut carries it.
6. **No project file changes in this task.** Removing the project-side markers and re-running the upgrade is a separate project-task follow-up (§7).

## 5. Marker disposition (the required ruling)

**The project's `LOCAL-PATCH` markers are resolved by this port and must be removed on the project side before the re-upgrade.** The template keeps none.

Why removal, not retention:

- A `LOCAL-PATCH` marker is a transitional registration for project content that has no template counterpart yet, filed with an upstream request (ADR-0097; `AGENTS.md` §"Pluggable Variant Audit Hooks and Integrity Protection"). Once the template carries the hunk, the stated reason for the marker no longer exists; keeping it turns a promoted correction into a permanent local patch.
- The marker itself becomes the delivery blocker. `markerLossBlocks()` compares the marker count before and after a write and refuses any delivery that would lower it. A `keep-project` grant cannot rescue the row: the dry-run with the grant reports `MARKER_LOSS` (`1 → 0`, lost id `U-20261208-009`), and the keep design's requirement 7 explicitly excludes marker-loss waivers.
- The template must not absorb the marker. The marker names a project-side request id; copying it template-side would misattribute a template-owned line to a project request and would plant the same block in the opposite direction on the next delivery.

## 6. Platform impact

| Surface | Impact |
|---|---|
| Claude Code | None — no agent, skill, hook or settings change. |
| Antigravity / Gemini | None — the same two template documents are the only write targets. |
| `templates/common` | None — both files are variant-owned L2 overlays. |
| Projects | `Projects/co-security` is intentionally untouched; its follow-up is §7. |

Accessibility (ADR-0065): not applicable — documentation and process metadata, no UI surface. Preview verification (ADR-0070): not applicable — no rendered UI.

## 7. Follow-up — the exact sequence that reaches zero ERROR for co-security

This port closes 2 of the 4 conflict rows. The follow-up runs in `Projects/co-security` as a separate task (not this one):

1. **Project-side marker removal (one commit).**
   - `docs/phase-definitions.md`: delete the single `<!-- LOCAL-PATCH(upstream-request: U-20261208-004) … -->` line. The file is then byte-identical to the ported template.
   - `decisions/gates.yaml`: delete the four-line `# LOCAL-PATCH(upstream-request: U-20261208-009) …` comment block. Keep the `DG-NETWORK-01` comment and body (the deliberate project decision).
   - Close `U-20261208-004` and `U-20261208-009` as promoted, citing this port's PR.
2. **Confirm the two ported paths.** `bun scripts/upgrade-project.ts Projects/co-security --dry-run --yes` must show no row for `docs/phase-definitions.md` (byte-identical → in sync) and must no longer show `MARKER_LOSS` for `decisions/gates.yaml`.
3. **Resolve the residual project-specific gate as a reviewed divergence.**
   ```bash
   bun scripts/upgrade-project.ts Projects/co-security --dry-run \
     --disposition keep-project=decisions/gates.yaml
   # copy review_hash from the KEEP REVIEW block, then apply:
   bun scripts/upgrade-project.ts Projects/co-security \
     --disposition keep-project=decisions/gates.yaml \
     --keep-review decisions/gates.yaml=<review_hash> --yes
   ```
   The accepted divergence is reported as WARN `PROJECT_DIVERGENCE_ACCEPTED`, not ERROR. `adopt-template=decisions/gates.yaml` is the alternative but would discard the project's DEC-bound loopback criteria — not recommended.
4. **Resolve the two non-marker conflicts in the same apply run** (separate adjudication; both are template-side wins):
   ```bash
   --disposition adopt-template=scripts/merge-gate.ts   # project v1.2.0 vs template v1.5.1
   --disposition adopt-template=.env.sample             # region-neutral project; country-aware merge strips KR
   ```
   If the owner rules `.env.sample` project-owned instead, swap that one flag for a `keep-project` grant reviewed the same way.
5. **Verify readiness.**
   ```bash
   bun scripts/upgrade-project.ts Projects/co-security --dry-run --yes   # exit 0, zero unresolved rows
   bun scripts/validate-variant-readiness.ts --variant co-security --readiness --require-ready --record
   ```

## 8. Acceptance criteria

- [x] §6 inventory recorded with every project-only delta accepted or rejected with a reason (§3).
- [x] Both template files carry the adjudicated content and zero `LOCAL-PATCH` markers.
- [x] The template copy of `docs/phase-definitions.md` is a line-level superset of the project copy (identical apart from the project's marker line).
- [x] `bun scripts/validate-templates.ts` exits 0 and the variant validators stay green.
- [x] The marker disposition is ruled (resolved; removed project-side) with the command sequence recorded (§5, §7).
- [x] `Projects/co-security` and every other project are unchanged.

## 9. Risks

- **Gate references an L3 script the variant does not ship.** `DG-AUTH-01` now names `scripts/verify-authorization-gate.ts`, which is a project-owned (L3) script and is not delivered by `templates/co-security`. The reference matches the existing L0/L1 contract (`templates/common/scripts/hooks/pm-dispatch-gate.ts` already consumes the `auth-gate-state.json` artifact that script produces), so it is coherent, but a fresh scaffold still has to author the script. A generic variant script is a separate upstream work item; it is not part of this port and must not be claimed as "enforceable out of the box" until it ships.
- **Residual `DG-NETWORK-01` divergence.** Until the follow-up keep grant is reviewed, `decisions/gates.yaml` keeps one ERROR row. That is intentional: the project's loopback criteria are stricter and DEC-bound, and a silent adoption would discard them.
- **Superset proof depends on the marker line only.** If the project later edits `docs/phase-definitions.md`, the file re-raises a conflict by design (D2 matrix); that is the intended behaviour, not a port defect.
