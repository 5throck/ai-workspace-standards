// Filesystem-resolution shim: the modular workspace modules import ./request.js; the gateway
// serves the REAL shared module (web/app/request.js) at /ws/request.js, and this shim keeps the same
// relative import resolvable on disk for tests. Pure re-export — no logic here.
export * from "../app/request.js";
