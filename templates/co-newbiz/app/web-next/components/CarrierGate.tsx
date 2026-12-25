"use client";

// CarrierGate (internally: CarrierGatePicker) — flat S1~S7 route picker
// (route-cleanup follow-up design §4.2; split by D5/B-2, design
// 2026-11-11-admin-security-and-board-fixes §7). The AUTO-REDIRECT rules moved
// to the server shell pages (Rule 1 query carrier, Rule 3 single-carrier
// auto-redirect — see lib/carrier-resolve.ts): the server redirects before any
// HTML is served, so this component no longer flashes a client fetch on those
// paths. What stays client-side on purpose:
//   - the picker (Rule 4 keyboard focus on the first row),
//   - the zero-carrier embedded renders for market (MarketAnalysisStage) and
//     opportunities (OpportunityFunnelStage) — the dead-loop fixes from
//     pilot-009,
//   - the exemption paths (?new=1, ?known_target=1), which render the working
//     forms directly,
//   - the keep-mounted stage frame for a single discovered carrier.
// When the server could not resolve (exemption hit or no valid session) it
// passes initialRows=null and this component fetches via the APIs as before —
// behavior parity with the pre-D5 component, including the 401 error state for
// session-less visits.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import { PageState, PrimaryAction } from "./ui.tsx";
import { MarketAnalysisStage } from "./stages/MarketAnalysisStage.tsx";
import { OpportunityFunnelStage } from "./stages/OpportunityFunnelStage.tsx";
import { Breadcrumb } from "./Breadcrumb.tsx";
import { StageFrame } from "./StageFrame.tsx";
import {
  FLAT_ROUTE_STAGE,
  STAGE_IDS_BY_ROUTE,
  TRACK_BY_ROUTE,
  type CarrierRow,
  type FlatRouteKey,
} from "../lib/carrier-resolve.ts";

const TITLE_KEY: Record<FlatRouteKey, string> = {
  market: "title.market",
  opportunities: "title.opportunities",
  synergy: "title.synergy",
  greenfield: "title.greenfield",
  brownfield: "title.brownfield",
};

const SUMMARY_KEY: Record<FlatRouteKey, string> = {
  market: "summary.market",
  opportunities: "summary.opportunities",
  synergy: "summary.synergy",
  greenfield: "summary.greenfield",
  brownfield: "summary.brownfield",
};

/** Create action of each picker page (R2-A page contract: pickers are list + create + breadcrumb).
    S3-S7 pages need a deal that already passed S1/S2, so their create action starts a new review. */
const CREATE_BY_ROUTE: Record<FlatRouteKey, { href: string }> = {
  market: { href: "/market?new=1" },
  opportunities: { href: "/opportunities?new=1" },
  synergy: { href: "/our-company" },
  greenfield: { href: "/market?new=1" },
  brownfield: { href: "/market?new=1" },
};

function dealHref(id: string, stage: string): string {
  return `/deals/${encodeURIComponent(id)}/${stage}`;
}

function trackFiltered(track: "greenfield" | "brownfield"): Promise<CarrierRow[]> {
  return api
    .get<{ opportunities: CarrierRow[] }>(`/api/${track}`)
    .then((r) => r.data.opportunities.map((o) => ({ ...o, deleted_at: null })));
}

function anyTrack(): Promise<CarrierRow[]> {
  // includePromoted=1 — 승격(project_id)된 검토/안건도 캐리어 후보에 포함한다
  // (/route-decision 피커와 동일). deleted_at이 있는 행은 제외한다.
  return api
    .get<CarrierRow[]>("/api/opportunities?status=selected&includePromoted=1")
    .then((r) => r.data.filter((o) => !o.deleted_at));
}

function CarrierGatePicker({ route, initialRows }: { route: FlatRouteKey; initialRows: CarrierRow[] | null }) {
  const tr = useTranslations("components.carrierGate");
  const searchParams = useSearchParams();
  const stage = FLAT_ROUTE_STAGE[route];
  const carrierId = searchParams.get("opportunity") ?? searchParams.get("deal");
  // Wave C-3 (D-5): "start from a known target" lands on the S2 funnel itself —
  // the carrier is created there, so it must not be redirected to an existing deal.
  const startsKnownTarget = route === "opportunities" && !carrierId && searchParams.get("known_target") === "1";
  // R2-A item 1: "새 시장분석 시작" / "새 기회 등록" land on the working form directly,
  // never on the deal picker and never auto-redirected into an unrelated deal.
  const startsNew = !carrierId && searchParams.get("new") === "1" && (route === "market" || route === "opportunities");
  // The server shell passes its resolution result here; null means the server
  // did not resolve (exemption hit or no valid session) and this component
  // fetches as before.
  const [rows, setRows] = useState<CarrierRow[] | null>(initialRows);
  const [error, setError] = useState<string | null>(null);
  const firstRowRef = useRef<HTMLAnchorElement | null>(null);

  // Client-fetch fallback only — never run when the server already resolved.
  const loadRows = useCallback(() => {
    if (initialRows !== null) return;
    const track = TRACK_BY_ROUTE[route];
    const p = track ? trackFiltered(track) : anyTrack();
    p.then(setRows).catch((e) => setError(e instanceof Error ? e.message : tr("error.loadFailed")));
  }, [route, initialRows, tr]);

  useEffect(() => {
    if (initialRows !== null) return;
    loadRows();
  }, [loadRows, initialRows]);

  // Rule 4 — picker fallback: keyboard focus lands on the first row.
  useEffect(() => {
    if (rows !== null && rows.length > 1) firstRowRef.current?.focus();
  }, [rows]);

  // S1 precedes any deal carrier (a carrier is created in S2), so with zero
  // carriers /market renders the S1 screen itself. The empty state below would
  // send the person back to the board, whose "new review" action links here —
  // a dead loop found by the pilot-009 system re-run (Wave C-2).
  if (route === "market" && !error && rows !== null && (rows.length === 0 || startsNew)) {
    return (
      <main>
        <MarketAnalysisStage embedded startNew={startsNew} />
      </main>
    );
  }

  // Same dead loop for S2 (pilot-009 C-3 re-run): the funnel's registration form
  // is the only way to create the first carrier, so with no deal (or when the
  // person asked to start from a known target) render the funnel itself.
  if (
    route === "opportunities" &&
    !carrierId &&
    !error &&
    rows !== null &&
    (rows.length === 0 || startsKnownTarget || startsNew)
  ) {
    return (
      <main>
        <StageFrame stageId="S2">{tr(SUMMARY_KEY.opportunities)}</StageFrame>
        <OpportunityFunnelStage
          startRegister={startsKnownTarget || startsNew ? (startsKnownTarget ? "known_target" : "name") : undefined}
        />
      </main>
    );
  }

  if (rows !== null && rows.length === 1 && !startsKnownTarget && !startsNew) {
    // Single carrier discovered on the client-fetch fallback path: keep the
    // destination's stage head + input/output strip mounted while the redirect
    // resolves (the redirect itself is the server's — the shell pages own
    // Rules 1 and 3), so the strip does not blink out.
    return (
      <main>
        <StageFrame stageId={STAGE_IDS_BY_ROUTE[route]} track={TRACK_BY_ROUTE[route]} />
        <PageState state="loading" />
      </main>
    );
  }

  return (
    <main>
      <Breadcrumb
        items={[
          { label: tr("crumb.home"), href: "/" },
          { label: tr("crumb.deals"), href: "/deals" },
          { label: tr(TITLE_KEY[route]) },
        ]}
      />
      <div className="stage-head">
        <h1>{tr(TITLE_KEY[route])}</h1>
        <PrimaryAction inline href={CREATE_BY_ROUTE[route].href} label={tr(`create.${route}.label`)} />
      </div>
      <p className="mt-[0.15rem] mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
        {tr(SUMMARY_KEY[route])} {tr(`create.${route}.hint`)}
      </p>
      {error && <PageState state="error" errorText={error} onRetry={loadRows} />}
      {!error && rows === null && <PageState state="loading" />}
      {!error && rows !== null && rows.length === 0 && (
        <PageState
          state="empty"
          emptyText={tr("empty.text")}
          // empty state는 대화형 막다른 길이 없어야 한다(설계 §6) — 안내 링크만.
          emptyAction={
            <Link href="/deals" className="btn-ghost btn-sm">
              {tr("empty.action")}
            </Link>
          }
        />
      )}
      {!error && rows !== null && rows.length > 1 && (
        <div className="card">
          <h2>{tr("pick.heading")}</h2>
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-3">
            {tr("pick.body", { title: tr(TITLE_KEY[route]) })}
          </p>
          <div className="deal-pick-grid">
            {rows.map((o, i) => (
              <Link
                key={o.id}
                ref={i === 0 ? firstRowRef : undefined}
                href={dealHref(o.id, stage)}
                className="deal-pick-card"
              >
                <span className="deal-pick-card-title">{o.name}</span>
                <span className="deal-pick-card-stats">
                  <span className="status-chip status-not-started">
                    {tr("pick.attractiveness")} <strong className="ml-1">{o.attractiveness_score ?? "—"}</strong>
                  </span>
                  <span className="status-chip status-not-started">
                    {tr("pick.synergy")} <strong className="ml-1">{o.synergy_score ?? "—"}</strong>
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

/** Suspense wrapper — useSearchParams requires one (same as /route-decision).
    Exported name stays CarrierGate so the five pages' import surface is stable. */
export function CarrierGate({ route, initialRows }: { route: FlatRouteKey; initialRows: CarrierRow[] | null }) {
  return (
    <Suspense fallback={null}>
      <CarrierGatePicker route={route} initialRows={initialRows} />
    </Suspense>
  );
}
