// @version 1.0.0
// v1.0.0 (2026-12-23, PR #2715): expand the working directory to its OS canonical
//          form on load. On Windows an 8.3 alias (RUNNER~1) differs from the
//          script's resolved root, so root guards and containment checks fail.
//          Import for side effect BEFORE any module that captures process.cwd().

import { realpathSync } from "node:fs";

process.chdir(realpathSync.native(process.cwd()));
