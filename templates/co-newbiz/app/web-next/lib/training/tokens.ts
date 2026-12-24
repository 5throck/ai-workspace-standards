// Server-side training token resolver for wiki pages (design 2026-12-19-training-
// demo-scenarios-design §12.1). Wiki pages reference scenario entities through
// `training-token:{token}` link targets instead of hardcoded demo IDs.
// Active run present -> link to the run's entity route (practice resolves the
// default learner l01 copy for display). No active run -> the link label stays
// plain text plus a one-line note; never a broken link.
import type { Database } from "bun:sqlite";
import { runIdPrefix } from "./catalog.ts";
import ko from "../../locales/ko.json";
import en from "../../locales/en.json";
import ja from "../../locales/ja.json";

export interface TrainingTokenDef {
  scenario: string;
  track: "brownfield" | "greenfield";
  kind: "opportunity" | "project" | "target" | "company";
}

export const TRAINING_TOKENS: Readonly<Record<string, TrainingTokenDef>> = {
  bfOpp: { scenario: "bf-s1-s12", track: "brownfield", kind: "opportunity" },
  bfProj: { scenario: "bf-s1-s12", track: "brownfield", kind: "project" },
  bfTarget: { scenario: "bf-s1-s12", track: "brownfield", kind: "target" },
  bfCompany: { scenario: "bf-s1-s12", track: "brownfield", kind: "company" },
  gfOpp: { scenario: "gf-s1-s12", track: "greenfield", kind: "opportunity" },
  gfProj: { scenario: "gf-s1-s12", track: "greenfield", kind: "project" },
};

const LINK_RE = /\[([^\]\n]*)\]\(training-token:\{([A-Za-z0-9_]+)\}\)/g;
const BARE_RE = /training-token:\{([A-Za-z0-9_]+)\}/g;

type LocaleCatalog = { pages?: { wiki?: { training?: { tokenUnresolved?: string } } } };
const CATALOGS: Record<string, LocaleCatalog> = { ko, en, ja };

function tokenUnresolvedTemplate(locale: string): string {
  const base = locale.split("-")[0] ?? "ko";
  const entry = CATALOGS[base] ?? CATALOGS.en ?? CATALOGS.ko;
  return (
    entry?.pages?.wiki?.training?.tokenUnresolved ??
    "Training scenario '{scenario}' is not applied in this environment."
  );
}

export interface ActiveRunRef {
  run_seq: number;
  track: "brownfield" | "greenfield";
  mode: "showcase" | "practice";
}

export interface TrainingTokenTarget {
  entityId: string;
  route: string;
  scenario: string;
}

export function resolveTrainingTokenTarget(token: string, run: ActiveRunRef): TrainingTokenTarget {
  const def = TRAINING_TOKENS[token];
  if (!def) throw new Error(`Unknown training token '{${token}}'.`);
  const base = runIdPrefix(run.track, run.run_seq);
  const prefix = run.mode === "practice" ? `${base}-l01` : base;
  const scenario = def.scenario;
  switch (def.kind) {
    case "opportunity": {
      const entityId = `${prefix}-opportunity`;
      return { entityId, route: `/opportunities/${encodeURIComponent(entityId)}`, scenario };
    }
    case "project": {
      const entityId = `${prefix}-project`;
      return { entityId, route: `/projects/${encodeURIComponent(entityId)}`, scenario };
    }
    case "target": {
      const entityId = `${prefix}-target-1`;
      return { entityId, route: `/brownfield/targets/${encodeURIComponent(entityId)}`, scenario };
    }
    case "company": {
      const entityId = `${prefix}-company`;
      return { entityId, route: `/companies/${encodeURIComponent(entityId)}`, scenario };
    }
  }
}

function activeRunFor(db: Database | null | undefined, scenarioId: string): ActiveRunRef | null {
  if (!db) return null;
  try {
    const table = db
      .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'training_scenario_run' LIMIT 1")
      .get();
    if (!table) return null;
    const row = db
      .query(
        "SELECT run_seq, track, mode FROM training_scenario_run WHERE scenario_id = ? AND status = 'active' LIMIT 1",
      )
      .get(scenarioId) as ActiveRunRef | null;
    return row ?? null;
  } catch {
    return null;
  }
}

export interface ResolveTrainingTokensResult {
  body: string;
  notes: string[];
  unresolvedScenarios: string[];
  resolvedTokens: string[];
}

/** Replace training-token links in a wiki page body using the active training run(s). */
export function resolveTrainingTokens(
  body: string,
  opts: { db?: Database | null; locale?: string },
): ResolveTrainingTokensResult {
  const locale = opts.locale ?? "ko";
  const template = tokenUnresolvedTemplate(locale);
  const notes: string[] = [];
  const unresolvedScenarios = new Set<string>();
  const resolvedTokens: string[] = [];
  const out = body.replace(LINK_RE, (match, label: string, token: string) => {
    const def = TRAINING_TOKENS[token];
    if (!def) throw new Error(`Unknown training token '{${token}}' in wiki content.`);
    const run = activeRunFor(opts.db, def.scenario);
    if (!run) {
      unresolvedScenarios.add(def.scenario);
      return label;
    }
    const target = resolveTrainingTokenTarget(token, run);
    resolvedTokens.push(token);
    return `[${label}](${target.route})`;
  });
  // Bare tokens outside link syntax: resolve to the display label or strip.
  const out2 = out.replace(BARE_RE, (_match, token: string) => {
    const def = TRAINING_TOKENS[token];
    if (!def) throw new Error(`Unknown training token '{${token}}' in wiki content.`);
    const run = activeRunFor(opts.db, def.scenario);
    if (!run) {
      unresolvedScenarios.add(def.scenario);
      return token;
    }
    resolvedTokens.push(token);
    return token;
  });
  for (const scenario of unresolvedScenarios) {
    notes.push(template.replace("{scenario}", scenario));
  }
  const finalBody = notes.length > 0 ? `${out2.trimEnd()}\n\n> [!NOTE]\n> ${notes.join(" ")}\n` : out2;
  return { body: finalBody, notes, unresolvedScenarios: [...unresolvedScenarios], resolvedTokens };
}

/** Unknown training-token names referenced in a body (used by projection validation/tests). */
export function unknownTrainingTokens(body: string): string[] {
  const out = new Set<string>();
  for (const re of [LINK_RE, BARE_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null = re.exec(body);
    while (m) {
      const token = m[2] ?? m[1] ?? "";
      if (!Object.hasOwn(TRAINING_TOKENS, token)) out.add(token);
      m = re.exec(body);
    }
  }
  return [...out];
}
