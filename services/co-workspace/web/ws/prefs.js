// Filesystem-resolution shim: the modular workspace modules import ./prefs.js; the gateway
// serves the REAL shared module (web/app/prefs.js) at /ws/prefs.js, and this shim keeps the same
// relative import resolvable on disk for tests. Pure re-export — no logic here.
export * from "../app/prefs.js";
