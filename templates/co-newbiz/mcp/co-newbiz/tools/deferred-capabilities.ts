// @version 1.0.0
/**
 * Formerly deferred engine capabilities exposed over existing REST routes
 * (P0-4, design 2026-12-17-mcp-contract-improvements-design). Each entry is
 * still a thin route wrapper: no direct DB access, no human-only decision
 * surface. Long-running callers can wrap any of these with start_job.
 */
import type { RegistryTool } from "../define.ts";
import { routeTool, type RouteToolSpec } from "./route-tool.ts";

const SPECS: readonly RouteToolSpec[] = [
  {
    name: "get_financial_analysis",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/financial-analysis",
    query: true,
    activities: ["valuation", "financial-dd"],
    description:
      "Project subject-company financial-analysis bridge: bound company, compact metrics summary, latest ratios, overseas provenance and target_id view. Read-only; full statements live on the company financials route.",
  },
  {
    name: "get_proxy_chain",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/proxy-chain",
    query: true,
    activities: ["value-chain-analysis", "valuation"],
    description:
      "Project value-chain links with matching proxy-link rows and proxy-chain reliability grades (read-only; calibration is calibrate_proxy_chain).",
  },
  {
    name: "get_customer_risk",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/customer-coc",
    query: true,
    activities: ["customer-retention-dd"],
    description:
      "Customer change-of-control and concentration records for a project (contract CoC flags, concentration %, estimated exit loss, evidence refs). Read-only; record_customer_coc writes new rows.",
  },
  {
    name: "get_compensation_gap",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/comp-parity",
    query: true,
    activities: ["hr-dd"],
    description:
      "Aggregate-only compensation parity: comp benchmarks, per-side headcounts and management incentive packages (executive refs only; never named individuals). Read-only.",
  },
  {
    name: "get_projection",
    kind: "read",
    method: "GET",
    path: "/api/projects/{projectId}/business-case/bep",
    query: true,
    activities: ["valuation", "business-case-modeling"],
    description:
      "Read-only deterministic per-year financial statement projection and BEP summary for every scenario (base/downside/upside), computed from the same case inputs as generation; includes profit-tax and working-capital rows when enabled.",
  },
  {
    name: "generate_report",
    kind: "generate",
    method: "POST",
    path: "/api/projects/{projectId}/reports/compose",
    activities: ["ic-preparation"],
    description:
      "Compose an IC-report Markdown draft (adopted case, DD summary, RAG proposal, gate history, dual-variant comparison, optional AI summary). Not persisted — the human saves a snapshot in the web app. Can be wrapped with start_job for long documents.",
  },
];

export const DEFERRED_CAPABILITY_TOOLS: readonly RegistryTool[] = SPECS.map(routeTool);
