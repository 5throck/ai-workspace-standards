# Nightly scaffold warning visibility

## Problem

Nightly Scaffold E2E run 74 succeeded while its logs recorded missing-Gitleaks
fallbacks and numerous actionable and intentionally exercised warnings. Its
successful GitHub conclusion did not make those warnings visible as annotations.
The unseeded identity scaffold intentionally checks the placeholder fallback;
that warning is evidence of the tested path and must not simply be removed.

## Decision

Install the same pinned Gitleaks version and API asset-fetch method used by root
CI before the nightly scaffold. Fail the installation step if the dependency
cannot be fetched instead of silently testing only the regex fallback. Preserve
both scaffold and template validator output, exit codes and warnings. An always
step counts `[WARN]` lines per captured step, adds those counts to the job
summary and emits a warning annotation when nonzero. It never copies warning
content into an annotation because logs may contain project data.

## Acceptance criteria

- The nightly setup fails if pinned Gitleaks cannot be installed.
- Both command pipelines retain their actual nonzero exit status.
- Successful runs with warnings get a nonempty warning annotation and summary;
  absent logs are explicitly reported instead of described as clean.
- Existing placeholder, command parity, protected mirror, and template drift
  warnings remain visible and require separate source fixes or adjudication.
- No workflow permission scope or schedule changes.
