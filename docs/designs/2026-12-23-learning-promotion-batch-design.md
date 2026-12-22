# Learning-promotion batch: scoped IPv6 SSRF filter, cursor-aware Trail hook, web hardening guides, plus ticket-store hygiene

- **Spec id**: `2026-12-23-learning-promotion-batch-design`
- **Date**: 2026-12-23
- **Status**: implemented
- **Scope**: `scripts/lib/ssrf.ts` (+ L1 twin), `.trail/hook.cjs` (+ L1 twin), `docs/guides/`, governance ticket store (`tickets/`, `tickets/governance/`).

## Decision

1. **Promote T-20261222-018 (scoped IPv6 SSRF filter) to L0+L1.**
   - `scripts/lib/ssrf.ts` v1.2.0 → v1.3.0 and its `templates/common/scripts/lib/ssrf.ts` twin.
   - `isBlockedIp()` gains special-purpose IPv6 ranges from co-security `cf328b4c54` (PR #317): `::/128`, `::/96`, `64:ff9b::/32`, `100::/64`, `fec0::/10`, `2001::/23`, `2001:db8::/32`, `2002::/16`, `3fff::/20`, `5f00::/16`.
   - Dotted IPv4-embedded IPv6 literals (`::ffff:127.0.0.1`, `0:0:0:0:0:ffff:10.0.0.1`, `64:ff9b::192.168.1.1`) are judged by the embedded IPv4 first.
   - Fixes the pre-existing 64-bit IPv6 CIDR literals (`fc00::/7`, `fe80::/10`, `::ffff:0:0/96`, `ff00::/8`) to real 128-bit ranges and removes the inert out-of-range `ipv6-mapped-loopback` IPv4-table row.
   - Registry rows updated in `scripts/SCRIPTS.md` and `templates/common/scripts/SCRIPTS.md`; lifecycle record `docs/lifecycle/scripts/ssrf.md`; unit pins added to `tests/unit/ssrf-safe-fetch.test.ts`.
2. **Promote T-20261222-019 (cursor-aware Trail hook) to L0+L1.**
   - `.trail/hook.cjs` and `templates/common/.trail/hook.cjs` adopt co-work `ce859132be` (PR #116): `cursor-session-start` emits top-level `additional_context`, plus npm EACCES guidance. Both copies remain byte-identical.
3. **Promote reusable SSR/HTML and proxy/SSRF hardening patterns as guides.**
   - `docs/guides/ssr-html-hardening-patterns.md` — T-20261222-014/015/016/017 (co-security `d34f8714aa`, `a8f07706bf`, `6dc721ead8`, `21812551dd`).
   - `docs/guides/web-proxy-and-ssrf-hardening.md` — T-20261222-011/012/013/018 (co-newbiz `ae7f9c1d12`, `3e8ddc75dc`, `9b4aa60ac4`; co-security `cf328b4c54`).
4. **Adjudicate the remaining learning candidates.**
   - T-20261222-020 and T-20261222-021 were already promoted by root PR #2690 (commits `8e5229a2a`, `3146e3158`) into `templates/co-consult` (skills + `web-search.ts` + tests + env sample); closed with verification evidence.
   - T-20261222-010 (co-newbiz five market-analysis skills, ADR-0235) stays project-local: co-newbiz has no variant template and the skills are project-app-specific with `catalog-parity: skip`.
5. **Ticket-store hygiene.**
   - `bun scripts/ticket.ts archive --apply` archived 197 done tickets (>= 7-day dwell).
   - `bun scripts/ticket.ts reservation-prune --apply` deleted 40 landed reservation refs, including the stale `T-20261215-001` double-claim (historical 2026-12-15 sync identity overwrite); `doctor` now reports 0 landed / 0 double-claimed / 0 unverified.

## Verification

- `bun test tests/unit/ssrf-safe-fetch.test.ts` — 38 pass / 0 fail.
- `diff .trail/hook.cjs templates/common/.trail/hook.cjs` — identical; matches co-work `ce859132be` behavior.
- `bun scripts/ticket.ts doctor` — no double-claimed reservations; 12 learning tickets closed `done` with result + evidence; remaining waiting: `T-20261102-002` (not before 2027-01-31) and `T-20261222-009` (STEP I co-newbiz conflicts — still open).
- `bun scripts/audit.ts` and `bun scripts/validate-templates.ts` — pass.
