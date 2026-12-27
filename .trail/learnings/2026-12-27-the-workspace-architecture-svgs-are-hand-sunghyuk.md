---
title: The workspace architecture SVGs are hand-maintained and canonical at the root
author: SungHyuk
date: 2026-12-27
id: l-2474c6d5
scope: repo
status: active
touches:
  - docs/designs/2026-11-21-canonical-archmap-refresh-design.md
  - scripts/check-handbook-archmap-drift.ts
---

## Decided
`docs/architecture/workspace-architecture{,.en,.es,.ja}.svg` is the canonical map, maintained by hand (no generator script, per docs/designs/2026-11-21-canonical-archmap-refresh-design.md). Both handbooks embed copies.

**Why:** editing only one side makes the daily review battery fail on drift.

## Watch out
after any change, run `bun scripts/check-handbook-archmap-drift.ts`. Check the date and version printed in the SVG before quoting it. See handbook-toolkit-canonical-template.

_From Claude Code's memory of this repo, last updated Dec 27._
