---
title: Preserve the declared meeting fork when adding Gemini command parity
author: SungHyuk
date: 2026-12-02
branch: 5throck/nightly-parity
cost: { minutes: 15, tokens: 21942 }
id: l-41e57627
scope: repo
status: active
src: agent
touches:
  - scripts/render-commands.ts
  - scripts/validate-templates.ts
  - templates/common/scripts/validate-templates.ts
  - templates/co-safety/.claude/commands/meeting.md
---

## Decided
Keep the declared co-safety meeting fork and deliver its Gemini TOML using the canonical command renderer; permit this generated counterpart only on the co-safety Gemini surface.

## Tried and ruled out
Generating the missing Gemini file alone fails template validation, because the existing declared-fork exception names only the Markdown file. Removing the fork or marking it as intentionally skipped would change a ratified platform capability.

## Watch out
Do not allow the meeting command in other variants or other surfaces as a side effect. The existing three Markdown mirrors retain their byte-identity contract.

In the code:
- scripts/render-commands.ts; scripts/validate-templates.ts; templates/common/scripts/validate-templates.ts
- templates/co-safety/.claude/commands/meeting.md and .gemini/commands/meeting.toml
