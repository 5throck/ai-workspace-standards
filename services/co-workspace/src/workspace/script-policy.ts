/** Which team scripts `run_script` and `start_script_job` may run, and with which arguments.
 *
 * A user can allow `run_script` for a whole conversation, and the model can write files in the
 * workspace. So a script that runs a program or loads code named by an argument, or found in the
 * working folder, would run model-written code without the `run_code` approval.
 *
 * The list is closed: a team or script that is not on it is refused. Add an entry only after
 * reading the script and everything it imports or starts.
 *
 * A listed script also must not start Bun with -e, --eval, -p, --print or a program on stdin. */
import { ToolError } from "./paths";

/** True when these arguments are safe. */
type ArgRule = (args: string[]) => boolean;

const anyArgs: ArgRule = () => true;

/** The other engine of this renderer loads a package from the deck or working folder. Only exact
 * flags pass, because argparse also accepts `--flag=value` and shortened names. */
const builtInRenderEngine: ArgRule = (args) => {
  let engine = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--json") continue;
    const value = args[++i];
    if (!["--deck", "--out", "--width", "--engine"].includes(flag) || value === undefined || value.startsWith("-")) return false;
    if (flag === "--engine") {
      if (value !== "resvg-py") return false;
      engine = true;
    }
  }
  return engine;
};

/** The other commands of this adapter start external programs. */
const hwpInProcessCommand: ArgRule = (args) => args[0] === "audit" || args[0] === "singu";

export const SCRIPT_POLICY: Record<string, Record<string, ArgRule>> = {
  "co-consult": {
    "python/driver_tree.py": anyArgs,
    "python/kpi.py": anyArgs,
    "python/normalize.py": anyArgs,
    "python/validate.py": anyArgs,
    "scripts/co-consult/financial-driver-tree.ts": anyArgs,
    "scripts/co-consult/financial-kpi.ts": anyArgs,
    "scripts/co-consult/financial-normalize.ts": anyArgs,
    "scripts/co-consult/financial-pipeline.ts": anyArgs,
    "scripts/co-consult/financial-report.ts": anyArgs,
    "scripts/co-consult/financial-validate.ts": anyArgs,
    "scripts/co-consult/md-to-report.ts": anyArgs,
  },
  "co-work": {
    "scripts/deck/check_openability.py": anyArgs,
    "scripts/deck/render_previews.py": builtInRenderEngine,
    "scripts/deck/svg_check.py": anyArgs,
    "scripts/hwp/hwp-adapter.ts": hwpInProcessCommand,
  },
};

const HINTS: Record<string, string> = {
  "scripts/deck/render_previews.py": " It runs only with --engine resvg-py and the flags --deck, --out, --width and --json.",
  "scripts/hwp/hwp-adapter.ts": " Only its audit and singu commands run.",
};

export function checkScriptPolicy(variant: string, script: string, args: string[]): void {
  const team = Object.hasOwn(SCRIPT_POLICY, variant) ? SCRIPT_POLICY[variant] : {};
  const listed = Object.hasOwn(team, script);
  if (listed && team[script](args)) return;
  const names = Object.keys(team).join(", ") || "none";
  throw new ToolError(
    `run_script does not run ${script}${listed ? " with these arguments" : ""}.` +
      (listed ? (HINTS[script] ?? "") : ` Scripts it runs for this team: ${names}.`) +
      " For anything else write code and send it to run_code, which asks the user.",
  );
}
