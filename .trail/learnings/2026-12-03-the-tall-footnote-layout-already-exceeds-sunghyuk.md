---
title: The tall footnote layout already exceeds the page with Pretendard
author: SungHyuk
date: 2026-12-03
branch: 5throck/co-deck-upstream-parity
id: l-fc7a6722
scope: repo
status: active
src: agent
touches:
  - docs/specs/registry.json
  - templates/co-deck/docs/html-themes/themes/pitch-enhanced/pdf_layout_spec.json
  - templates/co-deck/scripts/co-deck/gen-slides-pdf.ts
  - templates/co-deck/scripts/co-deck/tests/gen-slides-pdf-render.test.ts
---

## Decided
The tall-card footnote test failure with the supplied Pretendard fonts is pre-existing and must remain visible while assessing the desktop frame changes.

## Tried and ruled out
The same targeted test failed on an untouched baseline and on the changed tree with the identical minimum text-matrix Y coordinate. The new frame changes do not cause this reproduction.

## Watch out
This is a real out-of-page layout failure, not a reason to waive visual verification or silently skip the suite. The old and new trees used the same local font files; results can vary with other fonts.

In the code:
- templates/co-deck/scripts/co-deck/tests/gen-slides-pdf-render.test.ts: tall-card long-gloss fixture.
- bun test scripts/co-deck/tests/gen-slides-pdf-render.test.ts -t "tall-card long-gloss" reproduced min Y -75.996 pt on HEAD 8ea9381 and the modified tree.
