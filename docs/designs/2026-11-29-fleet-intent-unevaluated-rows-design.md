# Design: Fleet-report skill-intent rows whose project graph is not loaded (unevaluated defer, not fatal)

## 0. Conclusion

`buildIntentMap` in `scripts/skill-graph-fleet-report.ts` conflates two different
situations behind one fail-closed throw: "the project's graph was loaded this run
and the capability is absent from it" (a genuine registry-vs-graph mismatch) and
"the project's graph was never loaded this run" (no evidence about the capability
either way). The second case is a normal outcome of the sanctioned worktree
topology — the nightly runner executes from a detached origin/main worktree where
the gitignored `Projects/` tree does not exist — and since the intent registry
landed (2026-11-26), it turns every fleet-report run from such a checkout into a
hard FATAL on a healthy registry. The fix: a row whose project graph was not
loaded this run is returned **unevaluated** — warned to stderr naming the row,
excluded from the intent map, and left to surface as ordinary divergence if its
pair actually diverges. The fail-closed throw is preserved for the case the
design §4.3 rule was written for: a loaded graph that genuinely lacks the named
capability. Ticket: T-20261129-014.

## 1. Problem (verified evidence)

### 1.1 The 2026-11-29 failure

The 2026-11-29 03:00 unified runner (v6) worked from a detached origin/main
worktree (the shared checkout was foreign-occupied all night, so the runner
correctly isolated itself). Its fleet-report step — the first intent-bearing run
after `docs/skill-intent.json` landed 2026-11-26 — FATALed:

```
skill-graph-fleet-report: skill-intent registry: i18n-audit@co-price names a
capability absent from co-price's graph this run — fix or remove the row
```

No `snapshot-2026-11-29.json` was produced (the previous night's snapshot at
`memory/skill-graph-metrics/snapshot-2026-11-28.json` recorded
`convergedIntent: [{capability: "i18n-audit", covered: ["co-price"]}]` from a
fleet-visible run — direct proof the registry row and the project graph were
consistent one day earlier).

### 1.2 Mechanism

Three facts compose the defect:

1. `lib/fleet.ts listFleetProjects(root)` readdirs `<root>/Projects/` and returns
   `[]` when the directory is absent (documented behavior).
2. `lib/fleet.ts isFleetMember(name)` is purely name-based (`co-` prefix, not in
   the exclusion registry) — it does NOT consult the filesystem, so it keeps
   passing for every seeded row even when no project checkout exists locally.
3. `buildIntentMap` treated `projectCaps.get(row.project) === undefined`
   (graph never loaded) identically to `caps.has(row.capability) === false`
   (loaded graph lacks the capability): both hit the same throw.

In a worktree without `Projects/`, fact 1 empties `projectCaps`, fact 2 passes
every row through the membership check, and fact 3 converts "the fleet is not
visible from this checkout" into "the capability is absent from the graph" —
a false-positive fail-closed abort. The unit-test suite already acknowledged the
CI shape (`skill-intent-registry.test.ts` filters rows to loaded projects before
calling `buildIntentMap`); the production code lacked the same distinction.

### 1.3 The registry row and the graph are healthy

- `Projects/co-price/docs/skill-graph.json` carries
  `skill:root/i18n-audit` (capability `i18n-audit`, v2.1.0, six mirrors).
- `docs/skill-intent.json` entry 1 (`i18n-audit@co-price`, `adjudicated-keep`,
  `decision_ref: T-20261123-005`) is a seeded adjudication row.
- The suspected T-20261128-004 fork-declaration lineage renamed nothing relevant:
  the node id, `name`, and `capability` fields all still read `i18n-audit`.

The registry data is NOT the problem; the builder's existence-validation logic is.

## 2. Goals and non-goals

Goals:

- G1: a fleet-report run from a checkout without `Projects/` (detached runner or
  PR worktree, CI) succeeds, warning per unevaluated intent row.
- G2: a fleet-report run where a project graph failed to load (`skipped[]`) does
  the same for that project's rows — an unreadable graph is not evidence of
  absence either.
- G3: preserve the fail-closed contract for genuine mismatches: a row whose
  project graph IS loaded and lacks the named capability still aborts the run
  naming the row; a non-fleet-member project still aborts.
- G4: no false silence — an unevaluated row that would have covered a divergent
  pair leaves the pair surfacing in the ordinary `convergenceWithDivergence`
  classification (the intent map simply does not contain the row).

Non-goals:

- No JSON/snapshot contract change: `unevaluated` is stderr-WARN only; the
  snapshot and `--json` stdout keep the v2.9.0 shape. The row's classification
  effect (none, when its pair is not divergent) and its visibility (the WARN,
  plus the pair surfacing when divergent) need no new durable fields.
- No change to fleet discovery, the membership registry, or the intent schema.
- No attempt to make worktrees see the main checkout's `Projects/` — the
  isolation is deliberate (the runner's foreign-occupancy defense).

## 3. Proposed change (file-level)

### 3.1 `scripts/skill-graph-fleet-report.ts`

- `buildIntentMap(registry, projectCaps)` returns
  `BuildIntentMapResult = { map, unevaluated }` instead of a bare map:
  - non-fleet-member project → throw (unchanged);
  - `projectCaps.get(row.project) === undefined` → push to `unevaluated`
    (keyed `capability@project`), continue;
  - loaded graph lacking the capability → throw (unchanged message);
  - otherwise → `map.set(key, row)`.
- The main-run caller destructures the result, emits one stderr WARN per
  unevaluated row naming the row and the reason (project graph not loaded:
  `Projects/` absent from this checkout or its graph unreadable), and proceeds
  with the partial map.
- Version header: 2.9.1 with the evidence trail.

### 3.2 `tests/unit/skill-intent-registry.test.ts`

- Updated for the new return shape (`map` destructuring).
- The "non-fleet-member" test now uses a REAL exclusion id (`co-utility`,
  DEC-20261107-01) — the old fixture name (`co-nothing`) is fleet-shaped and was
  only throwing via the capability branch, which v2.9.1 correctly defers.
- New regression tests: not-loaded project → unevaluated; empty-fleet run
  (detached-worktree shape) → every row deferred, no throw; loaded graph lacking
  the capability still throws even beside unevaluated rows.

## 4. Failure-mode review

- Registry names a project that was never adopted locally (fleet-shaped, no
  checkout): deferred with a WARN each run — visible, not silent; when the
  project is adopted the row re-enters the map automatically. If the project is
  never coming, the row is governance-owned removal (same as today's
  "fix or remove" guidance, exercised through the WARN instead of a run-abort).
- Corrupt/unreadable project graph: already WARNed + `skipped[]` by the loader;
  its intent rows now defer instead of compounding into a misleading
  "capability absent" abort.
- Genuine capability removal from a loaded graph: still fatal, unchanged — the
  seeded-row shape-pin test plus the new throw-adjacent test pin it.

## 5. Rollout and compatibility

Behavior-affecting only for the not-loaded-graph case, which previously aborted
the run (i.e., every affected caller observed nothing after the throw). Loaded-
graph semantics, exit codes for genuine mismatches, snapshot/JSON contracts, and
the classification algorithm are byte-identical. `buildIntentMap` is exported;
its only consumer is the fleet-report main run plus the unit tests, both updated
in the same commit.
