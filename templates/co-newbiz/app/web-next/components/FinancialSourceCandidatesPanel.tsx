"use client";

// Overseas financial-source status + human identifier picker (design §3.2,
// §9.1, §9.2). Shows registry status and, for an ambiguous link, the stored
// candidate list for an explicit analyst/admin choice. viewer sees read-only.
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import { useAuth } from "../lib/auth-client.tsx";

interface SourceStatus {
  source_code: string;
  display_name: string;
  tier: string;
  tier_state: string;
  resolution_state: string | null;
  identifier_kind: string | null;
  identifier_value: string | null;
  last_fetch_at: string | null;
  last_filing_date: string | null;
  last_failure_code: string | null;
  attribution: string;
  candidates_count?: number;
}

interface Candidate {
  name: string;
  identifier_kind: string | null;
  identifier_value: string | null;
  exchange: string | null;
  ticker: string | null;
  score_label: string;
  former_name?: boolean;
  successor?: boolean;
  predecessor?: boolean;
}

export function FinancialSourceCandidatesPanel({ companyId }: { companyId: string }) {
  const t = useTranslations("components.financialSourcePanel");
  const { me } = useAuth();
  const canAct = me?.role === "analyst" || me?.role === "admin";
  const [sources, setSources] = useState<SourceStatus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [candidatesBySource, setCandidatesBySource] = useState<Record<string, Candidate[]>>({});
  const [choosing, setChoosing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<SourceStatus[]>(`/api/companies/${encodeURIComponent(companyId)}/financial-sources`)
      .then((r) => {
        setSources(r.data);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : t("loadFailed")));
  }, [companyId, t]);

  useEffect(() => {
    load();
  }, [load]);

  const ambiguous = (sources ?? []).filter((s) => s.resolution_state === "ambiguous");

  useEffect(() => {
    for (const s of ambiguous) {
      if (candidatesBySource[s.source_code]) continue;
      api
        .get<{ candidates: Candidate[] }>(
          `/api/companies/${encodeURIComponent(companyId)}/financial-sources/candidates?source_code=${encodeURIComponent(s.source_code)}`,
        )
        .then((r) => setCandidatesBySource((prev) => ({ ...prev, [s.source_code]: r.data.candidates ?? [] })))
        .catch(() => undefined);
    }
  }, [ambiguous, candidatesBySource, companyId]);

  async function choose(sourceCode: string, c: Candidate) {
    if (!c.identifier_kind || !c.identifier_value) return;
    setChoosing(`${sourceCode}:${c.identifier_value}`);
    setMessage(null);
    try {
      const key = `choose-${companyId}-${sourceCode}-${c.identifier_value}-${Date.now()}`;
      await api.post(
        `/api/companies/${encodeURIComponent(companyId)}/financial-sources/choose`,
        {
          source_code: sourceCode,
          identifier_kind: c.identifier_kind,
          identifier_value: c.identifier_value,
        },
        { headers: { "Idempotency-Key": key } },
      );
      setMessage(t("chosen", { name: c.name, id: c.identifier_value }));
      load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("chooseFailed"));
    } finally {
      setChoosing(null);
    }
  }

  if (sources === null && error === null) {
    return (
      <section className="market-section sizing-step mt-3" data-testid="financial-source-panel">
        <p className="text-[color:var(--muted-fg)]">{t("loading")}</p>
      </section>
    );
  }
  return (
    <section
      className="market-section sizing-step mt-3"
      aria-label={t("sectionAria")}
      data-testid="financial-source-panel"
    >
      <h3 className="sizing-step-title">{t("sectionHeading")}</h3>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
          ✕ {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--accent)]">
          {message}
        </p>
      )}
      <ul className="sizing-note-list">
        {(sources ?? []).map((s) => (
          <li key={s.source_code} className="flex flex-wrap items-center gap-2 py-1">
            <span className="font-semibold">{s.display_name}</span>
            <span className="font-mono text-[length:var(--fs-caption)]">
              ({s.tier} · {s.tier_state})
            </span>
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
              {s.resolution_state ? t(`state.${s.resolution_state}` as never) : t("stateNotResolved")}
            </span>
            {s.identifier_value && (
              <span className="font-mono text-[length:var(--fs-caption)]">
                {s.identifier_kind}: {s.identifier_value}
              </span>
            )}
            {s.last_failure_code && (
              <span className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]">
                {s.last_failure_code}
              </span>
            )}
            {s.last_filing_date && (
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("lastFiling", { date: s.last_filing_date })}
              </span>
            )}
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{s.attribution}</span>
          </li>
        ))}
      </ul>
      {ambiguous.map((s) => {
        const candidates = candidatesBySource[s.source_code] ?? [];
        return (
          <div
            key={s.source_code}
            className="mt-2 border border-[color:var(--border)] rounded-lg p-2"
            data-testid="candidate-picker"
          >
            <h4 className="text-[length:var(--fs-body)] font-bold">{t("pickHeading", { source: s.display_name })}</h4>
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
              {canAct ? t("pickHint") : t("pickViewerOnly")}
            </p>
            {candidates.length === 0 ? (
              <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("noCandidates")}</p>
            ) : (
              <ul className="sizing-note-list">
                {candidates.map((c) => {
                  const id = `${c.identifier_kind}:${c.identifier_value}`;
                  return (
                    <li key={id} className="flex items-center gap-2 py-1">
                      <span>{c.name}</span>
                      <span className="font-mono text-[length:var(--fs-caption)]">{id}</span>
                      {c.exchange && <span className="text-[length:var(--fs-caption)]">{c.exchange}</span>}
                      {c.ticker && <span className="text-[length:var(--fs-caption)]">{c.ticker}</span>}
                      {c.former_name && <span className="text-[length:var(--fs-caption)]">{t("formerName")}</span>}
                      <button
                        type="button"
                        className="ml-auto border border-[color:var(--border-bright)] bg-[color:var(--surface)] rounded-lg px-3 py-1 text-[length:var(--fs-caption)] cursor-pointer"
                        disabled={!canAct || choosing !== null}
                        aria-label={t("chooseAria", { name: c.name, id })}
                        onClick={() => choose(s.source_code, c)}
                      >
                        {choosing === `${s.source_code}:${c.identifier_value}` ? t("choosing") : t("choose")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
