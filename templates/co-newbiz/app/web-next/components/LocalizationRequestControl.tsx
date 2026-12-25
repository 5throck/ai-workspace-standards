"use client";

// Shared explicit translation request control (design
// 2026-12-21-localization-request-workflow §3). Reads the additive
// `_localization.request` metadata, is visible only to analysts with the
// business write role, calls POST /api/localization/requests on click (never
// on render), and polls the read-only status route while a job is queued or
// running. The server route remains the authorization authority.
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { api, ApiError } from "../lib/api.ts";
import { useOptionalAuth } from "../lib/auth-client.tsx";
import { canWriteBusiness } from "../lib/project-write-access.ts";

export interface LocalizationRequestLike {
  entityType: string;
  entityId: string;
  locale: string;
  fields: string[];
  state: "idle" | "queued" | "running" | "succeeded" | "failed";
  jobId: string | null;
  updatedAt: string | null;
  errorCode: string | null;
}

export interface LocalizationRequestControlProps {
  request?: LocalizationRequestLike | null;
  /** Test/static-render override; omitted in the app so role comes from auth. */
  canRequestOverride?: boolean;
  pollMs?: number;
  maxPolls?: number;
  onSettled?: () => void;
  className?: string;
}

type RequestState = LocalizationRequestLike["state"];

export function LocalizationRequestControl({
  request,
  canRequestOverride,
  pollMs = 4_000,
  maxPolls = 75,
  onSettled,
  className,
}: LocalizationRequestControlProps) {
  const t = useTranslations("common.localeFallback");
  const te = useTranslations("errors.codes");
  const auth = useOptionalAuth();
  const canRequest = canRequestOverride ?? canWriteBusiness(auth?.me?.role);
  const [state, setState] = useState<RequestState>(request?.state ?? "idle");
  const [jobId, setJobId] = useState<string | null>(request?.jobId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(request?.errorCode ?? null);
  const [budgetExhausted, setBudgetExhausted] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const settledRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  const pollsRef = useRef(0);
  const requestEntityType = request?.entityType ?? null;
  const requestEntityId = request?.entityId ?? null;
  const requestLocale = request?.locale ?? null;

  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    setState(request?.state ?? "idle");
    setJobId(request?.jobId ?? null);
    setErrorCode(request?.errorCode ?? null);
    setTimedOut(false);
  }, [request?.state, request?.jobId, request?.errorCode]);

  const pollResetKey = `${state}|${requestEntityType ?? ""}|${requestEntityId ?? ""}|${requestLocale ?? ""}`;
  useEffect(() => {
    void pollResetKey;
    pollsRef.current = 0;
  }, [pollResetKey]);

  useEffect(() => {
    if (state !== "queued" && state !== "running") return;
    if (!requestEntityType || !requestEntityId || !requestLocale) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (!alive) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        timer = setTimeout(() => void tick(), pollMs);
        return;
      }
      try {
        const res = await api.get<{
          state: RequestState;
          jobId: string | null;
          updatedAt: string | null;
          pendingFields: number;
          errorCode: string | null;
          budgetExhausted: boolean;
        }>(
          `/api/localization/requests/status?entity_type=${encodeURIComponent(requestEntityType)}&entity_id=${encodeURIComponent(requestEntityId)}&locale=${encodeURIComponent(requestLocale)}`,
        );
        if (!alive) return;
        setState(res.data.state);
        setJobId(res.data.jobId);
        setErrorCode(res.data.errorCode ?? null);
        setBudgetExhausted(Boolean(res.data.budgetExhausted));
        if (res.data.state === "succeeded") {
          if (!settledRef.current) {
            settledRef.current = true;
            if (onSettledRef.current) onSettledRef.current();
            else if (typeof window !== "undefined") window.location.reload();
          }
          return;
        }
        if (res.data.state === "failed") {
          // The errorCode state is rendered through errors.codes (failureLabel)
          // so a generic error text must not override it.
          setError(null);
          return;
        }
      } catch {
        /* transient status read failure — keep polling until the bounded cap */
      }
      pollsRef.current += 1;
      if (!alive) return;
      if (pollsRef.current >= maxPolls) {
        setTimedOut(true);
        return;
      }
      timer = setTimeout(() => void tick(), pollMs);
    };
    timer = setTimeout(() => void tick(), pollMs);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [state, requestEntityType, requestEntityId, requestLocale, pollMs, maxPolls]);

  if (!request || request.fields.length === 0 || !canRequest) return null;

  const requestTranslation = async () => {
    if (busy || state === "queued" || state === "running") return;
    setBusy(true);
    setError(null);
    setTimedOut(false);
    settledRef.current = false;
    try {
      const res = await api.post<{
        status: string;
        jobId: string | null;
      }>("/api/localization/requests", {
        entity_type: request.entityType,
        entity_id: request.entityId,
        locale: request.locale,
        fields: request.fields,
      });
      if (res.data.status === "up_to_date") {
        setState("succeeded");
        setJobId(null);
        if (onSettledRef.current) onSettledRef.current();
      } else {
        setState(res.data.status === "running" ? "running" : "queued");
        setJobId(res.data.jobId);
        setError(null);
        setErrorCode(null);
      }
    } catch (err) {
      if (err instanceof ApiError) setErrorCode(err.code);
      setError(err instanceof Error && err.message ? err.message : t("translationRequestFailed"));
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || state === "queued" || state === "running" || timedOut;
  const label = timedOut
    ? t("refreshToCheckStatus")
    : busy
      ? t("requestingTranslation")
      : state === "queued"
        ? t("translationQueued")
        : state === "running"
          ? t("translationInProgress")
          : state === "failed"
            ? t("retryTranslation")
            : t("requestTranslation");
  const failureLabel =
    state === "failed" && errorCode
      ? te.has(errorCode as never)
        ? String(te(errorCode as never))
        : t("translationFailed")
      : null;
  const statusText =
    error ??
    failureLabel ??
    (state === "queued"
      ? budgetExhausted
        ? t("translationBudgetExhausted")
        : t("translationQueued")
      : state === "running"
        ? t("translationInProgress")
        : "");

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`.trim()}>
      <button
        type="button"
        className="btn-ghost btn-sm"
        data-testid="localization-request-button"
        data-request-state={state}
        data-request-job-id={jobId ?? ""}
        disabled={disabled}
        onClick={() => void requestTranslation()}
      >
        {label}
      </button>
      {statusText && (
        <span
          role="status"
          aria-live="polite"
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="localization-request-status"
        >
          {statusText}
        </span>
      )}
    </span>
  );
}
