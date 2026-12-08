/**
 * Root gate shim for the co-game Canvas accessibility baseline (T-20261208-002).
 *
 * The authoritative test lives in the template so scaffolded projects inherit
 * it: `templates/co-game/tests/unit/canvas-a11y-baseline.test.ts`. Importing it
 * here makes the same assertions run in the workspace-root unit suite, which is
 * the only root entry point that can see templates/.
 */
import "../../templates/co-game/tests/unit/canvas-a11y-baseline.test";
