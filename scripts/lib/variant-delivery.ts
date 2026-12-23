// @version 1.0.0
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4):
// variant-scoped delivery classes. Data and types only, no file access.
// scripts/lib/upgrade-policy.ts reads this table before every general claim rule.
//
// Adding a variant is a data change here. No engine or validator file names a variant.
//
// Keys are project-relative paths with forward slashes. A key that ends in "/" is a
// directory; any other key is one file. The most specific entry wins (a file over a
// directory, a deeper directory over a shallower one). A path with no entry resolves
// exactly as it did before this table existed.

/**
 * - scaffold-only: copied at project creation, never delivered by an upgrade.
 * - add-if-missing: an upgrade seeds an absent file and never overwrites one.
 * - upgrade-managed: the general rules apply; the entry records the decision.
 */
export type DeliveryClass = "scaffold-only" | "add-if-missing" | "upgrade-managed";

export type VariantDeliveryTable = Readonly<Record<string, Readonly<Record<string, DeliveryClass>>>>;

/** Delivery classes per variant. No template declares any yet. */
export const VARIANT_DELIVERY: VariantDeliveryTable = {};
