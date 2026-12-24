"use client";

// /deals/[id] — deal overview (ADR-0120; designs 2026-10-11-deal-overview-and-s3-deal-scope
// and 2026-10-11-deal-overview-ui-refinement). Identity, named stage stepper, current stage,
// the single next action, completion criteria, HOLD and key facts.
// The id resolves either carrier (opportunity or promoted project) via the process API;
// attractiveness/synergy come from the source opportunity.
// All new Korean copy here is INTERIM-WORDING (design O-1) pending product confirmation.
import { resolveDealCarrier } from "../../../lib/deal-carrier.ts";
import { useLocale, useTranslations } from "next-intl";
import { resolveLabelTokens } from "../../../lib/label-keys.ts";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, Circle, AlertTriangle, ArrowRight, Flag, PauseCircle, XCircle, Clock } from "lucide-react";
import { api } from "../../../lib/api.ts";
import { PageState } from "../../../components/ui.tsx";
import { StageRail } from "../../../components/StageFrame.tsx";
import { STAGE_META, type StageMetaId } from "../../../lib/stage-meta.ts";
import {
  buildDealOverview,
  type DealOverview as Overview,
  type OverviewHold,
  type OverviewOpportunity,
  type OverviewProcess,
} from "../../../lib/deal-overview.ts";
import {
  documentTitle,
  factView,
  gateChipKind,
  holdAgeText,
  holdDatesFromHistory,
  nextActionCopy,
  railStatusFromStages,
  type FactView,
} from "../../../lib/deal-overview-view.ts";

interface StageLite {
  id: string;
  status: string;
  gateIds?: string[];
  requiredArtifacts?: string[];
}
interface ProcessView {
  currentStage: string | null;
  nextStage: string | null;
  blockers: string[];
  requiredArtifacts: string[];
  gateStatus: Record<string, string>;
  awaitingCountersign?: string[];
  track: string | null;
  subTrack: string | null;
  terminated: boolean;
  stages: StageLite[];
  /** Set when a promoted opportunity route is evaluated on its project (one engine state for the whole deal). */
  evaluatedOnProject?: boolean;
  /** Opportunity carrier: linked project id. */
  projectId?: string | null;
  /** Project carrier: project header. */
  project?: { id: string; project_name: string | null } | null;
  opportunity?: { id: string } | null;
}

type OppState =
  { status: "loading" } | { status: "error"; message: string } | { status: "ok"; data: OverviewOpportunity };

function Value({ f }: { f: FactView }) {
  if (f.state === "pending") {
    return (
      <span className="text-[color:var(--muted-fg)]">
        <Clock size={14} aria-hidden="true" className="inline mr-1" />
        {f.text}
      </span>
    );
  }
  if (f.state === "missing") {
    return (
      <span className="text-[color:var(--amber-fg)]">
        <AlertTriangle size={14} aria-hidden="true" className="inline mr-1" />
        {f.text}
      </span>
    );
  }
  return <span className="font-semibold">{f.text}</span>;
}

function GateChip({ label, decision, decisionLabel }: { label: string; decision: string; decisionLabel: string }) {
  const kind = gateChipKind(decision);
  const Icon = kind === "go" ? CheckCircle2 : kind === "kill" ? XCircle : PauseCircle;
  return (
    <span className={`status-chip ${kind === "go" ? "status-green" : kind === "kill" ? "status-red" : "status-amber"}`}>
      <Icon size={14} aria-hidden="true" />
      {label} · {decisionLabel}
    </span>
  );
}

function HoldCard({ holds, suffix }: { holds: Overview["holds"]; suffix: string }) {
  const root = useTranslations();
  const t = useTranslations("pages.dealOverview");
  const locale = useLocale();
  const headId = `ov-hold-h-${suffix}`;
  return (
    <section
      id={`ov-hold-${suffix}`}
      className={`card deal-overview-card deal-overview-hold deal-overview-hold-${suffix}`}
      aria-labelledby={headId}
      tabIndex={-1}
    >
      <h2 id={headId} className=" mb-2">
        {t("sectionHold")}
      </h2>
      <ul className="list-none p-0 m-0 grid gap-2">
        {holds.map((h) => {
          const age = holdAgeText(h.ageDays, locale);
          return (
            <li key={h.gate} className="flex flex-wrap items-center gap-2">
              <span className="status-chip status-amber">
                <PauseCircle size={14} aria-hidden="true" />
                HOLD
              </span>
              <span>{resolveLabelTokens(h.gateLabel, root)}</span>
              {age && <span className="text-[color:var(--muted-fg)]">{age}</span>}
              <Link href={h.href} className="guide-link deal-overview-link">
                {t("openDecision")}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="card deal-overview-card">
      <PageState state="loading" rows={rows} />
    </div>
  );
}

function DealOverview() {
  const tr = useTranslations("pages.dealOverview");
  const root = useTranslations();
  const locale = useLocale();
  // Stage names are catalog keys (payload.stage_names.S*) with the static STAGE_META label as fallback.
  const stageNameOf = (id: string): string | null => {
    const meta = STAGE_META.find((s) => s.id === id);
    if (!meta) return null;
    const key = `payload.stage_names.${id}`;
    const name = root(key);
    return name !== key ? name : meta.name;
  };
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [proc, setProc] = useState<ProcessView | null>(null);
  const [oppId, setOppId] = useState<string | null>(null);
  const [opp, setOpp] = useState<OppState>({ status: "loading" });
  const [holdDates, setHoldDates] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tr only resolves the error fallback text; adding the translator would recreate loadOpp on translator identity churn
  const loadOpp = useCallback((opportunityId: string | null, alive: () => boolean) => {
    if (!opportunityId) {
      setOpp({ status: "ok", data: { status: null, attractiveness_score: null, synergy_score: null } });
      return;
    }
    setOpp({ status: "loading" });
    api
      .get<OverviewOpportunity>(`/api/opportunities/${encodeURIComponent(opportunityId)}`)
      .then((r) => {
        if (alive()) setOpp({ status: "ok", data: r.data });
      })
      .catch((e) => {
        if (alive()) setOpp({ status: "error", message: e instanceof Error ? e.message : tr("oppLoadFailed") });
      });
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tr only resolves the error fallback text; loadAll is keyed on the deal id and intentionally stable
  const loadAll = useCallback(
    (alive: () => boolean) => {
      setError(null);
      setProc(null);
      setOpp({ status: "loading" });
      resolveDealCarrier<ProcessView>((u) => api.get(u), id)
        .then(async (c) => {
          // A promoted opportunity's journey continues on its project: read stage, blockers and gates
          // from the project process so the overview agrees with the project view (journey review H3).
          let eff: ProcessView = c.proc;
          if (c.proc.projectId && c.opportunityId === id) {
            try {
              const pp = await api.get<ProcessView>(`/api/projects/${encodeURIComponent(c.proc.projectId)}/process`);
              eff = {
                ...pp.data,
                projectId: c.proc.projectId,
                opportunity: c.proc.opportunity ?? { id },
                evaluatedOnProject: true,
              };
            } catch {
              /* keep the opportunity-side evaluation */
            }
          }
          if (!alive()) return;
          c = { ...c, proc: eff };
          setProc(c.proc);
          setOppId(c.opportunityId);
          loadOpp(c.opportunityId, alive);
          // Hold age: latest "hold" decision timestamp per gate (best effort; null = age not shown).
          const holdGates = Object.entries(c.proc.gateStatus ?? {}).filter(([, d]) => d === "hold");
          if (holdGates.length > 0) {
            const url =
              c.proc.evaluatedOnProject && c.proc.projectId
                ? `/api/projects/${encodeURIComponent(c.proc.projectId)}/gate-decisions`
                : c.proc.project
                  ? `/api/projects/${encodeURIComponent(id)}/gate-decisions`
                  : c.opportunityId
                    ? `/api/opportunities/${encodeURIComponent(c.opportunityId)}/gate-decisions`
                    : null;
            if (url) {
              api
                .get<{ history: Array<{ gate: string; decision: string; decided_at: string }> }>(url)
                .then((r) => {
                  if (alive()) setHoldDates(holdDatesFromHistory(r.data?.history));
                })
                .catch(() => {
                  /* heldSince stays null */
                });
            }
          }
        })
        .catch((e) => {
          if (alive()) setError(e instanceof Error ? e.message : tr("processLoadFailed"));
        });
    },
    [id, loadOpp],
  );

  useEffect(() => {
    let alive = true;
    loadAll(() => alive);
    return () => {
      alive = false;
    };
  }, [loadAll]);

  // statusText is either engine wording or a catalog key (journey finished).
  const statusTextOf = (text: string): string => (text.startsWith("pages.") ? root(text) : text);
  const retryAll = () => {
    loadAll(() => true);
  };
  const retryOpp = () => {
    loadOpp(oppId, () => true);
  };

  const oppData: OverviewOpportunity =
    opp.status === "ok" ? opp.data : { status: null, attractiveness_score: null, synergy_score: null };
  // biome-ignore lint/correctness/useExhaustiveDependencies: oppData is derived from opp (listed); the inline fallback object is recreated every render, so listing oppData would defeat memoization
  const ov = useMemo<Overview | null>(() => {
    if (!proc) return null;
    const holdEntityId = proc.evaluatedOnProject ? proc.projectId : null;
    if (proc.evaluatedOnProject && !holdEntityId) throw new Error("evaluatedOnProject requires a projectId");
    const holds: OverviewHold[] = Object.entries(proc.gateStatus ?? {})
      .filter(([, d]) => d === "hold")
      .map(([gate]) => ({
        entityType: (proc.evaluatedOnProject ? "project" : "opportunity") as "project" | "opportunity",
        entityId: holdEntityId ?? id,
        gate,
        decidedAt: holdDates[gate] ?? null,
      }));
    const overviewProc: OverviewProcess = {
      currentStage: proc.currentStage,
      nextStage: proc.nextStage,
      blockers: proc.blockers,
      requiredArtifacts: proc.requiredArtifacts,
      gateStatus: proc.gateStatus,
      awaitingCountersign: proc.awaitingCountersign,
      track: proc.track,
      subTrack: proc.subTrack,
      terminated: proc.terminated,
      projectName: proc.project?.project_name ?? null,
      projectId: proc.projectId ?? null,
      stages: proc.stages.map((s) => ({ id: s.id, status: s.status, requiredArtifacts: s.requiredArtifacts })),
      ...(proc.evaluatedOnProject && proc.projectId
        ? { carrier: { type: "project" as const, id: proc.projectId } }
        : {}),
    };
    return buildDealOverview(id, oppData, overviewProc, holds, Date.now(), locale);
    // oppData is derived from opp
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proc, opp, id, holdDates, locale]);

  // The name is known once the process (project carrier) or the opportunity (opportunity carrier) resolved.
  const knownName = proc?.project?.project_name?.trim() || (opp.status === "ok" ? opp.data.name?.trim() : "") || null;
  const nameReady = !!proc && (!!proc.project?.project_name?.trim() || opp.status !== "loading");

  // biome-ignore lint/correctness/useExhaustiveDependencies: tr only resolves the eyebrow label; adding the translator would re-run the title update on translator identity churn
  useEffect(() => {
    document.title = documentTitle(knownName, tr("eyebrow"));
  }, [knownName]);

  const railStatus = useMemo(() => (proc ? railStatusFromStages(proc.stages) : undefined), [proc]);

  const focusHold = () => {
    const el = [...document.querySelectorAll<HTMLElement>(".deal-overview-hold")].find((n) => n.offsetParent !== null);
    el?.focus();
    el?.scrollIntoView({ block: "center" });
  };

  if (error) {
    return (
      <main aria-labelledby="deal-title">
        <p className="eyebrow">{tr("eyebrow")}</p>
        <h1 id="deal-title">{tr("eyebrow")}</h1>
        <PageState state="error" errorText={error} onRetry={retryAll} />
      </main>
    );
  }

  const stageChip = ov?.identity.stage ? `${ov.identity.stage.id} ${ov.identity.stage.name}` : null;
  const hasHold = !!ov && ov.holds.length > 0;
  const factsView = ov
    ? ov.facts.map((f) => {
        const v = factView(f, stageNameOf, locale);
        return {
          ...v,
          text: resolveLabelTokens(v.text, root),
          note: v.note ? resolveLabelTokens(v.note, root) : null,
          linkText: v.linkText ? resolveLabelTokens(v.linkText, root) : null,
        };
      })
    : [];

  return (
    <main aria-labelledby="deal-title">
      <header className="deal-overview-head" aria-busy={!ov || !nameReady}>
        <p className="eyebrow">{tr("eyebrow")}</p>
        {ov && nameReady ? (
          <>
            <h1 id="deal-title">{knownName ?? tr("eyebrow")}</h1>
            <div className="flex flex-wrap items-center gap-2">
              {ov.identity.terminated && (
                <span className="status-chip status-red">
                  <XCircle size={14} aria-hidden="true" />
                  {tr("terminated")}
                </span>
              )}
              {ov.identity.statusLabel && <span className="status-chip">{ov.identity.statusLabel}</span>}
              {stageChip && (
                <span className="status-chip">
                  <Flag size={14} aria-hidden="true" />
                  {stageChip}
                </span>
              )}
              {hasHold && (
                <button
                  type="button"
                  onClick={focusHold}
                  className="status-chip status-amber deal-overview-link border-0 cursor-pointer"
                >
                  <PauseCircle size={14} aria-hidden="true" />
                  HOLD
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <h1 id="deal-title" className="sr-only">
              {tr("eyebrow")}
            </h1>
            <div className="skeleton" style={{ width: "40%" }} aria-hidden="true" />
            <div className="skeleton" style={{ width: "25%" }} aria-hidden="true" />
          </>
        )}
        <p className="objective">{tr("objective")}</p>
      </header>

      {proc && ov && railStatus && ov.currentStage ? (
        <StageRail current={[ov.currentStage.id as StageMetaId]} status={railStatus} sticky={false} />
      ) : !ov ? (
        <div className="card deal-overview-card" aria-busy="true">
          <div className="skeleton" style={{ width: "100%" }} />
        </div>
      ) : null}

      <div className="deal-overview-grid">
        <div className="deal-overview-main">
          {!ov ? (
            <>
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
            </>
          ) : (
            <>
              <section className="card deal-overview-card" aria-labelledby="ov-stage">
                <h2 id="ov-stage" className=" mb-2">
                  {tr("sectionStage")}
                </h2>
                {ov.currentStage ? (
                  <>
                    <p className="m-0 deal-overview-stage-name font-semibold">
                      {ov.currentStage.id} {ov.currentStage.name}
                    </p>
                    <p className="m-0 text-[color:var(--muted-fg)]">{ov.currentStage.objective}</p>
                  </>
                ) : (
                  <p className="m-0 text-[color:var(--muted-fg)]">
                    {ov.statusText ? statusTextOf(ov.statusText) : tr("noCurrentStage")}
                  </p>
                )}
                <dl className="m-0 mt-3">
                  <FlowRow label={tr("receives")} entry={ov.flow.previous} />
                  <FlowRow label={tr("handsOff")} entry={ov.flow.next} />
                </dl>
              </section>

              <section className="card deal-overview-card" aria-labelledby="ov-next">
                <h2 id="ov-next" className=" mb-2">
                  {tr("sectionNext")}
                </h2>
                {ov.nextAction ? (
                  <NextActionBody ov={ov} />
                ) : (
                  <p className="m-0" role="status">
                    {ov.statusText ? statusTextOf(ov.statusText) : null}
                  </p>
                )}
              </section>

              {hasHold && <HoldCard holds={ov.holds} suffix="inline" />}

              <section className="card deal-overview-card" aria-labelledby="ov-done">
                <h2 id="ov-done" className=" mb-2">
                  {tr("sectionDone")}
                </h2>
                {ov.completion.length === 0 ? (
                  <p className="m-0 text-[color:var(--muted-fg)]">{tr("noRequiredArtifacts")}</p>
                ) : (
                  <>
                    <p className="m-0 mb-2 text-[color:var(--muted-fg)]">
                      {tr("completionProgress", { total: ov.completionCounts.total, done: ov.completionCounts.done })}
                    </p>
                    <ul className="list-none p-0 m-0 grid gap-2">
                      {ov.completion.map((c) => (
                        <li
                          key={c.label}
                          id={c.isNext ? "ov-next-criterion" : undefined}
                          className="flex flex-wrap items-center gap-2"
                        >
                          {c.done ? (
                            <CheckCircle2 size={16} aria-hidden="true" className="text-[color:var(--green-fg)]" />
                          ) : (
                            <Circle size={16} aria-hidden="true" className="text-[color:var(--muted-fg)]" />
                          )}
                          <span>{c.label}</span>
                          <span className={`status-chip ${c.done ? "status-green" : ""}`}>
                            {c.done ? tr("done") : tr("notDone")}
                          </span>
                          {c.isNext && (
                            <span className="status-chip status-amber">
                              <ArrowRight size={14} aria-hidden="true" />
                              {tr("nextChip")}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {ov.otherBlockers.length > 0 && (
                  <>
                    <h3 className="text-[length:var(--fs-caption)] mt-3 mb-1">{tr("otherBlockers")}</h3>
                    <ul className="list-none p-0 m-0 grid gap-1">
                      {ov.otherBlockers.map((b) => (
                        <li key={b}>
                          <AlertTriangle
                            size={16}
                            aria-hidden="true"
                            className="inline mr-1 text-[color:var(--amber-fg)]"
                          />
                          {b}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </>
          )}
        </div>

        <aside className="deal-overview-side" aria-labelledby="ov-facts">
          {!ov ? (
            <CardSkeleton />
          ) : (
            <>
              {hasHold && <HoldCard holds={ov.holds} suffix="aside" />}
              <section className="card deal-overview-card" aria-labelledby="ov-facts">
                <h2 id="ov-facts" className=" mb-2">
                  {tr("sectionFacts")}
                </h2>
                {opp.status === "loading" ? (
                  <PageState state="loading" rows={3} />
                ) : opp.status === "error" ? (
                  <PageState state="error" errorText={opp.message} onRetry={retryOpp} />
                ) : (
                  <>
                    <dl className="m-0">
                      {factsView.map((f) => (
                        <div key={f.key} className="deal-overview-fact">
                          <dt className="text-[color:var(--muted-fg)]">{f.label}</dt>
                          <dd className="m-0">
                            <Value f={f} />
                            {f.note && <span className="text-[color:var(--muted-fg)]"> ({f.note})</span>}
                            {f.href && f.linkText && (
                              <>
                                {" "}
                                <Link href={f.href} className="guide-link deal-overview-link">
                                  {f.linkText}
                                </Link>
                              </>
                            )}
                            {f.key === "project" && f.href && !f.linkText && (
                              <>
                                {" "}
                                <Link href={f.href} className="guide-link deal-overview-link">
                                  {tr("openLink")}
                                </Link>
                              </>
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {ov.gates.length > 0 && (
                      <section className="flex flex-wrap gap-1 mt-2" aria-label={tr("gatesAria")}>
                        {ov.gates.map((g) => (
                          <GateChip
                            key={g.gate}
                            label={resolveLabelTokens(g.gateLabel, root)}
                            decision={g.decision}
                            decisionLabel={resolveLabelTokens(g.decisionLabel, root)}
                          />
                        ))}
                      </section>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}

function FlowRow({ label, entry }: { label: string; entry: Overview["flow"]["previous"] }) {
  const t = useTranslations("pages.dealOverview");
  const artifacts = entry?.artifacts ?? [];
  const name = entry ? (
    <span className="font-semibold">
      {entry.id} {entry.name}
    </span>
  ) : (
    <span className="text-[color:var(--muted-fg)]">{t("none")}</span>
  );
  return (
    <div className="deal-overview-flow-row">
      <dt className="text-[color:var(--muted-fg)]">{label}</dt>
      <dd className="m-0">
        {artifacts.length > 0 ? (
          // INTERIM-WORDING: "산출물 N건" — artifact names stay one tap away so the next action stays above the fold.
          <details className="deal-overview-flow-details">
            <summary>
              {name}{" "}
              <span className="text-[color:var(--muted-fg)]">{t("artifactsCount", { count: artifacts.length })}</span>
            </summary>
            <ul className="m-0 mt-1 pl-4 text-[color:var(--muted-fg)]">
              {artifacts.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </details>
        ) : (
          name
        )}
      </dd>
    </div>
  );
}

function NextActionBody({ ov }: { ov: Overview }) {
  const root = useTranslations();
  const locale = useLocale();
  const raw = ov.nextAction;
  if (!raw) return null;
  // i18n: gate subjects/button targets arrive as common.gate.* keys — resolve them for
  // the interim Korean next-action copy (deal-overview-view), which stays a §4 surface.
  const a = {
    ...raw,
    subject: resolveLabelTokens(raw.subject, root),
    buttonTarget: resolveLabelTokens(raw.buttonTarget, root),
  };
  // ADR-0186: the awaiting-second-review copy resolves through the catalog (the interim Korean copy stays a fallback for pure callers).
  const copy =
    a.type === "await_countersign"
      ? {
          what: root("pages.dealOverview.awaitCountersign", { gate: a.subject }),
          why: root("pages.dealOverview.awaitCountersignWhy"),
          cta: root("pages.dealOverview.awaitCountersignCta", { gate: a.subject }),
        }
      : nextActionCopy(a, locale);
  const describedBy = a.type === "record_artifact" ? "ov-next-criterion" : undefined;
  return (
    <>
      <p className="m-0 font-semibold">{copy.what}</p>
      {copy.why && <p className="m-0 mb-3 text-[color:var(--muted-fg)]">{copy.why}</p>}
      <Link className="btn-primary" href={a.href} aria-describedby={describedBy}>
        {copy.cta} <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </>
  );
}

export default function DealOverviewPage() {
  return (
    <Suspense fallback={null}>
      <DealOverview />
    </Suspense>
  );
}
