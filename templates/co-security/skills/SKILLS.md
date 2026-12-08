# SKILLS.md — Skill Lifecycle Registry

Curated registry for the co-security variant-exclusive skills (T-20260924-009). One row per variant-exclusive skill directory; values come from each skill's SKILL.md frontmatter.

## Registry

| skill | version | status | owner | last_reviewed | removal-date | notes |
|-------|---------|--------|-------|---------------|--------------|-------|
| `finding-reconciliation` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only — deduplicate SARIF/scan findings by code location |
| `samm-maturity` | 1.1.0 | active | pm | 2026-11-01 | — | co-security only — OWASP SAMM self-assessment and maturity roadmap |
| `sarif-exporter` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only — export findings and threat matrices to SARIF v2.1.0 |
| `security-audit` | 1.2.0 | active | security-expert | 2026-12-09 | — | co-security only — six-phase adversarial security audit workflow, vendored from cloudflare/security-audit-skill (MIT, pinned c1c8a8c1); follows verify-authorization for full-audit/pen-test dispatch |
| `spdx-sbom` | 1.1.0 | active | pm | 2026-11-01 | — | co-security only — SPDX 2.3 SBOM generation from dependency manifests |
| `stride-threat-matrix` | 1.1.0 | active | security-expert | 2026-11-01 | — | co-security only — STRIDE threat matrix generation with DREAD scoring |
| `verify-authorization` | 1.2.0 | active | pm | 2026-12-09 | — | co-security only — hard gate for signed authorization documents + hub-delegation authorization registry check (AUTH-YYYY-NNN); type process, trigger-discoverable |

## Usage

Skills are invoked by the PM orchestrator or team members using the trigger phrases defined in each `SKILL.md` file.

---

*Maintained by: co-security variant team*
