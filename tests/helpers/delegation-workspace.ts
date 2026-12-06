/** v1.0.0 (2026-12-06, spec
 * 2026-12-06-spoke-delegation-improvement-gate-design §9.1/§9.2/§9.3): shared
 * mkdtemp workspace fixture for the delegation filing gate and the change-request
 * approval gate. One workspace carries a registry, the spoke projects, the hub
 * projects (variant.json + template-version.txt + a state file created through
 * initStateFile/applyTransition), a root `scripts/ticket.ts` shim that points the
 * REAL CLI at the fixture store, and the REAL scripts/delegate.ts copied into
 * each spoke (so root resolution is exercised, not re-implemented).
 *
 * The shim is deliberate: delegate.ts must not set TICKET_WORKSPACE_ROOT, but the
 * fixture needs an isolated store. The shim is the root CLI's role — it sets the
 * documented test seam for the child process and imports the real CLI module.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { load, dump, JSON_SCHEMA } from "js-yaml";
import {
  applyTransition,
  initStateFile,
  resolveRegistryEnumsForHub,
  type HubTopology,
} from "../../scripts/helpers/hub-state.ts";

export const REPO_ROOT = resolve(import.meta.dir, "..", "..");
export const TICKET_CLI = join(REPO_ROOT, "scripts", "ticket.ts");
export const DELEGATE_CLI = join(REPO_ROOT, "scripts", "delegate.ts");

export type HubStateName = "AVAILABLE" | "DEGRADED" | "UNAVAILABLE" | "NOT-ATTESTED";

export interface HubSpec {
  name: string;
  /** Default NOT-ATTESTED (no state file). */
  state?: HubStateName;
  /** Lease declaration instant; an old instant makes the lease expired. */
  at?: string;
  /** false writes variant.json without a hub block. */
  hubBlock?: boolean;
  /** null omits template-version.txt; default "1.0.0". */
  version?: string | null;
}

export interface WorkspaceOptions {
  hubs: HubSpec[];
  spokes?: string[];
  /** false skips docs/workspace-schema.json (legacy checkout shape). */
  registry?: boolean;
  /** Copy scripts/delegate.ts into each spoke. Default true. */
  withDelegate?: boolean;
  /** Capture argv instead of running the real CLI (root-resolution tests). */
  stubTicketCli?: boolean;
}

export interface Workspace {
  root: string;
  spokes: string[];
  gameover: () => void;
  govDir: string;
  ticket: (args: string[], env?: Record<string, string | undefined>) => CliResult;
  delegate: (
    spoke: string,
    args: string[],
    env?: Record<string, string | undefined>,
  ) => CliResult;
  hubDir: (hub: string) => string;
  spokeDir: (spoke: string) => string;
  writeDec: (projectDir: string, decId: string) => void;
  readTickets: () => Array<Record<string, unknown>>;
  ticketPath: (id: string) => string;
  /** Subtracts `ms` from created_at + every history[].at + the CR timestamps. */
  rewindTicket: (id: string, ms: number) => void;
}

export interface CliResult {
  code: number;
  out: string;
  err: string;
}

const HUB_ENUMS_TOPOLOGY = {
  hubs: [{ name: "placeholder", capabilities: ["documentation"] }],
  capability_enum: { documentation: { never_in_degraded: false } },
} as unknown as HubTopology;

/** initStateFile + applyTransition (the design's §9.2 fixture requirement). */
export function declareHubState(projectDir: string, hub: string, state: HubStateName, at?: string): void {
  if (state === "NOT-ATTESTED") return;
  const declaredAt = at ?? new Date().toISOString();
  initStateFile(projectDir, hub, {
    actor: "user",
    remote: `/tmp/${hub}.git`,
    sha: "a".repeat(40),
    at: declaredAt,
  });
  const topology = {
    ...HUB_ENUMS_TOPOLOGY,
    hubs: [{ name: hub, capabilities: ["documentation"] }],
  } as HubTopology;
  applyTransition(
    projectDir,
    hub,
    {
      kind: "operational",
      to: state,
      actor: "hub-pm",
      reason: `fixture ${state}`,
      at: declaredAt,
      ...(state === "DEGRADED" ? { degradedCapabilities: ["documentation"] } : {}),
    },
    { enums: resolveRegistryEnumsForHub(topology, hub) },
  );
}

export function createDelegationWorkspace(opts: WorkspaceOptions): Workspace {
  const root = mkdtempSync(join(tmpdir(), "delegation-ws-"));
  const spokes = opts.spokes ?? ["co-alpha"];
  const govDir = join(root, "tickets", "governance");
  mkdirSync(govDir, { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "Projects"), { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  // QA H-1: the co-security DEC directory always exists so a review verdict
  // can cite a real decision; tests write it with writeDec(hubDir("co-security")).
  mkdirSync(join(root, "Projects", "co-security", "docs", "decisions"), { recursive: true });

  if (opts.registry !== false) {
    writeFileSync(
      join(root, "docs", "workspace-schema.json"),
      JSON.stringify({ hub_topology: { hubs: opts.hubs.map((h) => ({ name: h.name })) } }, null, 2),
      "utf-8",
    );
  }

  for (const spoke of spokes) {
    mkdirSync(join(root, "Projects", spoke), { recursive: true });
    if (opts.withDelegate !== false) {
      const scriptDir = join(root, "Projects", spoke, "scripts");
      mkdirSync(scriptDir, { recursive: true });
      writeFileSync(join(scriptDir, "delegate.ts"), readFileSync(DELEGATE_CLI, "utf-8"), "utf-8");
    }
  }

  for (const hub of opts.hubs) {
    const dir = join(root, "Projects", hub.name);
    mkdirSync(join(dir, "docs", "decisions"), { recursive: true });
    mkdirSync(join(dir, ".git"), { recursive: true });
    const variant: Record<string, unknown> = { name: hub.name };
    if (hub.hubBlock !== false) variant["hub"] = { role: "hub", domain: hub.name };
    writeFileSync(join(dir, "variant.json"), JSON.stringify(variant), "utf-8");
    if (hub.version !== null) {
      writeFileSync(join(dir, "template-version.txt"), `variant=${hub.name}\nversion=${hub.version ?? "1.0.0"}\n`, "utf-8");
    }
    declareHubState(dir, hub.name, hub.state ?? "NOT-ATTESTED", hub.at);
  }

  const ticketStub = join(root, "scripts", "ticket.ts");
  if (opts.stubTicketCli === true) {
    writeFileSync(ticketStub, `console.log(JSON.stringify(process.argv.slice(2)));\n`, "utf-8");
  } else {
    writeFileSync(
      ticketStub,
      [
        `process.env.TICKET_WORKSPACE_ROOT = ${JSON.stringify(root)};`,
        `await import(${JSON.stringify(TICKET_CLI)});`,
        "",
      ].join("\n"),
      "utf-8",
    );
  }

  const cleanEnv = (extra?: Record<string, string | undefined>): Record<string, string> => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...process.env, ...extra })) {
      if (v !== undefined) env[k] = v;
    }
    if (extra?.TICKET_WORKSPACE_ROOT === undefined) delete env.TICKET_WORKSPACE_ROOT;
    return env;
  };

  const run = (script: string, args: string[], extra?: Record<string, string | undefined>): CliResult => {
    const proc = spawnSync(process.execPath, [script, ...args], { env: cleanEnv(extra), encoding: "utf-8" });
    return { code: proc.status ?? 1, out: `${proc.stdout ?? ""}`, err: `${proc.stderr ?? ""}` };
  };

  const workspace: Workspace = {
    root,
    spokes,
    govDir,
    gameover: () => rmSync(root, { recursive: true, force: true }),
    ticket: (args, env) => run(ticketStub, args, { ...env, TICKET_WORKSPACE_ROOT: root }),
    delegate: (spoke, args, env) => run(join(root, "Projects", spoke, "scripts", "delegate.ts"), args, env),
    hubDir: (hub) => join(root, "Projects", hub),
    spokeDir: (spoke) => join(root, "Projects", spoke),
    writeDec: (projectDir, decId) => {
      const dir = join(projectDir, "docs", "decisions");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${decId}.md`), `---\nid: ${decId}\n---\nfixture decision\n`, "utf-8");
    },
    readTickets: () =>
      readdirSync(govDir)
        .filter((f) => f.endsWith(".yaml") && !f.includes(".tmp-"))
        .map((f) => load(readFileSync(join(govDir, f), "utf-8"), { schema: JSON_SCHEMA }) as Record<string, unknown>),
    ticketPath: (id) => join(govDir, `${id}.yaml`),
    rewindTicket: (id, ms) => {
      const path = join(govDir, `${id}.yaml`);
      if (!existsSync(path)) throw new Error(`fixture: no ticket ${id} at ${path}`);
      const ticket = load(readFileSync(path, "utf-8"), { schema: JSON_SCHEMA }) as Record<string, any>;
      const shift = (iso: string): string => new Date(Date.parse(iso) - ms).toISOString();
      ticket["created_at"] = shift(ticket["created_at"]);
      ticket["history"] = (ticket["history"] as Array<Record<string, unknown>>).map((h) => ({
        ...h,
        at: shift(h.at as string),
      }));
      const cr = ticket["delegation"]?.change_request;
      if (cr) {
        cr.requested_at = shift(cr.requested_at);
        if (cr.security_review) cr.security_review.at = shift(cr.security_review.at);
      }
      writeFileSync(path, dump(ticket), "utf-8");
    },
  };
  return workspace;
}

/** Creates the ticket through the CLI and returns its id; throws on a non-zero exit. */
export function createDelegationTicket(
  ws: Workspace,
  opts: { title?: string; hub: string; requester?: string; extra?: string[] } = { hub: "co-beta" },
): string {
  const args = ["create", "--manual", opts.title ?? "delegation fixture ticket", "--hub", opts.hub];
  if (opts.requester !== undefined) args.push("--requester", opts.requester);
  args.push(...(opts.extra ?? []));
  const result = ws.ticket(args);
  if (result.code !== 0) throw new Error(`fixture create failed (${result.code}): ${result.err}`);
  const ticket = ws.readTickets()[0];
  if (!ticket) throw new Error("fixture create wrote no ticket");
  return String(ticket["id"]);
}
