# agents/

Safety OS agent definitions — the full roster and dispatch rules live in
[`../AGENTS.md`](../AGENTS.md) (canonical agent index, linked from CLAUDE.md/GEMINI.md/CODEX.md — not auto-loaded on its own).

This variant uses a **nested roster layout**:

```
agents/
├── pm.md                      # CSO override (extends templates/common pm.md); CSO-specific
│                               #   Section A/B/C content lives in docs/co-safety.context.md
├── safety-governance-manager.md  # SGM — flat, self-contained (no common-template counterpart)
├── safety-workflow-manager.md    # SWM — flat, self-contained (no common-template counterpart)
├── _shared/                   # Cross-cutting specialists
└── domains/
    ├── functional/            # psm, msds, training
    └── industry/              # 22 industry-domain agent files (ehschem, gasterm, gmp, ...)
```

Every specialist agent file follows the mandatory **3-Section structure**:

1. **Section A — Legal Basis**: applicable Korean EHS/GxP law articles
   (OSHA-KR, SAPA, domain acts) with enforcement agency and tier
2. **Section B — Role & Responsibilities**: purpose, KPIs, boundaries
3. **Section C — Operational Protocols & Escalation Rules**: procedures,
   escalation thresholds, handoff protocols

All agents are dispatched **only through the PM/CSO gateway** — never invoked
directly. Register new agents in `AGENTS.md` and verify with
`bun scripts/agent-verify.ts`.

> **Manifest scope**: `variant.json` `agents[]` intentionally lists **top-level
> roster files only** (`pm.md`, `safety-governance-manager.md`,
> `safety-workflow-manager.md`) — the flat roster that
> `docs/templates/variant.schema.json` and `scripts/resolve-variants.ts` scan.
> The nested `_shared/` and `domains/` trees are cross-cutting/indexed
> specialists governed by `AGENTS.md`, not standalone roster entries, and are
> deliberately not declared in `variant.json` (T-20260912-014).
>
> **Reading `skill_manifest.used_by_agents`**: resolve those names against the
> full nested roster, not against `agents[]` alone. `compliance-agent`,
> `emergency-agent`, and `risk-assessment-agent` live under `agents/_shared/`,
> so a name that does not appear in `agents[]` is expected rather than an
> orphan — the file is `agents/_shared/<name>.md`.
