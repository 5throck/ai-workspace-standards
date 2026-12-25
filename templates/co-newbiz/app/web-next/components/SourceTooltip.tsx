"use client";

import { useId, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { provenanceOf, type ProvenanceMeta } from "../lib/api.ts";
import { usePopover } from "../lib/usePopover.ts";
import { formatDateTime } from "../lib/format.ts";

// Source tooltip — ui-spec.md §1 / FR-SYS-03: every numeric figure carries
// its provenance (assumption_key, as_of, source, anchor_ref, run_id) read
// from the API response — envelope `meta` via provenanceOf() first, merged
// with per-row provenance columns the payload carries where the caller
// supplies them — never hand-typed. Fields the response does not carry are
// omitted entirely; with no provenance at all the figure renders bare
// instead of wearing an empty tooltip. Interaction follows GlossaryTerm's
// pattern (button + aria-expanded/aria-describedby + Escape), extended with
// hover/focus open and a click-pin for touch.

const FIELD_KEYS: (keyof ProvenanceMeta)[] = [
  "assumption_key",
  "as_of",
  "source",
  "anchor_ref",
  "run_id",
  "assessed_at",
];

export function SourceTooltip({
  provenance,
  children,
  mobileTouchTarget = false,
}: {
  provenance: ProvenanceMeta | Record<string, unknown> | undefined;
  children: ReactNode;
  mobileTouchTarget?: boolean;
}) {
  const locale = useLocale();
  const t = useTranslations("components.sourceTooltip");
  const picked = provenanceOf(provenance);
  const fields = FIELD_KEYS.filter((key) => typeof picked[key] === "string");
  const popoverId = useId();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);

  const shown = open || pinned;
  const { wrapperRef, popoverRef } = usePopover(shown, () => {
    setPinned(false);
    setOpen(false);
  });
  if (fields.length === 0) return <>{children}</>;

  return (
    <span ref={wrapperRef} className="source-figure-wrap">
      <button
        type="button"
        className={mobileTouchTarget ? "source-figure source-figure-mobile-target" : "source-figure"}
        aria-describedby={shown ? popoverId : undefined}
        aria-expanded={shown}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setPinned((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setPinned(false);
            setOpen(false);
          }
        }}
      >
        {children}
        <span className="sr-only"> {t("srSuffix")}</span>
      </button>
      {shown && (
        <span ref={popoverRef} role="tooltip" id={popoverId} className="source-popover">
          <strong className="source-popover-title">{t("title")}</strong>
          <dl>
            {fields.map((key) => {
              const value = picked[key];
              if (typeof value !== "string") return null;
              return (
                <div key={key} className="source-field">
                  <dt>{t(`field.${key}`)}</dt>
                  <dd>{key === "as_of" || key === "assessed_at" ? formatDateTime(value, locale) : value}</dd>
                </div>
              );
            })}
          </dl>
        </span>
      )}
    </span>
  );
}
