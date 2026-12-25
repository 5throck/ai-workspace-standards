"use client";

// Overseas financial-statement provenance panel (design §9.2). Every number
// displays source + tier + attribution, filing date/link/kind, currency/unit,
// accounting standard, stated/derived badge (+ derivation tooltip), verification
// state, stale badge and missing-account reason codes.
import { useLocale, useTranslations } from "next-intl";
import {
  buildProvenanceRows,
  type MissingStatementAccountViewInput,
  type ProvenanceFactViewInput,
} from "../lib/statement-provenance-view.ts";

export type TranslateFn = (key: string, values?: Record<string, unknown>) => string;

export function StatementProvenanceTable({
  facts,
  missing = [],
  t,
  locale = "en",
}: {
  facts: ProvenanceFactViewInput[];
  missing?: MissingStatementAccountViewInput[];
  t: TranslateFn;
  locale?: string;
}) {
  const rows = buildProvenanceRows(facts, locale);
  return (
    <div data-testid="overseas-statement-provenance">
      {rows.length > 0 && (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
        // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
        <div className="table-scroll" role="region" aria-label={t("tableAria")} tabIndex={0}>
          <table className="data-table" aria-label={t("tableAria")}>
            <caption className="sr-only">{t("tableCaption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("colAccount")}</th>
                <th scope="col">{t("colPeriod")}</th>
                <th scope="col" className="col-num">
                  {t("colValue")}
                </th>
                <th scope="col">{t("colStandard")}</th>
                <th scope="col">{t("colOrigin")}</th>
                <th scope="col">{t("colSource")}</th>
                <th scope="col">{t("colVerification")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} data-testid="provenance-row">
                  <td>
                    <span className="font-mono">{r.accountCode}</span>
                    <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {r.conceptTag}
                    </span>
                  </td>
                  <td className="tabular-nums">{r.period}</td>
                  <td className="col-num tabular-nums">
                    {r.valueDisplay}
                    <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {r.currency} · {r.unitDisplay} · {t(`unitKind.${r.unitKind}` as never)}
                    </span>
                  </td>
                  <td>{r.accountingStandard}</td>
                  <td>
                    <span
                      className={
                        r.origin === "derived"
                          ? "inline-block rounded-full px-2 py-0.5 text-[length:var(--fs-caption)] font-bold bg-[color:var(--warning-bg)] text-[color:var(--amber-fg)]"
                          : "inline-block rounded-full px-2 py-0.5 text-[length:var(--fs-caption)] font-bold bg-[color:var(--success-bg)] text-[color:var(--green-fg)]"
                      }
                      title={r.derivationTooltip ?? undefined}
                      data-testid="origin-badge"
                    >
                      {r.origin === "derived" ? t("originDerived") : t("originStated")}
                    </span>
                    {r.derivationTooltip && (
                      <span
                        className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                        title={r.derivationTooltip}
                      >
                        {r.derivationTooltip}
                      </span>
                    )}
                  </td>
                  <td>
                    <span className="font-semibold">{r.sourceName}</span>
                    {r.sourceTier && <span className="ml-1 font-mono">({r.sourceTier})</span>}
                    <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      <a
                        href={r.filingUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[color:var(--accent)] underline"
                      >
                        {r.filingKind} · {r.filingDate}
                      </a>
                    </span>
                    {r.attribution && (
                      <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                        {r.attribution}
                      </span>
                    )}
                  </td>
                  <td>
                    <span className="inline-block rounded-full px-2 py-0.5 text-[length:var(--fs-caption)] font-bold bg-[color:var(--muted-bg)]">
                      {r.verificationState}
                    </span>
                    {r.stale && (
                      <span
                        className="ml-1 inline-block rounded-full px-2 py-0.5 text-[length:var(--fs-caption)] font-bold bg-[color:var(--warning-bg)] text-[color:var(--amber-fg)]"
                        data-testid="stale-badge"
                      >
                        {t("staleBadge")}
                      </span>
                    )}
                    {r.amendmentSuperseded && (
                      <span
                        className="ml-1 inline-block rounded-full px-2 py-0.5 text-[length:var(--fs-caption)] font-bold bg-[color:var(--warning-bg)] text-[color:var(--amber-fg)]"
                        data-testid="amendment-superseded-badge"
                      >
                        {t("amendmentSuperseded")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {missing.length > 0 && (
        <ul className="sizing-note-list mt-2" aria-label={t("missingAria")} data-testid="missing-accounts">
          {missing.map((m) => (
            <li key={m.account_code}>
              <span className="font-mono">{m.account_code}</span> — {t("missingLabel")}:{" "}
              {m.reason_code ? (
                <>
                  <code>{m.reason_code}</code> · {t(`reason.${m.reason_code}` as never)}
                </>
              ) : (
                (m.message ?? t("missingNoReason"))
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StatementProvenancePanel({
  facts,
  missing = [],
  heading,
}: {
  facts: ProvenanceFactViewInput[];
  missing?: MissingStatementAccountViewInput[];
  heading?: string;
}) {
  const t = useTranslations("components.statementProvenance");
  const locale = useLocale();
  const translate: TranslateFn = (key, values) => t(key as never, values as never);
  if (facts.length === 0 && missing.length === 0) return null;
  return (
    <section className="market-section sizing-step mt-3" aria-label={heading ?? t("sectionAria")}>
      <h3 className="sizing-step-title">{heading ?? t("sectionHeading")}</h3>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("intro")}</p>
      <StatementProvenanceTable facts={facts} missing={missing} t={translate} locale={locale} />
    </section>
  );
}
