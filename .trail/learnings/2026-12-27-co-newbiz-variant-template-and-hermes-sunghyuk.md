---
title: Co-newbiz variant template and HERMES single-source fix are merged (2026-12-26)
author: SungHyuk
date: 2026-12-27
id: l-f0adcf7b
scope: repo
status: active
touches:
  - HERMES.md
  - CODEX.md
---

## Decided
State on 2026-12-26:
- Merged: 5throck/ai-workspace-standards#2740 (template), #2744 (HERMES lines), #2747 (Windows test timeout), #2748 (variant HERMES.md single source, `1092c582a`); 5throck/co-newbiz#1356 (source is now an ordinary upgrade target). Main CI passed after #2748 and #1356.
- #2730 closed; its old commit is still served by its pull ref until GitHub Support removes it.
- Checked 2026-12-26: the #2730 pull ref still exists, its branch is gone, and none of the 10 forks holds the branch. The public source repo's main still holds the same kind of content the first EG5 review failed on (and its history too), so deal with the source before or with the purge request; the purge alone does not remove the exposure.
- Source exposure survey done 2026-12-26 (read-only): `_worktree-backups/2026-12-24/source-exposure-survey.md`. Includes a token screenshot and a live-system video on main; recommendation was to make the source repo private first. Owner decided 2026-12-26: the company data is external public data used for testing, so no visibility change, cleanup or #2730 purge is needed for it (this replaces the purge item below). The token in the screenshot is already revoked (user, 2026-12-26; no matching record in this machine's databases), so the image stays. Nothing from the source exposure survey is open.
…

## Watch out
- Waiting on the user: GitHub Support purge request and fork check, AI-governance assessment signature and `credit_or_financial_decision` trigger, 5 CodeQL SHA-256 alerts, source repo history, 3 test strings in the weekly full-history secret scan.
- Not done: upgrade apply on the source (would exit 1 on 3 preserved conflicts).
- #2749 merged (`2b6b213ea`, main CI passed): co-architect Codex hooks, Orca section in the COMMON-AGENTS zone, upgrade inserts the HERMES bootstrap block.
…

_From Claude Code's memory of this repo, last updated Dec 26._
