/**
 * Zod contracts for the ARTEX boundary payloads (zod-contract-gate standard) —
 * TEMPLATE STARTER, trimmed subset.
 *
 * Only the schemas the starter client (src/services/artex-client.ts) parses live here:
 * artexHealthSchema, artexTaskDtoSchema, artexFindingSchema (+ its artexFindingAssetSchema
 * dependency) and artexCoverageSchema. Same path and export names as the co-security
 * project's src/domain/contracts.ts, so the project's fuller copy replaces this file
 * without import edits. The project's copy is authoritative after creation.
 */
import { z } from "zod";

// ---------- ARTEX integration (project design 2026-11-19-artex-integration §2.1/§8) ----------

/**
 * ARTEX server-response schemas: parsed once at the client edge (artex-client.ts).
 * NOTE on strictness: these use zod's default unknown-key stripping (not .strict())
 * on purpose — ARTEX upstream additively extends its DTOs, and a strict parse would
 * fail the compat probe (§4.2) on every benign upstream field addition. Stripping
 * still bounds what crosses into typed code; length caps below bound size.
 */
/**
 * `GET /api/health` body. The unauthenticated endpoint on the pinned
 * `ghcr.io/baarai/artex:v0.7.2` image answers exactly `{"ok":true}` (unchanged from
 * the recorded v0.7.1 literal of 2026-12-19; v0.7.2 adds service/version only to the
 * authenticated response, which the probe does not call — project upgrade design
 * 2026-12-21-artex-v072-upgrade-design). `service` and `version` are optional
 * passthrough: accepted when present (the v0.3.15 image reports both), never required.
 * `version` stays `undefined` when the image does not report one; the probe then warns
 * `version_unverified` instead of failing.
 */
export const artexHealthSchema = z.object({
  ok: z.boolean(),
  service: z.string().max(100).optional(),
  version: z.string().max(100).optional(),
});
export type ArtexHealth = z.infer<typeof artexHealthSchema>;

export const artexTaskDtoSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(500).optional().default(""),
  description: z.string().max(8000).optional().default(""),
  goal: z.string().max(8000).optional().default(""),
  status: z.string().max(40), // created | running | queued | paused | done | failed
  created_at: z.string().max(60).optional().default(""),
  coverage_enabled: z.boolean().optional().default(false),
});
export type ArtexTaskDto = z.infer<typeof artexTaskDtoSchema>;

export const artexFindingAssetSchema = z.object({
  id: z.string().max(100).optional().default(""),
  type: z.string().max(60).optional().default(""),
  label: z.string().max(1000).optional().default(""),
});
export type ArtexFindingAsset = z.infer<typeof artexFindingAssetSchema>;

/** ARTEX FindingDTO load-bearing subset (upstream dto.go FindingDTO; no structured CVE/CWE —
 * identifiers are best-effort regex-extracted from summary+evidence by the mapper). */
export const artexFindingSchema = z.object({
  id: z.string().min(1).max(100),
  /**
   * Global finding id (upstream `finding_id`). Two id spaces meet in the findings
   * surface: a per-task listing row addresses its task association by `id`, while the
   * retest sub-resource addresses the finding itself by `finding_id`. Kept here so a
   * consumer never guesses.
   */
  finding_id: z.union([z.string().min(1).max(100), z.number().int()]).transform((v) => String(v)).optional(),
  vulnclass: z.string().max(300).optional().default(""),
  name: z.string().max(500).optional().default(""),
  severity: z.string().max(40),
  status: z.string().max(60).optional().default(""),
  summary: z.string().max(20_000).optional().default(""),
  evidence: z.string().max(50_000).optional().default(""),
  assets: z.array(artexFindingAssetSchema).max(50).optional().default([]),
  ts: z.string().max(60).optional().default(""),
  /**
   * The task association (`findings.task_id`). **Absent** (not `null`, not `""`) when the
   * row has no task: upstream serializes a `*int64` with `omitempty`, and `findings.task_id`
   * is `ON DELETE SET NULL`, so every finding whose task was deleted arrives here with the
   * key missing. Normalized to `null` — the one "no task" value the rest of the code uses.
   */
  task_id: z
    .union([z.string().max(100), z.number().int()])
    .nullish()
    .transform((v) => (v === null || v === undefined || v === "" ? null : String(v)))
    .default(null),
});
export type ArtexFinding = z.infer<typeof artexFindingSchema>;

/** ARTEX task coverage (upstream db/task_scope.go Coverage) — reference metadata only,
 * never our coverage metric (the project's §5.4 ruling). */
export const artexCoverageSchema = z.object({
  enabled: z.boolean(),
  scope_rows: z.number().int().min(0).optional().default(0),
  denominator: z.number().int().min(0).optional().default(0),
  tested: z.number().int().min(0).optional().default(0),
  pct: z.number().nullable().optional(),
  by_type: z.array(z.object({
    type: z.string().max(60),
    total: z.number().int().min(0).optional().default(0),
    tested: z.number().int().min(0).optional().default(0),
  })).max(20).optional().default([]),
});
export type ArtexCoverage = z.infer<typeof artexCoverageSchema>;
