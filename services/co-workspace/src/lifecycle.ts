import { mkdirSync, readdirSync, rmSync } from "node:fs";
import type { Dirent } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { GatewayConfig, maskApiKey, resolveLlmProviderKey, resolveLlmProviderName } from "./config";
import { scaffoldProject } from "./scaffold";
import { chownTree, recordProgress, runtimeHomeDir, seedHermesHome, sweepTenantStragglers, tenantFolderOf, TenantRecord } from "./tenant";
import {
  attachScratchDir,
  ATTACH_KIND,
  isSealedAttachProviderKey,
  resolveAttachProviderKey,
} from "./attach";
import { dirSize, moveDir } from "./util";
import { HttpError } from "./http";
import { exportTenantLoopRegistry } from "./tenant-loop";
import type { GatewayState } from "./state";
import { callerPrincipal, callerPolicyFor, requireTenantAccess, assertProvisioningAllowed, assertTenantCap } from "./access";
import { effectivePolicyFor, type EffectivePolicy } from "./policy";
import { clearScrubSnapshotsForTenant } from "./variable-scrub";

/** Addendum 17 Decision 2: attach provisioning — NO scaffold, NO relocate. The existing
 * checkout IS `rec.projectDir`; the gateway creates only its own artifacts (the per-session
 * scratch + the seeded runtime homes, all under the tenant storage folder) so detach can drop
 * them without ever touching the hub tree. The docker chown deliberately SKIPS rec.projectDir
 * (the hub tree must stay hub-owned). */
async function provisionAttachedTenant(state: GatewayState, rec: TenantRecord): Promise<void> {
  // Design §8 / review H: a managed per-session key row that exists but is sealed fails
  // closed (503 variables_sealed) — seeding must never fall back to the deployment key.
  const attachKeyRes = resolveAttachProviderKey(state, rec);
  if (isSealedAttachProviderKey(attachKeyRes)) {
    rec.status = "failed";
    rec.error = "variables_sealed";
    state.registry.upsert(rec);
    throw new HttpError(503, "variables_sealed", "variables_sealed");
  }
  const attachProviderKey = typeof attachKeyRes === "string" ? attachKeyRes : undefined;
  try {
    recordProgress(rec, "attaching", `attaching ${basename(rec.attachHub ?? rec.projectDir)} (no scaffold — Addendum 17)…`);
    state.registry.upsert(rec);
    recordProgress(rec, "seeding", "seeding session scratch + runtime homes…");
    state.registry.upsert(rec);
    mkdirSync(attachScratchDir(rec), { recursive: true, mode: 0o700 });
    const key = attachProviderKey ?? state.cfg.llmApiKey;
    seedHermesHome(
      rec,
      state.cfg.hermesSeedHome,
      state.cfg.hermesModel,
      resolveLlmProviderKey(state.cfg) || attachProviderKey
        ? {
            name: resolveLlmProviderName(state.cfg),
            baseUrl: state.cfg.llmBaseUrl,
            apiKey: key,
          }
        : undefined,
      resolveLlmProviderKey(state.cfg) || attachProviderKey ? state.cfg.hermesReasoningEffort ?? "low" : undefined,
      state.cfg.runBudgetSeconds,
    );
    if (state.cfg.isolation === "docker") {
      if (state.cfg.dataVolume) {
        // Volume mode (T-20260930-038): the broker-internal helper creates the project (=
        // scratch) + home leaves on the volume subpath and chowns them; the hub tree is not
        // in the volume. (Attach creation refuses volume mode upstream — this stays for
        // legacy rows created before that guard.)
        await brokerVolumeControl("init", tenantSubpathBase(state.cfg, rec));
      } else {
        chownTree(attachScratchDir(rec), 10000, 10000);
        chownTree(rec.hermesHome, 10000, 10000);
        chownTree(runtimeHomeDir(rec, "claude"), 10000, 10000);
        chownTree(runtimeHomeDir(rec, "codex"), 10000, 10000);
      }
    }
    rec.status = "ready";
    recordProgress(rec, "ready", "attach session ready");
  } catch (err) {
    rec.status = "failed";
    rec.error = String((err as Error)?.message ?? err);
  }
  state.registry.upsert(rec);
}

/** Scaffold, relocate, seed the tenant Hermes home; persists terminal status either way. */
export async function provisionTenant(state: GatewayState, rec: TenantRecord): Promise<void> {
  if (rec.kind === ATTACH_KIND) return provisionAttachedTenant(state, rec);
  let relocated = false;
  try {
    recordProgress(rec, "scaffolding", `scaffolding ${rec.variant} team…`);
    state.registry.upsert(rec);
    const scaffolded = await scaffoldProject({
      workspaceDir: state.cfg.workspaceDir,
      variant: rec.variant,
      projectName: rec.tenantId,
      description: rec.description,
      templateVersion: state.cfg.templateVersion,
      timeoutMs: state.cfg.scaffoldTimeoutMs,
    });
    recordProgress(rec, "relocating", "moving to tenant storage…");
    state.registry.upsert(rec);
    moveDir(scaffolded.sourceDir, rec.projectDir);
    relocated = true;
    recordProgress(rec, "seeding", "seeding hermes home…");
    state.registry.upsert(rec);
    seedHermesHome(
      rec,
      state.cfg.hermesSeedHome,
      state.cfg.hermesModel,
      resolveLlmProviderKey(state.cfg)
        ? {
            name: resolveLlmProviderName(state.cfg),
            baseUrl: state.cfg.llmBaseUrl,
            apiKey: state.cfg.llmApiKey,
          }
        : undefined,
      resolveLlmProviderKey(state.cfg) ? state.cfg.hermesReasoningEffort ?? "low" : undefined,
      state.cfg.runBudgetSeconds,
    );
    if (state.cfg.isolation === "docker") {
      // The isolated turn runs as the hermes image's UID 10000 — the tenant tree must be
      // owned by it (the scaffold subprocess wrote everything as root).
      if (state.cfg.dataVolume) {
        // Volume mode (T-20260930-038): ownership is fixed by a broker-internal helper
        // container on the volume subpath; chownTree cannot reach into the volume.
        await brokerVolumeControl("init", tenantSubpathBase(state.cfg, rec));
      } else {
        chownTree(rec.hermesHome, 10000, 10000);
        chownTree(rec.projectDir, 10000, 10000);
        // 2026-10-03 sibling-turns design (D4): the non-hermes runtime homes join the
        // chown so container turns (uid 10000) can write their state.
        chownTree(runtimeHomeDir(rec, "claude"), 10000, 10000);
        chownTree(runtimeHomeDir(rec, "codex"), 10000, 10000);
      }
    }
    rec.status = "ready";
    recordProgress(rec, "ready", "session ready");
  } catch (err) {
    rec.status = "failed";
    rec.error = String((err as Error)?.message ?? err);
    // 2026-10-02 gate design G5: a pre-relocation failure must not leave the scaffolded
    // Projects/<tenantId> source dir behind (orphan class: gw-fd71bde230fa, gw-76f6b4c9c6ff).
    if (!relocated) removeUnrelocatedScaffold(state, rec);
  }
  state.registry.upsert(rec);
}

/** Path-guarded removal of the scaffold source dir (`<workspaceDir>/Projects/<tenantId>`)
 * after a failed pre-relocation provisioning. Guarded like deleteTenantData: the resolved
 * path must be exactly the tenant's own directory under Projects/. */
export function removeUnrelocatedScaffold(state: GatewayState, rec: TenantRecord): void {
  const projectsRoot = resolve(state.cfg.workspaceDir, "Projects");
  const sourceDir = resolve(projectsRoot, rec.tenantId);
  if (sourceDir.startsWith(projectsRoot + sep) && basename(sourceDir) === rec.tenantId) {
    rmSync(sourceDir, { recursive: true, force: true });
  }
}

/** 2026-10-02 gate design G5: reconcile Projects/ against the registry at boot — remove
 * `gw-<12hex>` dirs with no registry row (a gateway death mid-scaffold leaves these; no
 * catch block can run then). Never touches `co-*` dirs (human bare-name scaffolds). */
export function sweepOrphanedScaffolds(state: GatewayState): { removed: string[]; error?: string } {
  const projectsRoot = resolve(state.cfg.workspaceDir, "Projects");
  let names: string[];
  try {
    names = readdirSync(projectsRoot);
  } catch (err) {
    return { removed: [], error: String((err as Error)?.message ?? err) };
  }
  const removed: string[] = [];
  for (const name of names) {
    if (!/^gw-[0-9a-f]{12}$/.test(name) || state.registry.get(name)) continue;
    const dir = resolve(projectsRoot, name);
    if (!dir.startsWith(projectsRoot + sep)) continue;
    rmSync(dir, { recursive: true, force: true });
    removed.push(name);
    state.audit.record("system", "scaffold.sweep", name, "orphaned Projects/ scaffold removed at boot");
  }
  return { removed };
}

/** T-20261003-026: reconcile the storage tree against the registry at boot — remove
 * `storage/<principal>/<name>` tenant folders with no registry row (a gateway death after
 * relocation, or a partial delete, leaves these; found live: 09-29 testing residue with a
 * stale auth.json). EVERY registered tenant's own folder — `resolve(projectDir, "..")`, the
 * same parent deleteTenantData removes — is exempt, whatever its name. Guards mirror
 * sweepOrphanedScaffolds: the resolved dir must stay under the storage root, symlinks are
 * skipped (never followed), read errors are tolerated (top level reported, an unreadable
 * principal dir skipped), and an undeletable folder is reported instead of blocking boot. */
export function sweepOrphanedStorage(state: GatewayState): { removed: string[]; error?: string } {
  const storageRoot = resolve(state.cfg.dataDir, "storage");
  let principals: Dirent[];
  try {
    principals = readdirSync(storageRoot, { withFileTypes: true });
  } catch (err) {
    return { removed: [], error: String((err as Error)?.message ?? err) };
  }
  const kept = new Set<string>();
  // tenantFolderOf (hermesHome's parent) — identical to projectDir's parent for scaffolded
  // tenants, and the correct folder for ATTACHED tenants whose projectDir lives in the hub
  // workspace (Addendum 17: attached rows are registry-tracked; their storage folder with the
  // scratch + homes must survive the sweep).
  for (const rec of state.registry.list()) kept.add(tenantFolderOf(rec));
  const removed: string[] = [];
  const errors: string[] = [];
  for (const principal of principals) {
    if (principal.isSymbolicLink() || !principal.isDirectory()) continue;
    const principalDir = resolve(storageRoot, principal.name);
    if (!principalDir.startsWith(storageRoot + sep)) continue;
    let entries: Dirent[];
    try {
      entries = readdirSync(principalDir, { withFileTypes: true });
    } catch {
      continue; // unreadable principal dir — its children cannot be classified; leave it
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
      const dir = resolve(principalDir, entry.name);
      if (!dir.startsWith(storageRoot + sep) || kept.has(dir)) continue;
      const rel = `${principal.name}/${entry.name}`;
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch (err) {
        errors.push(`${rel}: ${String((err as Error)?.message ?? err)}`);
        continue;
      }
      removed.push(rel);
      state.audit.record("system", "storage.sweep", rel, "orphaned storage folder removed at boot");
    }
  }
  return { removed, ...(errors.length > 0 ? { error: errors.join("; ") } : {}) };
}

export function startProvisioning(state: GatewayState, rec: TenantRecord): Promise<void> {
  const promise = provisionTenant(state, rec).finally(() => {
    state.provisioning.delete(rec.tenantId);
  });
  state.provisioning.set(rec.tenantId, promise);
  return promise;
}

/** Wait for an in-flight provisioning, or reject with a helpful status. 409 (not a plain
 * Error/500): the founding design's "chat on a non-ready tenant" contract, now carried by
 * HttpError so the message reaches the client through the safe error passthrough
 * (2026-10-03 review M14 — the streaming path superseded the old 409-with-progress story). */
export async function ensureReady(state: GatewayState, rec: TenantRecord): Promise<TenantRecord> {
  const inflight = state.provisioning.get(rec.tenantId);
  if (inflight) await inflight;
  const current = state.registry.get(rec.tenantId) ?? rec;
  if (current.status === "ready") return current;
  if (current.status === "failed") {
    throw new HttpError(409, `tenant ${current.tenantId} failed provisioning: ${current.error ?? "unknown"}`);
  }
  throw new HttpError(409, `tenant ${current.tenantId} is ${current.status}`);
}

/** P7: sanitize a user-supplied project name to what the scaffold engine accepts. */
export function sanitizeProjectName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return cleaned;
}


export function tenantKeyFor(variant: string, user: string): string {
  return `${variant}::${user}`;
}

/** Round-3 shared teams (D-S1/D-S2): the synthetic owner principal for a group-owned team.
 * The `group:` prefix is the namespace guard — group ids and principals share the
 * `[a-z0-9-]` character space, but principals can never contain a colon, so
 * `<variant>::group:<id>` is disjoint from every personal key by construction. */
export function groupOwnerPrincipalFor(groupId: string): string {
  return `group:${groupId}`;
}

/** Round-3 shared teams (D-S2): the registry key of a group's single team for one variant. */
export function sharedTeamKeyFor(variant: string, groupId: string): string {
  return `${variant}::${groupOwnerPrincipalFor(groupId)}`;
}

/** True when the record is a shared (group-owned) team. Unset teamKind = a legacy row =
 * personal (fully additive: no existing row changes kind). */
export function isSharedTeam(rec: Pick<TenantRecord, "teamKind">): boolean {
  return rec.teamKind === "shared";
}

// R5: walking every tenant's file tree per panel-open is O(total files); a 60s TTL keeps
// the admin panel instant at many tenants (freshness tradeoff is fine for stats).
export const diskSizeCache = new Map<string, { bytes: number; at: number }>();
export async function cachedDirSize(tenantId: string, projectDir: string, hermesHome: string): Promise<number> {
  const hit = diskSizeCache.get(tenantId);
  if (hit && Date.now() - hit.at < 60_000) return hit.bytes;
  const bytes = (await dirSize(projectDir)) + (await dirSize(hermesHome));
  diskSizeCache.set(tenantId, { bytes, at: Date.now() });
  return bytes;
}

/** T-20260930-038 volume mode: `storage/<P>/<N>` for a tenant record - the subpath inside
 * the data volume, matching what hostSidePath's bind sources express on the host. Derived
 * from tenantFolderOf(rec) — correct for scaffolded AND attached tenants alike (an attached
 * record's projectDir lives in the hub workspace, outside the storage root). */
export function tenantSubpathBase(cfg: GatewayConfig, rec: TenantRecord): string {
  const rel = relative(resolve(cfg.dataDir, "storage"), tenantFolderOf(rec));
  if (!rel || rel.startsWith("..")) {
    throw new Error(`tenant folder ${rec.projectDir} is not under ${cfg.dataDir}/storage`);
  }
  return `storage/${rel.split(sep).join("/")}`;
}

/** Broker volume control route client (POST /coworkspace/volume). The gateway has no docker
 * socket; DOCKER_HOST (tcp://docker-broker:2375 in compose) names the broker. */
async function brokerVolumeControl(op: "init" | "rm", subpath: string): Promise<void> {
  const m = (process.env.DOCKER_HOST ?? "").match(/^tcp:\/\/([^/:]+)(?::(\d+))?$/);
  if (!m) throw new Error(`volume mode requires DOCKER_HOST=tcp://<broker>:<port> (got ${process.env.DOCKER_HOST ?? "unset"})`);
  const token = process.env.CO_WORKSPACE_BROKER_TOKEN;
  const res = await fetch(`http://${m[1]}:${m[2] ?? 2375}/coworkspace/volume`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { "x-co-workspace-token": token } : {}),
    },
    body: JSON.stringify({ op, subpath }),
    signal: AbortSignal.timeout(120_000),
  });
  if (res.status !== 204) {
    throw new Error(`broker volume ${op} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
}

/** Host-side equivalent of a container path under <dataDir> (docker isolation mounts must
 * resolve on the host — CO_WORKSPACE_DATA_DIR_HOST). Undefined when dataDirHost is unset.
 * BIND MODE ONLY: in volume mode tenant data lives in the data volume, not on the host. */
export function hostSidePath(cfg: GatewayConfig, absPath: string): string | undefined {
  if (!cfg.dataDirHost) return undefined;
  const rel = absPath.slice(cfg.dataDir.length);
  return join(cfg.dataDirHost, rel);
}

/** OpenAI-surface lazy tenant: find by key, or create and start provisioning. The
 * per-principal cap is enforced here — at creation time only, after the existing-key
 * short-circuit — so it covers the lazy surfaces, which previously skipped it entirely
 * (2026-10-02 gate design G4). Creation is audited (`tenant.create.lazy`); POST /sessions
 * creation is audited at its call site.
 *
 * Round-3 shared teams (D-S1): passing `sharedTeam` targets a GROUP-owned team — the key
 * becomes `<variant>::group:<id>`, the owner the synthetic `group:<id>` principal, and the
 * cap source the governing group's own policy (D-S6), not the creating member's. The lookup
 * is idempotent on the group key: two members creating the same (group, variant) team land
 * on the same record. */
export function getOrStartTenant(
  state: GatewayState,
  variant: string,
  user: string,
  ownerPrincipal?: string,
  policy?: EffectivePolicy,
  sharedTeam?: { groupId: string; name?: string },
): { rec: TenantRecord; promise?: Promise<void> } {
  const key = sharedTeam ? sharedTeamKeyFor(variant, sharedTeam.groupId) : tenantKeyFor(variant, user);
  const existing = state.registry.findByKey(key);
  if (existing) {
    if (sharedTeam) {
      // Round-3 QA (S2, defense in depth — layer 2): the key namespace is disjoint by
      // construction (principals cannot contain a colon), so a row found under a group key
      // that is NOT that group's shared team is a corrupted/legacy collision — refuse with
      // the typed 409 instead of silently reusing another team. An ARCHIVED match is refused
      // for the same reason: the group id was reused after a group-delete quarantine, and the
      // old team must never resurrect into the new group's hands — an admin restores or
      // deletes it (the key stays taken, so no fresh team can be minted over it either).
      if (existing.teamKind !== "shared" || existing.ownerGroup !== sharedTeam.groupId) {
        throw new HttpError(
          409,
          `registry key ${key} is held by a non-shared team — refusing to attach it to group ${sharedTeam.groupId}`,
          "shared_team_conflict",
        );
      }
      if (existing.archivedAt) {
        throw new HttpError(
          409,
          `the previous shared team of group ${sharedTeam.groupId} is archived (group-delete quarantine) — an admin must restore or delete it`,
          "tenant_archived",
        );
      }
    }
    return { rec: existing };
  }
  if (sharedTeam) {
    const groupOwner = groupOwnerPrincipalFor(sharedTeam.groupId);
    // D-S6: a shared team counts against a GROUP cap resolved through the governing group's
    // policy; the creating member's personal cap is untouched by it.
    assertTenantCap(state, groupOwner, effectivePolicyFor(state, groupOwner));
    const rec = state.registry.create({
      variant,
      key,
      name: sharedTeam.name,
      ownerPrincipal: groupOwner,
      teamKind: "shared",
      ownerGroup: sharedTeam.groupId,
      description: `shared team for ${key}`,
    });
    // An explicit shared-team target is a deliberate console creation — audited as
    // tenant.create with the kind/owner detail (design §14), not the `.lazy` action.
    state.audit.record(ownerPrincipal ?? "anonymous", "tenant.create", rec.tenantId, `kind=shared owner=${sharedTeam.groupId} variant=${variant}`);
    return { rec, promise: startProvisioning(state, rec) };
  }
  assertTenantCap(state, ownerPrincipal ?? "anonymous", policy);
  const rec = state.registry.create({
    variant,
    key,
    ownerPrincipal,
    description: `lazy tenant for ${key}`,
  });
  state.audit.record(ownerPrincipal ?? "anonymous", "tenant.create.lazy", rec.tenantId, variant);
  return { rec, promise: startProvisioning(state, rec) };
}

/** Lazy-tenant resolution for the OpenAI/Anthropic/Gemini surfaces. Check-then-create:
 * the provisioning gate runs BEFORE any registry row or Projects/ directory exists
 * (previously the create ran first and the access check after — an unauthenticated
 * request in open mode could spawn a full scaffold). The tenant is keyed on the
 * authenticated principal (same key as /sessions), never on a client-supplied body user.
 *
 * D-S9 wire guard: the wires are personal-team surfaces — no wire route accepts a
 * shared-team target and the lazy lookup can never produce one (the personal key cannot
 * contain a colon). The defensive check turns a hypothetical key collision into a clear
 * refusal instead of silently chatting into a group's team. */
export function resolveLazyTenant(
  state: GatewayState,
  req: Request,
  variant: string,
): { rec: TenantRecord; promise?: Promise<void> } {
  assertProvisioningAllowed(state, req, variant);
  const principal = callerPrincipal(state, req) ?? "anonymous";
  const found = getOrStartTenant(state, variant, principal, principal, callerPolicyFor(state, req));
  if (isSharedTeam(found.rec)) {
    state.audit.record(principal, "tenant.access.denied", found.rec.tenantId, "shared team on a wire surface");
    throw new HttpError(403, "shared teams are web-console targets only — open the gateway console to chat in a shared team");
  }
  requireTenantAccess(state, req, found.rec);
  return found;
}

export async function waitForTenant(state: GatewayState, tenantId: string): Promise<TenantRecord> {
  const rec = state.registry.get(tenantId);
  if (!rec) throw new HttpError(404, `tenant ${tenantId} not found`);
  return ensureReady(state, rec);
}

/** Round-3 QA (S2, defense in depth — layer 1): GROUP-DELETE QUARANTINE. Group ids are
 * deliberately reusable, so a deleted group's shared teams must not be inheritable by a
 * LATER group with the same id (the members of the recreated group would pass the live
 * membership check and gain the old team's files/thread/history). deleteGeneralGroup
 * cascades the users.db rows but cannot reach the registry (a separate SQLite store), so
 * the group-delete route calls THIS after the delete: every shared team owned by the group
 * is archived with the deleteUserWithTenants archive shape (status='archived' + archivedAt)
 * — which excludes it from member listings, denies requireTenantAccess, and refuses turns
 * (assertQuota). A full deleteTenantData is too destructive for a group-delete side effect:
 * the team stays on disk for admin restore/inspection. Each archived team is audited as
 * `tenant.archived.group_deleted`. Idempotent: already-archived rows are left untouched. */
export function quarantineGroupSharedTeams(state: GatewayState, groupId: string, actor: string): TenantRecord[] {
  const quarantined: TenantRecord[] = [];
  for (const rec of state.registry.list()) {
    if (rec.teamKind !== "shared" || rec.ownerGroup !== groupId) continue;
    if (rec.archivedAt) continue;
    rec.status = "archived";
    rec.archivedAt = new Date().toISOString();
    state.registry.upsert(rec);
    state.audit.record(actor, "tenant.archived.group_deleted", rec.tenantId, `group=${groupId} variant=${rec.variant}`);
    quarantined.push(rec);
  }
  return quarantined;
}

export const DELETE_WAIT_MS = 30_000;

export async function boundedWait(p: Promise<unknown> | undefined, ms = DELETE_WAIT_MS): Promise<void> {
  if (!p) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    p.catch(() => undefined),
    new Promise<void>((r) => { timer = setTimeout(r, ms); }),
  ]);
  if (timer) clearTimeout(timer);
}

/**
 * Single tenant-delete implementation for the tenant DELETE route and the admin user delete
 * (T-20260929-007). Order matters: validate paths first (a tampered record throws with the
 * registry row, turn history and files untouched, so a corrected delete can be retried), then
 * quiesce the tenant, remove files, and only then drop the registry/history state.
 *
 * Addendum 17 Decision 3: for ATTACHED tenants this is a DETACH — the gateway removes only
 * its own artifacts (the tenant storage folder: scratch + runtime homes) and NEVER recurses
 * into the attached checkout (`rec.projectDir` is not a rm target here; a full-delete request
 * is refused upstream with a typed 409). Fail-safe in the same order as the fresh path.
 */
export async function deleteTenantData(state: GatewayState, rec: TenantRecord, actor: string): Promise<void> {
  const tenantId = rec.tenantId;
  // T-20260928-003: a tampered/legacy record must never point any rmSync outside the tenant
  // storage root (projectDir at the storage root would otherwise wipe <storage> itself).
  // tenantFolderOf (hermesHome's parent) is the guard's anchor: for attached records it is
  // the ONLY storage-side folder, and a tampered hermesHome outside storage still refuses.
  const tenantFolder = tenantFolderOf(rec);
  const storageRoot = resolve(state.cfg.dataDir, "storage");
  const guardFailure = !tenantFolder.startsWith(storageRoot + sep) || !resolve(rec.hermesHome).startsWith(tenantFolder + sep);
  if (rec.kind === ATTACH_KIND) {
    if (guardFailure) {
      throw new HttpError(500, `refusing to detach: tenant folder ${tenantFolder} escapes ${storageRoot}`);
    }
    state.activeProcs.get(tenantId)?.kill();
    await boundedWait(state.provisioning.get(tenantId));
    await boundedWait(state.chatLocks.get(tenantId));
    if (state.cfg.isolation === "docker" && state.cfg.dataVolume) {
      try {
        await brokerVolumeControl("rm", tenantSubpathBase(state.cfg, rec));
      } catch (err) {
        rec.status = "failed";
        rec.error = String((err as Error)?.message ?? err);
        state.registry.upsert(rec);
        throw new HttpError(502, `tenant data removal failed: ${rec.error}`);
      }
    } else {
      // Scratch + homes live only in the tenant storage folder — removing the folder never
      // touches the attached checkout. The project's git state is untouched: merge-back is
      // the hub PM's act, not the gateway's.
      rmSync(tenantFolder, { recursive: true, force: true });
      sweepTenantStragglers(dirname(tenantFolder), tenantId, basename(tenantFolder));
    }
    // Resolve before purgeTenant removes the team's managed secret row: the legacy record
    // field and the migrated reserved team secret both release the same masked key. A
    // sealed/unresolved managed row still detaches cleanly; audit the masked release only
    // when the key resolves and records an unresolved note otherwise (never a fallback key).
    const released = resolveAttachProviderKey(state, rec);
    if (typeof released === "string") {
      // Decision 7: the per-session key is released at session end. Gateway-side release is
      // automatic; provider-side revocation is the operator's act — the audit line names the
      // masked key so the operator knows which credential to kill.
      state.audit.record(
        actor,
        "attach.providerKey.released",
        tenantId,
        `per-session provider key released — revoke at the provider (${maskApiKey(released)})`,
      );
    } else if (isSealedAttachProviderKey(released)) {
      state.audit.record(
        actor,
        "attach.providerKey.unresolved",
        tenantId,
        "per-session provider key unresolved (sealed) — managed row removed at detach",
      );
    }
    state.turns.deleteTenant(tenantId);
    state.variables.purgeTenant(tenantId, actor);
    await state.attachments.purgeTenant(tenantId);
    clearScrubSnapshotsForTenant(state.scrubSnapshots, tenantId);
    state.chatPending.delete(tenantId);
    state.registry.delete(tenantId);
    state.chatLocks.delete(tenantId);
    state.activeProcs.delete(tenantId);
    state.activeProcRuns.delete(tenantId);
    state.audit.record(actor, "tenant.detach", tenantId, `attached ${rec.attachHub ? basename(rec.attachHub) : rec.projectDir}`);
    // Export trigger (round-2 amendment C): the tenant left the registry, so its coverage
    // set changed. Emitted HERE — inside the shared delete implementation — so every caller
    // (owner DELETE /tenants/:id, admin bulk delete, admin user delete) refreshes the export;
    // the admin routes' own trigger then re-writes the same file (the atomic temp+rename
    // makes the redundant write harmless).
    exportTenantLoopRegistry(state);
    return;
  }
  if (guardFailure) {
    throw new HttpError(500, `refusing to delete: tenant folder ${tenantFolder} escapes ${storageRoot}`);
  }
  // 2026-11-09 review L9: the project directory is rmSync'd below, so it must sit inside this
  // tenant's own folder (a tampered registry row must not point the delete elsewhere).
  if (!resolve(rec.projectDir).startsWith(tenantFolder + sep)) {
    throw new HttpError(500, `refusing to delete: project dir ${rec.projectDir} escapes ${tenantFolder}`);
  }
  state.activeProcs.get(tenantId)?.kill();
  await boundedWait(state.provisioning.get(tenantId));
  await boundedWait(state.chatLocks.get(tenantId));
  if (state.cfg.isolation === "docker" && state.cfg.dataVolume) {
    // Volume mode (T-20260930-038): rmSync cannot reach into the volume - the broker helper
    // removes the subpath. On failure the registry row stays (status failed, retryable).
    try {
      await brokerVolumeControl("rm", tenantSubpathBase(state.cfg, rec));
    } catch (err) {
      rec.status = "failed";
      rec.error = String((err as Error)?.message ?? err);
      state.registry.upsert(rec);
      throw new HttpError(502, `tenant data removal failed: ${rec.error}`);
    }
  } else {
    rmSync(rec.projectDir, { recursive: true, force: true });
    rmSync(rec.hermesHome, { recursive: true, force: true });
    // The folder only ever holds the two dirs above; clear the shell, then legacy stragglers.
    rmSync(tenantFolder, { recursive: true, force: true });
    sweepTenantStragglers(dirname(tenantFolder), tenantId, basename(tenantFolder));
  }
  state.turns.deleteTenant(tenantId);
  state.variables.purgeTenant(tenantId, actor);
  await state.attachments.purgeTenant(tenantId);
  clearScrubSnapshotsForTenant(state.scrubSnapshots, tenantId);
  state.chatPending.delete(tenantId);
  state.registry.delete(tenantId);
  state.chatLocks.delete(tenantId);
  state.activeProcs.delete(tenantId);
  state.activeProcRuns.delete(tenantId);
  // Shared teams (D-S1/§14): the delete audit names the owner group — the deleted context
  // belonged to the whole group, not one principal.
  state.audit.record(actor, "tenant.delete", tenantId, rec.teamKind === "shared" ? `${rec.variant} owner=${rec.ownerPrincipal ?? "group:?"}` : rec.variant);
  // Export trigger (round-2 amendment C): the tenant left the registry, so its coverage set
  // changed. Emitted HERE — inside the shared delete implementation — so every caller (the
  // owner self-delete DELETE /tenants/:id route previously had NO trigger; admin bulk delete
  // and admin user delete already did and now simply write twice — the atomic temp+rename
  // makes the redundant write harmless).
  exportTenantLoopRegistry(state);
}
