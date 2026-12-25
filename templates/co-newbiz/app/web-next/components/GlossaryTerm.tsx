"use client";

import { useCallback, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePopover } from "../lib/usePopover.ts";
import { api, type GlossaryTerm as GlossaryTermData } from "../lib/api.ts";
import { localizedTermNames, resolveGlossaryTerm } from "../lib/glossary-locale.ts";
import { LocaleFallbackBadge } from "./LocaleFallbackBadge.tsx";

// Glossary tooltip — ui-spec.md §1/§3: dashed-underline term, click/hover
// popover, definition + why_it_matters (definition alone doesn't answer
// "so what" for a first-time reader). A <button> (not a <span>) so the
// popover is reachable and dismissible by keyboard.
//
// Definitions are locale maps (glossary/*.yaml, design
// 2026-12-19-multilingual-coverage §10). Resolve through the registry fallback
// chain and tag the served locale on the body; show a fallback badge only when
// the served locale differs from the requested UI locale.

/** Popover body, exported for the locale render tests (ko/en/ja matrix). */
export function GlossaryTermPopover({ data }: { data: GlossaryTermData }) {
  const locale = useLocale();
  const names = localizedTermNames(data, locale);
  const resolved = resolveGlossaryTerm(data, locale);
  const definition = resolved.definition;
  const why = resolved.why_it_matters;
  const primary = names.primary || data.ko;
  const showWhyBadge =
    why.isFallback && why.locale !== resolved.requested && (!definition.isFallback || why.locale !== definition.locale);
  return (
    <>
      <strong>
        {names.primaryLocale !== locale ? <span lang={names.primaryLocale}>{primary}</span> : primary}
        {names.secondary ? (
          <>
            {" ("}
            <span lang={names.secondaryLocale ?? undefined}>{names.secondary}</span>
            {")"}
          </>
        ) : null}
      </strong>
      {definition.isFallback && definition.locale !== resolved.requested && (
        <LocaleFallbackBadge isFallback requestedLocale={resolved.requested} servedLocale={definition.locale} />
      )}
      <p lang={definition.value ? definition.locale : undefined}>{definition.value}</p>
      {showWhyBadge && (
        <LocaleFallbackBadge isFallback requestedLocale={resolved.requested} servedLocale={why.locale} />
      )}
      <p className="glossary-why" lang={why.value ? why.locale : undefined}>
        {why.value}
      </p>
    </>
  );
}

export function GlossaryTerm({ term, children }: { term: string; children: React.ReactNode }) {
  const t = useTranslations("components.glossaryTerm");
  const [data, setData] = useState<GlossaryTermData | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const popoverId = useId();
  const { wrapperRef, popoverRef } = usePopover(open, () => setOpen(false));

  const load = useCallback(async () => {
    if (data || loading) return;
    setLoading(true);
    try {
      const res = await api.get<GlossaryTermData>(`/api/glossary/${encodeURIComponent(term)}`);
      setData(res.data);
    } catch {
      /* term not registered — the click still opens, showing a fallback */
    } finally {
      setLoading(false);
    }
  }, [term, data, loading]);

  return (
    <span ref={wrapperRef} className="glossary-term-wrap">
      <button
        type="button"
        className="glossary-term"
        aria-describedby={open ? popoverId : undefined}
        aria-expanded={open}
        onMouseEnter={load}
        onFocus={load}
        onClick={() => {
          load();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        {children}
      </button>
      {open && (
        <span ref={popoverRef} role="tooltip" id={popoverId} className="glossary-popover">
          {data ? <GlossaryTermPopover data={data} /> : <span>{t("unregistered")}</span>}
        </span>
      )}
    </span>
  );
}
