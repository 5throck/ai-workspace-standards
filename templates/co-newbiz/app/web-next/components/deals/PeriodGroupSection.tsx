"use client";

// One period group on the /deals board (design 2026-12-13-deals-period-grouping
// §4, §6, §7): an h2 holding a real <button aria-expanded aria-controls>, the
// count as TEXT (badge + sr-only unit — never colour alone), the body in a
// panel the button controls.
//
// Accessibility contract enforced here:
//   - the header is a heading (h1 page → h2 group → h3 column) — the board
//     previously jumped h1 → h3;
//   - collapsing never swallows focus: when the click came from inside the
//     panel, the header button takes focus after the commit;
//   - no `position: sticky` on headers (they would cover the first card).
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";
import type { PeriodGroup } from "../../lib/deal-period.ts";

export interface PeriodGroupSectionProps {
  group: Pick<PeriodGroup<unknown>, "id" | "year" | "month"> & { count: number };
  /** Already-localized group label ("2026년 12월" / "December 2026"). */
  label: string;
  open: boolean;
  /** False while a search is active: the body is always shown, so there is no fold to operate. */
  collapsible?: boolean;
  /** Cards currently rendered in the body (the group-level render cap). */
  rendered: number;
  onToggle: (id: string) => void;
  /** Reveals the next GROUP_RENDER_CAP cards of this group (client state only — data is already loaded). */
  onMore: (id: string) => void;
  children: ReactNode;
}

export function periodPanelId(id: string): string {
  return `deals-period-${id}`;
}

export function periodHeadingId(id: string): string {
  return `deals-period-${id}-heading`;
}

export function PeriodGroupSection({
  group,
  label,
  open,
  collapsible = true,
  rendered,
  onToggle,
  onMore,
  children,
}: PeriodGroupSectionProps) {
  const t = useTranslations("pages.deals");
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const remaining = group.count - rendered;

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [open]);

  const heading = (
    <>
      <span className="review-strip-title">{label}</span>
      <span className="funnel-count tabular-nums">{group.count}</span>
      <span className="sr-only">{t("countUnit")}</span>
    </>
  );

  return (
    <section className="market-section" aria-labelledby={periodHeadingId(group.id)}>
      <h2 id={periodHeadingId(group.id)}>
        {collapsible ? (
          <button
            ref={buttonRef}
            type="button"
            className="review-strip-toggle"
            aria-expanded={open}
            aria-controls={periodPanelId(group.id)}
            onClick={() => {
              // Collapsing while focus sits inside the body would otherwise drop
              // focus to <body> (WCAG 2.4.3): send it to the header button.
              restoreFocus.current = panelRef.current?.contains(document.activeElement) ?? false;
              onToggle(group.id);
            }}
          >
            {open ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            {heading}
            <span className="review-strip-action">{open ? t("periodCollapse") : t("periodExpand")}</span>
          </button>
        ) : (
          // Search results are always expanded, so there is no fold to operate:
          // a button here would be a control that does nothing.
          <span className="flex flex-wrap items-center gap-2">{heading}</span>
        )}
      </h2>
      <div id={periodPanelId(group.id)} ref={panelRef} hidden={collapsible && !open}>
        {children}
        {remaining > 0 && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => onMore(group.id)}>
            {t("loadMore", { remaining: remaining })}
          </button>
        )}
      </div>
    </section>
  );
}
