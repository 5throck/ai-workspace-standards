---
title: Never restore redacted ticket data when reconciling worktrees
author: SungHyuk
date: 2026-12-03
branch: 5throck/ticket-reconcile-audit
id: l-5bb93752
scope: repo
status: active
src: agent
touches:
  - docs/specs/registry.json
  - scripts/SCRIPTS.md
  - scripts/helpers/ticket-store.ts
---

## Decided
Treat a longer ticket history as evidence, not authority to replace another record. Before reconciling worktrees, compare all metadata against a pinned remote-tracking commit and preserve both sides until reviewed.

## Tried and ruled out
Automatic overwrite from either side is unsafe: one local archive retained content intentionally redacted upstream while another local record held unique evidence absent upstream.

## Watch out
A local file walk is not a transaction. Refresh the reference separately and recheck both sides under the appropriate locks before any future write. Never print ticket bodies or restore redacted content.

In the code:
- scripts/helpers/ticket-store.ts: mirrorTicketStore and planTicketStoreMirror
- scripts/ticket-reconcile-report.ts
