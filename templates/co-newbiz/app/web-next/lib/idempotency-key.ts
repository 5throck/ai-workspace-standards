// Client side of the optional `Idempotency-Key` header (ADR-0209, design
// 2026-12-09-server-side-idempotency-design D7). One key per form state: the same
// values reuse the key (a retry after a lost response is replayed by the server),
// any changed value gets a fresh key. No automatic retry lives here.

export const IDEMPOTENCY_HEADER = "Idempotency-Key";

export interface IdempotencySlot {
  /** Stored key when the payload equals the stored fingerprint, else a new key (which is then stored). */
  keyFor(payload: unknown): string;
  /** Forget the key (the next keyFor generates a new one). */
  settle(): void;
}

/** JSON with sorted object keys, so key order in the payload never changes the fingerprint. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** crypto.randomUUID() is 36 chars of [0-9a-f-], inside the server's ^[A-Za-z0-9_-]{16,128}$. */
export function createIdempotencySlot(generate: () => string = () => crypto.randomUUID()): IdempotencySlot {
  let stored: { fingerprint: string; key: string } | null = null;
  return {
    keyFor(payload) {
      const fingerprint = canonicalJson(payload);
      if (stored && stored.fingerprint === fingerprint) return stored.key;
      stored = { fingerprint, key: generate() };
      return stored.key;
    },
    settle() {
      stored = null;
    },
  };
}

export interface FailureLike {
  status?: unknown;
  code?: unknown;
}

/**
 * Whether the key is spent after a failed request (design D7): 409 (duplicate_link,
 * idempotency_resource_gone) and 422 clear it; network errors, invalid_response, 5xx
 * and 400 keep it because the request may have committed or was never stored.
 */
export function shouldSettleAfterFailure(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const status = (err as FailureLike).status;
  return status === 409 || status === 422;
}

export type SubmitOutcome = "created" | "replayed";

/** 200 with `meta.idempotent_replay: true` is a replay; any other success is a first create. */
export function outcomeOfSuccess(meta: Record<string, unknown> | undefined): SubmitOutcome {
  return meta?.idempotent_replay === true ? "replayed" : "created";
}

export type FailureFeedbackKind = "info" | "error";

/** duplicate_link is informational (the record exists, the person's intent is met); everything else is an error. */
export function feedbackKindOfFailure(err: unknown): FailureFeedbackKind {
  if (typeof err === "object" && err !== null && (err as FailureLike).code === "duplicate_link") return "info";
  return "error";
}

// ---- Link-form failure feedback (design 2026-12-09-duplicate-link-feedback-design) ----

export interface LinkFailureInput {
  code?: unknown;
  /** ApiError.details; `existing_link_id` is set on a 409 duplicate_link. */
  details?: Record<string, unknown> | null;
  typedFrom: string;
  typedTo: string;
}
export interface LinkRowNames {
  id: string;
  from_industry_ko: string;
  to_industry_ko: string;
}
export interface BindingNames {
  industry_id: string;
  industry_name: string | null;
}

export interface LinkFailureDescriptor {
  kind: FailureFeedbackKind;
  /** Key in pages.projects.proxyChain. */
  textKey:
    | "linkDuplicateNamed"
    | "linkDuplicateUnnamed"
    | "linkGoneNothingStored"
    | "linkCreateFailed"
    | "linkSupersededReload"
    | "linkRevisionUnchanged"
    | "linkReasonRequired"
    | "linkNotFound"
    | "linkEdgeImmutable";
  params: { from: string; to: string } | Record<string, never>;
  /** Only the generic fallback: render the server/client error message when one exists. */
  useErrorMessage: boolean;
  /** Set only when the existing row is in the loaded list (else no "show existing link" control). */
  existingLinkId: string | null;
  /** Set on link_superseded: the live row on the same edge (null when the edge was retired). */
  currentLinkId: string | null;
}

/** Revise / retire failures (ADR-0210): each has its own text; none is informational. */
const SUPERSEDE_TEXT_KEY = {
  link_superseded: "linkSupersededReload",
  revision_unchanged: "linkRevisionUnchanged",
  supersede_reason_required: "linkReasonRequired",
  link_not_found: "linkNotFound",
  edge_immutable: "linkEdgeImmutable",
} as const;

/** Naming order: matched list row, then bound-industry names for the typed ids, then the typed ids. */
export function describeLinkFailure(
  failure: LinkFailureInput,
  ctx: { links: readonly LinkRowNames[]; bindings: readonly BindingNames[] },
): LinkFailureDescriptor {
  if (failure.code === "idempotency_resource_gone") {
    return {
      kind: "error",
      textKey: "linkGoneNothingStored",
      params: {},
      useErrorMessage: false,
      existingLinkId: null,
      currentLinkId: null,
    };
  }
  if (typeof failure.code === "string" && failure.code in SUPERSEDE_TEXT_KEY) {
    const cur = failure.details?.current_link_id;
    return {
      kind: "error",
      textKey: SUPERSEDE_TEXT_KEY[failure.code as keyof typeof SUPERSEDE_TEXT_KEY],
      params: {},
      useErrorMessage: false,
      existingLinkId: null,
      currentLinkId: failure.code === "link_superseded" && typeof cur === "string" && cur ? cur : null,
    };
  }
  if (failure.code !== "duplicate_link") {
    return {
      kind: "error",
      textKey: "linkCreateFailed",
      params: {},
      useErrorMessage: true,
      existingLinkId: null,
      currentLinkId: null,
    };
  }
  const rawId = failure.details?.existing_link_id;
  const wantedId = typeof rawId === "string" && rawId ? rawId : null;
  const row = wantedId ? ctx.links.find((l) => l.id === wantedId) : undefined;
  if (row) {
    return {
      kind: "info",
      textKey: "linkDuplicateNamed",
      params: { from: row.from_industry_ko, to: row.to_industry_ko },
      useErrorMessage: false,
      existingLinkId: row.id,
      currentLinkId: null,
    };
  }
  const nameOf = (id: string) => ctx.bindings.find((b) => b.industry_id === id)?.industry_name || id;
  if (!failure.typedFrom && !failure.typedTo) {
    return {
      kind: "info",
      textKey: "linkDuplicateUnnamed",
      params: {},
      useErrorMessage: false,
      existingLinkId: null,
      currentLinkId: null,
    };
  }
  return {
    kind: "info",
    textKey: "linkDuplicateNamed",
    params: { from: nameOf(failure.typedFrom), to: nameOf(failure.typedTo) },
    useErrorMessage: false,
    existingLinkId: null,
    currentLinkId: null,
  };
}
