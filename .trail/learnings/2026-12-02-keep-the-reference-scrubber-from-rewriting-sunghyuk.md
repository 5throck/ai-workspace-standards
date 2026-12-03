---
title: Keep the reference scrubber from rewriting itself
author: SungHyuk
date: 2026-12-02
branch: 5throck/ticket-template-remediation
cost: { minutes: 6, tokens: 8523 }
id: l-31c070c1
scope: repo
status: active
src: agent
touches:
  - scripts/lib/constitution-scrub.ts
  - templates/common/scripts/lib/constitution-scrub.ts
---

## Decided
Keep the reference scrubber byte-identical when propagating its own source so its parser cannot alter its own logic.
## Tried and ruled out
Scrubbing the source as ordinary code rewrote a functional string after mistaking a quoted comment marker for a real trailing comment.
## Watch out
Preserve normal comment projection for all other source files; compare both implementations and exercise their behavior.
In the code:
scripts/lib/constitution-scrub.ts and templates/common/scripts/lib/constitution-scrub.ts.
