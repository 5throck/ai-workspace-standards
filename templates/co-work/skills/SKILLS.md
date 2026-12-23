# SKILLS.md — Skill Lifecycle Registry

Curated registry for the co-work skills (T-20260925-005). One row per skill directory; values come from each skill's SKILL.md frontmatter. The auto-generated index this file replaces was produced by verify-skills.ts — converting this file to a curated registry opts the variant out of legacy-index regeneration.

> API Documentation, Documentation Writing, and Research Analysis were promoted to `templates/common/skills/` (scope: common) — inherited automatically, no longer listed here as variant-local skills.

## Registry

| skill | version | status | owner | last_reviewed | removal-date | notes |
|-------|---------|--------|-------|---------------|--------------|-------|
| `svg-slide-authoring` | 1.5.1 | active | pm | 2026-11-07 | — | co-work only — Canonical SVG slide authoring language (closed whitelist, px viewBox, #RRGGBB, locked registry tokens). Used by deck-builder; spec 2026-11-03-co-work-native-pptx-deck-design; v1.5.0 composition patterns (two-column default, punchline band, data-hook, full-bleed background rect) + XML-entity spelling guidance per spec 2026-11-06-deck-pipeline-hardening-design. |
| `svg-quality-gate` | 1.3.0 | active | pm | 2026-11-07 | — | co-work only — Dual quality gate (early method sample + final), three-severity model, bidirectional content-SSOT text-run diff, SHA-256 fingerprint reports. Runs the single python checker scripts/deck/svg_check.py 2.1.0 (v1.3.0 — oracle retirement: svg-check.ts deleted after the differential parity run proved the port byte-identical; 2.1.0 adds exec-cut E-contract reverse diff; semantics suite test_svg_check.py pins fingerprints aa3baf43… / ffa4d390…). |
| `pptx-export` | 2.0.2 | active | pm | 2026-11-07 | — | co-work only — Engine swap (v1.4.0 → 2.0.0): pipeline = svg-check content-SSOT fingerprint gate (ours) → ppt-master-adapter translation → ppt-master v6.8.0 (MIT, github.com/hugohe3/ppt-master) deterministic chain verbatim → their delivery/OPC validation → postflight receipt; white-underlay resvg previews productionized as scripts/deck/render_previews.py 1.0.0 (v2.0.1 — resvg-py engine, previews render from OUR SVGs); svg-to-pptx.ts removed (Phase 2, 2026-11-07 — superseded pins moved to the python parity suite / ppt-master validators); MIT attribution + PyMuPDF/AGPL exclusion per DEC-20261106-04; pin + manifest per external-deps.json (install_dir `external/ppt-master/`, external-deps machinery). |
| `i18n-layout` | 1.1.2 | active | i18n-specialist | 2026-11-13 | — | co-work only — override of the common i18n-layout skill: line 92 points HWP/HWPX tooling at the co-work `hwp-document-processing` skill (scripts/hwp/ adapter) instead of hub delegation text; otherwise identical to common v1.1.1; spec 2026-11-13-co-work-i18n-layout-hub-override-design. |
| `project-review` | 1.3.5 | active | pm | 2026-12-05 | — | co-work only — override of the common project-review skill: deliverables-convention redirect (`docs/reports/` → `deliverables/reports/`) per co-work's deliverables layout; otherwise identical to common v1.3.5 |
| `hwp-document-processing` | 1.1.1 | active | pm | 2026-12-23 | — | co-work only — Korean HWP/HWPX pipeline via the `scripts/hwp/` adapter. Adopted per DEC-20261107-01; engines kordoc (MIT) + rhwp (MIT). v1.1.0 adds the adapter-native `audit` (template residue / italic / size drift, no pinned binary) and `references/hwpx-layout-pitfalls.md` (measured in-place template-editing rules). |
| `office-document-processing` | 1.1.1 | active | pm | 2026-12-23 | — | co-work only — Office DOCX/XLSX full pipeline + PPTX edit/inspect/render via the `scripts/office/` adapter (deck generation stays ppt-master-first, DEC-20261111-02). Adopted per DEC-20261111-01/-02; engine OfficeCLI (Apache-2.0). v1.1.0 adds §4.1 Windows acceptance + DOCX↔PDF parity and §4.2 the supplied-DOCX-form authoring lane, both with references/. |

## Usage

Skills are invoked by the PM orchestrator or team members using the trigger phrases defined in each `SKILL.md` file.

---

*Maintained by: co-work variant team*
