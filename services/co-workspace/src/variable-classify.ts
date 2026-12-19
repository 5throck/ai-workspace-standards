/**
 * New-variable secret classification (design 2026-12-19 co-workspace environment variables
 * §2 Classification). A writer may override the recommendation; the rule name is returned
 * so the UI can explain why a name/value was classified as secret.
 */

export const SECRET_NAME_RE = /KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH|CERT|DSN|COOKIE|SESSION/i;
export const PEM_BLOCK_RE = /-----BEGIN [A-Z0-9 ]+-----/;
export const URL_USERINFO_RE = /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]*@[^\s/]+/;

export type VariableKind = "plain" | "secret";
export interface VariableClassification {
  kind: VariableKind;
  /** Human/API readable rule that matched, e.g. "name contains TOKEN". */
  rule?: string;
}

/** Classify a NEW variable (the store never reclassifies an existing row on import). */
export function classifyVariable(name: string, value: string): VariableClassification {
  const nameMatch = typeof name === "string" ? SECRET_NAME_RE.exec(name) : null;
  if (nameMatch) {
    return { kind: "secret", rule: `name contains ${nameMatch[0].toUpperCase()}` };
  }
  if (typeof value === "string") {
    if (PEM_BLOCK_RE.test(value)) {
      return { kind: "secret", rule: "value is a PEM block" };
    }
    if (URL_USERINFO_RE.test(value)) {
      return { kind: "secret", rule: "value is a URL with userinfo" };
    }
  }
  return { kind: "plain" };
}
