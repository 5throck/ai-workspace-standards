"use client";

// Flow Console blueprint — prompts without a flow.spec activity (design
// 2026-12-16-flow-console-prompt-coverage). "Every prompt used in the system must be
// visible in the Flow Console": prompts with no stage/activity render here in a
// cross-stage / platform group and a committee group, each row carrying the agent, cost
// tier, dry-run eligibility (or the exclusion reason), 30-day ledger usage, a ledger
// deep link filtered by the prompt's purpose, and the system prompt text viewer.
// Presentational: data and the dry-run action come from BlueprintView.
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { SectionToolbar } from "../../components/layout.tsx";
import { ColGroup } from "../../components/ui.tsx";
import { promptPurposeText } from "../../lib/prompt-purpose-i18n.ts";
import {
  fmtDateTime,
  fmtInt,
  type ByPurposeEntry,
  type PromptGroupId,
  type PromptGroupPayload,
} from "./flows-view-lib.ts";

// Column ratios (2026-10-11-table-column-sizing-system): prompt · agent · dry run · calls · last used · ledger.
const GROUP_COL_PCT = [30, 16, 13, 12, 15, 14] as const;

/** Ledger deep link filtered by the prompt's exact catalog purpose (ledger-view reads ?purpose=). */
export function ledgerHrefForPurpose(purpose: string): string {
  const sp = new URLSearchParams({ tab: "ledger", purpose });
  return `/flows?${sp.toString()}`;
}

/** System prompt body drill-down — the blueprint payload already carries the text. */
export function PromptSystemDrillDown({ system }: { system: string | null }) {
  const t = useTranslations("pages.flows.blueprint");
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
        {t("viewSystemBody")}
      </summary>
      {system === null ? (
        <p className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">{t("noSystemBody")}</p>
      ) : (
        <pre
          className="mt-1 text-[length:var(--fs-caption)]"
          style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: "18rem", overflowY: "auto" }}
        >
          {system}
        </pre>
      )}
    </details>
  );
}

export interface PromptGroupsProps {
  groups: PromptGroupPayload[];
  systemByKey: Map<string, string | null>;
  /** summary.byPurpose of the 30-day ledger window; null while loading or when unavailable. */
  usageByPurpose: Record<string, ByPurposeEntry> | null;
  creatingPromptKey: string | null;
  onDryRun: (promptKey: string) => void;
}

const TIER_KEYS = new Set(["high", "medium", "low"]);

export function PromptGroups({ groups, systemByKey, usageByPurpose, creatingPromptKey, onDryRun }: PromptGroupsProps) {
  const t = useTranslations("pages.flows.promptGroups");
  const tb = useTranslations("pages.flows.blueprint");
  const locale = useLocale();
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((group) => (
        <section
          key={group.id}
          aria-label={t(`${group.id}Title`)}
          className="market-section"
          data-testid={`prompt-group-${group.id}`}
        >
          <SectionToolbar
            title={t(`${group.id}Title`)}
            count={group.prompts.length}
            summary={
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t(`${group.id}Hint`)}
              </span>
            }
          />
          {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
          <div className="table-scroll" role="region" aria-label={tb("tableScrollRegion")} tabIndex={0}>
            <table
              className="data-table table-fixed-pct tmin-40"
              aria-label={t("tableAria", { group: t(`${group.id}Title`) })}
            >
              <caption className="sr-only">{t("tableCaption", { group: t(`${group.id}Title`) })}</caption>
              <ColGroup widths={GROUP_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("colPrompt")}</th>
                  <th scope="col">{t("colAgent")}</th>
                  <th scope="col">{t("colDryRun")}</th>
                  <th scope="col" className="col-num">
                    {t("colCalls")}
                  </th>
                  <th scope="col">{t("colLastUsed")}</th>
                  <th scope="col">{t("colLedger")}</th>
                </tr>
              </thead>
              <tbody>
                {group.prompts.map((p) => {
                  const usage = p.purpose && usageByPurpose ? usageByPurpose[p.purpose] : undefined;
                  return (
                    <tr key={p.key} data-prompt-key={p.key}>
                      <td>
                        <code className="dd-item-id">{p.key}</code>
                        {p.purpose && (
                          <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                            {promptPurposeText(p.purpose, locale)}
                          </span>
                        )}
                        {p.purposeShared && (
                          <span className="status-chip status-not-started mt-1" title={t("sharedPurposeTitle")}>
                            {t("sharedPurpose")}
                          </span>
                        )}
                        <PromptSystemDrillDown system={systemByKey.get(p.key) ?? null} />
                      </td>
                      <td>
                        {p.agentKey ? (
                          <>
                            <code className="dd-item-id">{p.agentKey}</code>
                            {p.agentTier && (
                              <span className="status-chip status-not-started ml-1">
                                {TIER_KEYS.has(p.agentTier) ? t(`tier.${p.agentTier}`) : p.agentTier}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="status-chip status-not-started" title={tb("dynamicTitle")}>
                            {tb("dynamicChip")}
                          </span>
                        )}
                      </td>
                      <td>
                        {p.dryRun.eligible ? (
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={creatingPromptKey !== null}
                            onClick={() => onDryRun(p.key)}
                          >
                            {creatingPromptKey === p.key ? tb("creating") : tb("dryRunStart")}
                          </button>
                        ) : (
                          <span
                            className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                            title={tb("dynamicTitle")}
                          >
                            {t("dryRunExcluded.dynamic_agent")}
                          </span>
                        )}
                      </td>
                      <td className="col-num tabular-nums">
                        {usage ? fmtInt(usage.calls) : usageByPurpose ? "0" : "—"}
                      </td>
                      <td className="tabular-nums text-[length:var(--fs-caption)]">
                        {usage?.lastAt ? fmtDateTime(usage.lastAt) : "—"}
                      </td>
                      <td>
                        {p.purpose ? (
                          <Link
                            href={ledgerHrefForPurpose(p.purpose)}
                            className="text-[length:var(--fs-caption)] text-[color:var(--accent)] underline"
                            aria-label={t("ledgerLinkAria", { key: p.key })}
                          >
                            {t("ledgerLink")}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <p className="mt-1 mb-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("usageNote")}</p>
    </>
  );
}

export type { PromptGroupId };
