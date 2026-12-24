"use client";

// AiJudgementSupport — S8 decision tab, ONE section for both AI proposals
// (ADR-0118, boundary #2): "채택할 케이스" (adoption recommendation) and
// "게이트 판단" (gate brief). Proposals only; the person records the decision.
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import { useAuth } from "../lib/auth-client.tsx";
import { canWriteProject } from "../lib/project-write-access.ts";
import { renderMarkers } from "../lib/markers.ts";
import { GateBriefBody, type GateBriefData } from "./GateDecisionPanel.tsx";

export interface AdoptionReco {
  source: "llm" | "synthesis";
  provider: string | null;
  note: string | null;
  manifest: string[];
  recommendation: {
    recommended_model_id: string | null;
    rationale_draft: string;
    what_would_change: string | null;
    key_evidence: string[];
    cautions: string[];
  };
}

const CAP = "text-[length:var(--fs-caption)]";

/** Adoption recommendation body — display only. AI draft strings can carry marker
 *  tokens (`[[needs_verification]]`, ...); renderMarkers turns them into localized
 *  marker chips while the stored draft text stays untouched. */
export function AdoptionRecoBody({ reco, cases }: { reco: AdoptionReco; cases: Array<{ id: string; name: string }> }) {
  const tr = useTranslations("components.aiJudgementSupport");
  const trRoot = useTranslations();
  return (
    <>
      <p className="mb-1 flex flex-wrap items-center gap-1">
        <span className={`status-chip ${reco.source === "llm" ? "status-in-progress" : "status-not-started"}`}>
          {reco.source === "llm" ? `${tr("recoLlm")}${reco.provider ? ` · ${reco.provider}` : ""}` : tr("recoFallback")}
        </span>
        {reco.recommendation.recommended_model_id && (
          <span className="status-chip status-green">
            {tr("recoRecommended")}{" "}
            {cases.find((c) => c.id === reco.recommendation.recommended_model_id)?.name ??
              reco.recommendation.recommended_model_id}
          </span>
        )}
      </p>
      {reco.note && <p className={`${CAP} text-[color:var(--muted-fg)] mb-1`}>{renderMarkers(reco.note, trRoot)}</p>}
      {reco.recommendation.rationale_draft && (
        <p className={`${CAP} mb-1`}>
          <span className="font-semibold">{tr("rationaleDraft")}</span>{" "}
          {renderMarkers(reco.recommendation.rationale_draft, trRoot)}
        </p>
      )}
      {reco.recommendation.what_would_change && (
        <p className={`${CAP} mb-1`}>
          <span className="font-semibold">{tr("whatWouldChange")}</span>{" "}
          {renderMarkers(reco.recommendation.what_would_change, trRoot)}
        </p>
      )}
      {reco.recommendation.cautions.length > 0 && (
        <p className={`${CAP} text-[color:var(--amber-fg, var(--accent))] mb-1`}>
          ⚠ {renderMarkers(reco.recommendation.cautions.join(" / "), trRoot)}
        </p>
      )}
      <p className={`${CAP} text-[color:var(--muted-fg)] mb-0`}>
        {tr("manifest")} {reco.manifest.join(" · ")}
      </p>
    </>
  );
}

export function AiJudgementSupport({
  projectId,
  gate = "fs",
  cases,
  canAct,
  onApplyRationale,
}: {
  projectId: string;
  gate?: string;
  cases: Array<{ id: string; name: string }>;
  canAct: boolean;
  onApplyRationale: (text: string) => void;
}) {
  const tr = useTranslations("components.aiJudgementSupport");
  const { me } = useAuth();
  const canBrief = canWriteProject(me?.role);
  const [reco, setReco] = useState<AdoptionReco | null>(null);
  const [recoLoading, setRecoLoading] = useState(false);
  const [recoError, setRecoError] = useState<string | null>(null);
  const [brief, setBrief] = useState<GateBriefData | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: projectId is the reset trigger for a project switch; the effect clears state and does not read it
  useEffect(() => {
    setReco(null);
    setRecoError(null);
    setBrief(null);
    setBriefError(null);
  }, [projectId]);

  const busy = recoLoading || briefLoading;
  const generated = !!reco || !!brief || !!recoError || !!briefError;
  if (!canAct && !canBrief) return null;

  const id = encodeURIComponent(projectId);
  async function generateReco() {
    setRecoLoading(true);
    setRecoError(null);
    try {
      const r = await api.post<AdoptionReco>(`/api/projects/${id}/business-case/adoption-recommendation`, {});
      setReco(r.data);
    } catch (err) {
      setRecoError(err instanceof Error ? err.message : tr("recoFailed"));
    } finally {
      setRecoLoading(false);
    }
  }
  async function generateBrief() {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const r = await api.post<GateBriefData>(`/api/projects/${id}/gate-brief`, { gate });
      setBrief(r.data);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : tr("briefFailed"));
    } finally {
      setBriefLoading(false);
    }
  }
  // Adoption recommendation first, then the gate brief (the two are independent; one failing never hides the other).
  async function generateAll() {
    if (busy) return;
    if (canAct) await generateReco();
    if (canBrief) await generateBrief();
  }

  return (
    <section className="market-section sizing-step mt-3" aria-label={tr("sectionAria")}>
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">{tr("heading")}</h3>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void generateAll()}>
          {busy ? tr("generating") : generated ? tr("regenerate") : tr("generate")}
        </button>
        <span className={`${CAP} text-[color:var(--muted-fg)]`}>{tr("disclaimer")}</span>
      </div>

      {canAct && (
        <section className="border border-[color:var(--border)] rounded-lg px-3 py-2 mb-2" aria-label={tr("recoAria")}>
          <h4 className="font-semibold text-[length:var(--fs-body)] mt-0 mb-1">{tr("recoHeading")}</h4>
          {recoError && (
            <p role="alert" className={`${CAP} text-[color:var(--red-fg)] mb-1`}>
              {recoError}
            </p>
          )}
          {recoLoading && <p className={`${CAP} text-[color:var(--muted-fg)] mb-0`}>{tr("recoLoading")}</p>}
          {!reco && !recoLoading && !recoError && (
            <p className={`${CAP} text-[color:var(--muted-fg)] mb-0`}>{tr("recoIntro")}</p>
          )}
          {reco && <AdoptionRecoBody reco={reco} cases={cases} />}
        </section>
      )}

      {canBrief && (
        <section className="border border-[color:var(--border)] rounded-lg px-3 py-2" aria-label={tr("gateAria")}>
          <h4 className="font-semibold text-[length:var(--fs-body)] mt-0 mb-1">{tr("gateHeading")}</h4>
          {briefError && (
            <p role="alert" className={`${CAP} text-[color:var(--red-fg)] mb-1`}>
              {briefError}
            </p>
          )}
          {briefLoading && <p className={`${CAP} text-[color:var(--muted-fg)] mb-0`}>{tr("briefLoading")}</p>}
          {!brief && !briefLoading && !briefError && (
            <p className={`${CAP} text-[color:var(--muted-fg)] mb-0`}>{tr("briefIntro")}</p>
          )}
          {brief && (
            <GateBriefBody briefData={brief} currentGate={gate} onApply={onApplyRationale} projectId={projectId} />
          )}
        </section>
      )}
    </section>
  );
}
