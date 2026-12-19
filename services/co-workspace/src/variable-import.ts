/**
 * `.env` parser and export formatter for variable import/export (design 2026-12-19
 * co-workspace environment variables §5). Structured results carry names, line numbers,
 * reasons and values for parsing; errors never include values.
 */

export type EnvParseErrorReason =
  | "missing_equals"
  | "empty_name"
  | "invalid_name"
  | "duplicate_name"
  | "unterminated_quote"
  | "trailing_characters";

export interface EnvParseError {
  line: number;
  reason: EnvParseErrorReason;
  name?: string;
  /** For duplicate_name: the first occurrence line (both line numbers are named). */
  firstLine?: number;
  lines?: number[];
}

export interface ParsedEnvEntry {
  name: string;
  value: string;
  /** 1-based line where the assignment starts. */
  line: number;
}

export interface EnvParseResult {
  ok: boolean;
  entries: ParsedEnvEntry[];
  errors: EnvParseError[];
}

function isNameTokenValid(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
}

/** Parse `.env` text with the rules in design §5: no expansion, duplicates rejected. */
export function parseEnvFile(text: string): EnvParseResult {
  const normalized = String(text ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const entries: ParsedEnvEntry[] = [];
  const errors: EnvParseError[] = [];
  const firstLineByName = new Map<string, number>();

  const pushError = (err: EnvParseError) => {
    errors.push(err);
  };

  let i = 0;
  while (i < lines.length) {
    const startLine = i + 1;
    let line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      i += 1;
      continue;
    }

    // Optional `export ` prefix (leading horizontal whitespace tolerated).
    line = line.replace(/^[ \t]+/, "");
    if (/^export[ \t]+/.test(line)) line = line.replace(/^export[ \t]+/, "");

    const eq = line.indexOf("=");
    if (eq === -1) {
      pushError({ line: startLine, reason: "missing_equals" });
      i += 1;
      continue;
    }
    const name = line.slice(0, eq).trim();
    if (name === "") {
      pushError({ line: startLine, reason: "empty_name" });
      i += 1;
      continue;
    }
    if (!isNameTokenValid(name)) {
      pushError({ line: startLine, reason: "invalid_name", name });
      i += 1;
      continue;
    }

    let rawValue = line.slice(eq + 1);
    // Spaces before a quoted value are not part of the value; inside quotes are preserved.
    rawValue = rawValue.replace(/^[ \t]+/, "");
    let value: string;
    let nextIndex = i + 1;

    if (rawValue.startsWith("'")) {
      const end = rawValue.indexOf("'", 1);
      if (end === -1) {
        pushError({ line: startLine, reason: "unterminated_quote", name });
        i += 1;
        continue;
      }
      value = rawValue.slice(1, end);
      const rest = rawValue.slice(end + 1).trim();
      if (rest !== "" && !rest.startsWith("#")) {
        pushError({ line: startLine, reason: "trailing_characters", name });
        i += 1;
        continue;
      }
    } else if (rawValue.startsWith('"')) {
      let cursor = 1;
      let out = "";
      let closed = false;
      let failed = false;
      let currentIndex = i;
      let current = rawValue;
      while (!closed && !failed) {
        while (cursor < current.length) {
          const ch = current[cursor]!;
          if (ch === '"') {
            const rest = current.slice(cursor + 1).trim();
            if (rest !== "" && !rest.startsWith("#")) {
              pushError({ line: startLine, reason: "trailing_characters", name });
              failed = true;
              break;
            }
            closed = true;
            cursor += 1;
            break;
          }
          if (ch === "\\") {
            const next = current[cursor + 1];
            if (next === undefined) {
              out += "\\";
              cursor += 1;
            } else if (next === "n") {
              out += "\n";
              cursor += 2;
            } else if (next === '"') {
              out += '"';
              cursor += 2;
            } else if (next === "\\") {
              out += "\\";
              cursor += 2;
            } else {
              // Unsupported escapes stay literal (no variable expansion either).
              out += "\\" + next;
              cursor += 2;
            }
          } else {
            out += ch;
            cursor += 1;
          }
        }
        if (closed || failed) break;
        // Move to the next physical line for a spanning double-quoted value.
        currentIndex += 1;
        if (currentIndex >= lines.length) {
          pushError({ line: startLine, reason: "unterminated_quote", name });
          failed = true;
          break;
        }
        out += "\n";
        current = lines[currentIndex]!;
        cursor = 0;
      }
      if (failed || !closed) {
        i = currentIndex >= lines.length ? lines.length : currentIndex + 1;
        continue;
      }
      value = out;
      nextIndex = currentIndex + 1;
    } else {
      // Unquoted: trim and strip an inline comment starting at whitespace + '#'.
      let commentAt = -1;
      for (let c = 0; c < rawValue.length; c++) {
        if (rawValue[c] === "#" && c > 0 && /\s/.test(rawValue[c - 1]!)) {
          commentAt = c;
          break;
        }
      }
      const body = commentAt >= 0 ? rawValue.slice(0, commentAt) : rawValue;
      value = body.trim();
    }

    const firstLine = firstLineByName.get(name);
    if (firstLine !== undefined) {
      pushError({
        line: startLine,
        reason: "duplicate_name",
        name,
        firstLine,
        lines: [firstLine, startLine],
      });
    } else {
      firstLineByName.set(name, startLine);
      entries.push({ name, value, line: startLine });
    }
    i = nextIndex;
  }

  return { ok: errors.length === 0, entries, errors };
}

export interface ExportVariableInput {
  name: string;
  kind: "plain" | "secret";
  value?: string;
}

/** Safely quote a plain value for the `.env` export form. */
export function formatPlainEnvValue(value: string): string {
  if (value === "") return "";
  const needsQuote =
    /[\r\n"\\]/.test(value) ||
    /^\s|\s$/.test(value) ||
    value.startsWith("'") ||
    /\s#/.test(value) ||
    /^[#]/.test(value);
  if (!needsQuote) return value;
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
  return `"${escaped}"`;
}

/** Export plain values and a secret placeholder comment line. */
export function formatEnvExport(rows: ExportVariableInput[]): string {
  const lines: string[] = [];
  for (const row of rows) {
    if (row.kind === "secret") {
      lines.push(`# ${row.name}=<secret, not exported>`);
    } else {
      lines.push(`${row.name}=${formatPlainEnvValue(row.value ?? "")}`);
    }
  }
  return lines.length > 0 ? lines.join("\n") + "\n" : "";
}
