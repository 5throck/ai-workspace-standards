/**
 * Ticket content classification for ADR-0110.
 * Findings contain locations and metadata only, never the matching text.
 * @version 1.3.0
 * v1.3.0 (2026-12-06, merge of two deliveries): the delegation change-request
 *          prose surfaces (scope_summary, security_review.conditions,
 *          rejection.reason, approval.escalation_reason,
 *          security_review.degraded_capabilities) and the completion `evidence`
 *          entries are both scanned. Machine fields (ids, hashes, DEC ids,
 *          timestamps) are deliberately not scanned.
 * v1.2.0 (2026-12-06, QA L-4): security_review.degraded_capabilities joins the
 *          scanned leaves (a reviewer-authored string array). Machine fields stay
 *          unscanned.
 * v1.1.0 (2026-12-06, spec 2026-12-06-spoke-delegation-improvement-gate-design
 *          §5.5): the delegation change-request prose surfaces join the scanned
 *          leaves.
 * v1.1.0 (2026-12-06, spec docs/designs/2026-12-06-ticket-completion-evidence-design.md):
 *   `evidence` joins the scanned free-text surfaces. Completion evidence is
 *   operator/agent prose written on the done transition, and governance tickets are
 *   git-tracked, so an unclassified evidence string could carry a secret into git with
 *   no block and no receipt. Array leaves are walked as `evidence[i]` by the existing
 *   textLeaves() recursion, so the P:/K:/D: rules and receipt grammar reach it exactly
 *   as they reach `result` — no separate code path.
 */
// @l2-propagate: false

export type ContentFamily = "patterns" | "denylist" | "keywords";
export type ContentVerdict = "HARD" | "ACK" | "DISPLAY";
export type ContentMode = "off" | "shadow" | "enforce";

export interface ContentFinding {
  ruleKey: string;
  family: ContentFamily;
  verdict: ContentVerdict;
  fieldPath: string;
  occurrence: number;
  spanLength: number;
  overridable: boolean;
  denylistLine?: number;
}

export interface SensitiveTerm {
  term: string;
  line: number;
}

interface Rule {
  key: string;
  family: ContentFamily;
  verdict: ContentVerdict;
  expression: RegExp;
  overridable?: boolean;
  validate?: (match: string) => boolean;
}

const placeholder =
  /^(?:your[_-]?(?:api[_-]?)?(?:key|token|secret)(?:[_-]?here)?|replace[_-]?with[_-]?actual|example[._-]com|\$\{[^}]+\}|<[^>]+>)$/i;
const excludedPaths = new Set(["upstream.dedupe_key", "upstream.request_sha256"]);
const entropy = (value: string): number => {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  return [...counts.values()].reduce((total, count) => {
    const p = count / value.length;
    return total - p * Math.log2(p);
  }, 0);
};

const rules: Rule[] = [
  {
    key: "P:pem-private-key",
    family: "patterns",
    verdict: "HARD",
    expression: /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/g,
  },
  {
    key: "P:vendor-token",
    family: "patterns",
    verdict: "HARD",
    expression:
      /\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|sk-ant-api03-[A-Za-z0-9_-]{93}|sk-proj-[A-Za-z0-9_-]{40,})\b/g,
  },
  {
    key: "P:password-hash-format",
    family: "patterns",
    verdict: "HARD",
    expression: /\$(?:2[aby]|argon2(?:id|i|d)|5|6)\$[^\s]+/g,
  },
  {
    key: "P:url-credentials",
    family: "patterns",
    verdict: "HARD",
    expression: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@[^\s/]+/gi,
  },
  {
    key: "P:secret-assignment",
    family: "patterns",
    verdict: "HARD",
    expression: /\b(?:password|secret|token|api[_ -]?key|client[_ -]?secret)\s*[:=]\s*["']?([^\s"',;]{8,})/gi,
    validate: (match) => {
      const value = match.replace(/^.*?[:=]\s*["']?/, "");
      return !placeholder.test(value);
    },
  },
  {
    key: "P:jwt",
    family: "patterns",
    verdict: "HARD",
    expression: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    validate: (match) => {
      try {
        const json = JSON.parse(Buffer.from(match.split(".")[0], "base64url").toString("utf8"));
        return !!json && typeof json === "object" && !Array.isArray(json);
      } catch {
        return false;
      }
    },
  },
  { key: "P:national-id", family: "patterns", verdict: "HARD", expression: /\b\d{6}-[1-4]\d{6}\b/g, overridable: true },
  { key: "P:long-hex", family: "patterns", verdict: "ACK", expression: /\b[0-9a-f]{32,}\b/gi, overridable: true },
  {
    key: "P:high-entropy",
    family: "patterns",
    verdict: "ACK",
    expression: /\b[A-Za-z0-9_+/-]{32,}={0,2}\b/g,
    overridable: true,
    validate: (match) => entropy(match) >= 4,
  },
  {
    key: "P:short-hex",
    family: "patterns",
    verdict: "DISPLAY",
    expression: /(?:\b(?:commit|sha|pin)\s*[:#]?\s*|@)[0-9a-f]{7,40}\b/gi,
  },
  {
    key: "K:credential-handling",
    family: "keywords",
    verdict: "ACK",
    expression:
      /\b(?:stor(?:e|es|ed|ing)|deriv(?:e|es|ed|ing)|salt(?:s|ed|ing)?|validat(?:e|es|ed|ing)|leak(?:s|ed|ing)?)\s+(?:\w+\s+){0,3}(?:passwords?|credentials?|tokens?|secrets?|hash(?:es)?)\b/gi,
  },
  {
    key: "K:vuln-detail",
    family: "keywords",
    verdict: "ACK",
    expression:
      /\b(?:exploit(?:ation|able|ed)?|proof[- ]of[- ]concept|poc|payload|injection(?:\s+in\s+\S+)?|CVE-\d{4}-\d{4,}\s+(?:in|on|affects)\s+\S+)\b/gi,
  },
  {
    key: "K:personal-contact",
    family: "keywords",
    verdict: "ACK",
    expression:
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|(?<!\d)(?:\+\d{1,3}[ .-]?)?(?:\d{2,4}[ .-]){2}\d{3,4}(?!\d)/gi,
    validate: (match) =>
      !/(?:^|\.)noreply\./i.test(match.split("@")[1] ?? "") && !/@(?:example\.(?:com|org|net))$/i.test(match),
  },
];

function textLeaves(value: unknown, path: string, out: Array<[string, string]>): void {
  if (excludedPaths.has(path)) return;
  if (typeof value === "string") {
    out.push([path, value]);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => textLeaves(v, `${path}[${i}]`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [index, [key, child]] of Object.entries(value).entries()) {
      // Input keys are caller-controlled and may themselves contain sensitive
      // material. Identify their value slots by index rather than echoing keys.
      const childPath =
        path === "inputs" || path.startsWith("inputs[") ? `${path}[${index}]` : path ? `${path}.${key}` : key;
      textLeaves(child, childPath, out);
    }
  }
}

/** Classify only free-text surfaces. Inputs, upstream and evidence are scanned recursively. */
export function classifyTicketContent(ticket: Record<string, unknown>, terms: SensitiveTerm[] = []): ContentFinding[] {
  const leaves: Array<[string, string]> = [];
  for (const key of ["title", "description", "inputs", "result", "error", "blocked_reason", "evidence", "upstream"]) {
    textLeaves(ticket[key], key, leaves);
  }
  // v1.1.0 (spec 2026-12-06-spoke-delegation-improvement-gate-design §5.5): the
  // change-request prose surfaces are git-tracked and carry generic wording only
  // (ADR-0110/ADR-0112). Only PROSE is scanned — the CR's ids, hashes, DEC ids
  // and timestamps are machine fields (a 64-hex payload hash would otherwise
  // trip P:long-hex on every write).
  const delegation = ticket["delegation"] as Record<string, unknown> | undefined;
  if (delegation && typeof delegation === "object") {
    const cr = delegation["change_request"] as Record<string, unknown> | undefined;
    if (cr && typeof cr === "object") {
      const base = "delegation.change_request";
      textLeaves(cr["scope_summary"], `${base}.scope_summary`, leaves);
      const review = cr["security_review"] as Record<string, unknown> | undefined;
      if (review && typeof review === "object") {
        textLeaves(review["conditions"], `${base}.security_review.conditions`, leaves);
        textLeaves(review["degraded_capabilities"], `${base}.security_review.degraded_capabilities`, leaves);
      }
      const rejection = cr["rejection"] as Record<string, unknown> | undefined;
      if (rejection && typeof rejection === "object") {
        textLeaves(rejection["reason"], `${base}.rejection.reason`, leaves);
      }
      const approval = cr["approval"] as Record<string, unknown> | undefined;
      if (approval && typeof approval === "object") {
        textLeaves(approval["escalation_reason"], `${base}.approval.escalation_reason`, leaves);
      }
    }
  }
  if (Array.isArray(ticket.history)) {
    ticket.history.forEach((entry, i) => {
      if (entry && typeof entry === "object") {
        for (const key of ["note", "reason"])
          textLeaves((entry as Record<string, unknown>)[key], `history[${i}].${key}`, leaves);
      }
    });
  }
  const findings: ContentFinding[] = [];
  for (const [fieldPath, text] of leaves) {
    for (const rule of rules) {
      let occurrence = 0;
      for (const match of text.matchAll(rule.expression)) {
        if (placeholder.test(match[0])) continue;
        if ((rule.key === "P:long-hex" || rule.key === "P:high-entropy") && /^[a-f0-9]+$/i.test(match[0])) {
          const before = text.slice(Math.max(0, (match.index ?? 0) - 24), match.index);
          if (/(?:\b(?:commit|sha|pin)\s*[:#]?\s*|@)$/i.test(before)) continue;
        }
        if (rule.validate && !rule.validate(match[0])) continue;
        occurrence++;
        const verdict =
          rule.key === "K:vuln-detail" && (ticket.sev === "SEV1" || ticket.sev === "SEV2") ? "HARD" : rule.verdict;
        findings.push({
          ruleKey: rule.key,
          family: rule.family,
          verdict,
          fieldPath,
          occurrence,
          spanLength: match[0].length,
          overridable: !!rule.overridable,
        });
      }
    }
    let denylistOccurrence = 0;
    for (const { term, line } of terms) {
      const normalized = term.normalize("NFKC").toLocaleLowerCase("und").trim();
      if (!normalized) continue;
      const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const bounded = /[\p{Script=Hangul}]/u.test(normalized)
        ? escaped
        : `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`;
      const pattern = new RegExp(bounded, "gu");
      for (const match of text.normalize("NFKC").toLocaleLowerCase("und").matchAll(pattern)) {
        findings.push({
          ruleKey: "D:client-name",
          family: "denylist",
          verdict: "HARD",
          fieldPath,
          occurrence: ++denylistOccurrence,
          spanLength: match[0].length,
          overridable: true,
          denylistLine: line,
        });
      }
    }
  }
  return findings;
}
