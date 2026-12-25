"use client";

// Split from components/admin/AdminConsole.tsx (Wave U-3 decomposition); behavior unchanged.
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import { useLocale, useTranslations } from "next-intl";
import { formatInteger } from "../../../lib/format.ts";
import { useState, type FormEvent } from "react";
import { api, ApiError, type ScheduleJobCreate, type ScheduleJobRow } from "../../../lib/api.ts";
import { useToast } from "../../ui.tsx";
import type { useAdminData } from "./useAdminData.ts";

/** PATCH /api/admin/schedule-jobs/[jobKey] body — partial update, the design (§4.3) canonical surface. */
export interface ScheduleJobUpdate {
  cron_expr?: string;
  timeout_sec?: number;
  max_retries?: number;
}

export function useAdminActions(prev: ReturnType<typeof useAdminData>) {
  const t = useTranslations("admin.actions");
  const locale = useLocale();
  const { toast } = useToast();
  const {
    setNotice,
    setError,
    confirm,
    setUsers,
    setNoticePinned,
    jobs,
    setJobs,
    setRetentionFormError,
    setRetentionNotice,
    months,
    tableKey,
    basis,
    setTableKey,
    setBasis,
    setMonths,
    setRetention,
    setDbOverview,
    preview,
    dbOverview,
  } = prev;

  const { panelRef: secretModalPanelRef, onKeyDown: secretModalKeyDown } = useModalFocus(() => setIssuedSecret(null));

  // ── API 토큰 관리 (사용자별) ──
  const [tokenPanelUser, setTokenPanelUser] = useState<string | null>(null);
  const [userTokens, setUserTokens] = useState<
    Record<
      string,
      Array<{
        id: string;
        label: string;
        scopes: string;
        created_at: string;
        last_used_at: string | null;
        revoked_at: string | null;
      }>
    >
  >({});
  const [showCreateUser, setShowCreateUser] = useState(false);
  // 발급된 비밀 정보(토큰·임시 비밀번호) 1회 확인 모달 — 닫으면 영구 소멸
  const [resettingUser, setResettingUser] = useState<string | null>(null);
  const [issuedSecret, setIssuedSecret] = useState<{ kind: string; value: string; detail: string } | null>(null);

  function loadUserTokens(userId: string) {
    api
      .get<
        Array<{
          id: string;
          label: string;
          scopes: string;
          created_at: string;
          last_used_at: string | null;
          revoked_at: string | null;
        }>
      >(`/api/admin/users/${encodeURIComponent(userId)}/tokens`)
      .then((r) => setUserTokens((prev) => ({ ...prev, [userId]: r.data })))
      .catch((e) => setNotice(e instanceof Error ? e.message : t("tokenListFailed")));
  }

  function toggleTokenPanel(userId: string) {
    const next = tokenPanelUser === userId ? null : userId;
    setTokenPanelUser(next);
    if (next) loadUserTokens(next);
  }

  // On-behalf token issuance was removed with the route's POST seam (E2,
  // design 2026-11-11-owner-decisions-intake-batch §4.2): admins keep list +
  // revoke, lose minting.

  function revokeUserToken(userId: string, tokenId: string) {
    confirm(
      t("revokeTokenTitle"),
      async () => {
        try {
          await api.delete(
            `/api/admin/users/${encodeURIComponent(userId)}/tokens?tokenId=${encodeURIComponent(tokenId)}`,
          );
          loadUserTokens(userId);
        } catch (err) {
          setError(err instanceof Error ? err.message : t("tokenRevokeFailed"));
        }
      },
      { body: t("revokeTokenBody"), confirmLabel: t("revokeLabel") },
    );
  }

  async function setRole(userId: string, role: string) {
    setError(null);
    try {
      await api.put(`/api/admin/users/${encodeURIComponent(userId)}`, { action: "set_role", role });
      setUsers(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("roleChangeFailed"));
      setUsers(null);
    }
  }

  function userAction(userId: string, action: "delete" | "reset_password" | "disable" | "enable") {
    if (action === "delete") {
      confirm(
        t("deleteAccountTitle", { user: userId }),
        async () => {
          setNotice(null);
          try {
            await api.put(`/api/admin/users/${userId}`, { action: "delete" });
            setNotice(t("deleteAccountDone", { user: userId }));
            setUsers(null);
          } catch (err) {
            setNotice(err instanceof Error ? err.message : t("actionFailed"));
          }
        },
        { body: t("deleteAccountBody") },
      );
      return;
    }
    void resetPassword(userId);
  }

  async function resetPassword(userId: string) {
    // One reset at a time: every reset invalidates the previous temporary
    // password, so a double click would silently void the one just shown.
    if (resettingUser) return;
    setResettingUser(userId);
    setNotice(null);
    try {
      const res = await api.put<{ temporary_password: string }>(`/api/admin/users/${userId}`, {
        action: "reset_password",
      });
      setNoticePinned(true);
      setIssuedSecret({
        kind: t("tempPasswordKind", { user: userId }),
        value: res.data.temporary_password,
        detail: t("tempPasswordDetail"),
      });
      setUsers(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : t("actionFailed"));
    } finally {
      setResettingUser(null);
    }
  }

  // Optimistic enable/disable: flip locally, revert to the pre-toggle
  // snapshot when the server rejects (admin-only is already enforced
  // server-side, so a failure here is a real failure, not a permissions UI).
  // Migrated from the legacy PUT toggle to PATCH {enabled} (design
  // 2026-10-29-scheduled-jobs-design §4.3); the backend keeps PUT byte-compatible
  // but the UI no longer relies on it.
  async function toggleJob(jobKey: string, next: boolean) {
    const snapshot = jobs;
    setJobs((rows) => rows?.map((j) => (j.job_key === jobKey ? { ...j, enabled: next ? 1 : 0 } : j)) ?? rows);
    try {
      await api.patch(`/api/admin/schedule-jobs/${encodeURIComponent(jobKey)}`, { enabled: next });
    } catch (err) {
      setJobs(snapshot);
      setError(err instanceof Error ? err.message : t("jobToggleFailed"));
    }
  }

  // PATCH the editable fields (cron_expr / timeout_sec / max_retries — the
  // dialog never sends `enabled`; enabling is the separate toggle action).
  // Success toasts (ADR-0121 mutation-outcome queue) and re-fetches the rows;
  // a 400 resolves { ok: false, error } with the server message so the dialog
  // can keep it inline next to the field (and the toast repeats it).
  async function saveJob(jobKey: string, payload: ScheduleJobUpdate): Promise<{ ok: boolean; error?: string }> {
    try {
      await api.patch<ScheduleJobRow>(`/api/admin/schedule-jobs/${encodeURIComponent(jobKey)}`, payload);
      toast(t("jobSavedNotice", { job: jobKey }));
      setJobs(null); // re-fetch through the section effect
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : t("jobSaveFailed");
      toast(message, "alert");
      return { ok: false, error: message };
    }
  }

  // Empty-state seed ("기본 작업 등록", design §4.3): POST the idempotent seed
  // endpoint after confirmation — it only inserts missing keys and never
  // touches existing rows, so a confirm is courtesy, not protection.
  function seedJobs() {
    confirm(
      t("jobSeedTitle"),
      async () => {
        try {
          await api.post("/api/admin/schedule-jobs/seed");
          toast(t("jobSeedDone"));
          setJobs(null);
        } catch (err) {
          toast(err instanceof Error ? err.message : t("jobSeedFailed"), "alert");
        }
      },
      { body: t("jobSeedBody"), confirmLabel: t("jobSeedLabel") },
    );
  }

  // POST create (ADR-0189 P7, §4.2 "New job"): the payload never carries `enabled` — created
  // rows start disabled (server default, the D3 posture); enabling is the separate toggle.
  // A 400/409 resolves { ok: false, error, code } so the create dialog can render the field
  // error inline (unregistered_handler / job_key_exists → the key field; invalid_cron /
  // cron_too_frequent → the cron field); errors.codes localization already happened at the
  // ApiError choke point.
  async function createJob(payload: ScheduleJobCreate): Promise<{ ok: boolean; error?: string; code?: string }> {
    try {
      await api.post<ScheduleJobRow>("/api/admin/schedule-jobs", payload);
      toast(t("jobCreatedNotice", { job: payload.job_key }));
      setJobs(null); // re-fetch through the section effect
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : t("jobCreateFailed");
      toast(message, "alert");
      return { ok: false, error: message, code: err instanceof ApiError ? err.code : "unknown_error" };
    }
  }

  async function persistRetention(monthsValue: number) {
    try {
      await api.post("/api/admin/retention", {
        table_key: tableKey.trim(),
        basis: basis.trim(),
        retention_months: monthsValue,
      });
      setRetentionNotice(t("savedNotice", { table: tableKey.trim() }));
      setTableKey("");
      setBasis("");
      setMonths("");
      setRetention(null); // re-fetch through the section effect
      setDbOverview(null);
    } catch (err) {
      setRetentionFormError(err instanceof ApiError ? err.message : t("saveFailed"));
    }
  }

  function saveRetention(e: FormEvent) {
    e.preventDefault();
    setRetentionFormError(null);
    setRetentionNotice(null);
    const monthsValue = Number(months);
    if (!tableKey.trim() || !basis.trim()) {
      setRetentionFormError(t("errTableKeyBasis"));
      return;
    }
    if (months.trim() === "" || !Number.isInteger(monthsValue) || monthsValue < 0) {
      setRetentionFormError(t("errMonthsInteger"));
      return;
    }
    const handling = dbOverview?.tables.find((x) => x.table === tableKey.trim())?.handling;
    if (handling === "archive_then_delete" || handling === "delete_only") {
      // Irreversible once the scheduled job runs — state the count and require confirmation.
      const count = preview.state === "ready" && preview.count !== null ? formatInteger(preview.count, locale) : "?";
      confirm(
        t("retentionDeleteConfirmTitle", { table: tableKey.trim() }),
        () => {
          void persistRetention(monthsValue);
        },
        {
          body: t("retentionDeleteConfirmBody", { count: count, months: monthsValue }),
          confirmLabel: t("retentionDeleteConfirmLabel"),
        },
      );
      return;
    }
    void persistRetention(monthsValue);
  }

  function removeRetentionPolicy(key: string) {
    confirm(
      t("retentionRemoveTitle", { table: key }),
      () => {
        void (async () => {
          setRetentionFormError(null);
          setRetentionNotice(null);
          try {
            await api.delete(`/api/admin/retention/${encodeURIComponent(key)}`);
            setRetentionNotice(t("retentionRemovedNotice", { table: key }));
            setRetention(null);
            setDbOverview(null);
          } catch (err) {
            setRetentionFormError(err instanceof ApiError ? err.message : t("retentionRemoveFailed"));
          }
        })();
      },
      { body: t("retentionRemoveBody") },
    );
  }
  return {
    resettingUser,
    issuedSecret,
    secretModalKeyDown,
    secretModalPanelRef,
    setIssuedSecret,
    showCreateUser,
    setShowCreateUser,
    setRole,
    userAction,
    toggleTokenPanel,
    tokenPanelUser,
    userTokens,
    revokeUserToken,
    toggleJob,
    saveJob,
    seedJobs,
    createJob,
    saveRetention,
    removeRetentionPolicy,
  };
}

export type AdminConsoleState = ReturnType<typeof useAdminData> & ReturnType<typeof useAdminActions>;
