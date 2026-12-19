// Filesystem-resolution shim: the modular workspace modules import ./scope.js; the gateway
// serves the REAL shared module (web/app/scope.js) at /ws/scope.js, and this shim keeps the same
// relative import resolvable on disk for tests. Pure re-export — no logic here.
export * from "../app/scope.js";
