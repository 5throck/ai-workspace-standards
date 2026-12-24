// @version 1.0.0
/**
 * Analyst edits of an EXISTING company profile (ADR-0172 amendment 2026-10-15 (4)):
 *   - manual source entries ("출처 추가": optional URL, title, pasted excerpt) stored in dataSources.userSources;
 *   - field overrides of 산업 노출 / 강점 / 약점 / 사업 평가 with a required reason.
 * Every change is a NEW company_profile_version row (append-only; older versions stay) created_by the calling user with
 * source_ref "analyst_source" / "analyst_edit" and an audit entry under that user (no agent identity). Source changes never
 * rewrite profile text; field overrides mark the edited items "confirmed" in the verificationLedger.
 */
import { appendAudit } from "../../../db/lib/access-control.ts";
import type { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import { deriveIndustryLinkage, loadLatestProfile, type CompanyProfilePayload } from "./company-profile-pipeline.ts";
import { activeUserSources, hasUsableAnalystEvidence } from "./profile-analyst-sources.ts";
import { isNoResearchDegraded } from "./profile-degraded.ts";
import { isProseRef, type ProseValue } from "./localization/prose.ts";
import { catalogText } from "./localization/prose.ts";

const pe = (suffix: string, params: Record<string, string | number> = {}) =>
  catalogText("ko", `components.profileAnalystEdit.${suffix}`, params);
import { translateProseValue } from "./localization/server-prose.ts";
import { isAllowedUrlShape, stripControlChars, type UserSourceRecord } from "./safe-fetch-text.ts";

type Db = ReturnType<typeof getDb>;
type Subject = { kind: "member" | "company"; id: string };

export const MAX_EXCERPT_CHARS = 4000;
export const MAX_TITLE_CHARS = 200;
export const MAX_REASON_CHARS = 300;
const LIMITS = {
  industryExposure: { items: 12, chars: 100 },
  strengths: { items: 8, chars: 300 },
  weaknesses: { items: 8, chars: 300 },
  businessAssessment: { chars: 1500 },
} as const;

export class EditError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

const HTML_RE = /<\/?[a-z!][^>]*>/i;
function cleanText(v: unknown, field: string, max: number, required = false): string {
  if (v === undefined || v === null) {
    if (required) throw new EditError("invalid_field", `${field} is required.`);
    return "";
  }
  if (typeof v !== "string") throw new EditError("invalid_field", `${field} must be a string.`);
  const t = stripControlChars(v)
    .replace(/[ \t]+/g, " ")
    .trim();
  if (required && !t) throw new EditError("invalid_field", `${field} is required.`);
  if (t.length > max) throw new EditError("field_too_long", `${field} must be at most ${max} characters.`);
  if (HTML_RE.test(t)) throw new EditError("html_not_allowed", `${field} must not contain HTML.`);
  return t;
}

const columnOf = (s: Subject) => (s.kind === "member" ? "member_id" : "company_id");

function requireLatest(db: Db, subject: Subject): CompanyProfilePayload {
  const profile = loadLatestProfile(db, subject);
  if (!profile) throw new EditError("no_profile", "No profile yet — run the analysis first.", 404);
  return profile;
}

/** Stores a copy of the payload as the next version and audits the human action. Returns the new version number. */
function saveVersion(
  db: Db,
  subject: Subject,
  userId: string,
  profile: CompanyProfilePayload,
  sourceRef: "analyst_edit" | "analyst_source",
  auditAction: string,
): number {
  const col = columnOf(subject);
  const now = new Date().toISOString();
  let versionNo = 0;
  db.transaction(() => {
    versionNo =
      ((
        db.query(`SELECT MAX(version_no) m FROM company_profile_version WHERE ${col} = ?`).get(subject.id) as {
          m: number | null;
        }
      ).m ?? 0) + 1;
    db.run(
      `INSERT INTO company_profile_version (id, ${col}, version_no, payload, source_ref, created_by, created_at) VALUES (?,?,?,?,?,?,?)`,
      [
        ulid(),
        subject.id,
        versionNo,
        JSON.stringify({ methodology: "company-profile v3", schemaVersion: 3, profile }),
        sourceRef,
        userId,
        now,
      ],
    );
    // The audit entry names the action and target only — never the reason, excerpt or note text.
    appendAudit(db, { actor: userId, action: auditAction, target: `${subject.kind}:${subject.id}:v${versionNo}`, now });
  })();
  return versionNo;
}

/** Render a stored prose value (legacy string or ProseRef) for comparisons and
 * analyst-facing ledger text in the default locale. */
function proseText(v: ProseValue | null | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  return isProseRef(v) ? translateProseValue(v) : String(v);
}

function clone(profile: CompanyProfilePayload): CompanyProfilePayload {
  return JSON.parse(JSON.stringify(profile)) as CompanyProfilePayload;
}

function syncSourceViews(p: CompanyProfilePayload): void {
  const all = p.dataSources.userSources ?? [];
  const active = all.filter((x) => !x.removed);
  p.dataSources.userSourceCount = active.length;
  // researchSources: pipeline/search results stay; analyst entries are rebuilt from the active list.
  const others = p.researchSources.filter((x) => !x.provided);
  p.researchSources = [
    ...active.map((x) => ({
      title: x.title || x.url || pe("sourceTitle.analystInput"),
      url: x.url,
      snippet: x.manual
        ? pe("sourceTitle.direct")
        : x.status === "ok"
          ? pe("sourceTitle.provided")
          : x.status === "thin"
            ? pe("sourceTitle.providedThin")
            : pe("sourceTitle.providedFailed", { reason: x.reason ?? "" }),
      provided: true as const,
    })),
    ...others,
  ];
}

const labelOf = (x: UserSourceRecord) => x.url || x.title || x.id || "";

export interface ManualSourceInput {
  url?: unknown;
  title?: unknown;
  excerpt?: unknown;
}

function parseManual(input: ManualSourceInput): { url: string; title: string; excerpt: string } {
  const url = cleanText(input.url, pe("field.url"), 2000);
  if (url && !isAllowedUrlShape(url)) throw new EditError("invalid_source_urls", `Invalid URL: ${url.slice(0, 200)}`);
  const title = cleanText(input.title, pe("field.title"), MAX_TITLE_CHARS, true);
  const excerpt = cleanText(input.excerpt, pe("field.excerpt"), MAX_EXCERPT_CHARS, true);
  return { url, title, excerpt };
}

/** Manual source: no profile text change; the next regeneration uses it as [Un] evidence. */
export function addManualSource(
  db: Db,
  subject: Subject,
  userId: string,
  input: ManualSourceInput,
): { versionNo: number; source: UserSourceRecord } {
  const { url, title, excerpt } = parseManual(input);
  const profile = clone(requireLatest(db, subject));
  const list = profile.dataSources.userSources ?? [];
  if (list.filter((x) => !x.removed).length >= 8)
    throw new EditError("too_many_sources", "At most 8 analyst-supplied sources are allowed.");
  const source: UserSourceRecord = {
    url,
    title,
    fetched: true,
    charCount: excerpt.length,
    status: "ok",
    provided: true,
    manual: true,
    id: ulid(),
    addedBy: userId,
    addedAt: new Date().toISOString(),
    excerpt,
  };
  profile.dataSources.userSources = [...list, source];
  syncSourceViews(profile);
  return { versionNo: saveVersion(db, subject, userId, profile, "analyst_source", "profile.source.add"), source };
}

function findManual(profile: CompanyProfilePayload, sourceId: string): UserSourceRecord {
  const entry = (profile.dataSources.userSources ?? []).find((x) => x.id === sourceId && !x.removed);
  if (!entry) throw new EditError("source_not_found", "Source not found.", 404);
  // Pipeline-collected (fetched or searched) sources are never editable or removable by hand.
  if (!entry.manual)
    throw new EditError("source_not_editable", "Only directly-entered sources can be edited or deleted.", 403);
  return entry;
}

export function updateManualSource(
  db: Db,
  subject: Subject,
  userId: string,
  sourceId: string,
  input: ManualSourceInput,
): { versionNo: number } {
  const { url, title, excerpt } = parseManual(input);
  const profile = clone(requireLatest(db, subject));
  const entry = findManual(profile, sourceId);
  Object.assign(entry, { url, title, excerpt, charCount: excerpt.length });
  syncSourceViews(profile);
  return { versionNo: saveVersion(db, subject, userId, profile, "analyst_source", "profile.source.update") };
}

/** Soft remove (slot kept so [Un] numbers stay stable); ledger items confirmed by it fall back to needs_judgement. */
export function removeManualSource(db: Db, subject: Subject, userId: string, sourceId: string): { versionNo: number } {
  const profile = clone(requireLatest(db, subject));
  const entry = findManual(profile, sourceId);
  entry.removed = true;
  const label = labelOf(entry);
  profile.verificationLedger = (profile.verificationLedger ?? []).map((l) => {
    const ev = proseText(l.evidence);
    return label && ev.includes(label) && l.status === "confirmed"
      ? {
          ...l,
          status: "needs_judgement" as const,
          evidence: pe("evidence.sourceRemoved", { evidence: ev.slice(0, 120) }),
        }
      : l;
  });
  syncSourceViews(profile);
  return { versionNo: saveVersion(db, subject, userId, profile, "analyst_source", "profile.source.remove") };
}

export interface FieldOverrideInput {
  industryExposure?: unknown;
  strengths?: unknown;
  weaknesses?: unknown;
  businessAssessment?: unknown;
  reason?: unknown;
  /** Optional provided-source number ("U2") or "N" (the note) backing the change. */
  citeSource?: unknown;
}
const LIST_FIELDS = ["industryExposure", "strengths", "weaknesses"] as const;
type ListField = (typeof LIST_FIELDS)[number];
const LEDGER_PREFIX: Record<ListField, string> = {
  industryExposure: pe("ledger.industryExposure"),
  strengths: pe("ledger.strengths"),
  weaknesses: pe("ledger.weaknesses"),
};

function cleanList(v: unknown, field: ListField): string[] {
  if (!Array.isArray(v)) throw new EditError("invalid_field", `${field} must be an array of strings.`);
  const lim = LIMITS[field];
  const out = v.map((x) => cleanText(x, field, lim.chars)).filter(Boolean);
  if (out.length > lim.items) throw new EditError("too_many_items", `${field} allows at most ${lim.items} items.`);
  return [...new Set(out)];
}

/** Resolves a cited provided-source reference ("U2"/"N") to a ledger evidence label; throws when it does not exist. */
function citedLabel(profile: CompanyProfilePayload, cite: unknown): string | null {
  if (cite === undefined || cite === null || cite === "") return null;
  if (typeof cite !== "string" || !/^(U\d+|N)$/.test(cite))
    throw new EditError("invalid_cite", "citeSource must be a U-number or N format.");
  if (cite === "N") {
    if (!profile.dataSources.analystNote) throw new EditError("invalid_cite", "No analyst note exists.");
    return pe("evidence.analystIntroNote");
  }
  const src = (profile.dataSources.userSources ?? [])[Number(cite.slice(1)) - 1];
  if (!src || src.removed || src.status !== "ok")
    throw new EditError("invalid_cite", `${cite} is not an analyst-supplied source usable as evidence.`);
  return labelOf(src);
}

/**
 * Per-item basis reset for an analyst edit (design 2026-11-13-profile-headless-fallback §6.7): a
 * human-rewritten item is no longer machine-grounded, so every index whose text changed at that
 * position becomes "estimate" (a shift caused by insertion/deletion is honestly re-grounded too).
 * Old payloads without itemBasis render unchanged. The edit is already flagged by analystEdited.
 */
function resetItemBasis(
  profile: CompanyProfilePayload,
  field: "strengths" | "weaknesses",
  prev: string[],
  next: string[],
): void {
  const basis = profile.itemBasis;
  const cur = basis?.[field];
  if (!basis || !cur) return;
  basis[field] = next.map((x, i) => (prev[i] === x ? (cur[i] ?? "estimate") : "estimate"));
}

export function applyFieldOverrides(
  db: Db,
  subject: Subject,
  userId: string,
  input: FieldOverrideInput,
): { versionNo: number; fields: string[] } {
  const reason = cleanText(input.reason, pe("field.reason"), MAX_REASON_CHARS, true);
  const profile = clone(requireLatest(db, subject));
  const label = citedLabel(profile, input.citeSource);
  const evidence = label
    ? pe("evidence.analystEditWithEvidence", { reason, label })
    : pe("evidence.analystEdit", { reason });
  const edited: NonNullable<CompanyProfilePayload["analystEdited"]> = {
    industryExposure: [...(profile.analystEdited?.industryExposure ?? [])],
    strengths: [...(profile.analystEdited?.strengths ?? [])],
    weaknesses: [...(profile.analystEdited?.weaknesses ?? [])],
    businessAssessment: profile.analystEdited?.businessAssessment ?? false,
  };
  let ledger = [...(profile.verificationLedger ?? [])];
  const changed: string[] = [];

  for (const field of LIST_FIELDS) {
    if (input[field] === undefined) continue;
    const next = cleanList(input[field], field);
    const prev = (profile[field] ?? []).map(proseText);
    if (next.length === prev.length && next.every((x, i) => x === prev[i])) continue;
    const prefix = LEDGER_PREFIX[field];
    const key = (x: string) => `${prefix}: ${x.slice(0, 60)}`;
    const prevKeys = new Set(prev.map(key));
    const keptLedger = new Map(
      ledger.filter((l) => prevKeys.has(proseText(l.item))).map((l) => [proseText(l.item), l] as const),
    );
    ledger = ledger.filter((l) => !proseText(l.item).startsWith(`${prefix}: `));
    for (const x of next) {
      const k = key(x);
      const kept = prev.includes(x) ? keptLedger.get(k) : undefined;
      if (kept) ledger.push(kept);
      else ledger.push({ item: k, status: "confirmed", evidence });
    }
    edited[field] = [...edited[field].filter((x) => next.includes(x)), ...next.filter((x) => !prev.includes(x))];
    if (field === "industryExposure") profile.industryExposure = next;
    else profile[field] = next;
    if (field !== "industryExposure") resetItemBasis(profile, field, prev, next);
    changed.push(field);
  }
  if (input.businessAssessment !== undefined) {
    const text = cleanText(input.businessAssessment, "businessAssessment", LIMITS.businessAssessment.chars);
    if (text !== proseText(profile.businessAssessment)) {
      profile.businessAssessment = text;
      ledger = ledger.filter((l) => proseText(l.item) !== pe("evidence.businessAssessment"));
      if (text) ledger.push({ item: pe("evidence.businessAssessment"), status: "confirmed", evidence });
      edited.businessAssessment = Boolean(text);
      changed.push("businessAssessment");
    }
  }
  if (changed.length === 0) throw new EditError("no_changes", "Nothing changed.");

  if (changed.includes("industryExposure"))
    profile.industryLinkage = deriveIndustryLinkage(db, profile.industryExposure);
  profile.analystEdited = edited;
  profile.verificationLedger = ledger;
  profile.analystEditLog = [
    ...(profile.analystEditLog ?? []).slice(-19),
    { fields: changed, reason, source: label ?? undefined, editedBy: userId, editedAt: new Date().toISOString() },
  ];
  // The no-search-evidence flag clears only when analyst-provided evidence exists; an LLM-failure fallback stays.
  if (
    isNoResearchDegraded(profile.degraded) &&
    hasUsableAnalystEvidence(profile) &&
    activeUserSources(profile).length + (profile.dataSources.analystNote ? 1 : 0) > 0
  ) {
    profile.degraded = null;
  }
  return {
    versionNo: saveVersion(
      db,
      subject,
      userId,
      profile,
      "analyst_edit",
      `profile.override fields=${changed.join("+")}`,
    ),
    fields: changed,
  };
}
