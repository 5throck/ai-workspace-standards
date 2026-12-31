# AI Governance & IT Audit Periodic Report — 2026-12-31

- Tool: `ai-governance-audit.ts@1.1.0`
- Mode: `enforce`
- Scopes: workspace, templates, fleet
- Counts: subjects=34, pass=33, warn=0, fail=1, skip=0

## Findings

| Scope / subject | Status | Code | Severity | Detail |
|---|---|---|---|---|
| templates/co-newbiz | fail | row-open | error | row 'ip_unfair_competition' is still open |
| templates/co-newbiz | fail | row-open | error | row 'access_control_hitl' is still open |

## Delegated to the adopting project

Delegated rows are not assessed by the template. They are listed here and are not findings.

| Scope / subject | Count | Rows |
|---|---|---|
| templates/co-abap | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-architect | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-consult | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-deck | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-design | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-develop | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-export | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-game | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-hr | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-learning | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-newbiz | 9 | labor_law, privacy, ai_basic_act, network_financial, fair_trade_labeling, industry_specific, data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-news | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-price | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-safety | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-security | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-utility | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
| templates/co-work | 3 | data_governance, audit_logging_traceability, model_reliability_validation |
