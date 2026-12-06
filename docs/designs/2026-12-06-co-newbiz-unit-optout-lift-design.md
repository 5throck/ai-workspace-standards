# co-newbiz unit-suite opt-out lift — design

- **Status:** implemented
- **Date:** 2026-12-06
- **Owner:** pm
- **Related:** ADR-0106, T-20261129-017, T-20261206-002, fleet test baseline design 2026-11-24

## 1. Problem

The template-owned `unit-tests` job in `templates/common/.github/workflows/ci.yml`
runs `bun scripts/test-runner.ts all` on `ubuntu-latest` with no Python
provisioning and no browser. Two project realities make that job unable to run
co-newbiz's suites green:

- The built-in unit suite spawns `python/` analysis scripts (pandas, numpy,
  docx, reportlab); without the pinned dependency set every render/simulate
  test fails with `ModuleNotFoundError`.
- `test-suites.json` declares `include: ["scenarios"]` and a `visual` suite
  (`tests/e2e-visual`), which import `playwright-core` from `app/web-next` and
  need Chromium.

co-newbiz therefore recorded an `optOut` block (T-20261129-017) so `all` prints
`result=opt-out` and exits 0. The project's `quality.yml` coverage/e2e jobs
provision Python and Chromium and are the operative CI gates today; the generic
leg remains scoped out.

## 2. Change

### 2.1 Template `templates/common/.github/workflows/ci.yml` — `unit-tests` job

Insert conditional provisioning after "Install dependencies" and before
"Run tests" (mirroring the project's `quality.yml`):

- **Python** — only when `python/requirements.txt` exists:
  - read `toolchain.json.python` when present, else a stable `3.12`;
  - `actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0`
    (same SHA as `quality.yml`);
  - `pip install -r python/requirements.txt`.
- **Chromium** — only when `tests/scenarios/**` or `tests/e2e-visual/**` exist:
  - `bunx --bun playwright-core install --with-deps chromium` in
    `app/web-next` when playwright-core is installed there (the directory the
    visual tests import from), else from the root.
  - `--with-deps` is safe because this job is `ubuntu-latest` only. The
    `unit-tests-os` leg runs only OS-tagged files and is unchanged.

Every other step and job is unchanged. The `optOut` mechanism itself stays
(ADR-0106 §4.3) — only co-newbiz's recorded instance is lifted.

### 2.2 Why install Chromium rather than a project-side skip probe

The visual tests import `playwright-core` from `app/web-next/node_modules` and
the project's own e2e job already installs Chromium the same way. Installing it
keeps the generic leg exercising the real browser suites instead of silently
skipping them; a failed Chromium install fails the job loudly rather than
turning a missing browser into a green run. A probe-based skip remains the
fallback for legs that deliberately run without a browser, but it is not needed
here and would weaken what the template leg proves.

## 3. Acceptance

- `test-suites.json` `optOut` removed (only that block) and a CHANGELOG entry
  added.
- Locally, with the pinned Python deps (CPU `python/requirements.txt`, throwaway
  venv) and Chromium installed, `bun scripts/test-runner.ts all` exits 0 with
  the unit tests actually executing (no `result=opt-out`). Browser suites run
  or legitimately self-skip; no assertion is loosened.
- Root PR: template + this design + spec registration, CI green.
- Project PR: `test-suites.json` (+ CHANGELOG), CI green or billing-blocked and
  left open.
- Re-run the co-newbiz upgrade so the new `ci.yml` is delivered to the project.

## 4. Delivery path

1. Root PR (template `ci.yml`, this design, spec registration, CHANGELOG).
2. Project dev-sync PR (`test-suites.json`, CHANGELOG).
3. `upgrade-project.ts` re-run for co-newbiz to deliver the template `ci.yml`.
4. T-20261206-002 review → done with the local `all` evidence.
