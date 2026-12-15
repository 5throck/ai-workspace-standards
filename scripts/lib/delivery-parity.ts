// @version 1.0.0
/**
 * delivery-parity.ts — deterministic project-source → template-copy delivery
 * parity check for markdown deliverable definition files.
 *
 * v1.0.0 (2026-12-15, spec
 *          docs/designs/2026-12-15-backport-delivery-parity-gate-design.md):
 *          shared pure derivation for the upstream-ticket closure gate
 *          (`ticket.ts resolve --outcome fixed`) and the report-only
 *          `ticket.ts doctor` arm.
 *
 * Pure: no filesystem, no clock, no environment reads. Callers own all I/O.
 *
 * Metric (design §Parity metric):
 *   1. Normalization drops the YAML frontmatter block (bookkeeping scalars
 *      `version:` / `last_reviewed:` are never content), strips LOCAL-PATCH
 *      marker lines, trims and collapses internal whitespace, drops blank
 *      lines, and maps the sanctioned heading alias `## Output` →
 *      `## Output Format`. Remaining markdown body lines are the comparison
 *      unit.
 *   2. Version comparison: template frontmatter `version` < project source
 *      `version` is an immediate `version-behind` finding.
 *   3. Content containment: multiset coverage of normalized project body
 *      lines found in the normalized template body; `< 0.85` (15% line-edit
 *      tolerance) is `content-diverged`.
 *   4. Missing effective template copy is `not-delivered`.
 */

/** Minimum fraction of normalized project body lines that must appear in the
 *  template copy; below this the copy is `content-diverged`. */
export const PARITY_MIN_PROJECT_LINE_COVERAGE = 0.85;

export type DeliveryParityFindingCode = "version-behind" | "content-diverged" | "not-delivered";

export type DeliveryParityFinding = {
  path: string;
  code: DeliveryParityFindingCode;
  detail: string;
};

export type DeliveryParityInput = {
  path: string;
  projectText: string;
  /** `null`/`undefined` means no effective template copy exists. */
  templateText: string | null | undefined;
};

const LOCAL_PATCH_MARKER_LINE = /^<!--\s*LOCAL-PATCH\b.*-->\s*$/;

/**
 * Normalize a markdown document into comparison body lines:
 *   - drop the YAML frontmatter block (between leading `---` delimiters);
 *   - strip lines that are `<!-- LOCAL-PATCH(...) -->` marker lines;
 *   - strip any remaining frontmatter bookkeeping scalar lines
 *     (`version:` / `last_reviewed:`);
 *   - trim each line, collapse internal whitespace, drop blank lines;
 *   - map the sanctioned canonical heading alias `## Output` →
 *     `## Output Format`.
 */
export function normalizeContentForParity(text: string): string[] {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");

  // Drop the YAML frontmatter block entirely when it is delimited at the top.
  // The measured parity metric is body-only (frontmatter is bookkeeping, not
  // deliverable content); this also removes `version` / `last_reviewed`.
  let start = 0;
  if (lines[0]?.trim() === "---") {
    let end = -1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        end = i;
        break;
      }
    }
    if (end !== -1) start = end + 1;
  }

  const out: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === "") continue;
    if (LOCAL_PATCH_MARKER_LINE.test(trimmed)) continue;
    if (/^(version|last_reviewed)\s*:/.test(trimmed)) continue;
    let line = trimmed.replace(/\s+/g, " ");
    if (line === "## Output") line = "## Output Format";
    out.push(line);
  }
  return out;
}

/** Parse a strict `X.Y.Z` semver (optional leading `v`, surrounding quotes). */
export function parseSemver(version: string): [number, number, number] | null {
  const raw = version
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .replace(/^v/, "");
  const match = raw.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Semantic compare of two `X.Y.Z` versions: negative when a < b, 0 when equal,
 *  positive when a > b. Unparseable sides compare equal (content containment
 *  still guards the pair). */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/** Extract the frontmatter `version` scalar, or null when absent/unparseable. */
export function frontmatterVersion(text: string): string | null {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0]?.trim() !== "---") return null;
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      end = i;
      break;
    }
  }
  if (end === -1) return null;
  for (let i = 1; i < end; i++) {
    const match = lines[i].match(/^version\s*:\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[1].replace(/^(["'])(.*)\1$/, "$2").trim();
    return value === "" ? null : value;
  }
  return null;
}

/** Multiset containment of normalized project body lines in the normalized
 *  template body. */
export function projectLineCoverage(
  projectText: string,
  templateText: string,
): { covered: number; total: number; ratio: number } {
  const projectLines = normalizeContentForParity(projectText);
  const templateLines = normalizeContentForParity(templateText);
  const counts = new Map<string, number>();
  for (const line of templateLines) counts.set(line, (counts.get(line) ?? 0) + 1);
  let covered = 0;
  for (const line of projectLines) {
    const remaining = counts.get(line) ?? 0;
    if (remaining > 0) {
      counts.set(line, remaining - 1);
      covered++;
    }
  }
  const total = projectLines.length;
  return { covered, total, ratio: total === 0 ? 1 : covered / total };
}

/** Scope predicate: markdown deliverable definition files only —
 *  `skills/**\/*.md` (excluding any `SKILLS.md` registry/index) and
 *  `agents/**\/*.md`. Aggregate files, scripts, config/JSON are out of scope. */
export function isParityScopePath(rel: string): boolean {
  if (typeof rel !== "string" || rel === "") return false;
  const posix = rel.replace(/\\/g, "/");
  if (posix.startsWith("/") || /^[A-Za-z]:/.test(posix)) return false;
  const segments = posix.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.length === 0 || segments.some((s) => s === "..")) return false;
  const base = segments[segments.length - 1];
  if (!base.endsWith(".md")) return false;
  if (base === "SKILLS.md") return false;
  if (segments[0] === "skills") return segments.length >= 3;
  if (segments[0] === "agents") return segments.length >= 2;
  return false;
}

/** Evaluate delivery parity for one in-scope path. Callers filter scope with
 *  `isParityScopePath` and skip paths absent on the project side. */
export function evaluateDeliveryParity(input: DeliveryParityInput): DeliveryParityFinding[] {
  const { path, projectText, templateText } = input;
  const projectVersion = frontmatterVersion(projectText);
  if (templateText === null || templateText === undefined) {
    return [
      {
        path,
        code: "not-delivered",
        detail: `no effective template copy found (project version ${projectVersion ?? "unknown"})`,
      },
    ];
  }

  const findings: DeliveryParityFinding[] = [];
  const templateVersion = frontmatterVersion(templateText);

  if (projectVersion && templateVersion && compareSemver(templateVersion, projectVersion) < 0) {
    findings.push({
      path,
      code: "version-behind",
      detail: `template version ${templateVersion} < project version ${projectVersion}`,
    });
  }

  const { covered, total, ratio } = projectLineCoverage(projectText, templateText);
  if (ratio < PARITY_MIN_PROJECT_LINE_COVERAGE) {
    findings.push({
      path,
      code: "content-diverged",
      detail:
        `project line coverage ${ratio.toFixed(3)} (${covered}/${total}) < ${PARITY_MIN_PROJECT_LINE_COVERAGE}` +
        ` — template ${templateVersion ?? "unknown"} vs project ${projectVersion ?? "unknown"}`,
    });
  }

  return findings;
}
