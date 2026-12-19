// Re-export shim for filesystem module resolution (tests, bundlers): the Atlas modules
// under web/app/ import ./i18n.js so their imports never leave the admin entry point
// when served from /admin/atlas/* — the gateway serves the ORIGINAL shared module
// (web/i18n.js) at that URL (routes/atlas.ts atlasAsset), and this shim keeps the same
// relative import resolvable on disk. Pure re-export — no logic may drift in here.
export * from "../i18n.js";
