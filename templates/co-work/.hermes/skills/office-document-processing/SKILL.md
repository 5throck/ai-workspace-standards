---
name: office-document-processing
description: >
  Korean+English Office document pipeline behind the adapter boundary —
  OfficeCLI v1.0.160 (Apache-2.0): DOCX/XLSX full pipeline (create, read,
  path-addressed DOM edit, {{key}} template merge from JSON, CSV import,
  formula evaluation verified on write, validate, render); PPTX
  edit/inspect/render of EXISTING files. Use when: creating, editing,
  merging, importing, validating, or rendering Word documents and Excel
  data (DOCX/XLSX), inspecting or surgically editing existing PowerPoint
  decks, rendering a deck as a pre-delivery check, filling form templates,
  or working with .docx/.xlsx/.pptx files.
version: 1.1.0
last_reviewed: 2026-12-07
status: active
scope: co-work
owner: pm
lang: ko
lang_reason: proper-noun
prerequisites: Bun runtime; pinned install per project external-deps.json — OfficeCLI v1.0.160 at external/officecli (SHA256SUMS + GitHub API digest cross-anchored GitHub release), re-installable via the manifest machinery; render commands additionally need a chrome-family browser (preflight runs in the adapter)
attribution:
  source: https://github.com/iOfficeAI/OfficeCLI
  license: Apache-2.0
  note: "Engine adopted per DEC-20261111-01 as amended by DEC-20261111-02: OfficeCLI v1.0.160 (Apache-2.0 — the workspace's first non-MIT engine), consumed verbatim behind scripts/office/office-adapter.ts; the pinned install keeps upstream LICENSE and NOTICE files intact (never stripped, Apache-2.0 §4)."
metadata:
  type: capability
  triggers:
    - docx
    - xlsx
    - pptx
    - word document
    - excel data
    - powerpoint
    - office document
    - template merge
    - form filling
    - 워드
    - 엑셀
    - 파워포인트
    - 문서 작성
---

# 🛠️ Skill: office-document-processing

## Context

co-work owns the Office document domain — DOCX/XLSX as a full agent pipeline,
PPTX as a bounded inspect/edit/render surface over existing files (design
2026-11-11-officecli-adoption-design D1). Every operation goes through **one
adapter**: `scripts/office/office-adapter.ts`. The adapter invokes the pinned
OfficeCLI binary by absolute path and encodes the pipeline discipline; you
never call the engine directly.

**Conclusion first**: run the adapter command that matches the task, keep deck
GENERATION out of this pipeline (ppt-master-first ladder), treat the adapter's
machine gates as maker-side checks only, and reserve final acceptance for an
open in the receiving party's Office application (or an explicit waiver).

## When to Use

Use when creating, editing, merging, importing, validating, or rendering Word and Excel documents (DOCX/XLSX), inspecting or surgically editing existing PowerPoint decks, rendering a deck as a pre-delivery check, filling form templates, or working with `.docx`/`.xlsx`/`.pptx` files. Deck generation stays with the ppt-master chain.

## Execution Steps

### 1. Route ALL work through the adapter

```bash
bun scripts/office/office-adapter.ts <command> [options] [--json]
```

| Command | Purpose |
|---------|---------|
| `docx-create` | create a DOCX (optional `--batch` ops, `--locale ko`) |
| `docx-read` | read text / outline / stats |
| `docx-edit` | path-addressed DOM edit as ONE atomic batch + read-back |
| `merge` | `{{key}}` ← JSON template merge — the standard form-filling path (D5f) |
| `xlsx-create` | create an XLSX (optional `--batch` ops, `--locale ko`) |
| `xlsx-read` | read text / issues, optionally `--range Sheet1!A1:C3` |
| `xlsx-import` | CSV import (`--header` adds AutoFilter/freeze) |
| `xlsx-edit` | formula-bearing edits; every write carries the D5g gates (`issues: 0` + formulas `evaluated: true`) |
| `validate` | OpenXML schema gate (all three formats) |
| `view` | inspection axis — text / outline / stats / issues; for XLSX use this, never screenshots (D5h: the XLSX screenshot is an Excel UI mock with column truncation) |
| `screenshot` | PNG render of DOCX/XLSX (D3 browser preflight; D8 pre-delivery proxy) |
| `pptx-inspect` | outline / text / query-selector inspection of an EXISTING deck |
| `pptx-edit` | shape-addressed edit on a deck COPY (batch + read-back) |
| `pptx-render` | PNG render of a deck — the pre-delivery acceptance proxy (D8) |
| `pptx-dump` | replayable dump array of deck state |
| `pptx-create` | FALLBACK-ONLY generation for non-deck utility artifacts — requires `--rationale` (see §2) |
| `paths` | diagnostics: pinned binary resolution + manifest pin cross-check + render-axis browser probe |

Exit codes: `0` ok · `1` pipeline/CLI/render-domain error (structured) ·
`3` gate failure (validate, D5g issues/formula gates) · `4` refusal (D4 verb
whitelist, PPTX-MASTER-FIRST gate, copy-first guard).

Command flags and the discipline encoded in the adapter are documented in
`scripts/co-work/SCRIPTS.md` (rows `scripts/office/*`); full design rationale
is in the reference below.

### 2. Routing table — the PPTX-MASTER-FIRST ladder (DEC-20261111-02)

| Task | Route |
|------|-------|
| Deck deliverables (presentations) | The deck pipeline **exclusively**: `svg-slide-authoring` → `svg-quality-gate` → `pptx-export` (ppt-master chain). NEVER this skill's creation path. |
| Non-deck utility/internal PPTX artifact | `pptx-create` — **FALLBACK-ONLY**, valid only when the ppt-master chain does not cover the case; **requires `--rationale`**, which the adapter echoes into the JSON output for task-log capture (D1 rule 2). An `--out` under `deliverables/presentations/` is refused outright. |
| Edit / inspect / render an EXISTING .pptx | This skill: `pptx-inspect` / `pptx-edit` / `pptx-render` / `pptx-dump` (D1 rule 3). |
| DOCX/XLSX create, edit, merge, import, validate, render | This skill, full pipeline. |

This ladder is a standing gate ruling, not a preference: routing deck
generation to OfficeCLI would require a NEW gate decision (a competing deck
path breaks the single-emitter doctrine — design D1 rule 1, deck-emitter
doctrine).

### 3. Hard rules

1. **Never `officecli install`** — it auto-installs skill files and MCP config
   into agent platform directories outside workspace governance.
2. **Never `officecli mcp`** — bare OR with any subcommand; a bare call starts
   a stdio MCP server that blocks on stdin. No MCP registration in this domain.
3. **Never `officecli skills` / `plugins` / `watch` / any config-mutating
   invocation** — skill authoring and MCP registration are workspace-owned
   decisions, never a side effect of document work (design D4).
4. **Never call the engine directly, never a bare `officecli`** — the adapter
   invokes the pinned binary by absolute path and guard every spawn against
   the verb whitelist. `help`-text reading is permitted (state-unchanging).
5. **Copy-first guard**: files under `deliverables/presentations/` are never
   edited in place — make an explicit copy and edit the copy (the original
   stays hash-invariant). The adapter refuses in-place edits there (exit 4).
6. **Resident discipline**: ANY command may auto-start a per-file resident
   background process — reads included. The adapter closes residents on every
   exit path; never leave residents behind, and never bypass the adapter to
   keep one alive.

### 4. Acceptance surface (D8)

Adapter gates — `validate` (`issues: 0`), the D5g write gates, and
screenshots — are **maker-side** checks: they verify the pipeline's own
contracts, not the reader's experience. OfficeCLI's render is a **PRE-delivery
proxy**: a post-conversion render that inspects broader layers (master/layout
placeholders) than text reads — it complements, never replaces, real
acceptance. **Final acceptance is opening the document in the receiving
party's Office application**: for decks, real PowerPoint via the
`check_openability` harness (`scripts/deck/check_openability.py`) without
repair prompts; for DOCX/XLSX, opening in Excel/Word without repair prompts —
or an explicit, recorded waiver of that check — before any "complete"
declaration. There is no pixel/print-equality contract anywhere in this
domain; field-type values (auto-dates) may render differently from
PowerPoint's runtime values, which bounds what the proxy can certify.

#### 4.1 The PDF is the artifact readers receive

When a deliverable ships as DOCX **and** PDF, the PDF is what most recipients
actually read, so a stale export is a real defect: the source was corrected,
the export was not re-run, and the reviewer sees the old sentence. Export with
desktop Word on Windows (COM `SaveAs` format 17, page count via
`ComputeStatistics(2)`), then assert per edit that the new string is present
and the old one is absent in the extracted PDF text. That parity check is a
precondition for acceptance, never a replacement for the human open. Procedure,
failure modes and matching caveats: `references/windows-acceptance-and-pdf-parity.md`.

#### 4.2 Supplied DOCX forms are their own lane

`merge` fills `{{key}}` fields and `edit` addresses a path; a supplied form —
merged header cells, a fixed label column, a prose cell, a photo cell — needs
paragraphs authored inside cells and images placed, which is a script lane
(python-docx), not an adapter command. The lane keeps the template's fonts and
margins, writes a copy rather than editing the template, and owes the
pre-export checklist (character counts in three metrics, placeholder scan,
image count, PDF parity). Traps — duplicated merged-cell references, inherited
center/indent defeating image widths, Korean justification stretching, screenshot
aspect normalization: `references/docx-form-fill.md`.

### 5. Provenance and attribution

OfficeCLI is consumed verbatim behind the adapter — never modified; upgrades
are pin moves verified by the contract suite (run on every pin move; a
failure holds the pin).

| Field | Value |
|-------|-------|
| Engine | OfficeCLI — single native binary (Swift-linked Mach-O on macOS) |
| Source | https://github.com/iOfficeAI/OfficeCLI |
| License | **Apache-2.0** — the workspace's first non-MIT engine |
| Pin | v1.0.160 — GitHub release asset, SHA256SUMS-verified AND cross-anchored to the GitHub API asset digest (triple check: local hash = SHA256SUMS row = API digest; no upstream GPG/cosign signing exists) |

The pinned install keeps upstream **LICENSE and NOTICE files intact — never
stripped** (Apache-2.0 §4 NOTICE-retention obligation). Documents produced by
the tool are content, not software redistribution — no per-document notice
obligation (design D9).

### 6. Prerequisites

- **Bun runtime** (adapter).
- **Pinned install** per project `external-deps.json`: `external/officecli`
  (OfficeCLI v1.0.160), re-installable via the manifest machinery. Verify an
  install with `bun scripts/office/office-adapter.ts paths`.
- **Chrome-family browser for render commands only** (`screenshot`,
  `pptx-render`): the adapter runs a browser preflight first and raises a
  separate render-domain failure when absent — verification then falls back
  to `view text` / `view issues` (structural gates survive; the visual proxy
  does not). All document-manipulation/validate/read paths are
  browser-independent.
- **Contract tests** — the co-work hub checkout carries the fixture contract
  suite (`bun test scripts/office/tests/officecli-contract.test.ts`); in a
  scaffolded project verify the pinned install with
  `bun scripts/office/office-adapter.ts paths` before pipeline use after any
  pin move.

## Output Format

Adapter commands emit human-readable summaries by default; most accept `--json` for structured machine-readable output. File-producing commands write to the requested output path and respect the copy-first guard (in-place edits under `deliverables/presentations/` are refused); failures exit non-zero with a structured error and remediation.

## Related Skills

- `svg-slide-authoring`, `svg-quality-gate`, `pptx-export` — the deck generation chain (PPTX-MASTER-FIRST)
- `hwp-document-processing` — HWP/HWPX sibling domain
- `i18n-layout` — layout and encoding guidance

## References

- Registry rows: `scripts/co-work/SCRIPTS.md` (`scripts/office/*` — flags, test map, discipline)
- Design: `docs/designs/2026-11-11-officecli-adoption-design.md` (D1–D9)
- Decision records: `docs/decisions/DEC-20261111-01.md`, `docs/decisions/DEC-20261111-02.md` (PPTX-MASTER-FIRST ladder)
- Deck chain (generation route for deck deliverables): `skills/svg-slide-authoring`, `skills/svg-quality-gate`, `skills/pptx-export`
- Windows acceptance + DOCX↔PDF parity: `references/windows-acceptance-and-pdf-parity.md`
- Supplied DOCX form lane (authoring inside template cells): `references/docx-form-fill.md`
- Sibling domain: `skills/hwp-document-processing` (HWP/HWPX; disjoint domains — DOCX/XLSX reach that chain only as input formats)
