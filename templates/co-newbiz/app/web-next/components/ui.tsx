"use client";

// Shared UI primitives (ADR-0121) — the component layer between the Onyx token
// registry and the screen patterns. No new dependencies; thin React over the
// existing vocabulary. ADR-0119 governs the button/chip semantics.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useAuth } from "../lib/auth-client.tsx";
import { setApiErrorTranslator } from "../lib/error-messages.ts";

/* ── ApiErrorBridge — captures the errors.codes translator for lib/api.ts ──
   lib/api.ts throws ApiError outside the React tree (design §3.5), so the
   catalog lookup for `errors.codes.<code>` is captured here once at mount
   into the module registry in lib/error-messages.ts. Unmount clears it. */
function ApiErrorBridge() {
  const t = useTranslations("errors.codes");
  useEffect(() => {
    setApiErrorTranslator((code, values) => (t.has(code) ? t(code, values) : null));
    return () => setApiErrorTranslator(null);
  }, [t]);
  return null;
}

/* ── ColGroup — percentage column widths for .table-fixed-pct tables ──
   Numbers only: there is no way to express `auto`, so no single column can absorb
   the width change. Presets live next to the screen as `X_COL_PCT = [..] as const`. */

export function ColGroup({ widths }: { widths: readonly number[] }) {
  if (process.env.NODE_ENV !== "production") {
    if (widths.some((w) => typeof w !== "number" || !Number.isFinite(w) || w <= 0)) {
      throw new Error("ColGroup: every column needs a positive percentage");
    }
    const sum = widths.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 0.01) throw new Error(`ColGroup: widths sum to ${sum}, expected 100`);
  }
  return (
    <colgroup>
      {widths.map((w, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed-order static column list, never reordered
        <col key={i} style={{ width: `${w}%` }} />
      ))}
    </colgroup>
  );
}

/* ── Button — btn-primary (ONE per screen/section) / btn-ghost / btn-danger ── */

export function Button({
  variant = "ghost",
  size,
  primary,
  danger,
  children,
  ...rest
}: {
  variant?: "primary" | "ghost" | "danger";
  size?: "sm";
  primary?: boolean;
  danger?: boolean;
  children: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const v =
    variant === "primary" || primary ? "btn-primary" : danger || variant === "danger" ? "btn-danger" : "btn-ghost";
  return (
    <button type="button" {...rest} className={`${v}${size === "sm" ? " btn-sm" : ""} ${rest.className ?? ""}`.trim()}>
      {children}
    </button>
  );
}

/* ── PrimaryAction — the ONE filled action of a screen (Wave U design §5) ──
   Renders in place, where the screen declares it. (The StageFrame head slot was removed by the
   2026-10-22 head-action standard: the head button is the next-stage navigation; a slot-portalled
   action rendered nothing.) A disabled primary always shows its reason as text beside the button. */

export interface PrimaryActionProps {
  label: string;
  /** Button handler (mutually exclusive with href). */
  onClick?: () => void;
  /** Navigation target (renders a link styled as the primary button). */
  href?: string;
  /** Submit the form with this id from the header (button form attribute). */
  form?: string;
  disabled?: boolean;
  /** Required whenever disabled: shown as text beside the button, not only as a tooltip. */
  disabledReason?: string;
  /** @deprecated Always in place now; kept so existing callers compile. */
  inline?: boolean;
  /** Reads or navigates only (no write): stays enabled for the read-only viewer role. */
  readOnly?: boolean;
}

export function PrimaryAction({
  label,
  onClick,
  href,
  form,
  disabled,
  disabledReason: reasonIn,
  readOnly,
}: PrimaryActionProps) {
  const reasonId = useId();
  const tr = useTranslations();
  const { me } = useAuth();
  // R2-C 9: a viewer sees the action but cannot use it, and is told why (the server rejects viewer writes too).
  const viewerBlocked = me?.role === "viewer" && !readOnly;
  const blocked = !!disabled || viewerBlocked;
  const disabledReason = viewerBlocked ? tr("common.viewerReadOnly") : reasonIn;
  const control =
    href && !blocked ? (
      <Link href={href} className="btn-primary">
        {label}
      </Link>
    ) : (
      <button
        type={form && !blocked ? "submit" : "button"}
        form={form}
        className="btn-primary"
        disabled={blocked}
        aria-describedby={blocked && disabledReason ? reasonId : undefined}
        onClick={onClick}
      >
        {label}
      </button>
    );
  const node = (
    <>
      {blocked && disabledReason && (
        <span id={reasonId} className="primary-reason">
          {disabledReason}
        </span>
      )}
      {control}
    </>
  );
  return <span className="primary-inline">{node}</span>;
}

/* ── ParamTable — label / value / unit / source in separate columns (Wave U-2, design §6) ── */

export interface ParamRow {
  label: string;
  value: ReactNode;
  unit?: string;
  source?: ReactNode;
  /** Optional extra column (header set by ParamTable's extraHeader), e.g. the S8 `S5 연동` cell. */
  extra?: ReactNode;
}

export function ParamTable({
  rows,
  caption,
  labelHeader,
  valueAlign = "end",
  extraHeader,
}: {
  rows: ParamRow[];
  extraHeader?: string;
  caption?: string;
  labelHeader?: string;
  /** "end" for numbers (right-aligned, tabular); "start" for text facts. */
  valueAlign?: "end" | "start";
}) {
  const tt = useTranslations("components.paramTable");
  // Headers default to the catalog (components.paramTable.*); a caller-provided
  // header (e.g. the S8 `S5 연동` extra column) wins over the default.
  const labelHeaderText = labelHeader ?? tt("label");
  const extraHeaderText = extraHeader ?? tt("note");
  // Unit and source columns only appear when at least one row carries them, so
  // plain fact tables (label + value) do not show empty columns.
  const hasUnit = rows.some((r) => r.unit);
  const hasSource = rows.some((r) => r.source);
  const hasExtra = rows.some((r) => r.extra);
  const valueCls = `param-value${valueAlign === "start" ? " param-value-start" : ""}`;
  return (
    // biome-ignore lint/a11y/useSemanticElements: scroll container keeps the div; the region role names it for assistive tech
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be focusable so keyboard users can scroll it (WCAG 2.1.1)
    <div className="table-scroll" role="region" aria-label={tt("scrollRegion")} tabIndex={0}>
      <table className="param-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th scope="col" className="param-label">
              {labelHeaderText}
            </th>
            <th scope="col" className={valueCls}>
              {tt("value")}
            </th>
            {hasUnit && (
              <th scope="col" className="param-unit">
                {tt("unit")}
              </th>
            )}
            {hasSource && (
              <th scope="col" className="param-source">
                {tt("source")}
              </th>
            )}
            {hasExtra && (
              <th scope="col" className="param-source">
                {extraHeaderText}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="param-label">
                {r.label}
              </th>
              <td className={valueCls}>{r.value}</td>
              {hasUnit && <td className="param-unit">{r.unit ?? ""}</td>}
              {hasSource && <td className="param-source">{r.source}</td>}
              {hasExtra && <td className="param-source">{r.extra}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── FilterChip — the ONE interactive filter/sort chip (NOT a status chip) ──
   Selected = filled, unselected = outline; the state is exposed with aria-pressed and
   the filled state also bolds the label, so it never relies on color alone. */

export function FilterChip({
  selected,
  children,
  className,
  ...rest
}: { selected: boolean; children: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed">) {
  return (
    <button type="button" {...rest} aria-pressed={selected} className={`control-chip ${className ?? ""}`.trim()}>
      {children}
    </button>
  );
}

/** @deprecated use FilterChip — kept so existing imports keep compiling. */
export const ControlChip = FilterChip;

/* ── Tabs — URL query-synced tab strip (3-depth navigation ceiling, ui-spec §1) ── */

export function Tabs({
  tabs,
  active,
  onSelect,
  label,
}: {
  tabs: Array<{ key: string; label: string }>;
  active: string;
  onSelect: (key: string) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="tabs">
      {tabs.map((t) => (
        <a
          key={t.key}
          role="tab"
          // 2026-10-26 UX review F3: role="tab" without aria-selected is an ARIA
          // violation (tab state invisible to AT). ARIA-tabs-lite — anchors are
          // natively focusable and Enter-activatable, so no roving tabindex;
          // aria-controls is omitted (panels have no stable ids; the URL ?tab=
          // is the state carrier). Replaces the mismatched "page" hint attribute.
          aria-selected={active === t.key}
          className="tab"
          href={`#${t.key}`}
          onClick={(e) => {
            e.preventDefault();
            onSelect(t.key);
          }}
        >
          {t.label}
        </a>
      ))}
    </div>
  );
}

/* ── DevRef — ADR/spec references live in a collapsed developer disclosure, never in reader-facing copy (R2-C 8).
   Rule: admin-only. Internal ADR/flow.spec references are for system administrators; every other role (and a
   signed-out or still-loading session) gets nothing rendered, not even the empty disclosure. ── */

export function DevRef({ refs }: { refs: string }) {
  const t = useTranslations("components.devRef");
  const { me } = useAuth();
  if (me?.role !== "admin") return null;
  return (
    <details className="review-dev">
      <summary>{t("summary")}</summary>
      <span>{refs}</span>
    </details>
  );
}

/* ── PageState — loading skeleton / empty / error (one surface, ADR-0121) ── */

export function PageState({
  state,
  emptyText,
  emptyAction,
  errorText,
  onRetry,
  rows = 3,
}: {
  state: "loading" | "empty" | "error";
  emptyText?: ReactNode;
  emptyAction?: ReactNode;
  errorText?: string;
  onRetry?: () => void;
  rows?: number;
}) {
  const tc = useTranslations("common");
  const ps = useTranslations("components.pageState");
  if (state === "loading") {
    return (
      <div role="status" aria-busy="true" aria-label={ps("loading")}>
        <div className="skeleton" style={{ width: "45%" }} />
        {Array.from({ length: rows }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decorative skeleton rows
          <div key={i} className="skeleton" style={{ width: `${88 - i * 12}%` }} />
        ))}
      </div>
    );
  }
  if (state === "error") {
    return (
      <div>
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
          ✕ {errorText ?? tc("errors.loadFailedData")}
        </p>
        {onRetry && (
          <button type="button" className="btn-ghost btn-sm" onClick={onRetry}>
            {tc("retry")}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">
      {emptyText ?? tc("emptyState")} {emptyAction}
    </div>
  );
}

/* ── Toast — mutation outcome queue (success role=status, failure role=alert) ── */

interface ToastItem {
  id: number;
  kind: "status" | "alert";
  message: string;
}

const ToastContext = createContext<{ toast: (message: string, kind?: "status" | "alert") => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const tc = useTranslations("common");
  const [items, setItems] = useState<ToastItem[]>([]);
  const toast = useCallback((message: string, kind: "status" | "alert" = "status") => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);
  const value = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastContext.Provider value={value}>
      <ApiErrorBridge />
      {children}
      <div className="toast-region" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast" role={t.kind}>
            <span>{t.kind === "alert" ? "✕" : "✓"}</span>
            <span>{t.message}</span>
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-label={tc("close")}
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  return ctx ?? { toast: () => undefined };
}

/* ── useToastOnMount helper for pages to confirm recorded decisions ── */
export function useMountedToast() {
  const { toast } = useToast();
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    if (pending) {
      toast(pending);
      setPending(null);
    }
  }, [pending, toast]);
  return setPending;
}
