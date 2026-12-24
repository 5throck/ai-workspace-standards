// POST /api/projects/[id]/sites/regulatory-draft — a k-law-grounded REGULATORY
// PRE-REVIEW DRAFT for one site candidate (2026-10-21, decider: "주소를 넣으면
// 건축법·인허가 사안 등 관련 법규를 검토할 수 있도록"). Reads the site row
// (address/region/name/notes), asks the legal-counsel LLM for a checklist-style
// draft, and RETURNS it — never persisted, never a legal conclusion: the
// final review is a person (+ k-law 원문 확인). Deterministic fallback lists
// the standard review axes without inventing statute specifics.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../lib/envelope.ts";
import { visibleProject } from "../../../../../../lib/project-visibility.ts";
import { completeOrFallback } from "../../../../../../lib/llm.ts";
import { renderPrompt } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../lib/stage-prose.ts";
import type { Locale } from "../../../../../../i18n/config.ts";
import { route } from "../../../../../../lib/route.ts";

interface SiteRow {
  id: string;
  name: string;
  region_code: string | null;
  address: string | null;
  infra_notes: string | null;
  labor_notes: string | null;
  note: string | null;
}

interface RegulatoryDraft {
  synthesis: string;
  items: Array<{ area: string; issue: string; check: string }>;
  cautions: string[];
}

function normalize(raw: Record<string, unknown>): RegulatoryDraft {
  const strList = (arr: unknown, max: number) =>
    Array.isArray(arr)
      ? arr
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, max)
      : [];
  const items = Array.isArray(raw.items)
    ? (raw.items as Array<Record<string, unknown>>)
        .slice(0, 12)
        .map((it) => ({
          area: String(it.area ?? "")
            .trim()
            .slice(0, 80),
          issue: String(it.issue ?? "")
            .trim()
            .slice(0, 400),
          check: String(it.check ?? "")
            .trim()
            .slice(0, 300),
        }))
        .filter((it) => it.area && it.issue)
    : [];
  return {
    synthesis: String(raw.synthesis ?? "")
      .trim()
      .slice(0, 2000),
    items,
    cautions: strList(raw.cautions, 6),
  };
}

function fallback(site: SiteRow, outputLocale: Locale): RegulatoryDraft {
  return {
    synthesis: stageText(outputLocale, "s10", "site_regulatory.fallback.synthesis", {
      site: site.name,
      address: site.address ?? stageText(outputLocale, "s10", "site_regulatory.not_recorded"),
    }),
    items: [
      {
        area: stageText(outputLocale, "s10", "site_regulatory.fallback.item.building.area"),
        issue: stageText(outputLocale, "s10", "site_regulatory.fallback.item.building.issue"),
        check: stageText(outputLocale, "s10", "site_regulatory.fallback.item.building.check"),
      },
      {
        area: stageText(outputLocale, "s10", "site_regulatory.fallback.item.environment.area"),
        issue: stageText(outputLocale, "s10", "site_regulatory.fallback.item.environment.issue"),
        check: stageText(outputLocale, "s10", "site_regulatory.fallback.item.environment.check"),
      },
      {
        area: stageText(outputLocale, "s10", "site_regulatory.fallback.item.permit.area"),
        issue: stageText(outputLocale, "s10", "site_regulatory.fallback.item.permit.issue"),
        check: stageText(outputLocale, "s10", "site_regulatory.fallback.item.permit.check"),
      },
    ],
    cautions: [
      stageText(outputLocale, "s10", "site_regulatory.fallback.caution.unconfigured"),
      stageText(outputLocale, "s10", "site_regulatory.fallback.caution.verify_statute"),
    ],
  };
}

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Regulatory pre-check draft generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db: getDb() }));
  const body = (await request.json().catch(() => null)) as { site_id?: unknown } | null;
  const siteId = typeof body?.site_id === "string" ? body.site_id : "";
  if (!siteId) return badRequest("invalid_request", "site_id is required.");
  const site = getDb()
    .query(
      "SELECT id, name, region_code, address, infra_notes, labor_notes, note FROM site WHERE id = ? AND project_id = ?",
    )
    .get(siteId, id) as SiteRow | undefined;
  if (!site) return notFound();

  const notRecorded = stageText(outputLocale, "s10", "site_regulatory.not_recorded");
  const context = [
    `Site name: ${site.name}`,
    `Address: ${site.address ?? notRecorded}`,
    `Region code: ${site.region_code ?? notRecorded}`,
    site.infra_notes ? `Infrastructure notes (water, power, roads, logistics): ${site.infra_notes}` : null,
    site.labor_notes ? `Labor notes (nearby schools, talent pool): ${site.labor_notes}` : null,
    site.note ? `Notes: ${site.note}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const rendered = renderPrompt("s10.site_regulatory_draft", {
    outputLocale,
    params: { context },
  });
  const res = await completeOrFallback(rendered.messages, () => JSON.stringify(fallback(site, outputLocale)), {
    maxTokens: 1800,
    agent: rendered.agent,
  });
  let draft: RegulatoryDraft;
  let note: string;
  if (res.source === "llm") {
    const start = res.text.indexOf("{");
    const end = res.text.lastIndexOf("}");
    let raw: Record<string, unknown> | null = null;
    if (start !== -1 && end > start) {
      try {
        raw = JSON.parse(res.text.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        raw = null;
      }
    }
    draft = raw ? normalize(raw) : fallback(site, outputLocale);
    note = raw
      ? stageText(outputLocale, "s10", "site_regulatory.note.llm")
      : stageText(outputLocale, "s10", "site_regulatory.note.parse_failed");
  } else {
    draft = fallback(site, outputLocale);
    note = stageText(outputLocale, "s10", "site_regulatory.note.unconfigured");
  }
  appendAudit(getDb(), {
    actor: auth.auth.userId,
    action: "site_regulatory_draft.generate",
    target: `${id}:${siteId}:${res.source}`,
    now: new Date().toISOString(),
  });
  return ok({ source: res.source, provider: res.provider, note, draft }, 200);
});
