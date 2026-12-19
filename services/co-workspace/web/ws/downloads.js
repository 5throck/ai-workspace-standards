// Filesystem-resolution shim: the modular workspace modules import ./downloads.js; the gateway
// serves the REAL shared module (web/app/downloads.js) at /ws/downloads.js, and this shim keeps the same
// relative import resolvable on disk for tests. Pure re-export — no logic here.
export * from "../app/downloads.js";
