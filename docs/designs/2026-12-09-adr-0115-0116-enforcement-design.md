# ADR-0115 / ADR-0116 Enforcement: Gate the Shell Deny-List Contract and Pin the Seed-Claim FAIL Path

- **Spec ID:** `2026-12-09-adr-0115-0116-enforcement`
- **Status:** Implemented
- **Date:** 2026-12-09
- **Scope:** `scripts/validate-templates.ts` v1.94.0,
  `scripts/upgrade-project.ts` v1.140.0,
  `scripts/helpers/seed-claim-honesty.ts` v1.0.0 (new),
  `scripts/SCRIPTS.md`, `templates/CHANGELOG.md`,
  `tests/unit/gemini-denylist-baseline.test.ts` v1.0.0 (new),
  `tests/unit/seed-claim-honesty.test.ts` v1.0.0 (new)
- **Related:** `docs/adr/0116-shell-denylist-baseline.md`,
  `docs/adr/0115-delivery-integrity.md` (invariant 1),
  `docs/designs/2026-12-09-gemini-denylist-hardening-design.md`,
  `docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md`
  (F5), ADR-0074 (Design Gate)

## 1. Problem

Two accepted decisions shipped their implementation with no regression pin, so
nothing prevented the change they made from silently reverting.

**ADR-0116 (shell deny-list baseline).** The hardened `.gemini/settings.json`
deny list is data. `validate-templates.ts` VA-04 checked
`terminal.executionPolicy` (and the old `gemini-execution-policy-floor` arm
still advertised a stale hardcoded "50-entry" list), but nothing checked the
list's own contract. A bare-only entry (the exact defect ADR-0116 fixed in
`co-security`), a re-introduced blanket `git push`, or a bare `security` deny
could land green. The upstream defect was a *silent* one: the pair, not either
half, is the unit of a deny, so a half-pair reads as protection while leaving
the namespaced invocation reachable.

**ADR-0115 invariant 1 (F5).** The `BASE_SECTION_SEEDED honesty check` records
CONFLICT/ERROR and exits non-zero when a claimed seeded section is absent from
the final file. No test exercised the FAIL path: `tests/unit/upgrade-truthfulness.test.ts`
and the rest of the upgrade suites assert the truthfulness *rows* (LOCAL-PATCH
coverage, in-sync JSON, composed-stub verdicts), not the claimed-but-absent
branch. The branch could regress to a silent success and every suite would stay
green.

## 2. Decision

### 2.1 ADR-0116 gets a template gate (VA-11) and an independent unit oracle

`validate-templates.ts` v1.94.0 adds **VA-11 `gemini-denylist-baseline`**. It
reads the root `.gemini/settings.json` SSOT, `templates/common/.gemini/settings.json`,
and every variant `.gemini/settings.json` that declares a non-empty
`terminal.denyList` or `tools.exclude`, and fails when a carrier:

1. is missing any of the 17 baseline commands in either match form
   (`bash -c`, `sh -c`, `zsh -c`, `| sh`, `| bash`, `curl`, `wget`, `osascript`,
   `ssh`, `scp`, `bun add`, `npm install`, `pip install`,
   `security dump-keychain`, `security find-generic-password`,
   `security find-internet-password`, `security unlock-keychain`);
2. carries a bare-only (or twin-only) baseline entry — a half-pair;
3. denies a blanket `git push` / `run_shell_command(git push)` (it blocks
   `/sync`, the mandatory landing path) or fails to deny `git push --force`;
4. denies a bare `security` or `"security "` (it would match the workspace's
   own security tooling), or drops one of the four targeted credential
   subcommands.

It also fails when the root and `templates/common` base blocks are not
byte-identical (the L0 file is the propagation source). The arm is additive —
VA-04 and the execution-policy floor keep their semantics. The floor message's
stale "50-entry" count is now derived from the common deny list, so it cannot
rot again.

`tests/unit/gemini-denylist-baseline.test.ts` pins the same invariant
independently: it restates the 17-command baseline (it does not import the
validator's list), so an edit that weakens one side is caught by the other. It
covers every carrier surface, both `co-abap` lists, the push rule over the
union of the two surfaces, and the root↔common byte-identity.

### 2.2 ADR-0115 F5 gets a unit-testable comparison (extracted helper)

The FAIL path cannot be reached deterministically through the upgrade fixture
harness: since ADR-0115 §4 the commonization guard preserves template-authored
sections, so no later pass removes a just-seeded heading (that is the point of
the fix). The comparison is therefore extracted into the pure
`scripts/helpers/seed-claim-honesty.ts` v1.0.0:

```ts
verifySeedClaims(
  expected: readonly { rel: string; heading: string }[],
  finalContents: ReadonlyMap<string, string>,
): { rel: string; heading: string }[]
```

It groups claims per file, derives heading identity keys from the final content
(heading lines only, `sectionIdentityKey` from `lib/managed-block-merge.ts`),
and returns one mismatch per claimed-but-absent section in claim order.
`upgrade-project.ts` v1.140.0 keeps the final-content read, the MISSING log
lines and the CONFLICT (ERROR) rows; only the decision moves. Behavior is
unchanged (same identity, same per-file grouping).

`tests/unit/seed-claim-honesty.test.ts` exercises present → pass,
absent → mismatch, absent file, multiple files (only the affected file
mismatches), identity tolerance, prose non-satisfaction, claim-order
determinism, and the exposed key derivation.

## 3. Alternatives Considered

- **Integration fixture for F5.** One could force a claimed-but-absent state by
  making a seeded file unreadable at the final check, but that tests the
  read-error branch, not the honesty comparison, and depends on fixture
  internals. Rejected: a false green is worse than no test.
- **Import the baseline list from the validator into the unit test.** Rejected:
  a single source means a silent list edit passes both. The duplication is the
  oracle.
- **WARN soak for VA-11.** Rejected: the invariant is already satisfied by all
  18 base-carrying files today, so a FAIL cannot redden the tree; a soak would
  leave the regression window ADR-0116 just closed open.

## 4. Consequences

- A bare-only baseline entry, a blanket `git push`, a bare `security`, or a
  root/common divergence now fails `bun scripts/validate-templates.ts` in CI and
  in every local gate run.
- The F5 comparison is pinned by a fast unit suite; the engine's logging and
  severity contract remain integration-side.
- `scripts/upgrade-project.ts` is an ADR-0105 protected path, so this change set
  is hold-for-human-merge even when every gate is green.
- No delivered engine library changed: `helpers/seed-claim-honesty.ts` is
  L0-only (sole consumer is the L0-only engine). `validate-templates.ts` is
  L0+L1 and re-publishes byte-identically to `templates/common/scripts/`.
