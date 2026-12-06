# co-safety Runtime Backport Design

- **Spec ID:** 2026-12-05-co-safety-runtime-backport-design
- **Status:** implemented
- **Source:** co-safety project review remediation, commit `90bdb79`

## Problem and scope

The co-safety project contains reusable hardening in two scripts that the variant template does not yet provide. Port only the behavior described below into `templates/co-safety`. Preserve project-specific content and the template's newer agent frontmatter. This is a variant runtime change; it does not alter common templates, project checkouts, or CI configuration.

## Requirements

### Risk register rollup

1. Reject `--signed-at` values that do not represent a real calendar date, using a UTC date round-trip after the existing shape check.
2. Initialize a missing `audit_trail` with the same required defaults as a newly created register before assigning modification fields.
3. Preserve existing register entries and existing audit fields when merging.

### Domain scaffolding

1. Validate domain and profile names as lowercase kebab-style identifiers beginning with a letter before any filesystem writes.
2. Reject an existing profile before any filesystem writes unless the caller supplies `--force`.
3. Support `--force` without changing the order of positional arguments.
4. Preserve the template's scalar agent tier, version, lifecycle fields, and existing schema-pattern escaping.
5. Preserve the nested domain directory structure by default, and support an explicitly selected flat skill layout as specified below.
6. Do not copy the project's older agent frontmatter.

### Skill layout compatibility (2026-12-05 follow-up)

The co-safety project adopted a flat skill layout in its ADR-0009. Its `new-domain.ts` omits the nested skill directory. The template currently creates that directory and its onboarding guide documents it. Replacing the project script with the template script would therefore change the project's explicit layout decision. The template's `safety-audit.ts` also checks only a nested GMP QRM path and silently skips the existing flat `skills/gmp-qrm/SKILL.md`.

Add `--skill-layout flat|nested` to the template domain command. Retain `nested` as the default to preserve the existing template contract. In flat mode, do not create a `skills/domains/<tier>/<name>` directory or invent a placeholder skill name; domain skills are authored separately under `skills/<skill-name>/`. Reject missing, duplicate, or unknown layout values before all filesystem writes. Preserve `--force` and positional argument behavior.

The flag is an explicit per-invocation choice, not automatic layout detection. Project and template trees can contain both flat skills and nested domains: `gmp-qrm` already exists flat in the template, so a directory-existence heuristic is insufficient. Before upgrading the flat-layout project, update its project-owned onboarding instructions and callers to pass `--skill-layout flat`; do not infer that the engine's `UPDATE` decision makes an unmodified caller safe. A separately reviewed project-owned persistent setting could be added later if per-invocation selection is inadequate. This change does not edit any project checkout.

Update the co-safety audit's QRM role-separation check to examine each existing supported file, `skills/gmp-qrm/SKILL.md` and `skills/domains/industry/gmp/qrm/SKILL.md`. Report the actual failing path. If both exist, validate both; do not let a valid copy hide an invalid one. Preserve the current missing-file behavior unless a separate requirement establishes whether absence is an error. Do not change authorization or other audit gates.

## Implementation and versioning

Modify `templates/co-safety/scripts/co-safety/risk-register-rollup.ts`, `templates/co-safety/scripts/co-safety/new-domain.ts`, and `templates/co-safety/scripts/co-safety/safety-audit.ts`. Port the minimum relevant logic rather than replacing scripts. Advance changed script versions above both relevant template and project versions, and update their rows in `templates/co-safety/scripts/co-safety/SCRIPTS.md`. Add targeted behavioral coverage in the appropriate existing test harness or a focused test file. Update the template onboarding guide to explain the layout choice and default.

## Acceptance and verification

- An impossible calendar date such as `2026-02-30` fails; a valid leap date succeeds.
- A rollup merges a hand-authored register without `audit_trail` and creates complete audit metadata without losing existing entries.
- A partially populated audit trail retains its existing values while missing fields are filled.
- Unsafe domain or profile names, including traversal and uppercase, fail before any writes.
- An existing profile without `--force` fails before creating or changing any generated paths; `--force` permits the profile overwrite.
- A generated agent retains the current template frontmatter and passes the agent schema checks.
- The default and explicit nested modes create the existing nested skill directory. Explicit flat mode creates no nested skill directory and preserves the other domain artifacts.
- Invalid or missing layout values and conflicting repeated layout options fail before any generated paths or profile writes. `--force` continues to work in either layout.
- The QRM check detects a missing separation reference in each supported path independently, including when both paths exist; its diagnostics identify the actual file.
- A flat-layout project is not treated as ready for upgrade until its project-owned invocation guidance or callers explicitly select flat mode.
- Run the relevant behavioral tests, template validation, and script registry verification. Re-run the fleet upgrade dry run and compare its complete decision output to the previous run.

## Platform impact

| Platform | Impact |
|---|---|
| Claude Code | No platform-specific change; the shared co-safety runtime scripts are updated. |
| Antigravity | No platform-specific change; it consumes the same runtime scripts and agent template. |
| templates/common | No change; both tools are co-safety-specific. |

## Trade-offs

Selective porting retains newer template behavior but requires explicit tests for both project improvements and template invariants. Copying the project files wholesale would restore obsolete agent frontmatter and project-specific layout, so it is rejected.

An explicit flag is deterministic for mixed trees and retains the existing default. It requires flat-layout projects to update their callers; a filesystem heuristic could silently choose the wrong mode. The audit checks both known QRM paths because a single preferred-path lookup would miss an invalid second copy.
