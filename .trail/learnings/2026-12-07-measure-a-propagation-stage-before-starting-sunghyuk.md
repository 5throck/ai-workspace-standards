---
title: Measure a propagation stage before starting the delivery wave
author: SungHyuk
date: 2026-12-07
branch: main
id: l-39f52c9f
scope: repo
status: active
src: agent
touches:
  - docs/designs/2026-12-05-code-scanning-remediation-design.md
---

## Decided
- Before starting a fleet propagation wave, measure the end state twice: file parity of every delivered file against each project, and the live alert state per public repository together with that repository's most recent default-branch analysis timestamp. The second half is what stops "0 open alerts" being an absence of data.
- Treat a delivery ticket's claim that a stage "has not run" as unverified. The fleet can carry the content and the ticket can still be open, because nothing was filed while the wave ran.

## Tried and ruled out
- Reading T-20261207-003 at face value and starting a full fleet upgrade wave or a 15-project delivery: measured file parity showed every member already carried all 52 template-side files from PRs #2380/#2384/#2386, delivered for free by the 2026-12-05 upgrade-sync PRs and the 2026-12-06 `0.33.0` wave.
- Treating an alert count as proof of coverage. `gh api .../code-scanning/alerts?state=open` returning 0 proves nothing when the last analysis predates the fix; always fetch `/code-scanning/analyses?per_page=1` alongside it.
- Treating a matching `@version` header as the measure of delivery. Byte comparison against the template answers "did the file arrive", but a file that differs can still be the remediated version — `orca-model-gate.ts` 1.0.1 and `lifecycle-sync-audit.ts` 1.24.2 are the fix versions, and the template has since moved past them.

## Watch out
- A delivered file that differs from the template is not automatically a gap: check whether the project's copy is a later or an earlier version before calling it drift.
- A dismissal is not automatically a false positive. An accepted-risk dismissal ("won't fix" with a rationale) is not one of the outcomes a false-positive-only acceptance criterion allows, so it needs a follow-up with an owner ruling.
- The fleet-vs-public split matters: the project-side stage covers public consumers only for the alert obligation, but every fleet member for delivery.
