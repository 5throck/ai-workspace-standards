// Re-export shim for filesystem module resolution (tests, bundlers): the Atlas modules
// under web/app/ import ./app-helpers.js so their imports never leave the admin entry
// point when served from /admin/atlas/* — the gateway serves the ORIGINAL pure module
// (web/app-helpers.js) at that URL (routes/atlas.ts atlasAsset), and this shim keeps the
// same relative import resolvable on disk.
// The shim must stay a pure re-export — no logic drifts in here.
export * from "../app-helpers.js";
