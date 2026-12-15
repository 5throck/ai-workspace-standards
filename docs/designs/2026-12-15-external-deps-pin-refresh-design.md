# External dependency seed pin refresh — issue #2592

## Context and decision

Issue #2592 reports drift in the co-work external dependency seed: `ppt-master`
v6.11.0 had a newer release v7.1.0. Update `templates/co-work/external-deps.json`
to pin `v7.1.0` at commit `ed319aafd559e41cf7980ef70ab84ec24f68c059`. The
existing external-dependency policy remains in force: pins are reviewed,
upgrades remain compatibility-gated, and project-owned installations are not
automatically changed (the upgrade pass moves a project pin only after its
`compatibility_test`).

## Evidence and limits

- Candidate tag `v7.1.0` resolves to commit
  `ed319aafd559e41cf7980ef70ab84ec24f68c059` (upstream release published
  2026-12-14). Its `skills/ppt-master/scripts/` layout keeps every file the
  adapter depends on (`project_manager.py`, `svg_to_pptx.py`, `finalize_svg.py`,
  `stamp_native_fallbacks.py`, `total_md_split.py`, `svg_quality_checker.py`,
  `pptx_delivery_check.py`, `pptx_opc_validation.py`); the v7.1.0 notes keep
  `--quick-generate`, `--with-notes` (and add `--no-notes`), and the existing
  export gates.
- The declared `compatibility_test` (`python3 scripts/deck/tests/test_svg_check.py`)
  was run from the co-work project root and passed 10/10 semantics checks (as
  recorded on 2026-12-12, it validates the local SVG checker rather than
  exercising the candidate checkout).
- Manual candidate evidence: the ppt-master adapter v1.0.2 scaffolded the
  golden fixture deck against a fresh v7.1.0 clone (`project_manager.py init`
  + page placement + run-chain generation succeeded). Full `--run` export was
  not executed in this pass because the local Python environment lacks
  `python-pptx`.
- Project-owned clones (for example `Projects/co-work/external/ppt-master`) are
  untouched here; their pins move only via the next compat-gated upgrade pass.

## Scope

`templates/co-work/external-deps.json` only (pin + commit). No adapter or
script changes.
