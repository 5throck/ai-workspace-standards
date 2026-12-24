"use client";

// StageTabs (Wave U-1, design §3.4/§9) — layer-3-free replacement for the
// ~30-link StageTabs. Shows only the tabs of the stage that owns the
// current page (max 5) plus a "More" overflow menu. Links keep real URLs, so
// deep links and the browser history work unchanged. Keyboard: roving
// tabindex, Left/Right/Home/End across tabs; "More" is a menu button
// (aria-haspopup, Esc closes and returns focus).
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import {
  activeSubtabIndex,
  activeTabIndex,
  groupForSegment,
  groupForTrack,
  projectSegment,
  PROJECT_COMMON_TABS,
  stageTabGroupsFor,
  tabHref,
  type StageTabDef,
  type StageTabGroup,
} from "../lib/stage-tabs.ts";
import { StageRail, useSourceOpportunity } from "./StageFrame.tsx";
import { api } from "../lib/api.ts";

// Track per project, cached for the session: only S8 needs it (greenfield hides the target tab).
const trackCache = new Map<string, string | null>();

function useProjectTrack(projectId: string, enabled: boolean): string | null {
  const [track, setTrack] = useState<string | null>(trackCache.get(projectId) ?? null);
  useEffect(() => {
    if (!enabled || trackCache.has(projectId)) {
      if (enabled) setTrack(trackCache.get(projectId) ?? null);
      return;
    }
    let live = true;
    api
      .get<{ track: string | null }>(`/api/projects/${encodeURIComponent(projectId)}/process`)
      .then((r) => {
        trackCache.set(projectId, r.data.track ?? null);
        if (live) setTrack(r.data.track ?? null);
      })
      .catch(() => {
        /* unknown track: keep every tab */
      });
    return () => {
      live = false;
    };
  }, [projectId, enabled]);
  return track;
}

// ADR-0161: PMI applies only to brownfield M&A / JV / strategic investment. Cached per project;
// null = not known yet (or the lookup failed): keep every tab, as with an unknown track.
const pmiCache = new Map<string, boolean>();

function useProjectPmiApplies(projectId: string, enabled: boolean): boolean | null {
  const [applies, setApplies] = useState<boolean | null>(pmiCache.get(projectId) ?? null);
  useEffect(() => {
    if (!enabled) return;
    if (pmiCache.has(projectId)) {
      setApplies(pmiCache.get(projectId) ?? null);
      return;
    }
    let live = true;
    api
      .get<{ applicability: { pmi_applies: boolean } }>(
        `/api/projects/${encodeURIComponent(projectId)}/post-management`,
      )
      .then((r) => {
        pmiCache.set(projectId, r.data.applicability.pmi_applies);
        if (live) setApplies(r.data.applicability.pmi_applies);
      })
      .catch(() => {
        /* unknown applicability: keep every tab */
      });
    return () => {
      live = false;
    };
  }, [projectId, enabled]);
  return applies;
}

// Source opportunity of a project: resolved by StageFrame's shared hook
// (hoisted there for the stage rail's S1~S7 links, T-20261022-019).

function StageTabsInner({ projectId }: { projectId: string }) {
  const tr = useTranslations();
  const tt = useTranslations("components.stageTabs");
  const pathname = usePathname();
  const tabParam = useSearchParams().get("tab");
  const seg = projectSegment(pathname);
  const baseGroup: StageTabGroup | null = seg === null ? null : groupForSegment(seg);
  const track = useProjectTrack(projectId, baseGroup?.stage === "S8");
  const pmiApplies = useProjectPmiApplies(projectId, baseGroup?.stage === "S12");
  // Milestone badge for the common link (2026-10-21 decider: the schedule is
  // managed from the sidebar). Summary-only fetch; failures leave the badge off.
  const [milestoneBadge, setMilestoneBadge] = useState<{ due_soon: number; overdue: number; total: number } | null>(
    null,
  );
  useEffect(() => {
    let alive = true;
    api
      .get<{ summary: { due_soon: number; overdue: number; total: number } }>(
        `/api/projects/${encodeURIComponent(projectId)}/milestones?summary=1`,
      )
      .then((r) => {
        if (alive) setMilestoneBadge(r.data.summary);
      })
      .catch(() => {
        if (alive) setMilestoneBadge({ due_soon: 0, overdue: 0, total: 0 });
      });
    return () => {
      alive = false;
    };
  }, [projectId]);
  // The PMI tab is removed from the DOM when PMI does not apply; PMI-applicable projects get the same group object.
  const pmiGroup: StageTabGroup | null =
    baseGroup && pmiApplies === false
      ? (stageTabGroupsFor({ pmiApplies: false }).find((g) => g.stage === baseGroup.stage) ?? baseGroup)
      : baseGroup;
  const group: StageTabGroup | null = pmiGroup ? groupForTrack(pmiGroup, track) : null;
  const sourceOppId = useSourceOpportunity(projectId);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname/tabParam are the navigation triggers that reset the overflow menu — the body reads nothing
  useEffect(() => {
    setMoreOpen(false);
  }, [pathname, tabParam]);

  if (!group || seg === null) return null;
  const activeIdx = activeTabIndex(group, seg, tabParam);
  const primaryCount = group.tabs.length;
  const subIdx = activeSubtabIndex(group, seg, tabParam);
  const subtabs = group.subtabs ?? [];
  // A hidden (menu-less) page keeps its stage for the rail but highlights nothing in the bar.
  const moreActive = activeIdx >= primaryCount && !group.more[activeIdx - primaryCount]?.hidden;
  const visibleMore = group.more.filter((t) => !t.hidden);
  // i18n: post-adoption tabs carry their text as a catalog key (StageTabDef.labelKey);
  // INTERIM-WORDING siblings still use the code literal until their extraction batch.
  const labelOf = (t: StageTabDef): string => (t.labelKey ? tr(t.labelKey) : t.label);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-tab-item]") ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next >= 0) {
      e.preventDefault();
      items[next].focus();
    }
  }

  return (
    <>
      {/* Layer 2 for every project page — StageFrame skips its own rail under /projects/ so it is never doubled. */}
      <StageRail current={[group.stage]} />
      <div className="stage-tabs-bar">
        <nav aria-label={tt("navAria", { stage: group.stage })} className="stage-tabs-wrap">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: composite container for the roving-tabindex tab bar — keydown is delegated here for tablist items and the overflow menu (WAI-ARIA tabs pattern) */}
          <div className="stage-tabs" ref={listRef} onKeyDown={onKeyDown}>
            <div
              className="stage-tabs-list"
              role="tablist"
              aria-label={`${group.stage} · ${group.nameKey ? tr(group.nameKey) : group.name}`}
            >
              {group.tabs.map((t, i) => {
                const active = i === activeIdx;
                return (
                  <Link
                    key={`${t.seg}|${t.query ?? ""}`}
                    href={tabHref(projectId, t)}
                    role="tab"
                    data-tab-item
                    aria-selected={active}
                    aria-current={active ? "page" : undefined}
                    tabIndex={active || (activeIdx < 0 && i === 0) || (moreActive && i === 0) ? 0 : -1}
                    className={`stage-tab${active ? " stage-tab-active" : ""}`}
                  >
                    {labelOf(t)}
                  </Link>
                );
              })}
            </div>
            {visibleMore.length > 0 && (
              <span className="stage-tab-more" role="presentation">
                <button
                  ref={moreBtn}
                  type="button"
                  data-tab-item
                  className={`stage-tab${moreActive ? " stage-tab-active" : ""}`}
                  aria-haspopup="menu"
                  aria-expanded={moreOpen}
                  tabIndex={-1}
                  onClick={() => setMoreOpen((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setMoreOpen(false);
                    }
                  }}
                >
                  {tt("more")} <span aria-hidden="true">▾</span>
                </button>
                {moreOpen && (
                  <div
                    role="menu"
                    aria-label={tt("moreAria", { stage: group.stage })}
                    className="stage-tab-menu"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setMoreOpen(false);
                        moreBtn.current?.focus();
                      }
                    }}
                  >
                    {group.more.map((t, j) => {
                      if (t.hidden) return null;
                      const active = primaryCount + j === activeIdx;
                      return (
                        <Link
                          key={`${t.seg}|${t.query ?? ""}`}
                          href={tabHref(projectId, t)}
                          role="menuitem"
                          aria-current={active ? "page" : undefined}
                          className={`stage-tab-menu-item${active ? " stage-tab-active" : ""}`}
                        >
                          {labelOf(t)}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </span>
            )}
            {/* Project-common destinations (2026-10-21 decider) — one click from every stage. */}
            <span className="stage-tab-more ml-auto" role="presentation" data-testid="project-common-tabs">
              {PROJECT_COMMON_TABS.map((t) => {
                const active = seg === t.seg;
                const badge =
                  t.seg === "/milestones" && milestoneBadge && milestoneBadge.due_soon + milestoneBadge.overdue > 0
                    ? { n: milestoneBadge.due_soon + milestoneBadge.overdue, overdue: milestoneBadge.overdue }
                    : null;
                return (
                  <Link
                    key={t.seg}
                    href={tabHref(projectId, t)}
                    data-tab-item
                    aria-current={active ? "page" : undefined}
                    className={`stage-tab${active ? " stage-tab-active" : ""}`}
                    title={tt("commonTitle")}
                  >
                    {labelOf(t)}
                    {badge && (
                      <span
                        className={`status-chip ml-1 ${badge.overdue > 0 ? "status-red" : "status-amber"}`}
                        data-testid="milestone-badge"
                      >
                        {badge.overdue > 0 ? tt("overdue", { count: badge.overdue }) : ""}
                        {badge.overdue > 0 && badge.n > badge.overdue ? " · " : ""}
                        {badge.n > badge.overdue ? tt("dueSoon", { count: badge.n - badge.overdue }) : ""}
                      </span>
                    )}
                  </Link>
                );
              })}
            </span>
          </div>
        </nav>
        {/* The screen's Primary Action slot moved to the StageFrame head (2026-10-22 사용자
        리포트: S2처럼 h1 행 우상단 하나로 통일 — 이 중복 슬롯은 탭 행 아래 버튼을 만들었다). */}
      </div>
      {subIdx >= 0 && (
        <nav aria-label={tt("subnavAria")} className="stage-tabs-wrap">
          <div className="stage-tabs-list" role="tablist" aria-label={tt("subtabAria")}>
            {subtabs.map((t, i) => (
              <Link
                key={`${t.seg}|${t.query ?? ""}`}
                href={tabHref(projectId, t)}
                role="tab"
                aria-selected={i === subIdx}
                aria-current={i === subIdx ? "page" : undefined}
                className={`stage-tab${i === subIdx ? " stage-tab-active" : ""}`}
              >
                {labelOf(t)}
              </Link>
            ))}
          </div>
        </nav>
      )}
      {sourceOppId && (
        // F12: the link lands on S4 only — say so instead of implying S1~S4 (S1~S3
        // are reached through the stage rail's 이동 메뉴 above).
        <p className="mb-2 text-[length:var(--fs-caption)]">
          <Link
            href={`/deals/${encodeURIComponent(sourceOppId)}/s4`}
            className="stage-source-link text-[color:var(--accent)] font-bold"
          >
            {tt("viewOpportunity")}
          </Link>
          <span className="text-[color:var(--muted-fg)]"> {tt("opportunityHint")}</span>
        </p>
      )}
    </>
  );
}

export function StageTabs({ projectId }: { projectId: string }) {
  return (
    <Suspense fallback={null}>
      <StageTabsInner projectId={projectId} />
    </Suspense>
  );
}
