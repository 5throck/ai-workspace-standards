#!/usr/bin/env bun
// @version 1.2.0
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

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

export interface DriftReport {
  /** Total distinct cited ids scanned (deduplicated across files). */
  cited: number;
  /** Cited ids that resolve nowhere — each is a candidate silent-loss event. */
  unresolved: DriftFinding[];
  /** Cited ids resolving in MULTIPLE stores/archives — provenance problems,
   * NOT losses (v1.1.0). Non-fatal at the step-3.87 gate. */
  ambiguous: AmbiguityFinding[];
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
 * ambiguous ids (v1.1.0) are returned SEPARATELY with both paths. */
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
    return { cited: cited.size, unresolved: [], ambiguous: [] };
  }
  const { resolve, AmbiguousTicketError } = loaded;
  const unresolved: DriftFinding[] = [];
  const ambiguous: AmbiguityFinding[] = [];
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
        unresolved.push({ id, file: where.file, line: where.line });
      }
    }
  }
  return { cited: cited.size, unresolved, ambiguous };
}

// --- Step-3.87 gate presentation/decision (v1.1.0, spec §3.2) -----------------
// One definition of the gate's output + verdict, consumed by dev-sync step 3.87,
// `ticket.ts doctor`, and the replay tests. dev-sync exits 1 ONLY on "fatal".

const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";

export type DriftGateVerdict = "pass" | "ambiguous" | "fatal";

/** Prints the step-3.87 findings and returns the gate verdict:
 * - "fatal": at least one cited id resolves NOWHERE (silent-loss candidate) —
 *   dev-sync exits 1, exactly as before v1.1.0.
 * - "ambiguous": no unresolved ids, but ≥1 id resolves in MULTIPLE stores or
 *   archives (AMBIGUOUS — provenance problem, NOT a loss; the store files all
 *   exist). Non-fatal: dev-sync proceeds, the warning names both paths and the
 *   fix (qualify the citation or de-duplicate the store).
 * - "pass": every cited id resolves in exactly one store or archive. */
export function reportDriftFindings(report: DriftReport): DriftGateVerdict {
  if (report.unresolved.length > 0) {
    console.error(
      `${RED}✗ Step 3.87: ticket-store memory-drift — ${report.unresolved.length} cited ticket id(s) resolve in NO store or archive (of ${report.cited} cited)${RESET}`,
    );
    for (const f of report.unresolved) {
      console.error(`   ${f.id} cited at ${f.file}:${f.line}`);
    }
    console.error(
      "  Fix: restore the vanished ticket file (check tickets/governance/archive, git history of tickets/, or the sanctioned locked path ticket.ts restore-file <sourcePath> [storeDir]), or correct the citation in the named memory file if it is a typo. Running in a fresh git worktree? This is usually NOT data loss — the live store's gitignored/untracked halves exist only in the checkout they were created in. Bring the store into THIS tree with bun scripts/ticket.ts mirror-store --from <main-checkout-root> (byte-identical, source pair-locked; spec 2026-11-29-ticket-store-root-resolution-design), then re-run /sync. If the main checkout carries another branch's in-flight tracked-ticket edits, add --absent-only (copies only what this tree lacks, never overwrites).",
    );
    return "fatal";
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
    console.log(
      `${GREEN}✓ Step 3.87: ticket-store memory-drift check passed (${report.cited} distinct cited id(s); ${report.ambiguous.length} AMBIGUOUS — see warning above)${RESET}`,
    );
    return "ambiguous";
  }
  console.log(
    `${GREEN}✓ Step 3.87: ticket-store memory-drift check passed (${report.cited} distinct cited id(s), all resolve)${RESET}`,
  );
  return "pass";
}
