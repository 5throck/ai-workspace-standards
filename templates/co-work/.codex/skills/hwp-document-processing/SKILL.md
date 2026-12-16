---
name: hwp-document-processing
description: >
  Korean HWP/HWPX document processing behind the co-work adapter boundary:
  kordoc 4.24.51 (MIT) as the agent pipeline engine — HWP 3.x/5.x, HWPX,
  HWPML, PDF, XLSX, DOCX, images + OCR read; Markdown→HWPX generation with
  official-document presets; style-preserving fill and patch; official-style
  lint gate; compare + 신구대조표 assembly; validate/render — and rhwp v0.8.7
  (MIT) as the human-facing surface — svg/png/pdf export, HWPX→HWP5 reverse
  conversion with verification gates, offline editor proxy. Use when:
  generating, editing, converting, or verifying Korean official documents
  (공문서, 기안문, 보도자료, 회의록), filling HWPX form templates (서식
  채우기), producing amendment comparison tables (신구대조표), reading HWP or
  PDF content, rendering/exporting HWPX, or working with .hwpx files.
version: 1.1.0
last_reviewed: 2026-12-07
status: active
scope: co-work
owner: pm
lang: ko
lang_reason: proper-noun
prerequisites: Bun runtime; pinned installs per project external-deps.json — kordoc 4.24.51 at external/kordoc (npm registry pin) and rhwp v0.8.7 at external/rhwp (SHA256-verified GitHub release); both re-installable via the manifest machinery
attribution:
  source: https://github.com/chrisryugj/kordoc
  license: MIT
  note: "Engines adopted per DEC-20261107-01: kordoc (MIT, npm pin 4.24.51) and rhwp (MIT, https://github.com/edwardkim/rhwp, release pin v0.8.7), consumed verbatim behind scripts/hwp/hwp-adapter.ts; pinned installs keep upstream LICENSE files intact."
metadata:
  type: capability
  triggers:
    - hwp
    - hwpx
    - hwp document
    - hwpx generation
    - hwp conversion
    - 공문서
    - 기안문
    - 보도자료
    - 서식 채우기
    - 신구대조표
    - .hwpx files
---

# 🛠️ Skill: hwp-document-processing

## Context

co-work owns the HWP/HWPX domain (DEC-20261107-01). Every operation — reading,
generating, editing, converting, or verifying a Korean official document —
goes through **one adapter**: `scripts/hwp/hwp-adapter.ts`. The adapter
invokes the pinned kordoc and rhwp binaries by absolute path and encodes the
pipeline discipline (design D1/D5); you never call the engines directly.

**Conclusion first**: run the adapter command that matches the task, treat the
adapter's machine gates as maker-side checks only, and reserve final
acceptance for a real Hancom Office / 웹기안기 open (or an explicit waiver).

## When to Use

Use when generating, editing, converting, or verifying Korean official documents (official notices, draft documents, press releases, minutes), filling HWPX form templates, producing old-vs-new amendment comparison tables, reading HWP or PDF content, rendering/exporting HWPX, or working with `.hwpx` files.

## Execution Steps

### 1. Route all pipeline work through the adapter

```bash
bun scripts/hwp/hwp-adapter.ts <command> [options] [--json]
```

Commands (kordoc pipeline engine):

| Command | Purpose |
|---------|---------|
| `generate` | Markdown → HWPX with official-document presets (draft/official, report, notice, minutes, press, …) |
| `read` | HWP 3.x/5.x, HWPX, HWPML, XLSX, DOCX, images → Markdown; `--ocr` for image/PDF ingestion |
| `patch` | style-preserving edit as ONE transaction: patch → read-back → compare stats; original never overwritten |
| `compare` | document diff as JSON data (stats + block-level before/after + similarity) |
| `singu` | assemble the 신구대조표 (old-vs-new amendment comparison table) from compare JSON |
| `lint` | official-document style check; `--gate` is the enforcing gate |
| `fill` | form-field filling into HWPX templates (`gian` or `--in`) with style preservation |
| `validate` | structural validation of an HWPX |
| `audit` | adapter-native deliverable audit (no pinned binary): template residue as non-black runs, italic runs, font-size drift, plus table/merged-cell/nested-table/image counts. `--gate` blocks on residue/italic/denied text; size drift is advisory |
| `render` | SVG/PNG/PDF visual emission |
| `check-ocr-models` | OCR model preflight (first use downloads ≈19MB; supports closed-network side-load) |
| `ocr` | image/PDF → Markdown via OCR (separate PDF/OCR failure domain) |
| `pdf-read` | PDF → Markdown — reading fallback only, never a fidelity path |
| `pdf` | PDF fallback chain in one step: rhwp `export-pdf` → kordoc `read` |

Commands (rhwp human-facing surface):

| Command | Purpose |
|---------|---------|
| `info` | document info (page count, structure) over kordoc- or rhwp-produced files |
| `export` | high-fidelity SVG/PNG export (`-o` grammar) |
| `export-pdf` | PDF export |
| `reverse` | HWPX → HWP5 reverse conversion under both gates (`--verify` IR equality + `--verify-pages` page count) |

Diagnostics: `paths` — pinned binary locations + installed-vs-manifest pin check.

Command flags and the discipline encoded in the adapter are documented in
`scripts/co-work/SCRIPTS.md` (rows `scripts/hwp/*`); full design rationale is
in the reference below.

### 2. Hard rules

1. **Never `bunx kordoc`, never `kordoc setup`, never any MCP registration**
   (kordoc's or rhwp's) — design D4. The adapter invokes the pinned local
   binaries; MCP/config registration is a separately gated decision, never a
   side effect of document work.
2. **Never force kordoc onto Bun (`bunx --bun`)** — its contract is Node ≥ 20
   via its own shebang; its native addons (onnxruntime-node, sharp) have
   unverified Bun compatibility (D3).
3. **`compare` exit 1 is success-with-diff** (D5c) — only other non-zero exits
   are failures. Exit codes are captured pipe-free by the adapter; do not
   wrap adapter calls in shell pipes when checking results.
4. **Patch is a transaction** (D5a) — patch → read-back → compare stats are
   asserted together and the original file is never overwritten; a mismatch
   saves a new version.
5. Generate-time warnings are log-only; the enforcing gate is `lint --gate`
   (D5g). PDF/OCR is a separate failure domain from core HWPX paths (D5e).
6. **`fill` and `patch` are the only style-preserving edit surfaces.** Bulk cell
   replacement, new nested tables and style normalisation do not fit their
   contracts; those are an explicit XML-edit lane that still owes `validate` +
   `audit` before conversion and `reverse --verify --verify-pages` after. See
   `references/hwpx-layout-pitfalls.md` §4.

### 3. rhwp human-facing surface

- `export` / `export-pdf` produce high-fidelity SVG/PNG/PDF for visual
  iteration.
- `reverse` converts HWPX → HWP5 only when both verification gates pass; a
  gate failure blocks the delivery, it is not a warning.
- The rhwp editor (`@rhwp/editor` / rhwp-studio) is the **offline proxy
  surface** for iteration loops — agent and user visually verify drafts
  without launching proprietary applications.

### 4. Acceptance surface (D8)

Adapter gates (`validate`, `audit`, `render`, `lint --gate`, reverse `--verify`) are
**maker-side** checks: they verify the pipeline's own contracts, not the
reader's experience. **Real acceptance is opening the document in real Hancom
Office and/or the consuming organization's web-based drafting system
(웹기안기).** Any user-facing delivery requires that human check — or an
explicit, recorded waiver of it — before a "complete" declaration. There is no
pixel/print-equality contract anywhere in this domain; visual verification
binds at structural equality (layout elements present, tables intact, page
count).

### 5. Provenance and attribution

Both engines are consumed verbatim behind the adapter — never modified;
upgrades are pin moves verified by the contract suite (run on every pin
move).

| Engine | Source | License | Role | Pin |
|--------|--------|---------|------|-----|
| kordoc | https://github.com/chrisryugj/kordoc | MIT | agent pipeline engine (D1) | 4.24.51 — npm registry version, never GitHub tags (D2) |
| rhwp | https://github.com/edwardkim/rhwp | MIT | human-facing surface (D1) | v0.8.7 — GitHub release, SHA256-verified |

Pinned installs keep upstream LICENSE/copyright files intact — never
stripped. Documents produced by MIT tools are content, not software
redistribution — no per-document notice obligation (D9).

### 6. Prerequisites

- **Bun runtime** (adapter).
- **Pinned installs** per project `external-deps.json`: `external/kordoc`
  (kordoc 4.24.51) and `external/rhwp` (rhwp v0.8.7); both re-installable via
  the manifest machinery. Verify an install with
  `bun scripts/hwp/hwp-adapter.ts paths`.
- **Contract tests** — `bun test scripts/hwp/tests/` — must pass on the
  current pins before pipeline use after any pin move.


### 7. Template editing beyond `fill`/`patch`

When a deliverable comes from editing a supplied HWPX template in place, the
failure modes are geometric, not structural: a cell one line too short prints as
overlapping text, a column width applied to only one row re-proportions the whole
table, and a template hint left in place ships as-is because no gate looks at
colour. The measured rules — cell-margin mechanics, the row-height budget, stale
`linesegarray`, duplicated placeholders, and the verification ladder — are in
`references/hwpx-layout-pitfalls.md`. Read it before editing a template by hand,
and use `audit` (not `validate` alone) to catch template residue before delivery.

## Output Format

Adapter commands emit human-readable summaries by default; most accept `--json` for structured machine-readable output. File-producing commands write to the requested output path (or alongside the input when omitted) and never overwrite the source on patch/generate; failures exit non-zero with a structured error and remediation.

## Related Skills

- `i18n-layout` — layout and encoding guidance, including the HWP/HWPX tooling routing pointer
- `office-document-processing` — DOCX/XLSX/PPTX sibling domain

## References

- Registry rows: `scripts/co-work/SCRIPTS.md` (`scripts/hwp/*` — flags, test map, discipline)
- Design: `docs/designs/2026-11-07-kordoc-rhwp-adoption-hwp-domain-design.md` (D1–D9)
- Decision record: `docs/decisions/DEC-20261107-01.md`
- Layout boundary (UTF-8 conversion of legacy HWP content): `i18n-layout` skill, §HWP Documents
- Template-editing pitfalls (measured rules + verification ladder): `references/hwpx-layout-pitfalls.md`
