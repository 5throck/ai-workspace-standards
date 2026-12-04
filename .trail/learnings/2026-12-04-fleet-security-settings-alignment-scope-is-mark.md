---
title: "Fleet security-settings alignment scope is the 16 co-* template repos, not co-abap-plugin or ai-workspace-standards itself"
author: Mark
date: 2026-12-04
branch: pr/20261205-074225-security-fleet-align-github-security-qua
cost: { minutes: 1, tokens: 2178 }
id: l-5f822d0b
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/edu-sync.yml"
  - CHANGELOG.md
  - docs/VERSION_MANIFEST.md
  - memory/2026-12-05.md
  - templates/co-game/projects/bubble-bobble/bun.lock
  - templates/co-game/projects/bubble-bobble/package.json
  - templates/co-game/projects/donkey-kong/bun.lock
  - templates/co-game/projects/donkey-kong/package.json
  - templates/co-game/projects/pacman/bun.lock
  - templates/co-game/projects/pacman/package.json
---

## Decided
"Fleet" for GitHub Security & quality alignment = the 16 co-* variant repos (co-abap, co-architect, co-consult, co-deck, co-design, co-develop, co-export, co-game, co-hr, co-learning, co-newbiz, co-news, co-price, co-safety, co-security, co-work), compared against ai-workspace-standards as the reference. Private repos can't carry secret/code scanning without a GHAS license (security_and_analysis fields are absent from the API response entirely, not just disabled) — confirmed by direct API check, so settings alignment only applies to the 7 public repos.

## Tried and ruled out
- Including co-abap-plugin in "fleet": user explicitly excluded it when clarifying scope (it's a plugin distribution, not a variant template).
- Treating secret-scanning absence on private repos as a misconfiguration to fix: ruled out once the API confirmed the fields don't exist for those repos (GHAS-gated), not that they're merely toggled off.

## Watch out
Fixing actual Dependabot/code-scanning alerts in separate `Projects/co-*` checkouts (e.g. co-security's 20 nodemailer alerts, co-architect's setuptools alert) is out of scope for ai-workspace-standards sessions per the existing "Projects/ subdirs are separate repos" rule — flag them, don't fix them from here.

In the code: gh api repos/5throck/<repo> --jq '.security_and_analysis' returns null entirely for private repos without GHAS; use repos/<repo>/code-scanning/default-setup and /vulnerability-alerts to check enablement state before assuming a setting is just toggled off.
