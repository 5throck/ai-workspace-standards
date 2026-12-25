// Committee scorecard + minutes (ADR-0104). Built ON READ from the existing
// transcript (agent_position rows + gate_evaluation) — no new tables:
//   * scorecard: per-seat criteria_scores (5 criteria, 1-3) parsed from the
//     position-meta marker, aggregated to a committee table (median + spread);
//   * minutes: a deterministic Markdown meeting record (seats, positions,
//     recommendations, confidence, veto/dissent, chair synthesis, gate link);
//   * confirm: the chair's minutes sign-off is recorded in process_run
//     meta_json (minutes_confirmed_by/at) — append-only, no UPDATE of content.
import type { Database } from "bun:sqlite";
import {
  getCommitteeSession,
  isCommitteeRun,
  parsePositionMeta,
  type CommitteeTranscript,
} from "./committee-session.ts";
import type { MinutesDraft } from "./committee-chair.ts";
import { isMinutesV2, type CommitteeMinutesJson, type CommitteeMinutesV2Json } from "./committee-minutes-schema.ts";
import {
  buildMinutesAppendix,
  formatKst,
  minutesAppendixLines,
  minutesV2AttendeeLines,
  minutesV2HeaderLines,
  minutesV2IssueLines,
  minutesV2OpenItemLines,
  type MinutesAppendix,
} from "./committee-minutes-v2.ts";
import { loadTurnRecords, renderStoredTurnText, seatDisplayNameFor } from "./committee-turns.ts";
import { committeeText } from "./committee-text.ts";
import { defaultLocale, type Locale } from "../i18n/config.ts";
import { loadCurrentLocalizedRows, overlayLocalized, type LocalizationMetadata } from "./localization/read.ts";
import { detectLegacyProse, type LegacyProseFinding } from "./localization/legacy-prose.ts";

export const CRITERIA = [
  "control_need",
  "capability_criticality",
  "market_uncertainty",
  "integration_capacity",
  "speed_to_capability",
] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface SeatScorecardRow {
  seat: string;
  memberType: string;
  round: number;
  recommendation: string | null;
  confidence: number | null;
  veto: boolean;
  criteriaScores: Partial<Record<Criterion, number>>;
}

export interface CommitteeScorecard {
  rows: SeatScorecardRow[];
  aggregate: {
    byCriterion: Partial<Record<Criterion, { median: number; spread: number; votes: number }>>;
    recommendations: Record<string, number>;
    vetoes: number;
  };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

export function buildCommitteeScorecard(transcript: CommitteeTranscript): CommitteeScorecard {
  const rows: SeatScorecardRow[] = [];
  const byCriterion: Partial<Record<Criterion, number[]>> = {};
  const recommendations: Record<string, number> = {};
  let vetoes = 0;

  for (const round of transcript.rounds) {
    for (const p of round.positions) {
      const meta = parsePositionMeta(p.positionMd);
      const rec = meta.recommendation ?? null;
      if (rec) recommendations[rec] = (recommendations[rec] ?? 0) + 1;
      if (meta.veto_dissent) vetoes += 1;
      const scores: Partial<Record<Criterion, number>> = {};
      const raw = (meta as { criteria_scores?: Record<string, unknown> }).criteria_scores;
      if (raw && typeof raw === "object") {
        for (const c of CRITERIA) {
          const v = Number((raw as Record<string, unknown>)[c]);
          if (Number.isInteger(v) && v >= 1 && v <= 3) {
            scores[c] = v;
            if (!byCriterion[c]) byCriterion[c] = [];
            byCriterion[c].push(v);
          }
        }
      }
      rows.push({
        seat: p.agentKey ?? p.humanUserId ?? `round-${round.round}`,
        memberType: p.memberType,
        round: round.round,
        recommendation: rec,
        confidence: p.confidence,
        veto: meta.veto_dissent === true,
        criteriaScores: scores,
      });
    }
  }

  const aggregate: CommitteeScorecard["aggregate"] = {
    byCriterion: {},
    recommendations,
    vetoes,
  };
  for (const c of CRITERIA) {
    const values = byCriterion[c];
    if (values?.length) {
      aggregate.byCriterion[c] = {
        median: median(values),
        spread: Math.max(...values) - Math.min(...values),
        votes: values.length,
      };
    }
  }
  return { rows, aggregate };
}

/** Strip the position-meta tail from a position for prose rendering. */
function stripTail(positionMd: string): string {
  return positionMd.replace(/<!--position-meta:[\s\S]*?-->/g, "").trim();
}

/** Display label for a minutes resolution enum value in the requested locale;
 * unknown values fall back to the raw string — never blank. */
export function committeeResolutionLabel(resolution: string, locale: Locale = defaultLocale): string {
  const known = ["agreed", "narrowed", "unresolved"].includes(resolution);
  return known ? committeeText(locale, `minutes.resolution.${resolution}`) : resolution;
}

interface StoredMeta {
  minutes_draft?: MinutesDraft | null;
  minutes_confirmed_by?: string;
  minutes_confirmed_at?: string;
}

function storedMeta(db: Database, sessionId: string): StoredMeta {
  const row = db.query("SELECT meta_json FROM process_run WHERE id = ?").get(sessionId) as
    | { meta_json: string | null }
    | undefined;
  return row?.meta_json ? (JSON.parse(row.meta_json) as StoredMeta) : {};
}

/** The sitting a turn session is on now: the highest attempt seen in meta or in any stored turn. */
function currentAttemptOf(t: CommitteeTranscript, records: ReadonlyArray<{ attempt: number }>): number {
  return Math.max(1, ...(t.meta.attempts ?? []).map((a) => a.attempt), ...records.map((r) => r.attempt));
}

function minutesAppendixOf(t: CommitteeTranscript, locale: Locale = defaultLocale): MinutesAppendix {
  const records = loadTurnRecords(t.sessionId);
  return buildMinutesAppendix(records, currentAttemptOf(t, records), seatDisplayNameFor(locale), locale);
}

/** Preserved dissent — VERBATIM from dissent_json (ADR-0096 §6), identical for v1 and v2 minutes. */
function dissentLines(t: CommitteeTranscript, locale: Locale = defaultLocale): string[] {
  const lines: string[] = [];
  lines.push(committeeText(locale, "minutes.dissent_heading"));
  lines.push("");
  if (t.evaluation?.dissentJson) {
    try {
      const dissents = JSON.parse(t.evaluation.dissentJson) as Array<{ member_key: string; position_md: string }>;
      for (const d of dissents) {
        lines.push(`### ${d.member_key}`, "", renderStoredTurnText(d.position_md, locale), "");
      }
    } catch {
      lines.push(`- ${t.evaluation.dissentJson}`);
    }
  } else {
    lines.push(committeeText(locale, "minutes.dissent_none"));
  }
  return lines;
}

/** Proposed recommendation — from gate_evaluation, labelled a proposal (v1 and v2). */
function recommendationLines(
  t: CommitteeTranscript,
  scorecard: CommitteeScorecard,
  locale: Locale = defaultLocale,
): string[] {
  const lines: string[] = [];
  if (t.evaluation) {
    lines.push(committeeText(locale, "minutes.recommendation_heading"));
    lines.push("");
    lines.push(
      committeeText(locale, "minutes.recommendation_line", {
        rec: t.evaluation.recommendation,
        gate: t.evaluation.gate,
        by: t.evaluation.evaluatedBy,
      }),
    );
    lines.push(
      committeeText(locale, "minutes.recommendation_dist", {
        dist: JSON.stringify(scorecard.aggregate.recommendations),
        vetoes: scorecard.aggregate.vetoes,
      }),
    );
    lines.push("");
  }
  return lines;
}

/** Render a stored dissent_json payload in one locale (read-time; the stored
 * gate_evaluation row is never rewritten). Deterministic turn codes become
 * their catalog text; verbatim model/human positions are unchanged. */
export function localizeDissentJson(raw: string | null, locale: Locale = defaultLocale): string | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return raw;
    const mapped = parsed.map((d) => {
      if (d && typeof d === "object" && typeof (d as { position_md?: unknown }).position_md === "string") {
        return {
          ...(d as Record<string, unknown>),
          position_md: renderStoredTurnText((d as { position_md: string }).position_md, locale),
        };
      }
      return d;
    });
    return JSON.stringify(mapped);
  } catch {
    return raw;
  }
}

export interface CommitteeMinutesOverlayInfo {
  agenda: CommitteeTranscript["agenda"];
  minutesDraft: MinutesDraft | null;
  localization: LocalizationMetadata;
  /** True when stored minutes predate the localized write path (no
   * localized_content source rows) — rendered as stored with a Korean badge,
   * never rewritten in place. */
  legacyMinutes: boolean;
  legacyProse: LegacyProseFinding;
  sourceLocale: Locale;
}

/** Overlay committee minutes narrative fields in the requested locale.
 * Read-only: the stored process_run.meta_json is never rewritten. */
export function overlayCommitteeMinutes(
  db: Database,
  sessionId: string,
  source: { agenda: CommitteeTranscript["agenda"]; minutesDraft: MinutesDraft | null; outputLocale?: Locale | null },
  locale: Locale,
): CommitteeMinutesOverlayInfo {
  const payload = {
    meta: { outputLocale: source.outputLocale ?? undefined },
    agenda: source.agenda,
    minutesDraft: source.minutesDraft,
  };
  const rows = loadCurrentLocalizedRows(db, "committee_minutes", sessionId);
  const hasSourceRows = rows.some((r) => r.is_source === 1);
  const legacyMinutes = source.minutesDraft !== null && !hasSourceRows;
  // Legacy minutes were produced by Korean-pinned prompts before this PR, so
  // their factual source language is ko; new writes have source rows whose
  // locale is the session outputLocale.
  const sourceLocaleHint: Locale = hasSourceRows
    ? (source.outputLocale ?? defaultLocale)
    : legacyMinutes
      ? "ko"
      : (source.outputLocale ?? defaultLocale);
  const overlaid = overlayLocalized(payload, "committee_minutes", sessionId, locale, { db, sourceLocaleHint });
  const legacyProse: LegacyProseFinding = legacyMinutes
    ? detectLegacyProse("committee_minutes", { agenda: source.agenda, minutesDraft: source.minutesDraft })
    : { legacy: false, fields: [], language: null };
  return {
    agenda: (overlaid.agenda ?? null) as CommitteeTranscript["agenda"],
    minutesDraft: (overlaid.minutesDraft ?? null) as MinutesDraft | null,
    localization: overlaid._localization as LocalizationMetadata,
    legacyMinutes,
    legacyProse,
    sourceLocale: sourceLocaleHint,
  };
}

/**
 * The structured minutes payload for ?format=json (ADR-0196 phase B): the
 * stored agenda and AI-drafted draft plus the deterministic record around
 * them. Read-only over the stored data — a GET NEVER calls the LLM
 * (ADR-0196 decision 5); the recommendation and dissent come from
 * gate_evaluation, never from the minutes draft.
 */
export function buildCommitteeMinutesJson(db: Database, sessionId: string, locale: Locale = defaultLocale) {
  const stored = getCommitteeSession(sessionId);
  if (!stored) return null;
  const overlay = overlayCommitteeMinutes(
    db,
    sessionId,
    { agenda: stored.agenda, minutesDraft: stored.minutesDraft, outputLocale: stored.meta.outputLocale ?? null },
    locale,
  );
  const t: CommitteeTranscript = { ...stored, agenda: overlay.agenda, minutesDraft: overlay.minutesDraft };
  const meta = storedMeta(db, sessionId);
  const base = {
    sessionId: t.sessionId,
    status: t.status,
    committeeKey: t.meta.committee_key ?? null,
    gate: t.meta.gate ?? null,
    decisionMode: t.meta.decision_mode ?? null,
    track: t.meta.track ?? null,
    outputLocale: t.meta.outputLocale ?? null,
    agenda: t.agenda,
    agendaMeta: t.agendaMeta,
    minutesDraft: t.minutesDraft,
    minutesVersion: t.minutesDraft ? (isMinutesV2(t.minutesDraft.json) ? 2 : 1) : null,
    engine: t.engine,
    appendix: t.engine === "turns" ? minutesAppendixOf(t, locale) : null,
    minutesConfirmed: meta.minutes_confirmed_by
      ? { by: meta.minutes_confirmed_by, at: meta.minutes_confirmed_at ?? "" }
      : null,
    recommendation: t.evaluation?.recommendation ?? null,
    dissentJson: localizeDissentJson(t.evaluation?.dissentJson ?? null, locale),
    degradedResolutions:
      t.minutesDraft && !t.minutesDraft.fallback && typeof t.minutesDraft.degraded_resolutions === "number"
        ? t.minutesDraft.degraded_resolutions
        : null,
    scorecard: buildCommitteeScorecard(t),
    _localization: overlay.localization,
    legacyMinutes: overlay.legacyMinutes,
    legacyProse: overlay.legacyProse,
  };
  return base;
}

/** Localize a transcript GET payload: agenda titles and minutes draft
 * narrative are overlaid from localized_content in the requested locale, and
 * the fallback/badge metadata is attached as `_localization`. The stored
 * process_run row is never written. */
export function localizeCommitteeTranscript<T extends CommitteeTranscript>(
  db: Database,
  transcript: T,
  locale: Locale,
): T & {
  _localization: LocalizationMetadata;
  legacyMinutes: boolean;
  legacyProse: LegacyProseFinding;
} {
  const overlay = overlayCommitteeMinutes(
    db,
    transcript.sessionId,
    {
      agenda: transcript.agenda,
      minutesDraft: transcript.minutesDraft,
      outputLocale: transcript.meta.outputLocale ?? null,
    },
    locale,
  );
  return {
    ...transcript,
    agenda: overlay.agenda,
    minutesDraft: overlay.minutesDraft,
    ...(transcript.evaluation
      ? {
          evaluation: {
            ...transcript.evaluation,
            dissentJson: localizeDissentJson(transcript.evaluation.dissentJson, locale),
          },
        }
      : {}),
    _localization: overlay.localization,
    legacyMinutes: overlay.legacyMinutes,
    legacyProse: overlay.legacyProse,
  };
}

/**
 * Rendered minutes, ADR-0196 §2.4 section order: header + disclaimer,
 * attendees, agenda, discussion by issue, agreements, preserved dissent
 * (VERBATIM from dissent_json — never summarized), stance changes, open
 * questions / action items, proposed recommendation (labelled a proposal,
 * never a decision), appendix (scorecard + full verbatim positions with
 * pos-<id> anchors), footer with the AI-drafted label and confirm line.
 * Deterministic labels render in the requested locale from payload.committee.*.
 */
export function buildCommitteeMinutes(db: Database, sessionId: string, locale: Locale = defaultLocale): string | null {
  const stored = getCommitteeSession(sessionId);
  if (!stored) return null;
  const overlay = overlayCommitteeMinutes(
    db,
    sessionId,
    { agenda: stored.agenda, minutesDraft: stored.minutesDraft, outputLocale: stored.meta.outputLocale ?? null },
    locale,
  );
  const t: CommitteeTranscript = { ...stored, agenda: overlay.agenda, minutesDraft: overlay.minutesDraft };
  const scorecard = buildCommitteeScorecard(t);
  const meta = storedMeta(db, sessionId);
  const draft = t.minutesDraft;
  if (draft && isMinutesV2(draft.json)) return buildMinutesV2Markdown(t, draft, draft.json, meta, scorecard, locale);
  const v1: CommitteeMinutesJson | null = draft && !isMinutesV2(draft.json) ? draft.json : null;
  const lines: string[] = [];
  const T = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    committeeText(locale, `minutes.${suffix}`, params);

  lines.push(T("title", { sessionId: t.sessionId }));
  lines.push("");
  lines.push(
    T("meta_rounds", {
      gate: t.meta.gate ?? "—",
      mode: t.meta.decision_mode ?? "—",
      status: t.status,
    }),
  );
  if (t.meta.track) lines.push(T("track", { track: t.meta.track }));
  if (t.committee)
    lines.push(
      T("committee_rounds", {
        chairPart: t.committee.chair ? T("chair_part", { chair: t.committee.chair }) : "",
        rounds: t.committee.rounds,
      }),
    );
  lines.push("");
  lines.push(T("decision_support"));
  lines.push("");

  const seats = new Map<string, { memberType: string; chair: boolean }>();
  for (const round of t.rounds) {
    for (const p of round.positions) {
      const seat = p.agentKey ?? p.humanUserId ?? `round-${round.round}`;
      if (!seats.has(seat)) seats.set(seat, { memberType: p.memberType, chair: t.committee?.chair === seat });
    }
  }
  lines.push(T("seats_heading"));
  lines.push("");
  for (const [seat, info] of seats) {
    const tags = [info.memberType, info.chair ? T("chair_recorder_tag") : null].filter(Boolean).join(", ");
    lines.push(`- ${seat} (${tags})`);
  }
  lines.push("");

  lines.push(T("agenda_heading"));
  lines.push("");
  if (t.agenda && t.agenda.length > 0) {
    for (const issue of t.agenda) {
      const tags = [
        issue.contested ? T("contested") : null,
        issue.raisedBy?.length ? T("raised_by", { seats: issue.raisedBy.join(", ") }) : null,
      ].filter(Boolean);
      lines.push(`- ${issue.id}: ${issue.title}${tags.length ? ` (${tags.join("; ")})` : ""}`);
    }
  } else {
    lines.push(T("agenda_none"));
  }
  if (t.agendaMeta)
    lines.push(
      T("agenda_generated", {
        source: t.agendaMeta.source,
        model: t.agendaMeta.model ? ` (${t.agendaMeta.model})` : "",
      }),
    );
  lines.push("");

  lines.push(T("discussion_heading"));
  lines.push("");
  if (v1) {
    for (const d of v1.discussion) {
      const title = t.agenda?.find((a) => a.id === d.issue_id)?.title ?? d.issue_id;
      lines.push(`### ${d.issue_id}: ${title}`);
      lines.push("");
      if (d.exchanges.length === 0) lines.push(T("no_exchanges"));
      for (const e of d.exchanges) {
        lines.push(`- **${e.seat}** (${e.act}): ${e.summary} → #pos-${e.position_ref}`);
      }
      lines.push(
        T("resolution_line", {
          resolution: committeeResolutionLabel(d.resolution, locale),
          note: d.resolution_note ? ` — ${d.resolution_note}` : "",
        }),
      );
      lines.push("");
    }
  } else {
    lines.push(T("discussion_unavailable"));
    lines.push("");
  }

  lines.push(T("agreements_heading"));
  lines.push("");
  if (v1 && v1.agreements.length > 0) {
    for (const a of v1.agreements) lines.push(`- ${a.text} (${a.seats.join(", ")})`);
  } else {
    lines.push(T("none_recorded"));
  }
  lines.push("");

  lines.push(...dissentLines(t, locale));

  lines.push(T("stance_heading"));
  lines.push("");
  const changed: string[] = [];
  for (const round of t.rounds) {
    for (const p of round.positions) {
      const m = parsePositionMeta(p.positionMd) as { stance_changed?: boolean };
      if (m.stance_changed)
        changed.push(
          T("stance_changed_line", { seat: p.agentKey ?? p.humanUserId ?? p.positionId, round: round.round }),
        );
    }
  }
  lines.push(...(changed.length > 0 ? changed : [T("stance_none")]));
  lines.push("");

  lines.push(T("open_heading"));
  lines.push("");
  if (v1 && (v1.open_questions.length > 0 || v1.action_items.length > 0)) {
    for (const q of v1.open_questions) {
      const owner = q.owner_seat
        ? T("owner_seat_part", { seat: q.owner_seat })
        : q.owner_role
          ? T("owner_role_part", { role: q.owner_role })
          : "";
      const due = q.due_hint ? T("due_part", { hint: q.due_hint }) : "";
      lines.push(T("question_line", { text: q.text, owner, due }));
    }
    for (const a of v1.action_items) {
      const owner = a.owner_seat
        ? T("owner_seat_part", { seat: a.owner_seat })
        : a.owner_role
          ? T("owner_role_part", { role: a.owner_role })
          : "";
      lines.push(T("action_line", { text: a.text, owner }));
    }
  } else {
    lines.push(T("none_recorded"));
  }
  lines.push("");

  lines.push(...recommendationLines(t, scorecard, locale));

  lines.push(T("appendix_a_heading"));
  lines.push("");
  lines.push(T("scorecard_table_header", { criteria: CRITERIA.map((c) => c.split("_")[0]).join(" | ") }));
  lines.push(`|${Array.from({ length: 6 + CRITERIA.length }, () => "---").join("|")}|`);
  for (const r of scorecard.rows) {
    const scores = CRITERIA.map((c) => r.criteriaScores[c] ?? "—").join(" | ");
    lines.push(
      `| ${r.seat} | ${r.memberType} | ${r.round} | ${r.recommendation ?? "—"} | ${r.confidence ?? "—"} | ${r.veto ? "VETO" : "—"} | ${scores} |`,
    );
  }
  lines.push("");
  for (const c of CRITERIA) {
    const agg = scorecard.aggregate.byCriterion[c];
    lines.push(
      agg
        ? T("scorecard_agg_line", { criterion: c, median: agg.median, spread: agg.spread, votes: agg.votes })
        : `- ${c}: ${T("scorecard_no_votes")}`,
    );
  }
  lines.push("");
  lines.push(T("appendix_b_heading"));
  lines.push("");
  for (const round of t.rounds) {
    lines.push(T("round_heading", { round: round.round }));
    lines.push("");
    for (const p of round.positions) {
      lines.push(`<a id="pos-${p.positionId}"></a>`);
      lines.push(
        `#### ${p.agentKey ?? p.humanUserId ?? p.positionId}${p.confidence !== null ? ` (confidence ${p.confidence})` : ""}`,
      );
      lines.push("");
      lines.push(stripTail(p.positionMd));
      lines.push("");
    }
  }

  if (t.engine === "turns")
    lines.push(...minutesAppendixLines(minutesAppendixOf(t, locale), { transcript: "C", abandoned: "D" }, locale));

  lines.push("---");
  if (draft) {
    lines.push(
      T("ai_drafted", {
        model: draft.model ? `, ${draft.model}` : "",
        fallback: draft.fallback ? ", fallback" : "",
      }),
    );
  }
  lines.push(
    T("confirmed_line", {
      value: meta.minutes_confirmed_by
        ? `${meta.minutes_confirmed_by} (${meta.minutes_confirmed_at})`
        : T("not_confirmed"),
    }),
  );
  return lines.join("\n");
}

function buildMinutesV2Markdown(
  t: CommitteeTranscript,
  draft: MinutesDraft,
  json: CommitteeMinutesV2Json,
  meta: StoredMeta,
  scorecard: CommitteeScorecard,
  locale: Locale,
): string {
  const lines: string[] = [];
  const T = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    committeeText(locale, `minutes.${suffix}`, params);
  lines.push(T("title", { sessionId: t.sessionId }));
  lines.push("");
  lines.push(...minutesV2HeaderLines(json, locale));
  lines.push("");
  lines.push(T("decision_support"));
  lines.push("");
  lines.push(
    T("meta_rounds", {
      gate: t.meta.gate ?? "—",
      mode: t.meta.decision_mode ?? "—",
      status: t.status,
    }),
  );
  if (t.meta.track) lines.push(T("track", { track: t.meta.track }));
  lines.push(
    T("committee_issues", {
      chairPart: t.committee?.chair ? T("chair_part", { chair: t.committee.chair }) : "",
      count: json.issues.length,
    }),
  );
  lines.push(T("held_at", { at: formatKst(json.overview.held_at) }));
  lines.push("");
  lines.push(...minutesV2AttendeeLines(json, locale));
  lines.push(...minutesV2IssueLines(json, locale));
  lines.push(...dissentLines(t, locale));
  lines.push("");
  lines.push(...minutesV2OpenItemLines(json, locale));
  lines.push(...recommendationLines(t, scorecard, locale));
  lines.push(...minutesAppendixLines(minutesAppendixOf(t, locale), { transcript: "A", abandoned: "B" }, locale));
  lines.push("---");
  lines.push(
    T("ai_drafted", {
      model: draft.model ? `, ${draft.model}` : "",
      fallback: draft.fallback
        ? ", fallback"
        : json.provenance.fallback_issue_ids.length > 0 && !draft.fallback
          ? T("fallback_issues", { ids: json.provenance.fallback_issue_ids.join(", ") })
          : "",
    }),
  );
  lines.push(
    T("confirmed_line", {
      value: meta.minutes_confirmed_by
        ? `${meta.minutes_confirmed_by} (${meta.minutes_confirmed_at})`
        : T("not_confirmed"),
    }),
  );
  return lines.join("\n");
}

/** A3 — chair sign-off. Append-only: recorded once in process_run meta. */
export function confirmCommitteeMinutes(db: Database, sessionId: string, confirmedBy: string): void {
  const row = db.query("SELECT meta_json, stage FROM process_run WHERE id = ?").get(sessionId) as
    | { meta_json: string | null; stage: string }
    | undefined;
  if (!row || !isCommitteeRun(row.stage, row.meta_json)) throw new Error(`committee session ${sessionId} not found`);
  const meta = row.meta_json ? (JSON.parse(row.meta_json) as Record<string, unknown>) : {};
  if (meta.minutes_confirmed_by) throw new Error("minutes already confirmed — the record is append-only");
  meta.minutes_confirmed_by = confirmedBy;
  meta.minutes_confirmed_at = new Date().toISOString();
  db.run("UPDATE process_run SET meta_json = ? WHERE id = ?", [JSON.stringify(meta), sessionId]);
}
