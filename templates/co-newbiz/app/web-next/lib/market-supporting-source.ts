import { createHash, randomUUID } from "node:crypto";

import { z } from "zod";

import type { getDb } from "../../../db/client.ts";
import { appendAudit } from "../../../db/lib/access-control.ts";

const shortText = z.string().trim().min(1).max(300);
const calculation = z.string().trim().min(1).max(2000);
const metricFields = { label: shortText, value: z.number().finite(), unit: shortText };

export const supportingSourceSchema = z.strictObject({
  source_label: shortText,
  source_url: z
    .string()
    .trim()
    .max(2048)
    .url()
    .regex(/^https?:\/\//i),
  reference_year: z.number().int().min(1900).max(2200),
  geography: shortText,
  market_scope: z.string().trim().min(1).max(2000),
  metrics: z
    .array(
      z.discriminatedUnion("basis", [
        z.strictObject({ ...metricFields, basis: z.literal("reported") }),
        z.strictObject({ ...metricFields, basis: z.literal("calculated"), calculation }),
      ]),
    )
    .min(1)
    .max(20),
  limitations: z.string().trim().min(1).max(4000).optional(),
  analysis_version_id: z.string().trim().min(1).max(120).optional(),
});

type SupportingSourceInput = z.infer<typeof supportingSourceSchema>;
type Db = ReturnType<typeof getDb>;

type SupportingSourceRow = {
  id: string;
  industry_id: string;
  payload: string;
  created_by: string;
  created_at: string;
};

function sourceView(row: SupportingSourceRow) {
  const { payload, ...metadata } = row;
  return { ...metadata, ...supportingSourceSchema.parse(JSON.parse(payload)) };
}

export function listMarketSupportingSources(db: Db, industryId: string) {
  const rows = db
    .query(
      "SELECT id, industry_id, payload, created_by, created_at FROM market_supporting_source WHERE industry_id = ? ORDER BY created_at, id",
    )
    .all(industryId) as SupportingSourceRow[];
  return rows.map(sourceView);
}

export function recordMarketSupportingSource(
  db: Db,
  industryId: string,
  input: SupportingSourceInput,
  actor: string,
  via: string,
) {
  const payload = JSON.stringify(input);
  const fingerprint = createHash("sha256").update(payload).digest("hex");
  const id = randomUUID();
  const now = new Date().toISOString();

  return db
    .transaction(() => {
      if (
        input.analysis_version_id &&
        !db
          .query(
            "SELECT 1 FROM market_sizing_version v JOIN market_sizing_analysis a ON a.id = v.analysis_id WHERE v.id = ? AND a.industry_id = ?",
          )
          .get(input.analysis_version_id, industryId)
      )
        return null;

      const inserted = db
        .query(
          `INSERT INTO market_supporting_source (id, industry_id, analysis_version_id, payload, fingerprint, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (industry_id, fingerprint) DO NOTHING RETURNING id, industry_id, payload, created_by, created_at`,
        )
        .get(
          id,
          industryId,
          input.analysis_version_id ?? null,
          payload,
          fingerprint,
          actor,
          now,
        ) as SupportingSourceRow | null;

      if (inserted) {
        appendAudit(db, { actor, action: "market_supporting_source.create", target: `${id}@${via}`, now });
        return { source: sourceView(inserted), created: true };
      }

      const existing = db
        .query(
          "SELECT id, industry_id, payload, created_by, created_at FROM market_supporting_source WHERE industry_id = ? AND fingerprint = ?",
        )
        .get(industryId, fingerprint) as SupportingSourceRow | null;
      if (!existing) throw new Error("Supporting source missing after insert conflict.");
      return { source: sourceView(existing), created: false };
    })
    .immediate();
}
