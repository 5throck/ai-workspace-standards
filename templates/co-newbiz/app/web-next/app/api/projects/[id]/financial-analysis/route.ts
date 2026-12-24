// GET /api/projects/[id]/financial-analysis — the bridge-tab payload
// (ADR-0116 Phase 1): the project's bound subject company with a compact
// metrics summary. The full financial dashboard lives on the company screen
// (/companies/[companyId]); this route only answers "무엇에 연결되어 있나".
// Access is scoped through visibleProject; archived/closed projects are
// hidden by default.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { listEligibleStatementFacts } from "../../../../../lib/financial-statement-facts.ts";
import { deriveStatementFinancialAnalysis } from "../../../../../lib/company-financials.ts";
import { catalogText } from "../../../../../lib/localization/prose.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { storedTextLocalization } from "../../../../../lib/localization/stored-text.ts";
import type { LocalizationMetadata } from "../../../../../lib/localization/read.ts";
import {
  computeMissingStatementAccounts,
  currencyConsistency,
  toProvenanceFact,
} from "../../../../../lib/overseas-financial-api.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const project = visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true });
  if (!project) return notFound();
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const p = db.query("SELECT company_id, track, subject_company_rationale FROM md_project WHERE id = ?").get(id) as
    | { company_id: string | null; track: string | null; subject_company_rationale: string | null }
    | undefined;

  // ADR-0156: ?target_id= views a shortlisted target's own financials; the
  // project-level view (no param) keeps returning the ADR-0116 bound subject.
  const targetId = new URL(request.url).searchParams.get("target_id");
  let viewCompanyId = p?.company_id ?? null;
  let perTarget: { target_id: string; name: string; role: string } | null = null;
  if (targetId) {
    const { listProjectAnalysisTargets } = await import("../../../../../../../db/lib/wacc.ts");
    const t = listProjectAnalysisTargets(db, id).find((x) => x.targetId === targetId);
    if (!t?.companyId)
      return badRequest("invalid_request", "target_id must be a shortlisted target (a company that can be analyzed).");
    viewCompanyId = t.companyId;
    perTarget = { target_id: t.targetId, name: t.name, role: "target" };
  }

  let company: {
    id: string;
    name_ko: string;
    dart_corp_code: string | null;
    role: string;
    rationale: string;
    _localization?: LocalizationMetadata;
    latest_sync_at: string | null;
    metrics: {
      revenue_latest: number | null;
      revenue_growth: number | null;
      operating_margin: number | null;
      debt_ratio: number | null;
      roe: number | null;
    };
  } | null = null;

  if (viewCompanyId) {
    const c = db.query("SELECT id, name_ko, dart_corp_code FROM md_company WHERE id = ?").get(viewCompanyId) as
      | { id: string; name_ko: string; dart_corp_code: string | null }
      | undefined;
    if (c) {
      // Latest-year ratios from fact_financial (latest revision per account).
      const latest = db
        .query(
          `SELECT a.name_ko AS account, f.value, per.fiscal_year
           FROM fact_financial f
           JOIN md_account a ON a.id = f.account_id
           JOIN md_period per ON per.id = f.period_id
           WHERE f.company_id = ?
             AND f.revision_no = (SELECT MAX(f2.revision_no) FROM fact_financial f2
                                  WHERE f2.company_id = f.company_id AND f2.period_id = f.period_id AND f2.account_id = f.account_id)
           ORDER BY per.fiscal_year DESC`,
        )
        .all(c.id) as Array<{ account: string; value: number; fiscal_year: number }>;
      const latestYear = latest.length > 0 ? latest[0].fiscal_year : null;
      const byAccount = new Map<string, number>();
      const prevByAccount = new Map<string, number>();
      if (latestYear !== null) {
        for (const r of latest) {
          if (r.fiscal_year === latestYear) byAccount.set(r.account, r.value);
          else if (prevByAccount.size === 0 || r.fiscal_year === latestYear - 1) prevByAccount.set(r.account, r.value);
        }
      }
      const num = (m: Map<string, number>, k: string): number | null => {
        const v = m.get(k);
        return v === undefined || v === 0 ? null : v;
      };
      const revenue = num(byAccount, "매출액");
      const op = num(byAccount, "영업이익");
      const ni = num(byAccount, "당기순이익");
      const debt = num(byAccount, "부채총계");
      const equity = num(byAccount, "자본총계");
      const revPrev = num(prevByAccount, "매출액");
      const rationale = p?.subject_company_rationale ?? "";
      company = {
        id: c.id,
        name_ko: c.name_ko,
        dart_corp_code: c.dart_corp_code,
        role: p?.track === "brownfield" ? "target" : "candidate",
        rationale,
        ...(rationale ? { _localization: storedTextLocalization(locale, "ko", ["/rationale"], "human_edited") } : {}),
        latest_sync_at:
          (
            db.query("SELECT MAX(created_at) AS at FROM fact_financial WHERE company_id = ?").get(c.id) as {
              at: string | null;
            }
          ).at ?? null,
        metrics: {
          revenue_latest: revenue,
          revenue_growth: revenue !== null && revPrev !== null ? revenue / revPrev - 1 : null,
          operating_margin: revenue !== null && op !== null ? op / revenue : null,
          debt_ratio: debt !== null && equity !== null ? debt / equity : null,
          roe: ni !== null && equity !== null ? ni / equity : null,
        },
      };
    }
  }

  // Overseas verified-statement block (§6.1, §9.1): facts + provenance meta for
  // the viewed company; missing data is not_available with a reason code.
  let overseasFinancials: Record<string, unknown> | null = null;
  if (viewCompanyId) {
    const eligible = listEligibleStatementFacts(db, { companyId: viewCompanyId, monetaryOnly: false });
    const provenance = eligible.map(toProvenanceFact);
    const linkFailure = db
      .query(
        `SELECT l.last_failure_code, l.last_failure_detail
           FROM company_financial_source_link l
          WHERE l.company_id = ? AND (l.last_failure_code IS NOT NULL OR l.resolution_state <> 'resolved')
          ORDER BY l.updated_at DESC LIMIT 1`,
      )
      .get(viewCompanyId) as { last_failure_code: string | null; last_failure_detail: string | null } | undefined;
    const missing = computeMissingStatementAccounts(
      provenance.map((f) => f.accountCode),
      linkFailure?.last_failure_code ?? null,
      { hasAnyFacts: provenance.length > 0 },
    );
    const analysis = deriveStatementFinancialAnalysis(eligible, {});
    overseasFinancials = {
      company_id: viewCompanyId,
      available: provenance.length > 0,
      status: provenance.length > 0 ? "available" : "not_available",
      reason_code: provenance.length > 0 ? null : (linkFailure?.last_failure_code ?? null),
      reason:
        provenance.length > 0
          ? null
          : (linkFailure?.last_failure_detail ?? catalogText(locale, "errors.codes.financial_disclosure_missing")),
      facts: provenance,
      missing,
      metrics: {
        years: analysis.years,
        ratios: analysis.ratios,
        currency: analysis.currency,
        accounting_standard: analysis.accountingStandard,
      },
      meta: { currency_consistency: currencyConsistency(provenance) },
    };
  }

  return ok(
    {
      project: { id: project.id, project_no: project.project_no, track: p?.track ?? null },
      company,
      target: perTarget,
      overseas_financials: overseasFinancials,
    },
    200,
    {
      linked: company !== null,
      overseas_available: Boolean(overseasFinancials?.available),
    },
  );
}
