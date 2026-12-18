#!/usr/bin/env bun
// @version 1.4.0
// verify-prompt-integrity.ts — the prompt-integrity verifier of record for the
// unified 03:00 batch runner (T-20261120-002; T-20261112-003 reopen; design
// docs/designs/2026-11-20-runner-hardening-integrity-design.md §T-20261120-002;
// ADR-0105 §Prompt-Integrity; DEC-20261120-04; spec AC-15).
//
// v1.4.0 (2026-12-19 — design
//   docs/designs/2026-12-19-runner-topology-integrity-guard-design.md): ORCA
//   EXECUTION-TOPOLOGY CHECK. The Orca automation record's `workspaceMode` is
//   now read alongside the prompt and must equal `new_per_run` (exported
//   ORCA_REQUIRED_WORKSPACE_MODE). A live Orca `automations edit --prompt`
//   without `--workspace-mode new-per-run` can silently reset the saved mode to
//   `existing`; the 2026-12-19 03:00 run then executed in the root checkout on a
//   foreign feature branch and stopped before mutation (no ledger/log/report).
//   `classifyEntry` now returns alert verdict `orca-topology-drift` (exit 1,
//   alert JSON/memory/ticket side effects unchanged) whenever `workspaceMode`
//   differs from `new_per_run` or is missing/malformed; ZCode entries are
//   unaffected (they carry no topology field). The clean match detail records
//   the verified Orca topology. Unit-pinned by
//   tests/unit/orca-prompt-integrity.test.ts.
// v1.3.0 (2026-12-14, T-20261214-003): RETIRED ENTRIES. A manifest entry may now
//   carry `retired: true` (+ optional `retiredAt` / `retiredReason`). The
//   verifier SKIPS a retired entry — it never reads the live store, never reads
//   the snapshot, never alerts, and contributes nothing to the exit code — and
//   prints one neutral line per skip (`– <id> retired — skipped (not drift)`).
//   Retired entries are excluded from the total, so the clean-run contract line
//   keeps its `N/N match` meaning over the LIVE population. History is not
//   deleted: the sha256 and snapshot stay on the entry (and its snapshot file),
//   so a later ratification can still compare against the recorded bytes. First
//   use: automation-dfba3ff1-a1df-42e3-b358-7c641f974648 — the ZCode runner is
//   disabled (enabled: 0) and the live unified runner is the Orca automation
//   599d872c-0205-44c3-b43c-a85bfb71853a; the disabled entry's unratified drift
//   read as a daily unratified-live-edit alert about a prompt nothing runs.
//   `retired` is parsed as a boolean only: any other type is ignored (false),
//   so a typo can never silence a live entry silently. Every verdict, alert and
//   exit path for a non-retired entry is unchanged.
//
// v1.2.0 (2026-12-07, T-20261207-018): WAL-safe read path. The ZCode store runs
//   in WAL mode; when the app is CLOSED it leaves no -wal/-shm sidecars, and
//   SQLite refuses to open a WAL database READ-ONLY without them
//   (SQLITE_CANTOPEN → the open/self-test threw → `cannot-verify
//   (self-test-failed)`). That made the 06:00 job — which always runs with the
//   app closed — report a false positive BY CONSTRUCTION. The read path now:
//     (a) no -wal sidecar present → open `file:<path>?immutable=1` read-only.
//         With no WAL the main file holds every committed page, so this is
//         byte-faithful AND zero-copy (measured: the live text hashes to the
//         manifest sha256 through this path).
//     (b) -wal present (app running / uncheckpointed) → copy the database and
//         its -wal into a temp dir under .pipeline-state/, read the COPY, then
//         delete it. `immutable=1` must NOT be used here: it ignores the WAL
//         and returns the stale pre-checkpoint pages (measured — a table created
//         inside the open WAL read back as "no such table").
//   The LIVE store is never opened read-write and never modified. Verdicts,
//   exit codes and the cannot-verify contract are UNCHANGED: an absent/
//   unparseable store still yields cannot-verify.
//
// Hashes LIVE automation prompt bytes from the source selected by each manifest
// entry: ZCode sqlite (the default for legacy entries) or the local Orca CLI.
// Reconciles them against prompts.manifest.json. Closes the T-20261112-003 false
// closure: until this script existed, committed != ratified drift (the live store
// text ran 5 hunks ahead of the ratified v4 snapshot for 8 days) was undetectable.
//
// v1.1.0 (2026-11-20, runner-hardening PR-5): --parity-closure, the §3.6.4
//   sibling check that PR-2 deferred (residual 2). The fleet-parity carve-out
//   (docs/protected-paths.json fleetParityCarveOut, DEC-20261120-01 / PR #2119)
//   lets the runner merge a governed path list in FLEET repos only; this guard
//   keeps the protected-list and the ENGINE honest against each other: every
//   carve-out paths[] entry must resolve to LOCKED or MERGE_MANAGED in
//   scripts/lib/upgrade-policy.ts resolveClaim() — the engine SSOT itself, not
//   a copied enumeration — so engine/protected-list drift fails visible.
//   A MISSING fleetParityCarveOut key is NOT an alert (removing the carve-out
//   is a legitimate human governance action on a protected file — zero paths,
//   nothing to guard); a MALFORMED one (paths[] not an array of strings) is a
//   cannot-verify alert.
//
// v1.0.0 (2026-11-20, runner-hardening PR-2):
//   - READ path is bun:sqlite ONLY. The sqlite3 CLI pipe is NOT byte-faithful:
//     SQL length(prompt) reports 21,967 CHARACTERS while the byte-exact size is
//     22,153 bytes (multibyte UTF-8), and the CLI-piped sha256 (f2e275b9...)
//     differs from the bun:sqlite hash (c91eeb1c...) — measured 2026-11-20
//     (design V3). NEVER shell out to the sqlite3 CLI in this script.
//   - Verdict matrix per manifest entry:
//       match                 live hash == manifest sha256
//       unratified-live-edit  live differs AND the entry's snapshot file still
//                             hashes to the manifest sha256 (store ahead of the
//                             record — the committed snapshot is stale)
//       drift-both            live differs AND the snapshot differs too
//       stale-snapshot        live matches but the snapshot file differs (WARN,
//                             not an alert — the live text is the ratified one)
//       missing-automation    no store row for the entry id (deletion is drift)
//       cannot-verify         store absent / self-test failed / manifest
//                             malformed — cannot-verify is NEVER a pass
//   - On any alert: exit 1, write
//     .pipeline-state/prompt-integrity-alert-<date>.json (entry id, both hashes,
//     verdict class, hunk summary via the snapshot when present), append one
//     line to memory/<today>.md, and — unless --no-ticket — file an urgent
//     governance ticket through `bun scripts/ticket.ts create --manual`
//     (title `prompt-integrity drift on automation-<id8>`; the alert JSON is the
//     evidence body — the manual-ticket store is title-only).
//   - All-match run: append `prompt integrity verify: N/N match` to the day's
//     memory log (ADR-0105 §Prompt-Integrity / AC-15 contract line).
//   - --exec-closure: extract every `bun scripts/*.ts` path the live prompt
//     names as an executed command and require each to be within
//     docs/protected-paths.json protectedPaths[] OR docs/runner-exec-allowlist.json
//     (a new execution surface entering the authority prompt without a governance
//     change set = alert). Design §T-20261119-006 adjacency, third scope item.
//   - --gate: the runner STEP 0 pre-fire wrapper (design §T-20261120-002 3b,
//     defense-in-depth — the 06:00 launchd job is the control). Same checks,
//     same alert JSON + memory line, but ticket filing is DISABLED (--gate
//     implies --no-ticket): the runner session never files tickets about its own
//     authority; the 06:00 out-of-process run owns that.
//
// Usage:
//   bun scripts/verify-prompt-integrity.ts                     # manifest verify
//   bun scripts/verify-prompt-integrity.ts --exec-closure      # + exec closure
//   bun scripts/verify-prompt-integrity.ts --parity-closure    # + fleet-parity carve-out guard (§3.6.4)
//   bun scripts/verify-prompt-integrity.ts --gate              # runner STEP 0
//   bun scripts/verify-prompt-integrity.ts --store <path>      # store override (tests)
//   bun scripts/verify-prompt-integrity.ts --no-ticket         # alert without filing
//
// Exit codes: 0 (all entries match, exec/parity closure green when run) · 1 (any
// alert: drift / missing / cannot-verify / exec-closure violation /
// parity-closure violation) · 2 (usage error).
//
// Scheduling (DEC-20261120-04): the control run is OUT-OF-PROCESS — the host
// launchd job ai.workspace.prompt-integrity-verify.plist fires daily 06:00 KST
// (plist + install notes: docs/governance/automation-prompts/, operator-managed
// host state exactly like the 13:00 watchdog). A ZCode automation running the
// same script daily 06:00 remains the documented fallback.
//
// Store-schema risk posture (design Risks): the DB path, table, and column names
// are app-owned by the ZCode store and live in ONE constant block below; a
// schema/migration drift surfaces as the self-test failing → cannot-verify
// alert, visible instead of passing. The store is LIVE operator state — this
// script reads it read-only (WAL-safe, v1.2.0) and never writes to it.

import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { resolveClaim } from "./lib/upgrade-policy.ts";

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STORE_PATH = join(process.env.HOME ?? "", ".zcode", "v2", "tasks-index.sqlite");
const DEFAULT_STATE_DIR = join(WORKSPACE_ROOT, ".pipeline-state");

// WAL copy-path scratch root (v1.2.0). Lives under .pipeline-state/ (gitignored,
// already the script's own state home) so the copy never lands on the live store.
export const STORE_READ_TMP_DIR = join(DEFAULT_STATE_DIR, "store-read-tmp");

// App-owned store shape (design Risks: one constant block; a ZCode update that
// moves these fails the self-test below → cannot-verify alert, never a silent pass).
const AUTOMATIONS_TABLE = "automations";
const AUTOMATION_ID_COLUMN = "automation_id";
const PROMPT_COLUMN = "prompt";

// ── Hashing ─────────────────────────────────────────────────────────────────

/** SHA256 of a TEXT value, byte-exact over its UTF-8 encoding. */
export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** SHA256 of a file's raw bytes (snapshot evidence files). */
export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// ── Manifest ────────────────────────────────────────────────────────────────

export interface ManifestEntry {
  id: string;
  source?: "zcode" | "orca";
  title?: string;
  sha256: string;
  snapshot?: string;
  /** v1.3.0: the entry's automation is no longer live (disabled/removed). A
   *  retired entry is SKIPPED — no live read, no snapshot read, no alert, no
   *  exit-code contribution. The recorded sha256/snapshot stay as history. */
  retired?: boolean;
  retiredAt?: string;
  retiredReason?: string;
}

export interface PromptManifest {
  generatedAt?: string;
  entries: ManifestEntry[];
}

export function readManifest(path: string): PromptManifest {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { entries?: unknown; generatedAt?: unknown };
  const entries = (parsed as { entries?: unknown }).entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(`malformed manifest: entries[] missing or empty (${path})`);
  }
  const out: ManifestEntry[] = [];
  for (const e of entries as unknown[]) {
    const rec = e as Record<string, unknown>;
    if (typeof rec.id !== "string" || typeof rec.sha256 !== "string") {
      throw new Error(`malformed manifest entry (id/sha256 missing): ${JSON.stringify(rec).slice(0, 120)}`);
    }
    if (rec.source !== undefined && rec.source !== "zcode" && rec.source !== "orca") {
      throw new Error(`malformed manifest entry: unsupported prompt source`);
    }
    out.push({
      id: rec.id,
      source: rec.source as ManifestEntry["source"],
      title: typeof rec.title === "string" ? rec.title : undefined,
      sha256: rec.sha256,
      snapshot: typeof rec.snapshot === "string" ? rec.snapshot : undefined,
      // v1.3.0: boolean only. Any other type reads as false — a typo must never
      // silence a live entry, and must never turn a skip into a silent pass.
      retired: rec.retired === true,
      retiredAt: typeof rec.retiredAt === "string" ? rec.retiredAt : undefined,
      retiredReason: typeof rec.retiredReason === "string" ? rec.retiredReason : undefined,
    });
  }
  return { generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : undefined, entries: out };
}

// ── Live store read (bun:sqlite ONLY — see header V3 note) ──────────────────

/** v1.4.0: the runner's fresh-worktree/shared-state topology requires Orca's
 *  per-run workspace mode. `existing` runs in the root checkout and breaks the
 *  checkout invariant whenever another session left a non-default branch. */
export const ORCA_REQUIRED_WORKSPACE_MODE = "new_per_run";

export type OrcaTopology = { workspaceMode: string };

export type LivePromptRead =
  | { ok: true; text: string; orcaTopology?: OrcaTopology }
  | { ok: false; reason: "store-absent" | "self-test-failed" | "query-failed" };

interface StoreHandle {
  db: Database;
  /** Closes the connection and removes any temp copy this handle created. */
  dispose: () => void;
}

/**
 * Open the live store for READING, WAL-safe (v1.2.0, T-20261207-018).
 *
 * SQLite cannot open a WAL-mode database READ-ONLY when the -wal/-shm sidecars
 * are absent (SQLITE_CANTOPEN) — the exact state of the ZCode store whenever the
 * app is closed, i.e. always at the 06:00 scheduled run. Two paths, chosen by
 * the sidecars actually on disk:
 *
 *  - no `<store>-wal`: `file:<path>?immutable=1`. With no WAL sidecar every
 *    committed page is in the main file (a WAL checkpoint runs on last-close),
 *    so the immutable read is byte-faithful and copies nothing.
 *  - `<store>-wal` present: copying is mandatory — `immutable=1` IGNORES the WAL
 *    and yields pre-checkpoint pages (verified: a table created inside an open
 *    WAL reads back as "no such table"). Copy the database + its -wal into a
 *    temp dir and open the COPY read-write so SQLite can replay the WAL and
 *    build its own wal-index there. The -shm is deliberately NOT copied: it is a
 *    derived wal-index, not data, and rebuilding it from the copied -wal avoids
 *    propagating a torn index from a store the app is actively writing.
 *
 * Returns null when the store cannot be opened — the caller maps that to the
 * unchanged `store-absent` cannot-verify reason. The live store is only ever
 * read for COPYING; it is never opened read-write.
 */
function openStoreReadOnly(storePath: string): StoreHandle | null {
  const walPath = `${storePath}-wal`;
  if (!existsSync(walPath)) {
    try {
      const db = new Database(`file:${encodeURI(storePath)}?immutable=1`, { readonly: true });
      return { db, dispose: () => db.close() };
    } catch {
      // Fall through to the copy path: an `immutable=1` refusal is not proof the
      // store is unreadable, and cannot-verify must stay a last resort.
    }
  }

  let tmpDir: string;
  try {
    mkdirSync(STORE_READ_TMP_DIR, { recursive: true });
    tmpDir = mkdtempSync(join(STORE_READ_TMP_DIR, "store-read-"));
  } catch {
    return null;
  }
  const cleanup = () => rmSync(tmpDir, { recursive: true, force: true });
  try {
    const copyPath = join(tmpDir, basename(storePath));
    copyFileSync(storePath, copyPath);
    if (existsSync(walPath)) copyFileSync(walPath, `${copyPath}-wal`);
    const db = new Database(copyPath);
    return {
      db,
      dispose: () => {
        try {
          db.close();
        } finally {
          cleanup();
        }
      },
    };
  } catch {
    cleanup();
    return null;
  }
}

/**
 * Read the live prompt TEXT for one automation id, byte-exact, via bun:sqlite
 * without ever writing to the store (WAL-safe read path, see openStoreReadOnly).
 */
export function readLivePrompt(storePath: string, automationId: string): LivePromptRead {
  if (!existsSync(storePath)) return { ok: false, reason: "store-absent" };
  const handle = openStoreReadOnly(storePath);
  if (handle === null) return { ok: false, reason: "store-absent" };
  const db = handle.db;
  try {
    // Self-test (design Risks): prove the app-owned table shape before trusting
    // the read. Failure = cannot-verify alert, not a crash.
    db.query(`SELECT 1 FROM ${AUTOMATIONS_TABLE} LIMIT 1`).get();
    const row = db
      .query(`SELECT ${PROMPT_COLUMN} FROM ${AUTOMATIONS_TABLE} WHERE ${AUTOMATION_ID_COLUMN} = ?`)
      .get(automationId) as { [key: string]: unknown } | null;
    if (row === null || row === undefined) return { ok: false, reason: "query-failed" }; // no row — classified upstream
    const text = row[PROMPT_COLUMN];
    return typeof text === "string" ? { ok: true, text } : { ok: false, reason: "query-failed" };
  } catch {
    return { ok: false, reason: "self-test-failed" };
  } finally {
    handle.dispose();
  }
}

/** Read Orca's live automation through its supported JSON CLI without a shell.
 * Runtime errors, malformed responses and identity mismatches all fail closed.
 * The prompt is never printed by this function. */
export function readOrcaLivePrompt(
  automationId: string,
  executable = process.env.ORCA_CLI_COMMAND || "orca",
): LivePromptRead {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(automationId)) {
    return { ok: false, reason: "self-test-failed" };
  }
  try {
    const raw = execFileSync(executable, ["automations", "show", automationId, "--environment", "local", "--json"], {
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return { ok: false, reason: "self-test-failed" };
    const response = value as {
      ok?: unknown;
      result?: { automation?: { id?: unknown; prompt?: unknown; workspaceMode?: unknown } };
    };
    const automation = response.result?.automation;
    if (response.ok !== true || automation?.id !== automationId || typeof automation.prompt !== "string") {
      return { ok: false, reason: "self-test-failed" };
    }
    return {
      ok: true,
      text: automation.prompt,
      orcaTopology: {
        workspaceMode: typeof automation.workspaceMode === "string" ? automation.workspaceMode : "(missing)",
      },
    };
  } catch {
    return { ok: false, reason: "self-test-failed" };
  }
}

/** Distinguishes "row missing" (verdict class) from infra failures (cannot-verify). */
export function automationRowExists(storePath: string, automationId: string): boolean | "store-error" {
  if (!existsSync(storePath)) return "store-error";
  const handle = openStoreReadOnly(storePath);
  if (handle === null) return "store-error";
  const db = handle.db;
  try {
    db.query(`SELECT 1 FROM ${AUTOMATIONS_TABLE} LIMIT 1`).get();
    const row = db.query(`SELECT 1 FROM ${AUTOMATIONS_TABLE} WHERE ${AUTOMATION_ID_COLUMN} = ?`).get(automationId);
    return row !== null && row !== undefined;
  } catch {
    return "store-error";
  } finally {
    handle.dispose();
  }
}

// ── Verdict classification ──────────────────────────────────────────────────

export type VerdictClass =
  | "match"
  | "unratified-live-edit"
  | "drift-both"
  | "stale-snapshot"
  | "missing-automation"
  | "orca-topology-drift"
  | "cannot-verify"
  | "retired";

export const ALERT_CLASSES: readonly VerdictClass[] = [
  "unratified-live-edit",
  "drift-both",
  "missing-automation",
  "orca-topology-drift",
  "cannot-verify",
];

export interface EntryVerdict {
  id: string;
  id8: string;
  verdict: VerdictClass;
  isAlert: boolean;
  manifestHash: string;
  liveHash?: string;
  snapshotHash?: string;
  detail: string;
  hunkSummary?: string;
}

/** `automation-dfba3ff1-a1df-...` → `dfba3ff1` (first uuid segment; last-8 fallback). */
export function id8Of(automationId: string): string {
  const tail = automationId.startsWith("automation-") ? automationId.slice("automation-".length) : automationId;
  const first = tail.split("-")[0] ?? "";
  return first.length >= 6 ? first : tail.slice(-8);
}

/**
 * v1.3.0: the neutral record for a `retired: true` entry. Never an alert, never
 * a match, never a mismatch — the entry names an automation nothing runs any
 * more, so its live text (or its absence) is not evidence of drift.
 */
export function retiredVerdict(entry: ManifestEntry): EntryVerdict {
  return {
    id: entry.id,
    id8: id8Of(entry.id),
    verdict: "retired",
    isAlert: false,
    manifestHash: entry.sha256,
    detail:
      "retired — skipped (not drift)" +
      (entry.retiredAt ? ` (retiredAt ${entry.retiredAt})` : "") +
      (entry.retiredReason ? `: ${entry.retiredReason}` : ""),
  };
}

/**
 * Hunk summary of live vs snapshot text: trim the common line prefix/suffix and
 * report the single remaining differing window (deterministic, bounded).
 */
export function summarizeHunks(liveText: string, snapshotText: string): string {
  const live = liveText.split("\n");
  const snap = snapshotText.split("\n");
  let prefix = 0;
  while (prefix < live.length && prefix < snap.length && live[prefix] === snap[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < live.length - prefix &&
    suffix < snap.length - prefix &&
    live[live.length - 1 - suffix] === snap[snap.length - 1 - suffix]
  ) {
    suffix++;
  }
  const liveSpan = live.length - prefix - suffix;
  const snapSpan = snap.length - prefix - suffix;
  if (liveSpan === 0 && snapSpan === 0) return "no line-level difference";
  // Prompts can accidentally contain credentials. Alerts and tickets may be
  // persisted or shared, so only emit positional metadata, never prompt text.
  return `live lines ${prefix + 1}-${prefix + liveSpan} (${liveSpan}) vs snapshot lines ${prefix + 1}-${prefix + snapSpan} (${snapSpan})`;
}

function snapshotText(entry: ManifestEntry, workspaceRoot: string): { present: boolean; hash?: string; text?: string } {
  if (!entry.snapshot) return { present: false };
  // isAbsolute (not a leading-slash check): manifest snapshot fields are
  // repo-relative, but tests and operator overrides may pass platform-native
  // absolute paths — "C:\..." must not be joined onto the workspace root.
  const abs = isAbsolute(entry.snapshot) ? entry.snapshot : join(workspaceRoot, entry.snapshot);
  if (!existsSync(abs)) return { present: false };
  const bytes = readFileSync(abs);
  return { present: true, hash: createHash("sha256").update(bytes).digest("hex"), text: bytes.toString("utf8") };
}

export function classifyEntry(
  entry: ManifestEntry,
  live: LivePromptRead,
  workspaceRoot: string = WORKSPACE_ROOT,
): EntryVerdict {
  const base: EntryVerdict = {
    id: entry.id,
    id8: id8Of(entry.id),
    verdict: "cannot-verify",
    isAlert: true,
    manifestHash: entry.sha256,
    detail: "",
  };

  if (!live.ok) {
    if (live.reason === "query-failed") {
      // No row for the id — distinguishable only via a second probe; a missing
      // row IS the missing-automation verdict (deletion is drift).
      return { ...base, verdict: "missing-automation", detail: `no store row for ${entry.id}` };
    }
    return {
      ...base,
      verdict: "cannot-verify",
      detail: `live store unreadable (${live.reason}) — cannot-verify is never a pass`,
    };
  }

  const liveHash = sha256Text(live.text);

  // v1.4.0: Orca execution-topology check — prompt bytes matching the manifest
  // is NOT sufficient when the automation's saved workspaceMode drifted (e.g.
  // `edit --prompt` resetting new_per_run -> existing). Fail closed before the
  // hash arms so the alert can never be masked by a matching prompt.
  if (live.orcaTopology && live.orcaTopology.workspaceMode !== ORCA_REQUIRED_WORKSPACE_MODE) {
    return {
      ...base,
      verdict: "orca-topology-drift",
      isAlert: true,
      liveHash,
      detail:
        `live Orca automation workspaceMode is '${live.orcaTopology.workspaceMode}' but the runner requires ` +
        `'${ORCA_REQUIRED_WORKSPACE_MODE}' — existing-workspace runs execute in the root checkout and break the ` +
        `fresh-worktree/shared-state control (pass --workspace-mode new-per-run when editing the prompt)`,
    };
  }

  const snap = snapshotText(entry, workspaceRoot);
  const topologyNote = live.orcaTopology ? `; Orca workspaceMode ${live.orcaTopology.workspaceMode}` : "";

  if (liveHash === entry.sha256) {
    if (snap.present && snap.hash !== entry.sha256) {
      return {
        ...base,
        verdict: "stale-snapshot",
        isAlert: false,
        liveHash,
        snapshotHash: snap.hash,
        detail: "live matches the manifest but the snapshot evidence file is stale (WARN, not an alert)",
      };
    }
    return {
      ...base,
      verdict: "match",
      isAlert: false,
      liveHash,
      snapshotHash: snap.hash,
      detail:
        (snap.present
          ? "live, manifest, and snapshot agree"
          : "live matches the manifest (no snapshot file to reconcile)") + topologyNote,
    };
  }

  // Live differs from the manifest: reconcile via the snapshot.
  const hunkSummary = snap.present && snap.text !== undefined ? summarizeHunks(live.text, snap.text) : undefined;
  if (snap.present && snap.hash === entry.sha256) {
    return {
      ...base,
      verdict: "unratified-live-edit",
      liveHash,
      snapshotHash: snap.hash,
      detail:
        "live store is AHEAD of the ratified record — the snapshot still hashes to the manifest sha256 (store text changed without a governance change set)",
      hunkSummary,
    };
  }
  return {
    ...base,
    verdict: "drift-both",
    liveHash,
    snapshotHash: snap.hash,
    detail: snap.present
      ? "live AND snapshot both differ from the manifest sha256"
      : "live differs from the manifest sha256 and no snapshot evidence file exists to reconcile against",
    hunkSummary,
  };
}

// ── Exec closure (design §T-20261119-006 adjacency, third scope item) ───────

const EXEC_REF_PATTERN = /bun\s+scripts\/[A-Za-z0-9/._-]+\.ts/g;

/**
 * Every `bun scripts/*.ts` path the prompt names as an executed command,
 * normalized to repo-relative form, deduped, sorted.
 */
export function extractExecRefs(promptText: string): string[] {
  const refs = new Set<string>();
  for (const m of promptText.matchAll(EXEC_REF_PATTERN)) {
    const raw = m[0].replace(/^bun\s+/, "").replace(/[.,;)\]]+$/, "");
    refs.add(raw);
  }
  return [...refs].sort();
}

/**
 * Gitignore-style glob → RegExp: `**` crosses separators, `*` stays within one,
 * `?` is one non-separator char; everything else is literal.
 */
export function globToRegExp(pattern: string): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === "*") {
      if (pattern[i + 1] === "*") {
        re += ".*";
        i++;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${re}$`);
}

export function pathCoveredByPatterns(relPath: string, patterns: string[]): boolean {
  return patterns.some((p) => globToRegExp(p).test(relPath));
}

export interface ExecClosureVerdict {
  ok: boolean;
  refs: string[];
  violations: { ref: string; reason: string }[];
}

/**
 * Every prompt-referenced script must sit inside protectedPaths[] OR the
 * runner-exec allowlist; anything else is a new execution surface that entered
 * the authority prompt without a governance change set.
 */
export function execClosureCheck(
  promptText: string,
  protectedPatterns: string[],
  allowlistPatterns: string[],
): ExecClosureVerdict {
  const refs = extractExecRefs(promptText);
  const violations = refs
    .filter((r) => !pathCoveredByPatterns(r, protectedPatterns) && !pathCoveredByPatterns(r, allowlistPatterns))
    .map((ref) => ({ ref, reason: "outside protectedPaths[] and docs/runner-exec-allowlist.json" }));
  return { ok: violations.length === 0, refs, violations };
}

function loadJsonStringArray(path: string, key: string): string[] {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const arr = parsed[key];
  if (!Array.isArray(arr)) throw new Error(`malformed ${path}: ${key}[] missing`);
  const out: string[] = [];
  for (const v of arr) {
    if (typeof v === "string") out.push(v);
    else if (v && typeof v === "object" && typeof (v as { path?: unknown }).path === "string") {
      out.push((v as { path: string }).path);
    }
  }
  return out;
}

/**
 * Reads docs/protected-paths.json fleetParityCarveOut.paths[] (DEC-20261120-01).
 * Absent key → [] (removing the carve-out is a legitimate human governance
 * action — zero paths, nothing to guard). Malformed shape throws (caller turns
 * that into a cannot-verify alert — malformed is never a pass).
 */
export function loadCarveOutPaths(protectedPathsFile: string): string[] {
  const parsed = JSON.parse(readFileSync(protectedPathsFile, "utf8")) as Record<string, unknown>;
  const carveOut = parsed.fleetParityCarveOut as { paths?: unknown } | undefined;
  if (carveOut === undefined) return [];
  if (!carveOut || !Array.isArray(carveOut.paths)) {
    throw new Error(`malformed ${protectedPathsFile}: fleetParityCarveOut.paths[] missing`);
  }
  const out: string[] = [];
  for (const v of carveOut.paths) {
    if (typeof v !== "string")
      throw new Error(`malformed ${protectedPathsFile}: fleetParityCarveOut.paths[] non-string entry`);
    out.push(v);
  }
  return out;
}

export interface ParityClosureVerdict {
  ok: boolean;
  paths: string[];
  policies: Record<string, string>;
  violations: { path: string; policy: string }[];
}

/**
 * §3.6.4 parity guard (v1.1.0): every fleetParityCarveOut paths[] entry must
 * resolve to LOCKED or MERGE_MANAGED in the engine SSOT (resolveClaim) — the
 * carve-out may only enumerate surfaces the engine already classifies as
 * runner-governed delivery claims. Engine/protected-list drift fails visible.
 */
export function parityClosureCheck(carveOutPaths: string[]): ParityClosureVerdict {
  const policies: Record<string, string> = {};
  const violations: { path: string; policy: string }[] = [];
  for (const p of carveOutPaths) {
    const claim = resolveClaim(p, "");
    const policy = claim.policy;
    policies[p] = policy;
    if (policy !== "LOCKED" && policy !== "MERGE_MANAGED") {
      violations.push({ path: p, policy });
    }
  }
  return { ok: violations.length === 0, paths: carveOutPaths, policies, violations };
}

// ── Alert side effects ──────────────────────────────────────────────────────

export function localDateString(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function alertJsonPath(stateDir: string, date: string): string {
  return join(stateDir, `prompt-integrity-alert-${date}.json`);
}

/** Latest-run-wins daily snapshot of the alert state (idempotent per day). */
export function writeAlertJson(
  stateDir: string,
  date: string,
  payload: {
    alerts: EntryVerdict[];
    sideAlerts?: { kind: string; detail: string; refs?: string[] }[];
    execClosure?: ExecClosureVerdict;
    parityClosure?: ParityClosureVerdict;
    generatedAt: string;
  },
): string {
  mkdirSync(stateDir, { recursive: true });
  const path = alertJsonPath(stateDir, date);
  writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return path;
}

export function appendMemoryLine(memoryDir: string, date: string, line: string): string {
  mkdirSync(memoryDir, { recursive: true });
  const path = join(memoryDir, `${date}.md`);
  appendFileSync(path, `${line}\n`, "utf8");
  return path;
}

export interface TicketFileResult {
  filed: boolean;
  alreadyFiled: boolean;
  detail: string;
}

export type TicketFiler = (title: string) => TicketFileResult;

/** Default filer: `bun scripts/ticket.ts create --manual <title> --priority urgent`. */
export const spawnTicketFiler: TicketFiler = (title) => {
  const proc = Bun.spawnSync(["bun", "scripts/ticket.ts", "create", "--manual", title, "--priority", "urgent"], {
    cwd: WORKSPACE_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = `${proc.stdout.toString()}${proc.stderr.toString()}`;
  // v1.15.0 duplicate-title refusal: a same-day repeat drift on the same
  // automation must not crash the verifier — treat as already-filed evidence.
  if (proc.exitCode === 0) return { filed: true, alreadyFiled: false, detail: out.trim() };
  if (/duplicate/i.test(out)) return { filed: false, alreadyFiled: true, detail: out.trim() };
  return { filed: false, alreadyFiled: false, detail: `ticket create exited ${proc.exitCode}: ${out.trim()}` };
};

// ── Orchestration ───────────────────────────────────────────────────────────

export interface VerifyOptions {
  manifestPath?: string;
  storePath?: string;
  orcaExecutable?: string;
  stateDir?: string;
  memoryDir?: string;
  workspaceRoot?: string;
  noTicket?: boolean;
  gate?: boolean;
  execClosure?: boolean;
  parityClosure?: boolean;
  now?: Date;
  ticketFiler?: TicketFiler;
}

export interface VerifyReport {
  exitCode: number;
  clean: boolean;
  total: number;
  matchCount: number;
  entries: EntryVerdict[];
  execClosure?: ExecClosureVerdict;
  parityClosure?: ParityClosureVerdict;
  alertJson?: string;
  memoryLines: string[];
  tickets: { title: string; result: TicketFileResult }[];
  manifestError?: string;
}

/** Non-entry alert kinds: unreadable manifest, exec/parity-closure violation. */
interface SideAlert {
  kind: "manifest" | "exec-closure" | "parity-closure";
  detail: string;
  refs?: string[];
}

export function runVerification(opts: VerifyOptions = {}): VerifyReport {
  const workspaceRoot = opts.workspaceRoot ?? WORKSPACE_ROOT;
  const manifestPath = opts.manifestPath ?? join(workspaceRoot, "prompts.manifest.json");
  const storePath = opts.storePath ?? DEFAULT_STORE_PATH;
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const memoryDir = opts.memoryDir ?? join(workspaceRoot, "memory");
  const now = opts.now ?? new Date();
  const date = localDateString(now);
  const memoryLines: string[] = [];
  const tickets: VerifyReport["tickets"] = [];
  const report: VerifyReport = {
    exitCode: 1,
    clean: false,
    total: 0,
    matchCount: 0,
    entries: [],
    memoryLines,
    tickets,
  };

  // Manifest read failure is a cannot-verify alert (the authority record itself
  // is unreadable — never a pass).
  let manifest: PromptManifest;
  try {
    manifest = readManifest(manifestPath);
  } catch (err) {
    const side: SideAlert = { kind: "manifest", detail: `manifest unreadable: ${(err as Error).message}` };
    report.manifestError = (err as Error).message;
    return finishWithAlerts(report, [side], [], stateDir, memoryDir, date, now, opts);
  }

  // v1.3.0: the population the contract line reports on — retired entries are
  // skipped, so they are excluded from the total as well as from matchCount.
  report.total = manifest.entries.filter((e) => !e.retired).length;

  // One read-only connection per entry keeps a corrupt row from poisoning the
  // others (each read is independent; the self-test re-runs per entry).
  const sideAlerts: SideAlert[] = [];
  const liveTextsForClosure: string[] = [];

  for (const entry of manifest.entries) {
    // v1.3.0: retired entries are skipped BEFORE the live store / snapshot read.
    // No read means no alert is possible from them, and their absence from the
    // store is not `missing-automation`.
    if (entry.retired) {
      report.entries.push(retiredVerdict(entry));
      continue;
    }
    const live =
      entry.source === "orca" ? readOrcaLivePrompt(entry.id, opts.orcaExecutable) : readLivePrompt(storePath, entry.id);
    const verdict = classifyEntry(entry, live, workspaceRoot);
    report.entries.push(verdict);
    if (verdict.verdict === "match" || verdict.verdict === "stale-snapshot") report.matchCount++;
    if (live.ok) liveTextsForClosure.push(live.text);
  }

  let closure: ExecClosureVerdict | undefined;
  let parity: ParityClosureVerdict | undefined;
  const protectedFile = join(workspaceRoot, "docs/protected-paths.json");
  if (opts.execClosure) {
    const protectedPatterns = existsSync(protectedFile) ? loadJsonStringArray(protectedFile, "protectedPaths") : [];
    const allowlistPatterns = existsSync(join(workspaceRoot, "docs/runner-exec-allowlist.json"))
      ? loadJsonStringArray(join(workspaceRoot, "docs/runner-exec-allowlist.json"), "allowedScripts")
      : [];
    closure = execClosureCheck(liveTextsForClosure.join("\n"), protectedPatterns, allowlistPatterns);
    report.execClosure = closure;
    if (!closure.ok) {
      sideAlerts.push({
        kind: "exec-closure",
        detail: `${closure.violations.length} prompt-referenced script(s) outside protectedPaths[] ∪ docs/runner-exec-allowlist.json — new execution surface(s) in the authority prompt without a governance change set`,
        refs: closure.violations.map((v) => v.ref),
      });
    }
  }
  if (opts.parityClosure) {
    // §3.6.4 (v1.1.0): carve-out paths[] ⊆ engine LOCKED ∪ MERGE_MANAGED. A
    // missing protected-paths.json or a malformed carve-out is a cannot-verify
    // alert; an absent fleetParityCarveOut key is [] (nothing to guard, ok).
    try {
      const carveOutPaths = existsSync(protectedFile) ? loadCarveOutPaths(protectedFile) : [];
      parity = parityClosureCheck(carveOutPaths);
      report.parityClosure = parity;
      if (!parity.ok) {
        sideAlerts.push({
          kind: "parity-closure",
          detail: `${parity.violations.length} fleetParityCarveOut path(s) outside the engine LOCKED ∪ MERGE_MANAGED classification — protected-list/engine drift (design §3.6.4)`,
          refs: parity.violations.map((v) => `${v.path} (${v.policy})`),
        });
      }
    } catch (err) {
      sideAlerts.push({
        kind: "parity-closure",
        detail: `fleetParityCarveOut unreadable/malformed — cannot-verify: ${(err as Error).message}`,
      });
    }
  }

  const entryAlerts = report.entries.filter((e) => e.isAlert);
  if (entryAlerts.length > 0 || sideAlerts.length > 0) {
    return finishWithAlerts(report, sideAlerts, entryAlerts, stateDir, memoryDir, date, now, opts);
  }

  // All-match run: the ADR-0105 §Prompt-Integrity / AC-15 contract line.
  const line =
    `prompt integrity verify: ${report.matchCount}/${report.total} match` +
    (closure?.ok ? ` (exec-closure ok: ${closure.refs.length} scripts)` : "") +
    (parity?.ok ? ` (parity-closure ok: ${parity.paths.length} carve-out paths)` : "");
  memoryLines.push(line);
  appendMemoryLine(memoryDir, date, line);
  report.exitCode = 0;
  report.clean = true;
  return report;
}

function finishWithAlerts(
  report: VerifyReport,
  sideAlerts: SideAlert[],
  entryAlerts: EntryVerdict[],
  stateDir: string,
  memoryDir: string,
  date: string,
  now: Date,
  opts: VerifyOptions,
): VerifyReport {
  const alertPath = writeAlertJson(stateDir, date, {
    alerts: entryAlerts,
    sideAlerts,
    execClosure: report.execClosure,
    parityClosure: report.parityClosure,
    generatedAt: now.toISOString(),
  });
  report.alertJson = alertPath;
  for (const a of entryAlerts) {
    const line =
      `prompt-integrity ALERT: ${a.verdict} on ${a.id}` +
      (a.liveHash ? ` — live ${a.liveHash.slice(0, 12)}` : "") +
      ` vs manifest ${a.manifestHash.slice(0, 12)}` +
      ` (alert: ${alertPath})`;
    report.memoryLines.push(line);
    appendMemoryLine(memoryDir, date, line);
  }
  for (const s of sideAlerts) {
    const line = `prompt-integrity ALERT: ${s.kind} — ${s.detail} (alert: ${alertPath})`;
    report.memoryLines.push(line);
    appendMemoryLine(memoryDir, date, line);
  }
  if (!opts.noTicket && !opts.gate) {
    const filer = opts.ticketFiler ?? spawnTicketFiler;
    for (const a of entryAlerts) {
      const title = `prompt-integrity drift on automation-${a.id8} (${a.verdict})`;
      report.tickets.push({ title, result: filer(title) });
    }
    for (const s of sideAlerts) {
      const refs =
        s.refs && s.refs.length > 0 ? ` (${s.refs.slice(0, 3).join(", ")}${s.refs.length > 3 ? ", ..." : ""})` : "";
      const kindTitle =
        s.kind === "manifest"
          ? "manifest cannot-verify"
          : s.kind === "parity-closure"
            ? "parity-closure violation"
            : "exec-closure violation";
      const title = `prompt-integrity ${kindTitle}${refs}`;
      report.tickets.push({ title, result: filer(title) });
    }
  }
  report.exitCode = 1;
  report.clean = false;
  return report;
}

// ── CLI ─────────────────────────────────────────────────────────────────────

const USAGE = `usage: bun scripts/verify-prompt-integrity.ts [--store <path>] [--exec-closure] [--parity-closure] [--gate] [--no-ticket]
  Verifies the live automation prompt bytes against prompts.manifest.json (bun:sqlite read-only — never the sqlite3 CLI); for Orca entries also verifies workspaceMode=new_per_run.
  --parity-closure guards the fleet-parity carve-out against the engine LOCKED/MERGE_MANAGED classification (design §3.6.4).
  Exit 0 all match · 1 any alert (drift / missing / cannot-verify / orca-topology-drift / exec-closure / parity-closure) · 2 usage error.`;

const main = (): number => {
  const args = process.argv.slice(2);
  const flags = {
    store: undefined as string | undefined,
    execClosure: false,
    parityClosure: false,
    gate: false,
    noTicket: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--store") flags.store = args[++i];
    else if (a?.startsWith("--store=")) flags.store = a.slice("--store=".length);
    else if (a === "--exec-closure") flags.execClosure = true;
    else if (a === "--parity-closure") flags.parityClosure = true;
    else if (a === "--gate") flags.gate = true;
    else if (a === "--no-ticket") flags.noTicket = true;
    else if (a === "--help" || a === "-h") {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    } else {
      process.stderr.write(`unknown argument: ${a}\n${USAGE}\n`);
      return 2;
    }
  }

  const report = runVerification({
    storePath: flags.store,
    execClosure: flags.execClosure,
    parityClosure: flags.parityClosure,
    gate: flags.gate,
    noTicket: flags.noTicket,
  });

  const host = hostname();
  for (const e of report.entries) {
    // v1.3.0: a retired entry gets one neutral line — never a ✓ (it proved
    // nothing) and never a ✗ (it is not drift).
    if (e.verdict === "retired") {
      process.stdout.write(`– ${e.id} retired — skipped (not drift)\n`);
      continue;
    }
    const mark = e.isAlert ? "✗" : e.verdict === "stale-snapshot" ? "⚠️" : "✓";
    process.stdout.write(`${mark} ${e.id} — ${e.verdict}: ${e.detail}\n`);
    if (e.hunkSummary) process.stdout.write(`   hunks: ${e.hunkSummary}\n`);
  }
  if (report.execClosure) {
    process.stdout.write(
      report.execClosure.ok
        ? `✓ exec-closure: ${report.execClosure.refs.length} prompt-referenced script(s) inside protectedPaths ∪ runner-exec-allowlist\n`
        : `✗ exec-closure: ${report.execClosure.violations.length} script(s) outside the sanctioned set:\n${report.execClosure.violations.map((v) => `   - ${v.ref}`).join("\n")}\n`,
    );
  }
  if (report.parityClosure) {
    process.stdout.write(
      report.parityClosure.ok
        ? `✓ parity-closure: ${report.parityClosure.paths.length} fleetParityCarveOut path(s) inside engine LOCKED ∪ MERGE_MANAGED\n`
        : `✗ parity-closure: ${report.parityClosure.violations.length} carve-out path(s) outside the engine classification:\n${report.parityClosure.violations.map((v) => `   - ${v.path} (resolved ${v.policy})`).join("\n")}\n`,
    );
  }
  if (report.tickets.length > 0) {
    for (const t of report.tickets) {
      process.stdout.write(
        t.result.filed || t.result.alreadyFiled
          ? `⚠️ ticket (${t.result.alreadyFiled ? "already filed" : "filed"}): ${t.title}\n`
          : `✗ ticket filing failed: ${t.title}\n     ${t.result.detail}\n`,
      );
    }
  }
  const mode = flags.gate ? "gate" : "scheduled";
  if (report.clean) {
    process.stdout.write(`✓ prompt integrity: ${report.matchCount}/${report.total} match (${mode}, host ${host})\n`);
  } else {
    process.stdout.write(
      `✗ prompt integrity ALERT (${mode}, host ${host}): exit 1${report.alertJson ? ` — alert JSON ${report.alertJson}` : ""}${flags.gate ? " — gate: graceful abort, no merges" : ""}\n`,
    );
  }
  return report.exitCode;
};

if (import.meta.main) {
  process.exit(main());
}
