#!/usr/bin/env bun
// @version 1.3.2
// v1.3.2 (2026-12-07, T-20261207-001 follow-up): comment accuracy only — the memo
//          comment below still described the superseded (repo root, pathspec set)
//          key; v1.3.1 keys the index by the canonical store directory. No code
//          path, verdict or cost posture changed.
// v1.3.1 (2026-12-07, T-20261207-001 follow-up — windows-latest CI): the history
//          walk is ANCHORED AT THE STORE DIRECTORY (git -C <store> log ... -- .)
//          instead of computing a pathspec with path.relative against
//          rev-parse --show-toplevel. Two real spellings of the same path broke
//          that arithmetic and silently disabled the stage: macOS /var ->
//          /private/var, and the Windows 8.3 short-name form (RUNNER~1) that
//          mkdtemp hands out while git resolves the long form — the
//          windows-latest leg caught the latter as a failing HISTORY-arm test.
//          Git now resolves the directory, so no path math can disagree with it;
//          the service dir contains governance and both archives, so one spawn
//          still covers every store path, and printed paths stay repo-relative
//          (the evidence each finding carries). Semantics, verdicts and the
//          lazy/memoized/capped cost posture are unchanged.
// v1.3.0 (2026-12-07, T-20261207-001 — spec
//          docs/designs/2026-12-07-citation-resolution-design.md): THIRD
//          RESOLUTION STAGE — commit history. A cited id that resolves in no
//          live store and no archive is no longer automatically a loss: if a
//          commit reachable from HEAD ADDED tickets/**/<id>.yaml, the citation
//          is a historical record of a ticket that existed (renamed, archived
//          and removed, or moved out of the store later) and is reported as a
//          HISTORICAL finding (INFO, non-fatal) carrying the adding commit and
//          path. Motivation (the 2026-12-06 deadlock): T-20261206-004/-005 were
//          committed and then renamed to -006/-007 in the same day's
//          renumbering; a step-3.88-required memory block citing them could not
//          be synced — leaving the citation FATALed step 3.87, and editing the
//          block's first line re-armed step 3.88's heading+firstLine matcher.
//          The only field repair so far was restoring the two ticket files
//          byte-identically, which imported another workstream's tickets into
//          an unrelated PR. Semantics preserved: an id that NEVER existed in a
//          HEAD-reachable commit still resolves nowhere and stays FATAL; the
//          union matcher is untouched (an altered block still fails 3.88); no
//          env-var/config skip path exists. Cost control: the walk is LAZY (only
//          when a live/archive miss already happened), memoized per store dir for
//          the process (dev-sync probes drift twice per run), ANCHORED AT THE
//          STORE DIRECTORY (`git -C <store> log ... -- .`, so no path arithmetic
//          can disagree with git's spelling — the macOS /var symlink and the
//          Windows 8.3 short-name form both did), --no-renames, and capped at
//          HISTORY_WALK_MAX_COMMITS. Measured 177 ms for this repository's full
//          ticket history, 217 ms end-to-end on the first miss path. No on-disk
//          cache: the 3.x band is read-only/lock-free.
// v1.2.0 (2026-11-29, T-20261129-028 — spec
//          docs/designs/2026-11-29-ticket-store-root-resolution-design.md):
//          the fatal verdict's Fix string gains the fresh-worktree branch —
//          unresolved ids in a fresh detached worktree are usually NOT data
//          loss (the live store's gitignored/untracked halves exist only in
//          the checkout that created them), so the guidance now names
//          `ticket.ts mirror-store --from <main-checkout-root>` (ticket.ts
//          v1.20.0, the sanctioned source-pair-locked byte-identical mirror)
//          before the loss-path remedies, and names restore-file as the
//          locked form of the restore. Wording-only: driftCheck's scan,
//          resolution, and verdict semantics are unchanged; the auto-mirror
//          question was ruled OFF (the gates stay read-only/lock-free).
// ticket-drift.ts — Referenced-id drift check (project-loss-hardening design
// §5.3b, T-20261104-004 item 3): every ticket id CITED in memory/YYYY-MM-DD.md
// (pattern \b[TU]-\d{8}-\d{3,4}\b) must resolve via the ticket store's
// resolveTicketLocation (live stores + both archive directories). The original
// T-20261104-004 filing silently vanished from the store while its id stayed
// cited at memory/2026-11-04.md:175 — a checkable-within-the-session defect
// nobody could detect. Read-only and lock-free by design (the dev-sync step
// runs it FATAL on the path every sync already traverses; `ticket.ts doctor`
// surfaces the same findings as the diagnostic arm). Detection is deliberately
// bounded: only ids matching the citation pattern count — free-text references
// that do not match the id shape are out of scope (design §4-B option C).
//
// v1.1.0 (2026-11-27, spec docs/designs/2026-11-27-ticket-store-drift-and-nextid-design.md
//          §3, T-20261127-001a): AMBIGUOUS vs NOT-FOUND distinction. A cited id that
//          resolves in MULTIPLE stores (resolveTicketLocation throws the typed
//          AmbiguousTicketError) is a provenance problem — the ticket EXISTS, twice —
//          not a silent loss; v1.0.0 bare-caught every throw into `unresolved` and
//          mis-reported exactly that shape as "resolve in NO store or archive"
//          (7 ids FATALed at dev-sync step 3.87 on 2026-11-26 with the wrong
//          diagnostic). The report now carries `ambiguous` findings (id, citation
//          site, both paths, stores-vs-archives scope) separately from `unresolved`,
//          and the step-3.87 presentation/decision logic moves here as exported
//          reportDriftFindings() so the FATAL semantics have ONE definition shared
//          by dev-sync, `ticket.ts doctor`, and the replay tests: unresolved >
//          0 = "fatal", ambiguous-only = "ambiguous" (non-fatal), else "pass".
//
// L0/L1 delivery note: dev-sync.ts is L0+L1 (byte-identical mirror), so this
// helper ships to templates/common/scripts/helpers. The store module it
// resolves against is L0-only (variant projects carry no ticket.ts and no
// store), so the dependency is loaded through a guarded DYNAMIC import: at L0
// it resolves and the check is fully armed; in a delivered tree the module is
// absent, the load fails, and the check degrades to a documented no-op
// (citation census only, zero findings) instead of false-FATALing every
// variant sync — the step is an L0 surface per the design scope table (§6),
// the L1 mirror carries the code only because its importer is L0+L1.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { gitCleanEnv } from "../lib/git-env.ts";

/** One citation pattern match that does not resolve in any store or archive. */
export interface DriftFinding {
  /** The cited ticket id. */
  id: string;
  /** File the citation was found in (as joined from memoryDir, e.g. memory/2026-11-04.md). */
  file: string;
  /** 1-based line number of the citation. */
  line: number;
}

/** One citation whose id resolves in MULTIPLE stores — AMBIGUITY, not loss
 * (v1.1.0, T-20261127-001a). A provenance problem: the ticket exists (twice),
 * and consumers must qualify which store they mean (governance/<id> vs
 * service/<id>) or de-duplicate the store. */
export interface AmbiguityFinding extends DriftFinding {
  /** Both conflicting file paths (governance path first). */
  locations: string[];
  /** Whether the id is double-resident in the live stores or in the archives. */
  scope: "stores" | "archives";
}

/** One citation whose id resolves only in the repository's commit history
 * (v1.3.0, T-20261207-001): a commit reachable from HEAD added the ticket file,
 * but no live store row and no archive row carries the id any more (the usual
 * cause is a rename or a renumbering). EVIDENCE, not a fabrication — the finding
 * carries the adding commit and the path the file was added at, and the id is
 * NOT reported as unresolved. */
export interface HistoricalFinding extends DriftFinding {
  /** Full SHA of the commit whose diff added the ticket file. */
  commit: string;
  /** Repo-relative path the id was added at, e.g. tickets/governance/T-....yaml. */
  path: string;
}

export interface DriftReport {
  /** Total distinct cited ids scanned (deduplicated across files). */
  cited: number;
  /** Cited ids that resolve nowhere — each is a candidate silent-loss event. */
  unresolved: DriftFinding[];
  /** Cited ids resolving in MULTIPLE stores/archives — provenance problems,
   * NOT losses (v1.1.0). Non-fatal at the step-3.87 gate. */
  ambiguous: AmbiguityFinding[];
  /** Cited ids resolving only in HEAD-reachable commit history (v1.3.0).
   * Non-fatal: the ticket provably existed, so the citation is a historical
   * record rather than a lost filing. */
  historical: HistoricalFinding[];
}

/** resolveTicketLocation's shape, structurally typed so this helper never
 * statically depends on the L0-only store module. */
type TicketLocationResolver = (serviceDir: string, governanceDir: string, id: string) => unknown;

/** The typed ambiguity error, structurally typed for the same reason. */
interface AmbiguousTicketErrorLike {
  new (
    id: string,
    locations: string[],
    scope: "stores" | "archives",
    message: string,
  ): Error & {
    readonly id: string;
    readonly locations: string[];
    readonly scope: "stores" | "archives";
  };
}

/** Ticket-id citation shape (same grammar the store enforces at its boundary:
 * T-YYYYMMDD-NNN service/governance tickets and U-YYYYMMDD-NNN upstream
 * requests; 3-4 digit seq, matching TICKET_ID_PATTERN's widened v1.5.0 form). */
const TICKET_ID_CITATION_PATTERN = /\b([TU]-\d{8}-\d{3,4})\b/g;

/** Message fragment identifying the store module's typed ambiguity throw. Used
 * as a defensive fallback when the dynamically loaded module predates the
 * AmbiguousTicketError class (message text is a stable contract pinned by the
 * ticket-id-namespacing tests). */
const AMBIGUOUS_MESSAGE_FRAGMENT = "[ticket-store] ambiguous ticket id";

/** Loads resolveTicketLocation + AmbiguousTicketError through a guarded dynamic
 * import. At L0 the L0-only store module is present and the check is fully
 * armed; in a delivered L1 tree the module does not exist and the load failure
 * degrades the check to a documented no-op (see the header note). */
async function loadStoreResolver(): Promise<{
  resolve: TicketLocationResolver;
  AmbiguousTicketError: AmbiguousTicketErrorLike | null;
} | null> {
  try {
    // computed specifier: tsc must not resolve this statically — ticket-store.ts is
    // L0-only and absent from delivered trees (TS2307 broke the L1 Typecheck CI step;
    // the runtime degrade design below is unchanged)
    const storeSpecifier = "./ticket-store.ts";
    const mod = (await import(storeSpecifier)) as {
      resolveTicketLocation: TicketLocationResolver;
      AmbiguousTicketError?: AmbiguousTicketErrorLike;
    };
    return { resolve: mod.resolveTicketLocation, AmbiguousTicketError: mod.AmbiguousTicketError ?? null };
  } catch {
    return null;
  }
}

/** Scans top-level `memory/*.md` files for ticket-id citations and resolves
 * each against the ticket store (live stores + both archives). A missing
 * memoryDir, serviceDir or governanceDir is not an error: a directory that
 * does not exist simply contributes no citations / no resolutions (variant
 * projects may not have a store yet). Unresolved ids are returned as findings
 * with file+line so triage is mechanical (design §9 risk-table row);
 * ambiguous ids (v1.1.0) are returned SEPARATELY with both paths.
 * v1.3.0 (T-20261207-001): a miss against both live stores and both archives
 * gets ONE more chance — an id whose ticket file a HEAD-reachable commit once
 * added is returned as a `historical` finding (adding commit + path) instead of
 * an unresolved one; the history walk is lazy and memoized (design
 * docs/designs/2026-12-07-citation-resolution-design.md). */
export async function driftCheck(opts: {
  memoryDir: string;
  serviceDir: string;
  governanceDir: string;
}): Promise<DriftReport> {
  const { memoryDir, serviceDir, governanceDir } = opts;
  // First-seen file:line per distinct id — a repeated citation reports once.
  const cited = new Map<string, { file: string; line: number }>();
  if (existsSync(memoryDir)) {
    for (const entry of readdirSync(memoryDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const filePath = join(memoryDir, entry.name);
      const lines = readFileSync(filePath, "utf-8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        for (const m of lines[i].matchAll(TICKET_ID_CITATION_PATTERN)) {
          const id = m[1];
          if (!cited.has(id)) cited.set(id, { file: filePath, line: i + 1 });
        }
      }
    }
  }
  const loaded = await loadStoreResolver();
  if (loaded === null) {
    // Delivered tree without the L0-only store machinery: nothing to resolve
    // against, so the check cannot distinguish loss from absence — degrade to
    // a no-op (zero findings) rather than false-FATALing every variant sync.
    return { cited: cited.size, unresolved: [], ambiguous: [], historical: [] };
  }
  const { resolve, AmbiguousTicketError } = loaded;
  const unresolved: DriftFinding[] = [];
  const ambiguous: AmbiguityFinding[] = [];
  const historical: HistoricalFinding[] = [];
  // v1.3.0: ids that missed every live/archive resolution are held here until
  // the (lazy) history stage decides historical vs unresolved.
  const missed: DriftFinding[] = [];
  for (const [id, where] of cited) {
    try {
      resolve(serviceDir, governanceDir, id);
    } catch (err: unknown) {
      // v1.1.0 (T-20261127-001a): separate AMBIGUITY (cross-store duplicate — the
      // ticket exists, twice) from NOT-FOUND (silent loss). instanceof against the
      // dynamically loaded class; message-fragment fallback keeps the distinction
      // working against an older store module that still throws a plain Error.
      const isAmbiguous =
        (AmbiguousTicketError !== null && err instanceof AmbiguousTicketError) ||
        (err instanceof Error && err.message.includes(AMBIGUOUS_MESSAGE_FRAGMENT));
      if (isAmbiguous && err instanceof Error) {
        const typed = err as Error & { locations?: unknown; scope?: unknown };
        const locations = Array.isArray(typed.locations) ? (typed.locations as string[]) : [];
        const scope = typed.scope === "archives" ? "archives" : "stores";
        ambiguous.push({ id, file: where.file, line: where.line, locations, scope });
      } else {
        missed.push({ id, file: where.file, line: where.line });
      }
    }
  }
  // v1.3.0 (T-20261207-001, design §Decision): the history stage runs ONLY when
  // something already failed live resolution — a clean sync pays no git call.
  if (missed.length > 0) {
    const index = historicalStoreIndex({ serviceDir, governanceDir });
    for (const f of missed) {
      const hit = index?.get(f.id);
      if (hit) historical.push({ ...f, commit: hit.commit, path: hit.path });
      else unresolved.push(f);
    }
  }
  return { cited: cited.size, unresolved, ambiguous, historical };
}

// --- v1.3.0 history stage (T-20261207-001) ------------------------------------
// A rename (T-20261206-004/-005 -> -006/-007 on 2026-12-06) leaves the old id
// resolving in no live store and no archive, while the repository provably held
// it. The index below answers exactly one question, from evidence: did a commit
// reachable from HEAD ADD a tickets/**/<id>.yaml file?

/** Hard ceiling on the bounded history walk. Sized far above the store's real
 * history (this repository: ~2.3k added ticket paths across all of HEAD) so it
 * never truncates in practice; it exists so a pathological repository cannot
 * turn one gate run into an unbounded walk. */
const HISTORY_WALK_MAX_COMMITS = 20000;

/** A ticket file addition: the adding commit and the repo-relative path. */
interface HistoricalAdd {
  commit: string;
  path: string;
}

/** Process-lifetime memo keyed by the CANONICAL STORE DIRECTORY the walk was
 * anchored at. dev-sync probes drift twice per run (steps 3.865 and 3.87); the
 * second probe reuses the index built by the first. Deliberately NOT an on-disk
 * cache: the 3.x gate band is read-only and lock-free by contract (design
 * §Performance). */
const historyIndexCache = new Map<string, Map<string, HistoricalAdd> | null>();

/** Ticket file basename shape (the store's own naming: <id>.yaml). */
const HISTORICAL_TICKET_FILE_PATTERN = /^([TU]-\d{8}-\d{3,4})\.yaml$/;

/** One sanitized git call. Returns null on any failure — the history stage is
 * an EVIDENCE source, so an unreadable repository degrades to "no history
 * evidence" (the id stays unresolved, fail-closed) rather than throwing inside
 * a gate. gitCleanEnv() strips a hook context's GIT_DIR et al., which would
 * otherwise redirect the walk at the wrong repository. */
function gitOutput(args: string[], cwd: string): string | null {
  try {
    const res = Bun.spawnSync(["git", ...args], {
      cwd,
      env: gitCleanEnv(),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (res.exitCode !== 0) return null;
    return res.stdout.toString();
  } catch {
    return null;
  }
}

/** Symlink- and short-name-canonical path when it resolves, else the input
 * unchanged. Used for the memo KEY only (the walk itself is anchored by git).
 * macOS fixtures live under /var -> /private/var; Windows runners hand mkdtemp'd
 * roots in 8.3 SHORT-NAME form (`RUNNER~1`) while the OS resolves the same
 * directory to the LONG form, so an uncached call could otherwise miss.
 * `realpathSync.native` is the OS call that expands short names. */
function canonicalPath(target: string): string {
  try {
    return realpathSync.native(target);
  } catch {
    try {
      return realpathSync(target);
    } catch {
      return target;
    }
  }
}

/** Builds (or returns the memoized) id -> adding-commit index for the two store
 * directories. Returns null when no store dir exists on disk, HEAD is unborn, or
 * the walk fails — callers then report the id unresolved.
 *
 * The walk is ANCHORED AT THE STORE DIRECTORY (`git -C <dir> ... -- .`) and git
 * itself resolves that directory, so no path arithmetic can disagree with git's
 * spelling of the same path (the macOS /var symlink and the Windows 8.3
 * short-name form are both real instances of that disagreement, and either one
 * silently disabled the stage when the pathspec was computed with
 * path.relative against `rev-parse --show-toplevel`). The service dir is tried
 * first because it CONTAINS governance and both archives, so one spawn covers
 * every store path. Paths that git prints stay repo-root-relative, which is the
 * `path` evidence the findings carry. */
function historicalStoreIndex(opts: { serviceDir: string; governanceDir: string }): Map<string, HistoricalAdd> | null {
  const absService = resolve(process.cwd(), opts.serviceDir);
  const absGovernance = resolve(process.cwd(), opts.governanceDir);
  const anchor = [absService, absGovernance].find((dir) => existsSync(dir));
  // No store on disk: nothing to anchor the walk at. This is the state step 3.865's
  // fresh-worktree mirror owns, and reporting the id unresolved is the fail-closed
  // direction (an absent store is exactly the silent-loss signal 3.87 exists for).
  if (anchor === undefined) return null;
  const cacheKey = canonicalPath(anchor);
  const cached = historyIndexCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const out = gitOutput(
    [
      "log",
      "HEAD",
      "--diff-filter=A",
      "--no-renames",
      "--name-only",
      `--max-count=${HISTORY_WALK_MAX_COMMITS}`,
      "--format=@@%H",
      "--",
      ".",
    ],
    anchor,
  );
  if (out === null) {
    historyIndexCache.set(cacheKey, null);
    return null;
  }
  const index = new Map<string, HistoricalAdd>();
  let commit = "";
  for (const raw of out.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("@@")) {
      commit = line.slice(2).trim();
      continue;
    }
    const match = HISTORICAL_TICKET_FILE_PATTERN.exec(basename(line));
    if (!match || !commit) continue;
    // git log is newest-first: keep the FIRST (most recent) addition of an id,
    // which is the strongest evidence for a citation written at that time.
    if (!index.has(match[1])) index.set(match[1], { commit, path: line });
  }
  historyIndexCache.set(cacheKey, index);
  return index;
}

// --- Step-3.87 gate presentation/decision (v1.1.0, spec §3.2) -----------------
// One definition of the gate's output + verdict, consumed by dev-sync step 3.87,
// `ticket.ts doctor`, and the replay tests. dev-sync exits 1 ONLY on "fatal".

const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

export type DriftGateVerdict = "pass" | "historical" | "ambiguous" | "fatal";

/** Prints the step-3.87 findings and returns the gate verdict:
 * - "fatal": at least one cited id resolves NOWHERE (silent-loss candidate) —
 *   dev-sync exits 1, exactly as before v1.1.0.
 * - "ambiguous": no unresolved ids, but ≥1 id resolves in MULTIPLE stores or
 *   archives (AMBIGUOUS — provenance problem, NOT a loss; the store files all
 *   exist). Non-fatal: dev-sync proceeds, the warning names both paths and the
 *   fix (qualify the citation or de-duplicate the store).
 * - "historical" (v1.3.0): no unresolved/ambiguous ids, but ≥1 id resolved only
 *   in HEAD-reachable commit history — the ticket exists historically (renamed
 *   or removed after the citation was written). Non-fatal and loud: every such
 *   id prints with its adding commit and path.
 * - "pass": every cited id resolves in a live store, an archive, or (lazily)
 *   history with nothing to report.
 * Precedence when several arms fire in one report: fatal > ambiguous >
 * historical > pass. Every non-fatal arm still prints its own block. */
export function reportDriftFindings(report: DriftReport): DriftGateVerdict {
  if (report.unresolved.length > 0) {
    console.error(
      `${RED}✗ Step 3.87: ticket-store memory-drift — ${report.unresolved.length} cited ticket id(s) resolve in NO store or archive, and in no commit history (of ${report.cited} cited)${RESET}`,
    );
    for (const f of report.unresolved) {
      console.error(`   ${f.id} cited at ${f.file}:${f.line}`);
    }
    console.error(
      "  Fix: restore the vanished ticket file (check tickets/governance/archive, or the sanctioned locked path ticket.ts restore-file <sourcePath> [storeDir]), or correct the citation in the named memory file if it is a typo. A ticket that was renamed keeps resolving through its old id automatically (commit history), so this id was never committed under tickets/ on this branch. Running in a fresh git worktree? This is usually NOT data loss — the live store's gitignored/untracked halves exist only in the checkout they were created in. Bring the store into THIS tree with bun scripts/ticket.ts mirror-store --from <main-checkout-root> (byte-identical, source pair-locked; spec 2026-11-29-ticket-store-root-resolution-design), then re-run /sync. If the main checkout carries another branch's in-flight tracked-ticket edits, add --absent-only (copies only what this tree lacks, never overwrites).",
    );
    return "fatal";
  }
  if (report.historical.length > 0) {
    console.log(
      `${CYAN}ℹ️  Step 3.87: ${report.historical.length} cited ticket id(s) resolve only in this repository's commit history (recorded before a rename/removal — not a loss):${RESET}`,
    );
    for (const f of report.historical) {
      console.log(`   ${f.id} cited at ${f.file}:${f.line} — added at ${f.commit.slice(0, 12)} as ${f.path}`);
    }
    console.log(
      "  Meaning: the ticket provably existed (a commit reachable from HEAD added its file) and no live row or archive row carries the id now. The memory citation is a historical record; leave it as written. Non-fatal — the sync proceeds.",
    );
  }
  if (report.ambiguous.length > 0) {
    console.warn(
      `${YELLOW}⚠️  Step 3.87: ${report.ambiguous.length} cited ticket id(s) resolve in MULTIPLE stores (AMBIGUOUS — provenance problem, not a loss):${RESET}`,
    );
    for (const f of report.ambiguous) {
      const where = f.locations.length > 0 ? f.locations.join(" and ") : "multiple stores";
      console.warn(`   ${f.id} cited at ${f.file}:${f.line} — exists in BOTH ${f.scope}: ${where}`);
    }
    console.warn(
      "  Fix: qualify the citation with 'governance/<id>' or 'service/<id>' (or de-duplicate the store). Non-fatal — the sync proceeds; every cited ticket exists.",
    );
  }
  const notes: string[] = [];
  if (report.ambiguous.length > 0) notes.push(`${report.ambiguous.length} AMBIGUOUS — see warning above`);
  if (report.historical.length > 0) notes.push(`${report.historical.length} historical — see note above`);
  const annotation = notes.length > 0 ? `; ${notes.join("; ")}` : ", all resolve";
  console.log(
    `${GREEN}✓ Step 3.87: ticket-store memory-drift check passed (${report.cited} distinct cited id(s)${annotation})${RESET}`,
  );
  if (report.ambiguous.length > 0) return "ambiguous";
  if (report.historical.length > 0) return "historical";
  return "pass";
}
