"use client";

// 과거 학습 코퍼스 패널 (2026-10-21, ADR-0150 기준 6) — S1 시장분석·S2 기회 발굴
// 화면에서 kill_with_learning_captured 결정의 학습 내용을 참고로 보여준다.
// 표시 전용: 기본률(base rate) 조정 판단은 risk-officer/사람의 몫이며, 이 패널은
// 그 판단의 재료(코퍼스)를 S1/S2에 가져다 놓는다. 비멤버에게는 프로젝트 식별이
// 가려지고 학습 문장만 보인다.
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";

interface LearningRow {
  project_id: string | null;
  project_no: string | null;
  name: string | null;
  track: string | null;
  review_cycle: string;
  decided_at: string;
  rationale: string;
  learning_capture: string;
}
interface Corpus {
  rows: LearningRow[];
  by_track: Array<{ track: string | null; kills: number }>;
  total: number;
}

const TRACK_LABEL: Record<string, string> = { greenfield: "Green Field", brownfield: "Brown Field" };

export function LearningCorpusPanel({ track, limit = 5 }: { track?: string | null; limit?: number }) {
  const t = useTranslations("components.learningCorpusPanel");
  const [corpus, setCorpus] = useState<Corpus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ limit: String(limit) });
    if (track) qs.set("track", track);
    api
      .get<Corpus>(`/api/portfolio/learnings?${qs.toString()}`)
      .then((r) => {
        if (alive) setCorpus(r.data);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [track, limit]);

  if (failed || !corpus || corpus.total === 0) return null;

  return (
    <details className="card mt-2" data-testid="learning-corpus">
      <summary className="cursor-pointer text-[length:var(--fs-caption)]">
        <span className="status-chip status-not-started mr-1">{t("count", { total: corpus.total })}</span>
        {t("body", {
          breakdown: corpus.by_track
            .map((row) => `${TRACK_LABEL[row.track ?? ""] ?? row.track ?? t("unclassified")} ${row.kills}`)
            .join(" · "),
        })}
      </summary>
      <ul className="sizing-note-list mt-1">
        {corpus.rows.map((r) => (
          <li key={`${r.project_id ?? "anon"}-${r.review_cycle}-${r.decided_at}`}>
            <strong>{r.name ?? t("privateName")}</strong>
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] ml-1">
              {TRACK_LABEL[r.track ?? ""] ?? r.track ?? ""} · {r.review_cycle} · {r.decided_at.slice(0, 10)}
            </span>
            <span className="block text-[length:var(--fs-caption)]">{r.learning_capture}</span>
          </li>
        ))}
      </ul>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]" style={{ marginBottom: 0 }}>
        {t("note")}
      </p>
    </details>
  );
}
