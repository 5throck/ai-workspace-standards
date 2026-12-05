---
title: Queue education changes for review without relying on a model
author: SungHyuk
date: 2026-12-05
branch: docs/edu-sync-codex-migration
id: l-21c3a11f
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/edu-sync.yml"
---

## Decided
Use a deterministic review queue for education changes because reviewers can update chapters and translations without relying on a model service.

## Tried and ruled out
Changing the client while keeping the same provider cannot avoid an account limit or provider outage; the Claude action suppressed the actual failure detail.

## Watch out
The path filter is approximate, so a queued review page does not mean the educational content was updated. Reuse a review branch only when its tree matches, otherwise retries could overwrite reviewer work.

In the code:
.github/workflows/edu-sync.yml and .github/scripts/edu-sync-generate.py; failed run 47462502195.
