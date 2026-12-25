"use client";

// The 4-column stage funnel body (design 2026-12-13-deals-period-grouping §4):
// lifted verbatim out of app/deals/page.tsx so it can be the BODY of each period
// group. Column boundaries, card contents, chips, links and the paused banner
// are unchanged — the only card change is the registration date in the meta row
// (design §3.3: the card must state "when" even where a group is not visible,
// e.g. search results and scope=all).
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { BoardCard, CardTone, PausedInfo } from "../../lib/deal-board.ts";

type Track = "greenfield" | "brownfield";

// i18n: track chips resolve through common.track.* catalog keys at render time
// (/projects keeps its own Korean TRACK_LABEL until its extraction batch).
const TRACK_KEY: Record<Track, string> = {
  greenfield: "common.track.greenfield",
  brownfield: "common.track.brownfield",
};

const STAGE_TONE: Record<CardTone, string> = {
  gray: "status-not-started",
  amber: "status-amber",
  green: "status-green",
};

// The S1–S12 column split is unchanged (≤3 / 4–7 / 8–10 / 11+).
const COLUMNS = [
  { titleKey: "pages.deals.colDiscovery", test: (n: number) => n <= 3 },
  { titleKey: "pages.deals.colStrategy", test: (n: number) => n >= 4 && n <= 7 },
  { titleKey: "pages.deals.colBusinessDd", test: (n: number) => n >= 8 && n <= 10 },
  { titleKey: "pages.deals.colReviewPost", test: (n: number) => n >= 11 },
] as const;

export function stageNum(stage: string): number {
  return stage.startsWith("S") ? Number(stage.slice(1)) : 99;
}

export function DealFunnel({ cards, paused }: { cards: readonly BoardCard[]; paused: Record<string, PausedInfo> }) {
  const t = useTranslations();
  return (
    <div className="funnel-board" style={{ marginBottom: 16 }}>
      {COLUMNS.map((col) => {
        const colCards = cards.filter((c) => col.test(stageNum(c.stage)));
        const colTitle = t(col.titleKey);
        return (
          <section key={col.titleKey} className="funnel-col" aria-label={colTitle}>
            <h3>
              {colTitle} <span className="funnel-count tabular-nums">{colCards.length}</span>
            </h3>
            <div className="funnel-cards">
              {colCards.map((c) => (
                <DealCard key={c.id} card={c} paused={paused[c.id]} />
              ))}
              {colCards.length === 0 && <p className="funnel-empty">{t("pages.deals.emptyColumn")}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function DealCard({ card: c, paused }: { card: BoardCard; paused?: PausedInfo }) {
  const t = useTranslations();
  return (
    <div>
      <Link href={c.href} className="funnel-card" style={{ color: "inherit", textDecoration: "none" }}>
        <span className="funnel-card-name font-semibold">{c.name}</span>
        <span className="funnel-card-meta">
          <span className={`status-chip ${STAGE_TONE[c.tone]}`}>{c.stageLabel}</span>
          {c.holdLabelKeys && (
            <span className="status-chip status-amber">{c.holdLabelKeys.map((k) => t(k)).join("·")} HOLD</span>
          )}
          {c.track ? (
            <span className={`status-chip ${c.track === "greenfield" ? "status-green" : "status-amber"}`}>
              {t(TRACK_KEY[c.track])}
            </span>
          ) : c.kind === "project" ? (
            <span className="status-chip status-not-started">{t("pages.deals.trackUndecided")}</span>
          ) : null}
          <span>{c.meta}</span>
          {c.dateText && <span className="col-date tabular-nums">{c.dateText}</span>}
          {/* Activity date (design §11.2): the newest recorded gate decision. Shown
              whenever one exists — not only while the activity sort is selected —
              so the card does not change its facts when the order changes. A card
              with no recorded activity renders nothing here: its registration date
              is already shown and must not pose as activity. */}
          {c.activityText && (
            <span className="col-date tabular-nums">{t("pages.deals.activityOn", { activity: c.activityText })}</span>
          )}
        </span>
        {paused && (
          <span className="funnel-card-meta" style={{ color: "var(--amber-fg)" }}>
            {t("pages.deals.pausedWarning", { reason: paused.reason })}
            {paused.link && (
              <>
                {" "}
                · <span className="font-semibold">{t("pages.deals.resumeLink")}</span>
              </>
            )}
          </span>
        )}
      </Link>
      {c.sourceHref && (
        <Link href={c.sourceHref} className="btn-ghost btn-sm">
          {t("pages.deals.viewOpportunity")}
        </Link>
      )}
    </div>
  );
}
