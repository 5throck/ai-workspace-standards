// Pure helpers for the co-workspace web app — no DOM, no fetch (T-20260928-012).
// Served at /app-helpers.js and imported by the index.html module script;
// unit-tested by tests/unit/co-workspace-helpers.test.ts.

/** Recency bucket label for a session timestamp (ChatGPT-style sidebar grouping). */
export function recencyGroupLabel(dateLike, now = Date.now()) {
  const d = new Date(dateLike);
  const days = Math.floor((now - d.getTime()) / 86400000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : days <= 7 ? "Previous 7 days" : "Older";
}

/** Fixed display order of the recency buckets. */
export const RECENCY_GROUP_ORDER = ["Today", "Yesterday", "Previous 7 days", "Older"];

/**
 * Turns to replay into the chat log. GET /tenants/:id/history returns them newest
 * first; the log shows the newest `limit`, oldest to newest.
 */
export function replayTurns(turns, limit = 10) {
  return (turns ?? []).slice(0, limit).reverse();
}

/**
 * Donut slice preparation (R5): drop zero/negative values, sort descending,
 * keep the top 7, and bucket the remainder into "others".
 * Returns { top, total } — the pct/dasharray math in the page derives from these.
 */
export function prepareDonutSlices(slices) {
  const sorted = slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, 7);
  const rest = sorted.slice(7).reduce((a, s) => a + s.value, 0);
  if (rest > 0) top.push({ label: "others", value: rest });
  const total = top.reduce((a, s) => a + s.value, 0);
  return { top, total };
}

/**
 * Markdown → speakable plain text for the TTS surface (ADR-0098 voice conversation).
 * Deterministic reductions only: code fences and inline code drop or demote, links
 * keep their text, tables/headings/list markers/blocksquotes flatten, HTML tags and
 * control characters go, whitespace collapses. Plain prose passes through unchanged.
 */
export function speakableText(md) {
  return String(md ?? "")
    .replace(/```[\s\S]*?(```|$)/g, " (code block omitted) ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*\|.*\|\s*$/gm, (row) => row.replace(/\|/g, " ").replace(/\s+/g, " ").trim())
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/[*_~]{1,3}([^*_~]*)[*_~]{1,3}/g, "$1")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    // TTS speaks one continuous stream — all whitespace collapses to single spaces.
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the browser exposes the Web Speech recognition surface (STT). */
export function speechRecognitionSupported(globalThis) {
  const w = globalThis ?? (typeof window !== "undefined" ? window : {});
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** True when the browser exposes the speech-synthesis surface (TTS). */
export function speechSynthesisSupported(globalThis) {
  const w = globalThis ?? (typeof window !== "undefined" ? window : {});
  return Boolean(w.speechSynthesis);
}

/**
 * Voice Conversation Mode state machine (spec
 * 2026-10-04-coworkspace-voice-conversation-design). Pure reducer: the DOM wiring
 * dispatches events, this decides the next state. Benchmark grounding: explicit
 * named states with defined transitions (WebRTC.ventures 2026-09), half-duplex
 * turn-taking (recognition never runs while TTS speaks), barge-in as a first-class
 * event. Unknown events are no-ops that keep the current state.
 *
 * States: idle | listening | thinking | speaking
 * Events: modeOn, modeOff, listenStart, finalTranscript, sendStart, turnDone,
 *         ttsStart, ttsEnd, bargeIn, error
 */
export const VOICE_STATES = ["idle", "listening", "thinking", "speaking"];

/** Should a final transcript be submitted automatically in this state+settings? */
export function shouldAutoSend(state, opts = {}) {
  if (state !== "listening") return false;
  return opts.autoSend === true;
}

export function voiceTransition(state, event, opts = {}) {
  switch (event) {
    case "modeOn":
      return "listening";
    case "modeOff":
    case "error":
      return "idle";
    case "listenStart":
      return state === "idle" || state === "listening" ? "listening" : state;
    case "finalTranscript":
      // Half-duplex + benchmark: auto-send chains straight into the turn; manual
      // mode hands the transcript to the composer and stands down to idle.
      if (state === "listening") return shouldAutoSend(state, opts) ? "thinking" : "idle";
      return state;
    case "sendStart":
      return state === "listening" || state === "idle" ? "thinking" : state;
    case "turnDone":
      // The reply is ready to be spoken; if TTS is unavailable the wiring goes
      // straight back to listening (voiceMode) or idle.
      return "speaking";
    case "ttsStart":
      return state === "thinking" || state === "speaking" ? "speaking" : state;
    case "ttsEnd":
      // Hands-free loop: re-arm listening; when voice mode was turned off mid-answer
      // (opts.voiceMode false) stand down instead.
      return opts.voiceMode === false ? "idle" : "listening";
    case "bargeIn":
      // Barge-in: from speaking OR listening, drop to a fresh listening turn.
      return state === "speaking" || state === "listening" ? "listening" : state;
    default:
      return state;
  }
}

/**
 * Voice language selection (user review 2026-10-04: per-country language support).
 * Web Speech API recognizes ONE configured language per session — true spoken-language
 * auto-detection is not available — so the UI offers a picker and this helper picks the
 * smart default: the first browser language whose primary subtag matches a supported
 * voice language, else the fallback.
 */
export const VOICE_LANGUAGES = ["ko-KR", "en-US", "ja-JP", "es-ES"];

export function detectVoiceLang(browserLangs, supported = VOICE_LANGUAGES, fallback = "ko-KR") {
  const langs = Array.isArray(browserLangs) ? browserLangs : [browserLangs];
  for (const raw of langs) {
    if (typeof raw !== "string") continue;
    const primary = raw.replace("_", "-").split("-")[0].toLowerCase();
    const hit = supported.find((s) => s.toLowerCase() === raw.replace("_", "-").toLowerCase())
      ?? supported.find((s) => s.toLowerCase().startsWith(primary + "-"));
    if (hit) return hit;
  }
  return fallback;
}

/**
 * Spoken summary for voice mode (user review 2026-10-04): long agent answers must
 * NOT be read in full — speak the gist (3Blue1Brown: conclusion/intuition first),
 * leave the detail on screen. Extraction order: an explicit "Short Answer" section
 * (LLM Interaction Standard §5 Explanation Pattern) → the first non-heading
 * paragraph → the opening text. The result is markdown-stripped, then assembled
 * from WHOLE SENTENCES up to 200 chars (user review: the spoken cut must never
 * break mid-sentence — the first sentence is always spoken in full, even when it
 * alone exceeds the cap).
 */
export function spokenSummary(md, cap = 200) {
  const text = speakableText(md);
  if (text.length <= cap) return text;
  let source = text;
  const shortMatch = md && /##\s*Short Answer\s*\n+([\s\S]*?)(\n##|\n*$)/i.exec(String(md));
  if (shortMatch && shortMatch[1].trim()) source = shortMatch[1];
  else {
    const firstPara = String(md).split(/\n{2,}/).find((b) => {
      const t = b.trim();
      return t && !t.startsWith("#") && !t.startsWith("```") && !t.startsWith("|") && !t.startsWith("-");
    });
    if (firstPara) source = firstPara;
  }
  const spoken = speakableText(source);
  if (spoken.length <= cap) return spoken;
  const sentences = spoken.match(/[^.!?:\n]+[.!?]*\s*/g) ?? [spoken];
  let out = "";
  for (const sentence of sentences) {
    if (out && out.length + sentence.length > cap) break;
    out += sentence;
  }
  out = out.trim();
  return out.length < spoken.trim().length ? out + " …" : out;
}

/**
 * Turn activity label (user review 2026-10-04: show progress between query and
 * answer — benchmark: labeled activity stream + elapsed time is the dominant
 * pattern in ChatGPT/Claude/Perplexity). Pure formatting: seconds + the last
 * known tool/activity name.
 */
export function formatTurnActivity(elapsedSec, lastActivity) {
  const secs = Math.max(0, Math.floor(elapsedSec));
  const base = secs >= 90 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
  return lastActivity ? `${base} · ${lastActivity}` : base;
}

// ── Tenant loop + policies (design 2026-11-09-gw-admin-console-round2-plan.md, 2026-11-09
// unit-model amendment, admin UI): pure client-side mirrors of the gateway's write-time
// validation (src/tenant-loop.ts validateLoopWindows, src/policy.ts validateGroupPolicy) so
// the enrollment and policy forms reject malformed input before a round trip, and a dry-run
// → confirm gate for the upgrade flow (the Confirm call must not fire without a prior plan
// render). The per-tenant register/config validators are gone with their 410'd routes.
// Unit-tested by tests/unit/co-workspace-admin-ui.test.ts. ──

/** HTML-escape any value for interpolation into markup (shared by index.html and admin.js). */
export function esc(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Exact scope keys the gateway accepts in `scopes` (validateLoopScopes). */
export const LOOP_SCOPE_KEYS = ["upgrade", "upstreamFile", "backportReview", "nightlyFleet"];

const LOOP_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The 5 GroupPolicy limit fields (src/policy.ts) in form order; allowedVariants is the 5th. */
export const POLICY_NUMERIC_KEYS = ["maxTenants", "maxTurns", "maxTokens", "maxPrincipalTokens"];

/** Client mirror of validateLoopWindows: {tz valid IANA, days non-empty ints 0-6,
 * start/end HH:MM, start !== end}. Returns null when valid, else the error message. */
export function validateLoopWindowsClient(windows) {
  if (typeof windows !== "object" || windows === null || Array.isArray(windows)) {
    return "windows must be a JSON object {tz, days, start, end}";
  }
  const tz = typeof windows.tz === "string" ? windows.tz : "";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    return `windows.tz must be a valid IANA time zone, got ${JSON.stringify(windows.tz)}`;
  }
  const days = windows.days;
  if (!Array.isArray(days) || days.length === 0 || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    return "windows.days must be a non-empty array of integers 0-6 (0 = Sunday)";
  }
  for (const [label, val] of [["start", windows.start], ["end", windows.end]]) {
    if (typeof val !== "string" || !LOOP_HHMM_RE.test(val)) return `windows.${label} must be HH:MM (00:00-23:59)`;
  }
  if (windows.start === windows.end) return "windows.start and windows.end must differ";
  return null;
}

/** Pre-flight validate of the policy form's limits (a client mirror of validateGroupPolicy —
 * the server stays authoritative and re-validates; its invalid_policy/conflict answers
 * surface verbatim). `numerics` maps the 4 numeric fields to raw form values (string,
 * number or empty); `allowedVariants` is the multi-select's string array (empty → unset).
 * Returns { ok: true, limits } — omitting unset fields, since a policy can only tighten —
 * or { ok: false, error }. */
export function validatePolicyLimits(numerics, allowedVariants) {
  const limits = {};
  for (const key of POLICY_NUMERIC_KEYS) {
    const raw = numerics?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === "") continue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n <= 0) return { ok: false, error: `${key} must be a positive whole number (or left empty)` };
    limits[key] = n;
  }
  if (Array.isArray(allowedVariants) && allowedVariants.length > 0) {
    if (!allowedVariants.every((v) => typeof v === "string" && v.trim().length > 0)) {
      return { ok: false, error: "allowedVariants must be a list of variant names" };
    }
    limits.allowedVariants = [...new Set(allowedVariants.map((v) => String(v).trim()))];
  }
  return { ok: true, limits };
}

/** Pre-flight validate of an enrollment form's scopes/windows/gitRemote (client mirror of
 * validateLoopScopes + validateLoopWindows + the route's gitRemote rule — the server stays
 * authoritative and re-validates). `scopes` maps every LOOP_SCOPE_KEY to a boolean; empty
 * keys are OFF (the enrollment body is complete — no default fill server-side). Returns
 * { ok: true, value: { scopes, windows, gitRemote } } or { ok: false, error }. */
export function buildEnrollmentPayload(scopes, windows, gitRemoteChoice, remoteUrl) {
  const out = {};
  for (const k of LOOP_SCOPE_KEYS) out[k] = scopes?.[k] === true;
  const winErr = validateLoopWindowsClient(windows);
  if (winErr) return { ok: false, error: winErr };
  const windowsOut = { tz: windows.tz, days: [...windows.days], start: windows.start, end: windows.end };
  let gitRemote = null;
  if (gitRemoteChoice === "url") {
    gitRemote = typeof remoteUrl === "string" ? remoteUrl.trim() : "";
    if (!gitRemote) return { ok: false, error: "a remote URL is required when git remote is 'url'" };
  }
  return { ok: true, value: { scopes: out, windows: windowsOut, gitRemote } };
}

/**
 * Dry-run → confirm upgrade gate (§4.4). The Confirm call must never fire without a
 * prior dry-run plan RENDER for the same tenant: offerPlan only accepts a payload with
 * `dryRun: true` (what POST …/upgrade without confirm returns), confirmAllowed is
 * tenant-scoped, and consume clears the pending plan after a successful confirm.
 */
export function createUpgradeFlow() {
  let planned = null; // { tenantId, plan } once a dry-run plan has been rendered
  return {
    pendingTenantId() {
      return planned ? planned.tenantId : null;
    },
    /** Record a rendered dry-run plan; refuses payloads that are not a dry-run plan. */
    offerPlan(tenantId, plan) {
      planned = plan && plan.dryRun === true ? { tenantId, plan } : null;
      return planned !== null;
    },
    /** May the Confirm call fire for this tenant right now? */
    confirmAllowed(tenantId) {
      return planned !== null && planned.tenantId === tenantId;
    },
    /** Clear the pending plan after the confirm went through (or refuse a stray one). */
    consume(tenantId) {
      if (planned !== null && planned.tenantId === tenantId) {
        planned = null;
        return true;
      }
      return false;
    },
  };
}

// ── Team settings Variables tab helpers (design 2026-12-19 co-workspace environment
// variables §5, stage 5B). Pure helpers only — no DOM, no fetch — unit-tested by
// tests/unit/co-workspace-variables-ui.test.ts. ──

/** Server name classification mirror (`src/variable-classify.ts`). */
export const VARIABLE_SECRET_NAME_RE = /KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION/i;
export const VARIABLE_PEM_BLOCK_RE = /-----BEGIN [A-Z0-9 ]+-----/;
export const VARIABLE_URL_USERINFO_RE = /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]*@[^\s/]+/;
export const VARIABLE_SECRET_WORDING = "This secret is available to the agent in every turn on this team. It cannot be viewed in the UI or API after saving.";
export const VARIABLE_CALLER_KINDS = ["session", "admin", "bearer", "attach"];

/** Mirror of the server's new-variable classification recommendation and rule reason. */
export function classifyVariableHint(name, value) {
  const nameMatch = typeof name === "string" ? VARIABLE_SECRET_NAME_RE.exec(name) : null;
  if (nameMatch) return { kind: "secret", rule: `name contains ${nameMatch[0].toUpperCase()}` };
  if (typeof value === "string") {
    if (VARIABLE_PEM_BLOCK_RE.test(value)) return { kind: "secret", rule: "value is a PEM block" };
    if (VARIABLE_URL_USERINFO_RE.test(value)) return { kind: "secret", rule: "value is a URL with userinfo" };
  }
  return { kind: "plain" };
}

/** True when pasted text looks like a `.env` block (newline or NAME= assignment). */
export function isLikelyEnvPaste(text) {
  if (typeof text !== "string" || text.length === 0) return false;
  if (/[\r\n]/.test(text)) return true;
  return /^[ \t]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_]*[ \t]*=/m.test(text);
}

/** Filter effective variable rows by name query, kind and source. */
export function filterVariables(rows, { query = "", kind = "all", source = "all" } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const q = String(query ?? "").trim().toLowerCase();
  const wantKind = kind && kind !== "all" ? String(kind) : "";
  const wantSource = source && source !== "all" ? String(source) : "";
  return list.filter((row) => {
    if (!row || typeof row !== "object") return false;
    if (q && !String(row.name ?? "").toLowerCase().includes(q)) return false;
    if (wantKind && row.kind !== wantKind) return false;
    if (wantSource && row.source !== wantSource) return false;
    return true;
  });
}

/**
 * Build the confirm `expectedVersions` map from a dry-run import result: every non-rejected
 * row (added/changed/unchanged/replace) must be covered; rejected rows are excluded.
 */
export function buildImportExpectedVersions(dryRunResult) {
  const out = {};
  if (!dryRunResult || typeof dryRunResult !== "object") return out;
  for (const group of ["added", "changed", "unchanged", "replace"]) {
    const items = Array.isArray(dryRunResult[group]) ? dryRunResult[group] : [];
    for (const item of items) {
      if (!item || typeof item !== "object" || typeof item.name !== "string" || item.name === "") continue;
      const v = typeof item.expectedVersion === "number"
        ? item.expectedVersion
        : typeof item.version === "number"
          ? item.version
          : 0;
      out[item.name] = v;
    }
  }
  return out;
}

/**
 * "Used in last turn" marker: true when `lastInjectedAt` falls inside the latest turn's
 * window (after the previous turn, no later than the latest turn's recorded timestamp).
 * Turns come newest-first from GET /tenants/:id/history but any order works.
 */
export function wasInjectedInLastTurn(lastInjectedAt, turns) {
  if (!lastInjectedAt || !Array.isArray(turns)) return false;
  const list = turns.filter((t) => t && typeof t === "object");
  if (list.length === 0) return false;
  const ordered = list.slice().sort((a, b) => {
    const sa = Number(a.seq), sb = Number(b.seq);
    if (Number.isFinite(sa) && Number.isFinite(sb) && sa !== sb) return sb - sa;
    return String(b.at ?? "").localeCompare(String(a.at ?? ""));
  });
  const latest = ordered[0];
  const previous = ordered[1];
  const injected = Date.parse(lastInjectedAt);
  const latestAt = Date.parse(latest?.at);
  if (!Number.isFinite(injected) || !Number.isFinite(latestAt)) return false;
  if (injected > latestAt) return false;
  if (previous) {
    const previousAt = Date.parse(previous.at);
    if (Number.isFinite(previousAt) && injected <= previousAt) return false;
  }
  return true;
}

/** Default injectFor by kind (server DEFAULT_INJECT_FOR mirror); returns a fresh array. */
export function defaultInjectFor(kind) {
  return kind === "secret" ? ["session", "bearer"] : ["session", "bearer", "attach"];
}

/** Display text for a secret's effective value cell (never derived from the value). */
export function variableSecretDisplay(kind) {
  return kind === "secret" ? "set — write-only" : "";
}

/** Badge label for a row source scope. */
export function formatVariableSource(source) {
  if (source === "platform") return "Platform";
  if (source === "team") return "Team";
  if (source === "personal") return "Personal";
  return source == null ? "" : String(source);
}

/** Shared-files warning mirror of the server's PERSONAL_VARIABLES_WARNING (routes/variables.ts). */
export const VARIABLE_PERSONAL_WARNING =
  "Personal variables apply only to your own turns. The agent can write their values into shared project files that other team members can see.";

/** Create/edit form warning shown when the personal scope is selected. */
export const VARIABLE_PERSONAL_FORM_WARNING =
  "Personal variables apply only to your turns; the agent can write them into shared project files visible to other team members.";

/** Explanatory note for rows the Variables tab cannot mutate (platform-managed rows). */
export const VARIABLE_PLATFORM_NOTE = "Managed by platform administrators (admin console/API)";

/**
 * Per-row action routing for the Variables tab (stage 7 review H1). Personal rows are
 * self-only and must call `/me/variables*`; team rows call the tenant endpoints; platform
 * rows are managed by platform administrators and expose no edit/delete/history/rollback
 * actions (copy-name and override metadata remain available in the row renderer).
 * Returns { base: "personal" | "tenant" | null, canEdit, canDelete, canHistory,
 * canRollback, note }.
 */
export function variableRowActions(row) {
  const source = row && typeof row === "object" ? row.source : undefined;
  if (source === "personal") {
    return { base: "personal", canEdit: true, canDelete: true, canHistory: true, canRollback: true, note: "" };
  }
  if (source === "team") {
    return { base: "tenant", canEdit: true, canDelete: true, canHistory: true, canRollback: true, note: "" };
  }
  if (source === "platform") {
    return {
      base: null,
      canEdit: false,
      canDelete: false,
      canHistory: false,
      canRollback: false,
      note: VARIABLE_PLATFORM_NOTE,
    };
  }
  return {
    base: null,
    canEdit: false,
    canDelete: false,
    canHistory: false,
    canRollback: false,
    note: "Read-only row — unknown source",
  };
}

/** URL base for a Variables API action: personal -> /me/variables, tenant -> /tenants/:id/variables. */
export function variableScopeBase(base, tenantId) {
  if (base === "personal") return "/me/variables";
  if (base === "tenant") return `/tenants/${encodeURIComponent(tenantId)}/variables`;
  return null;
}

/** Form scope initial value for a row: personal rows lock to personal; team/platform default to team. */
export function variableEditorScope(row) {
  return row && row.source === "personal" ? "personal" : "team";
}

/** True when any listed row (or shadowed layer) is personal scope. */
export function hasPersonalVariableRows(rows) {
  if (!Array.isArray(rows)) return false;
  return rows.some((row) => {
    if (!row || typeof row !== "object") return false;
    if (row.source === "personal" || row.scope === "personal") return true;
    return Array.isArray(row.overrides) && row.overrides.some((ov) => ov && ov.scope === "personal");
  });
}

/** Warning text to show when personal rows/source are visible, or "" when none are. */
export function personalVariablesWarning(rows) {
  return hasPersonalVariableRows(rows) ? VARIABLE_PERSONAL_WARNING : "";
}
