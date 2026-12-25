// POST /api/projects/[id]/milestones/suggest — AI milestone RECOMMENDATIONS
// (2026-10-21, decider: "AI를 활용해 자동으로 진행할 수 있는 프로세스를 적극
// 반영"). Reads the project's track, adopted business case and the current
// milestone register, asks the LLM for 4–7 non-duplicate suggestions, and
// RETURNS them with computed due dates — never persisted: each suggestion
// becomes a milestone only when the person adds it through the existing
// audited POST. Deterministic fallback without an LLM (track-based axes).
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../../lib/envelope.ts";
import { MILESTONE_CATEGORIES, listMilestones, type MilestoneCategory } from "../../../../../../lib/milestones.ts";
import { visibleProject } from "../../../../../../lib/project-visibility.ts";
import { completeOrFallback } from "../../../../../../lib/llm.ts";
import { renderPrompt } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { resolveOutputLocale, stageText } from "../../../../../../lib/stage-prose.ts";
import { findAdoptedCase, listBusinessCases } from "../../../../../../lib/business-case.ts";
import { route } from "../../../../../../lib/route.ts";
import { staleTargetDenied } from "../../../../../../lib/s8-stale-target.ts";

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Milestone recommendation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const db = getDb();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db }));
  const project = db.query("SELECT project_no, project_name, track FROM md_project WHERE id = ?").get(id) as
    | { project_no: string; project_name: string | null; track: string | null }
    | undefined;
  if (!project) return notFound();

  // ADR-0206: milestones are not suggested from a stale adopted case.
  const staleDenied = staleTargetDenied(id);
  if (staleDenied) return staleDenied;
  const adopted = findAdoptedCase(listBusinessCases(id));
  const existing = listMilestones(db, id)
    .filter((m) => m.status !== "done")
    .map((m) => m.title);
  const track = project.track ?? "unknown";
  const greenfield = track === "greenfield";
  const brownfield = track === "brownfield";
  const otherTrack = !greenfield && !brownfield;
  const caseBlock = adopted ? `${adopted.name} (scenario ${adopted.scenario ?? "?"})` : "not adopted";
  const existingBlock = existing.length > 0 ? existing.join(" · ") : "none";
  const fallbackSuggestions = () =>
    JSON.stringify({
      suggestions: greenfield
        ? [
            {
              title: stageText(outputLocale, "s12", "milestone.fallback.greenfield.0.title"),
              category: "custom",
              due_in_days: 180,
              reason: stageText(outputLocale, "s12", "milestone.fallback.greenfield.0.reason"),
            },
            {
              title: stageText(outputLocale, "s12", "milestone.fallback.greenfield.1.title"),
              category: "permit",
              due_in_days: 270,
              reason: stageText(outputLocale, "s12", "milestone.fallback.greenfield.1.reason"),
            },
            {
              title: stageText(outputLocale, "s12", "milestone.fallback.greenfield.2.title"),
              category: "contract",
              due_in_days: 365,
              reason: stageText(outputLocale, "s12", "milestone.fallback.greenfield.2.reason"),
            },
          ]
        : [
            {
              title: stageText(outputLocale, "s12", "milestone.fallback.brownfield.0.title"),
              category: "custom",
              due_in_days: 120,
              reason: stageText(outputLocale, "s12", "milestone.fallback.brownfield.0.reason"),
            },
          ],
    });
  const rendered = renderPrompt("s12.milestone_suggest", {
    outputLocale,
    params: { greenfield, brownfield, otherTrack, track, caseBlock, existingBlock },
  });
  const res = await completeOrFallback(rendered.messages, fallbackSuggestions, {
    maxTokens: 1200,
    agent: rendered.agent,
  });

  let suggestions: Array<{
    title: string;
    category: MilestoneCategory;
    due_date: string;
    due_in_days: number;
    reason: string;
  }> = [];
  const source: "llm" | "synthesis" = res.source;
  let note = stageText(outputLocale, "s12", "milestone.note.llm");
  const today = Date.now();
  const build = (raw: Array<Record<string, unknown>>) =>
    (Array.isArray(raw) ? raw : [])
      .map((it) => {
        const title = String(it.title ?? "")
          .trim()
          .slice(0, 200);
        const days = Math.min(Math.max(Number(it.due_in_days ?? 180) || 180, 30), 730);
        const rawCategory = String(it.category ?? "custom");
        const category = (MILESTONE_CATEGORIES as readonly string[]).includes(rawCategory)
          ? (rawCategory as MilestoneCategory)
          : "custom";
        return {
          title,
          category,
          due_date: new Date(today + days * 86_400_000).toISOString().slice(0, 10),
          due_in_days: days,
          reason: String(it.reason ?? "")
            .trim()
            .slice(0, 300),
        };
      })
      .filter((it) => it.title);
  try {
    const start = res.text.indexOf("{");
    const end = res.text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      const raw = JSON.parse(res.text.slice(start, end + 1)) as { suggestions?: unknown };
      suggestions = build((raw.suggestions ?? []) as Array<Record<string, unknown>>);
    }
  } catch {
    /* fall through to fallback suggestions */
  }
  if (suggestions.length === 0) {
    suggestions = build((JSON.parse(res.text) as { suggestions?: Array<Record<string, unknown>> }).suggestions ?? []);
    note = stageText(outputLocale, "s12", "milestone.note.parse_failed");
  }
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "project_milestone.suggested",
    target: `${id}:${source}:${suggestions.length}`,
    now: new Date().toISOString(),
  });
  return ok({ source, note, suggestions }, 200);
});
