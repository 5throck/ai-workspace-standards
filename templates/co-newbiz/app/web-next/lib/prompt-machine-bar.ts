// Shared prompt machine bar (ADR-0230 / design 2026-12-16-llm-output-locale
// §5.4, §10): 5-section skeleton, closed heading vocabulary and the Hangul ban.
// The registry generator enforces it over prompts.json; the Flow Console runs the
// same bar over a `pm.flow_suggest` improvement before it is marked appliable.

export const SECTION_MARKERS = [
  "# Evidence boundary",
  "# Task",
  "# Output contract",
  "# Language",
  "# Proposal-only disclaimer",
] as const;
export const LAST_MARKER = SECTION_MARKERS[SECTION_MARKERS.length - 1];

/** Gate-unlinked prompts — the ONLY set that may omit the disclaimer. */
export const GATE_UNLINKED = new Set<string>(["pm.query_classify", "s1.ksic_classify"]);

export const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

export function containsHangul(text: string): boolean {
  return HANGUL_RE.test(text);
}

export type MachineBarViolationCode =
  | "hangul"
  | "missing_section"
  | "duplicate_section"
  | "section_order"
  | "undeclared_heading";

export interface MachineBarViolation {
  code: MachineBarViolationCode;
  message: string;
}

/** Runs the three structural machine-bar checks over one system prompt text.
 * Returns every violation (deterministic order) so the console can show all of
 * them; an empty array means the text passes. */
export function promptMachineBarViolations(
  system: string,
  opts: { gateUnlinked?: boolean } = {},
): MachineBarViolation[] {
  const out: MachineBarViolation[] = [];

  const hangul = system.match(HANGUL_RE);
  if (hangul) {
    const at = system.indexOf(hangul[0]);
    out.push({
      code: "hangul",
      message: `contains Hangul (the prompt registry is English-only): "...${system.slice(Math.max(0, at - 30), at + 30)}..."`,
    });
  }

  for (const marker of SECTION_MARKERS) {
    const first = system.indexOf(marker);
    if (first !== -1 && first !== system.lastIndexOf(marker)) {
      out.push({ code: "duplicate_section", message: `has section marker '${marker}' more than once.` });
    }
  }
  const missing = SECTION_MARKERS.filter((m) => !system.includes(m));
  const requiredMissing = missing.filter((m) => !(m === LAST_MARKER && opts.gateUnlinked === true));
  if (requiredMissing.length > 0) {
    out.push({
      code: "missing_section",
      message: `is missing required section marker(s): ${requiredMissing.join(", ")}.`,
    });
  }
  const positions = SECTION_MARKERS.filter((m) => system.includes(m)).map((m) => ({
    marker: m,
    at: system.indexOf(m),
  }));
  for (let i = 1; i < positions.length; i++) {
    if (positions[i].at <= positions[i - 1].at) {
      out.push({
        code: "section_order",
        message: `section markers are out of skeleton order at '${positions[i].marker}'.`,
      });
      break;
    }
  }
  const vocabulary: ReadonlySet<string> = new Set<string>(SECTION_MARKERS);
  for (const rawLine of system.split("\n")) {
    if (!/^#\s+\S/.test(rawLine)) continue;
    const heading = rawLine.trim();
    if (!vocabulary.has(heading)) {
      out.push({
        code: "undeclared_heading",
        message: `has an undeclared section marker: "${heading}" (closed heading vocabulary — design addendum §13.6).`,
      });
    }
  }
  return out;
}
