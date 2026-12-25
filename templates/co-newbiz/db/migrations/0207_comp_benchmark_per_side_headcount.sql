-- 0207_comp_benchmark_per_side_headcount.sql
-- @version 1.0.0
-- @reversible: conditional (the table rebuild keeps every legacy row, reinterpreted as the
-- acquiree/target side with acquirer_headcount = 0, and recomputes annual_cost_delta in SQL; no row is
-- deleted). The in-place rollback below is valid only while the table holds no row with a modelled
-- acquirer side: its guard aborts as soon as any row carries acquirer_headcount >= 5, while a
-- backfilled row (acquirer_headcount = 0, target_headcount = the old headcount) rolls back to the
-- original column shape — carrying back the recomputed annual_cost_delta, not the pre-0207 value.
-- Once such a modelled row exists the rollback is a pre-deploy backup restore with user approval
-- (scripts/co-newbiz/restore.ts, ADR-0014): collapsing two sides into one column would either
-- double-count the acquirer population or silently drop it.
-- ROLLBACK-SQL-BEGIN
--   CREATE TEMP TABLE _comp_per_side_rollback_guard (ok INTEGER NOT NULL CONSTRAINT comp_rollback_requires_no_post_0207_rows CHECK (ok = 1));
--   INSERT INTO _comp_per_side_rollback_guard SELECT CASE WHEN EXISTS (SELECT 1 FROM comp_benchmark WHERE acquirer_headcount >= 5) THEN 0 ELSE 1 END;
--   DROP TABLE _comp_per_side_rollback_guard;
--   DROP VIEW v_comp_anonymized;
--   CREATE TABLE comp_benchmark_rollback (
--     id TEXT PRIMARY KEY NOT NULL,
--     project_id TEXT NOT NULL REFERENCES md_project(id),
--     job_family TEXT NOT NULL,
--     grade TEXT NOT NULL,
--     headcount INTEGER NOT NULL CHECK (headcount >= 5),
--     target_median INTEGER NOT NULL,
--     acquirer_median INTEGER NOT NULL,
--     gap_pct REAL NOT NULL,
--     annual_cost_delta INTEGER NOT NULL,
--     evidence_ref TEXT
--   );
--   INSERT INTO comp_benchmark_rollback
--   SELECT id, project_id, job_family, grade, target_headcount, target_median, acquirer_median, gap_pct, annual_cost_delta, evidence_ref
--   FROM comp_benchmark;
--   DROP TABLE comp_benchmark;
--   ALTER TABLE comp_benchmark_rollback RENAME TO comp_benchmark;
--   CREATE INDEX idx_comp_benchmark_project ON comp_benchmark(project_id, job_family);
--   CREATE VIEW v_comp_anonymized AS
--   SELECT id, project_id, job_family, grade, headcount, gap_pct, annual_cost_delta, evidence_ref
--   FROM comp_benchmark;
-- ROLLBACK-SQL-END
-- Pre-hook (read-only): record the row count that gets reinterpreted, so the release engineer knows
--   how many legacy rows need re-entry —
--   SELECT COUNT(*) FROM comp_benchmark;
--   Pre-deploy backup is taken by the deploy pipeline.
-- Post-hook: GET /api/health 200; PRAGMA table_info(comp_benchmark) carries acquirer_headcount and
--   target_headcount and no longer carries headcount; sqlite_master still has idx_comp_benchmark_project
--   and v_comp_anonymized; PRAGMA foreign_key_check returns no rows.
--
-- ADR-0027 amendment (design 2026-12-12-comp-parity-cost-direction-design 5.2, approved 2026-12-12;
-- ADR-0213 follows in the docs PR). The harmonization cost is a FULL-POPULATION figure:
--
--   delta = (floor - acquirer_median) x acquirer_headcount + (floor - target_median) x target_headcount
--   floor = max(target_median, acquirer_median)   (nobody's pay goes down, 근로기준법 §94)
--
-- The previous single `headcount` column could not say whose employees it counted, so the formula's
-- x headcount silently assumed the acquirer side and reported 0 in the classic acquirer-higher M&A
-- case. Per-side counts make both terms expressible and make ADR-0027's verification rule (both
-- directions raise the modeled cost) satisfiable at all.
--
-- k-anonymity is applied PER SIDE. The floor itself is a policy requirement —
-- policies/group/neb-policy.md §2.6: "comp_benchmark requires a minimum cohort of 5" — and
-- ADR-0174 records only the 0143 CHECK rebuild (3 -> 5) that implemented it, not the rule's
-- source. Extending it to the split: each side's population is itself a reported aggregate.
-- `= 0` means "side not modeled" and exists solely for legacy backfilled rows — no API path
-- writes 0 (the route enforces >= 5 per side).
--
-- SQLite cannot ALTER a CHECK, so the table rebuilds in place exactly as 0143 (and 0033, 0049, 0102)
-- did: rebuild, copy, rename, recreate the view and the index. No table references comp_benchmark, so
-- no FK toggle is needed and the whole migration stays inside the default transaction wrapper
-- (ADR-0163 statement-by-statement runner).

DROP VIEW v_comp_anonymized;
CREATE TABLE comp_benchmark_new (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES md_project(id),
  job_family TEXT NOT NULL,
  grade TEXT NOT NULL,
  acquirer_headcount INTEGER NOT NULL
    CHECK (acquirer_headcount = 0 OR acquirer_headcount >= 5),
  target_headcount INTEGER NOT NULL
    CHECK (target_headcount = 0 OR target_headcount >= 5),
  target_median INTEGER NOT NULL,      -- annual salary (연봉), integer minor units (KRW won), ADR-0002
  acquirer_median INTEGER NOT NULL,    -- annual salary (연봉), same unit
  gap_pct REAL NOT NULL,
  annual_cost_delta INTEGER NOT NULL,
  evidence_ref TEXT,
  -- Rejects an all-zero row: a cost line that claims no population. Implied by either side >= 5 for
  -- new rows; stated so the invariant is visible in the schema.
  CHECK (acquirer_headcount + target_headcount >= 5)
);

-- Deterministic backfill (D2): a legacy row's single headcount is read as the TARGET (acquiree) side —
-- the documented old intent of the acquiree-only formula — with acquirer_headcount = 0 and the cost
-- recomputed under the new definition. For acquirer_headcount = 0 the full-population formula reduces
-- to (floor - target_median) x headcount, which is exactly the expression below.
INSERT INTO comp_benchmark_new
SELECT id, project_id, job_family, grade,
       0,
       headcount,
       target_median, acquirer_median, gap_pct,
       CAST(ROUND((MAX(target_median, acquirer_median) - target_median) * headcount) AS INTEGER),
       evidence_ref
FROM comp_benchmark;

DROP TABLE comp_benchmark;
ALTER TABLE comp_benchmark_new RENAME TO comp_benchmark;
CREATE INDEX idx_comp_benchmark_project ON comp_benchmark(project_id, job_family);

-- The anonymized view keeps the split visible to aggregate readers and still exposes NO median
-- columns (security-model §7 item 5, FR-SEC-05: aggregate-first, never an individual or a payroll
-- median).
CREATE VIEW v_comp_anonymized AS
SELECT id, project_id, job_family, grade, acquirer_headcount, target_headcount, gap_pct, annual_cost_delta, evidence_ref
FROM comp_benchmark;
