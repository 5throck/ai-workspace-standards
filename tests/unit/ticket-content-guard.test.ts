import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { classifyTicketContent } from "../../scripts/lib/ticket-content-guard.ts";
import { readContentConfig, readSensitiveTerms } from "../../scripts/lib/ticket-content-config.ts";
import { evaluateTicketContent } from "../../scripts/lib/ticket-content-evaluate.ts";
import { appendContentReceipts } from "../../scripts/lib/ticket-content-runtime.ts";
import { validateTicket } from "../../scripts/helpers/ticket-schema.ts";

describe("ticket content guard", () => {
  test.each([
    ["P:pem-private-key", ["-----BEGIN", "PRIVATE KEY-----"].join(" ")],
    ["P:vendor-token", "AK" + "IA" + "A".repeat(16)],
    ["P:password-hash-format", ["", "2b", "12", "samplehash"].join("$")],
    ["P:url-credentials", ["https://user", "samplepassword@example.invalid"].join(":")],
    ["P:secret-assignment", "password = " + "fictionalvalue123"],
    ["P:jwt", [Buffer.from('{"alg":"HS256"}').toString("base64url"), "abcdefghijk", "lmnopqrstuv"].join(".")],
    ["P:national-id", "123456" + "-" + "1234567"],
    ["P:long-hex", "ab34".repeat(8)],
    ["P:high-entropy", "aB7_" + "gT5z0qP2wE9r6uI3oL1kJ8hF4dS5cN"],
    ["P:short-hex", "commit " + "abcdef12"],
    ["K:credential-handling", "storing passwords"],
    ["K:vuln-detail", "an exploit was reported"],
    ["K:personal-contact", ["person", "mail.invalid"].join("@")],
  ])("detects %s and does not flag benign text with that key", (key, sample) => {
    expect(classifyTicketContent({ title: sample }).some((f) => f.ruleKey === key)).toBe(true);
    expect(classifyTicketContent({ title: "ordinary maintenance task" }).some((f) => f.ruleKey === key)).toBe(false);
  });
  test("excludes machine digest fields, but not prose, and does not expose matched text", () => {
    const value = "abcdef12".repeat(8);
    const findings = classifyTicketContent({ title: value, upstream: { dedupe_key: value, request_sha256: value } });
    expect(findings.some((f) => f.ruleKey === "P:long-hex" && f.fieldPath === "title")).toBe(true);
    expect(findings.some((f) => f.fieldPath.startsWith("upstream."))).toBe(false);
    expect(JSON.stringify(findings)).not.toContain(value);
  });
  test("classifies commit identifiers as display only", () => {
    const findings = classifyTicketContent({ title: `commit ${"abcdef12".repeat(5)}` });
    expect(findings.some((f) => f.ruleKey === "P:short-hex")).toBe(true);
    expect(findings.some((f) => f.ruleKey === "P:long-hex" || f.ruleKey === "P:high-entropy")).toBe(false);
  });
  test("uses normalized whole-word terms and never returns a term", () => {
    const term = "Acme" + "Corporation";
    const findings = classifyTicketContent({ description: `One ${term} case; x${term}y` }, [{ term, line: 7 }]);
    expect(findings.filter((f) => f.ruleKey === "D:client-name")).toHaveLength(1);
    expect(JSON.stringify(findings)).not.toContain(term);
  });
  test("ignores placeholder assignments", () => {
    expect(classifyTicketContent({ title: "token = YOUR_" + "TOKEN" }).some((f) => f.ruleKey === "P:secret-assignment")).toBe(false);
  });
  test("raises severity for vulnerability content on SEV envelopes", () => {
    const findings = classifyTicketContent({ sev: "SEV1", description: "An exploit was described" });
    expect(findings.find((f) => f.ruleKey === "K:vuln-detail")?.verdict).toBe("HARD");
  });
  test("environment cannot lower the tracked mode", () => {
    const root = mkdtempSync(join(tmpdir(), "content-config-"));
    mkdirSync(join(root, "docs/governance"), { recursive: true });
    writeFileSync(join(root, "docs/governance/ticket-content-gate.json"), JSON.stringify({ patterns: "shadow", denylist: "off", keywords: "enforce" }));
    const config = readContentConfig(root, { AIWS_TICKET_CONTENT_PATTERNS_MODE: "off", AIWS_TICKET_CONTENT_DENYLIST_MODE: "enforce" });
    expect(config).toEqual({ patterns: "shadow", denylist: "enforce", keywords: "enforce" });
  });
  test("rejects a path in a git working tree, even if it is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "content-private-"));
    expect(spawnSync("git", ["init", "-q", root]).status).toBe(0);
    expect(() => readSensitiveTerms({ AIWS_SENSITIVE_TERMS_FILE: join(root, "missing.txt") })).toThrow("outside every git");
  });
  test("warns when a private denylist does not exist and points at the provisioning guide", () => {
    const root = mkdtempSync(join(tmpdir(), "content-private-"));
    const warning = readSensitiveTerms({ AIWS_SENSITIVE_TERMS_FILE: join(root, "missing.txt") }).warning;
    expect(warning).toBeTruthy();
    expect(warning).toContain("denylist checks skipped");
    expect(warning).toContain("docs/guides/ticket-content-provisioning.md");
  });
  test("scans evidence[] exactly like result (completion evidence, spec 2026-12-06)", () => {
    // Same fixtures the result/title cases above use: a long-hex pattern and a
    // denylisted client name. Both surfaces must classify identically — evidence is
    // written prose on a git-tracked governance ticket, so it cannot be a blind spot.
    const value = "ab34".repeat(8);
    const term = "Acme" + "Corporation";
    const fromResult = classifyTicketContent({ result: value, description: `One ${term} case` }, [{ term, line: 7 }]);
    const fromEvidence = classifyTicketContent({ evidence: [value, `One ${term} case`] }, [{ term, line: 7 }]);

    const resultHex = fromResult.find((f) => f.ruleKey === "P:long-hex")!;
    const evidenceHex = fromEvidence.find((f) => f.ruleKey === "P:long-hex")!;
    expect(evidenceHex.fieldPath).toBe("evidence[0]");
    expect(evidenceHex.occurrence).toBe(resultHex.occurrence);
    expect(evidenceHex.spanLength).toBe(resultHex.spanLength);
    expect(evidenceHex.verdict).toBe(resultHex.verdict);

    const resultTerm = fromResult.find((f) => f.ruleKey === "D:client-name")!;
    const evidenceTerm = fromEvidence.find((f) => f.ruleKey === "D:client-name")!;
    expect(evidenceTerm.fieldPath).toBe("evidence[1]");
    expect(evidenceTerm.verdict).toBe(resultTerm.verdict);
    expect(evidenceTerm.verdict).toBe("HARD");
    // Findings never echo the matched text, on either surface.
    expect(JSON.stringify(fromEvidence)).not.toContain(value);
    expect(JSON.stringify(fromEvidence)).not.toContain(term);
    // The gate verdict is identical too: with no receipt, both surfaces block.
    const config = { patterns: "enforce", denylist: "enforce", keywords: "off" } as const;
    const blockedResult = evaluateTicketContent("/does-not-matter", { id: "T-20261206-901", result: value }, config, [{ term, line: 7 }]);
    const blockedEvidence = evaluateTicketContent("/does-not-matter", { id: "T-20261206-901", evidence: [value] }, config, [{ term, line: 7 }]);
    expect(blockedEvidence.blocked.map((f) => f.ruleKey)).toEqual(blockedResult.blocked.map((f) => f.ruleKey));
    expect(blockedEvidence.blocked.length).toBeGreaterThan(0);
  });
  test("acknowledgement is tied to occurrence and span length", () => {
    const config = { patterns: "enforce", denylist: "off", keywords: "off" } as const;
    const value = "abcdef12".repeat(4);
    const finding = classifyTicketContent({ title: value }).find((f) => f.ruleKey === "P:long-hex")!;
    const entry = { action: "content-ack", rule: finding.ruleKey, field: finding.fieldPath, occurrence: finding.occurrence, span_len: finding.spanLength, reason: "This is an approved sample" };
    const ticket = { title: value, history: [entry] };
    expect(evaluateTicketContent("/does-not-matter", ticket, config).blocked.some((f) => f.ruleKey === "P:long-hex")).toBe(false);
    entry.span_len++;
    expect(evaluateTicketContent("/does-not-matter", ticket, config).blocked.some((f) => f.ruleKey === "P:long-hex")).toBe(true);
  });
  test("receipt records preserve the ticket schema and reject unknown keys", () => {
    const value = "ab34".repeat(8);
    const ticket = { schemaVersion: 1, id: "T-20261202-999", kind: "manual", title: value, priority: "normal", status: "backlog", attempts: 0, created_at: "2026-12-01T00:00:00.000+09:00", history: [{ at: "2026-12-01T00:00:00.000+09:00", from: null, to: "backlog" }], result: null, error: null };
    appendContentReceipts(ticket, { acknowledgements: ["P:long-hex@title#1=This is a harmless sample"] });
    expect(() => validateTicket(ticket)).not.toThrow();
    expect(() => appendContentReceipts(ticket, { acknowledgements: ["P:long-hex@title#2=This is a harmless sample"] })).toThrow("unknown or ineligible");
  });
  test("owner override requires a decision naming ticket and rule", () => {
    const root = mkdtempSync(join(tmpdir(), "content-decision-"));
    mkdirSync(join(root, "docs/decisions"), { recursive: true });
    const value = "123456" + "-" + "1234567";
    const entry = { action: "content-override", rule: "P:national-id", field: "title", occurrence: 1, span_len: value.length, decision: "DEC-20261202-01" };
    const ticket = { id: "T-20261202-999", title: value, history: [entry] };
    const config = { patterns: "enforce", denylist: "off", keywords: "off" } as const;
    expect(evaluateTicketContent(root, ticket, config).blocked.some((f) => f.ruleKey === entry.rule)).toBe(true);
    writeFileSync(join(root, "docs/decisions/DEC-20261202-01.md"), "T-20261202-999 P:national-id owner-confirmed false positive");
    expect(evaluateTicketContent(root, ticket, config).blocked.some((f) => f.ruleKey === entry.rule)).toBe(false);
  });
});

describe("readSensitiveTerms git env isolation", () => {
  test("inherited GIT_DIR does not make an outside path look in-tree", async () => {
    const { readSensitiveTerms } = await import("../../scripts/lib/ticket-content-config.ts");
    const dir = (await import("node:fs")).mkdtempSync((await import("node:path")).join((await import("node:os")).tmpdir(), "terms-"));
    const env = { ...process.env, GIT_DIR: process.cwd() + "/.git", AIWS_SENSITIVE_TERMS_FILE: dir + "/terms.txt" };
    expect(readSensitiveTerms(env).warning).toContain("missing");
  });
});
