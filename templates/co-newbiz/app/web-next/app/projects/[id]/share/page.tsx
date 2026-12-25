"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { StageTabs } from "../../../../components/StageTabs.tsx";
import { useTranslations } from "next-intl";
import { api } from "../../../../lib/api.ts";
import { ColGroup, PageState, useToast } from "../../../../components/ui.tsx";

// 공유 링크 6열 — 자료 제목·수신자가 긴 텍스트라 table-scroll 안에서 고정 비율 유지.
const SHARE_COL_PCT = [26, 20, 12, 10, 18, 14] as const;
import { useAuth } from "../../../../lib/auth-client.tsx";
import { canWriteProject } from "../../../../lib/project-write-access.ts";

// 외부 안전 공유 (ADR-0123 #4) — 만료·워터마크·열람 기록이 있는 스냅샷 링크
// 관리. UI는 security-engineer 설계 승인 후 확정된다 (현재 계약 계층 위 UI).
interface Link {
  id: string;
  title: string;
  recipient: string;
  expires_at: string;
  revoked_at: string | null;
  access_count: number;
}

// 데이터 프로토콜 값(저장 payload 기본 노트) — UI 문자열이 아니므로 카탈로그로 옮기지 않는다.
const PAYLOAD_DEFAULT_NOTE = "요약 스냅샷";

function ShareView() {
  const t = useTranslations("pages.projects.share");
  const tc = useTranslations("common");
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { me } = useAuth();
  const canAct = canWriteProject(me?.role);
  const [rows, setRows] = useState<Link[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", recipient: "", expires_in_days: "7", payload: "" });
  const [busy, setBusy] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: load is keyed on id; tc only feeds the error text — adding the translator would recreate load and refetch on translator identity churn
  const load = useCallback(() => {
    api
      .get<{ links: Link[] }>(`/api/projects/${encodeURIComponent(id)}/share-links`)
      .then((r) => setRows(r.data.links))
      .catch((e) => setError(e instanceof Error ? e.message : tc("errors.loadFailed")));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api.post(`/api/projects/${encodeURIComponent(id)}/share-links`, {
        title: form.title.trim(),
        recipient: form.recipient.trim(),
        expires_in_days: Number(form.expires_in_days) || 7,
        payload: { note: form.payload.trim() || PAYLOAD_DEFAULT_NOTE },
      });
      toast(t("created"));
      setForm({ ...form, title: "", recipient: "", payload: "" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("createFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(linkId: string) {
    try {
      await api.delete(`/api/projects/${encodeURIComponent(id)}/share-links?link_id=${linkId}`);
      toast(t("revokedToast"));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("revokeFailed"));
    }
  }

  return (
    <main>
      <StageTabs projectId={id} />
      <h1>
        {t("heading")} <span className="status-chip status-amber">{t("approvalChip")}</span>
      </h1>
      <p className="objective">{t("objective")}</p>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      <section className="market-section" aria-label={t("tableAria")}>
        {rows === null ? (
          <PageState state="loading" />
        ) : rows.length === 0 ? (
          <PageState state="empty" emptyText={t("empty")} />
        ) : (
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
          // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table table-fixed-pct tmin-48" aria-label={t("tableAria")}>
              <caption className="sr-only">{t("tableAria")}</caption>
              <ColGroup widths={SHARE_COL_PCT} />
              <thead>
                <tr>
                  <th>{t("thDoc")}</th>
                  <th>{t("thRecipient")}</th>
                  <th>{t("thExpires")}</th>
                  <th className="col-num">{t("thAccess")}</th>
                  <th>{tc("status")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold cell-truncate">{r.title}</td>
                    <td>{r.recipient}</td>
                    <td className="tabular-nums text-[length:var(--fs-caption)]">{r.expires_at.slice(0, 10)}</td>
                    <td className="col-num tabular-nums">{t("accessCell", { count: r.access_count })}</td>
                    <td>
                      {r.revoked_at ? (
                        <span className="status-chip status-gray">{t("chipRevoked")}</span>
                      ) : new Date(r.expires_at) > new Date() ? (
                        <span className="status-chip status-green">{t("chipActive")}</span>
                      ) : (
                        <span className="status-chip status-gray">{t("chipExpired")}</span>
                      )}
                    </td>
                    <td>
                      {canAct && !r.revoked_at && (
                        <button type="button" className="btn-danger btn-sm" onClick={() => revoke(r.id)}>
                          {t("revokeBtn")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {canAct && (
        <section className="market-section" aria-label={t("createHeading")}>
          <h2 className=" mb-2">{t("createHeading")}</h2>
          <form className="sizing-new-form" onSubmit={create}>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[length:var(--fs-caption)] flex-1 min-w-[12rem]">
                <span className="block mb-1">{t("lblTitle")}</span>
                <input
                  className="sizing-new-input w-full"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  required
                />
              </label>
              <label className="text-[length:var(--fs-caption)] flex-1 min-w-[10rem]">
                <span className="block mb-1">{t("lblRecipient")}</span>
                <input
                  className="sizing-new-input w-full"
                  value={form.recipient}
                  onChange={(e) => setForm({ ...form, recipient: e.target.value })}
                  required
                />
              </label>
              <label className="text-[length:var(--fs-caption)] w-[7rem]">
                <span className="block mb-1">{t("lblExpires")}</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  className="sizing-new-input sizing-new-input-sm"
                  value={form.expires_in_days}
                  onChange={(e) => setForm({ ...form, expires_in_days: e.target.value })}
                />
              </label>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? t("creating") : t("createBtn")}
              </button>
            </div>
            <label className="text-[length:var(--fs-caption)] block mt-2">
              <span className="block mb-1">{t("lblPayload")}</span>
              <input
                className="sizing-new-input w-full"
                value={form.payload}
                onChange={(e) => setForm({ ...form, payload: e.target.value })}
              />
            </label>
          </form>
        </section>
      )}
    </main>
  );
}

export default function SharePage() {
  return (
    <Suspense fallback={null}>
      <ShareView />
    </Suspense>
  );
}
