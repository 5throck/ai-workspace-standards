# k-krx Skill: Document `basDd` for Stock Daily-Trading Services

- **Spec ID**: `2026-12-18-k-krx-basdd-documentation-design`
- **Status**: implemented
- **Date**: 2026-12-18
- **Ticket**: U-20261218-001 (upstream request from co-consult)
- **Scope**: `templates/common/skills/k-krx/SKILL.md` (1.0.3 → 1.0.4), its five
  platform mirrors under `templates/common/.{claude,gemini,agents,codex,hermes}/skills/k-krx/SKILL.md`,
  and the `templates/common/skills/SKILLS.md` registry row
- **Related**: `docs/designs/2026-12-07-country-scoped-skill-record-gating-design.md`,
  ADR-0057/0058 (country-scoped skills)

## Problem

The L1 common `k-krx` skill (v1.0.3) describes authentication, the 31-service
catalog and the `401 Unauthorized Key` error envelope, but gives no request
parameter example and says field names come only from each service's service development specification.
In live use on 2026-12-17, the two stock daily-trading services
(`sto/stk_bydd_trd`, `sto/ksq_bydd_trd`) required a `basDd` query parameter in
`YYYYMMDD` form. Calling them without `basDd` returned HTTP 200 with an empty
`OutBlock_1` array and no error envelope, which looks identical to a rejected
or unapproved key; the skill's Failure Modes table only documented `401` for
auth/approval problems, so a user could misdiagnose a missing parameter as a
broken key or service approval.

## Decision

Update the L1 common skill content (and keep all five platform mirrors byte-identical):

1. Bump `skills/k-krx/SKILL.md` to **1.0.4** (`last_reviewed: 2026-12-18`); update
   the `templates/common/skills/SKILLS.md` row to match.
2. Add a **Verified Daily-Trading Parameters (verified 2026-12-17)** section that
   documents `basDd=YYYYMMDD` for only the two verified services
   `sto/stk_bydd_trd` (934 rows for `basDd=20261214`) and `sto/ksq_bydd_trd`
   (1,837 rows), the HTTP 200 empty-`OutBlock_1` response when `basDd` is
   missing, that weekends/holidays/non-trading dates also return empty, and the
   observed `sto/stk_bydd_trd` output fields (`BAS_DD`, `ISU_CD`, `ISU_NM`,
   `MKT_NM`, `SECT_TP_NM`, `TDD_CLSPRC`, `CMPPREVDD_PRC`, `FLUC_RT`,
   `TDD_OPNPRC`, `TDD_HGPRC`, `TDD_LWPRC`, `ACC_TRDVOL`, `ACC_TRDVAL`,
   `MKTCAP`, `LIST_SHRS`). State explicitly that `basDd` is not generalised to
   `*_isu_base_info`, index, ETP, bond, derivative, commodity, or ESG services.
3. Correct the KOSPI/KOSDAQ daily-trading examples to include `basDd`, add an
   empty-`OutBlock_1` row to Failure Modes, and add the non-auth note to Error
   Handling / Response Policy / Execution Steps / Notes.
4. Regenerate/update generated records if required by the validators
   (`docs/VERSION_MANIFEST.md`, `docs/skill-graph.json`,
   `templates/common/docs/skill-graph.json`); no `templates/VERSION` bump
   (skill-content change rides `[Unreleased]` per T-20261129-010).

## Alternatives

- **Generalise `basDd` to every KRX service** — rejected: the ticket explicitly
  marks the other categories unverified; each service's service development specification remains the
  source of truth for unverified endpoints.
- **Remove the 401/approval guidance** — rejected: invalid-key/unapproved-service
  `401` remains a real failure mode; the fix distinguishes the empty-200
  missing-parameter shape from it instead of replacing it.

## Verification

- `templates/common/skills/k-krx/SKILL.md` and all five mirrors share one SHA-256.
- Skill validators (`bun scripts/validate-templates.ts`, `bun scripts/audit.ts`)
  pass after registry/manifest/graph updates.
- Ticket U-20261218-001 resolved with PR URL after merge.
