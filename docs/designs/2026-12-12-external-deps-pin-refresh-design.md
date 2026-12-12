# External dependency seed pin refresh

## Context and decision

Issue #2479 reports drift in the co-deck and co-work external dependency seeds.
Update the Humanize seed to v1.0.10 at commit `9b4ad162ce2ba032cfb19217e31edf0f2ff26c27` in both variants, and the co-work ppt-master seed to v6.11.0 at commit `f2f03da8f81bea8eec6ab680809fcf106cb20041`. The existing external-dependency policy remains in force: pins are reviewed, upgrades remain compatibility-gated, and project-owned installations are not automatically changed.

## Evidence and limits

The candidate Humanize clone passed the co-work key-file selftest and the co-deck server-backed selftest. The ppt-master candidate completed a six-slide conversion, including a native table whose cell contents were inspected, and passed ZIP and OPC checks. Presenter notes were not exercised.

The currently declared ppt-master compatibility test checks a local SVG validator and does not exercise the candidate checkout. The manual candidate smoke above is independent evidence for this refresh, not proof that the declared test covers upstream changes; a stronger automated compatibility test remains follow-up work.
