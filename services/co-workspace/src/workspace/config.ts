/** `WORKSPACE_*` environment of the workspace server. Fails closed at boot. */
import { isAbsolute, resolve } from "node:path";
import { buildRedactionSet, type RedactionSet } from "../redaction";

export interface WorkspaceConfig {
  serviceToken: string;
  linkKey: string;
  /** Data dir as this process sees it. */
  dataDir: string;
  /** The same dir on the Docker host: bind sources of tool containers. */
  dataDirHost: string;
  variants: string[];
  toolImage: string;
  /** Must equal CO_WORKSPACE_INSTANCE_ID of this stack's broker. */
  instanceId: string;
  dockerBin: string;
  /** Environment of the docker CLI process. Holds no server secret. */
  dockerEnv: Record<string, string>;
  host: string;
  port: number;
  /** Below the MCP timeout of 180 s. */
  toolTimeoutMs: number;
  quotaBytes: number;
  /** Files, folders and links of one workspace. */
  maxFiles: number;
  /** Tool containers that one user may have running at the same time. */
  userContainers: number;
  jobTimeoutMs: number;
  /** The link listener is separate from MCP, so that only links can be published. */
  linkHost: string;
  linkPort: number;
  /** Base URL of the link listener as the user's browser sees it. */
  publicUrl: string;
  redaction: RedactionSet;
}

const VARIANT_RE = /^co-[a-z0-9-]{1,40}$/;

export function loadWorkspaceConfig(env: Record<string, string | undefined> = process.env): WorkspaceConfig {
  const fail = (message: string): never => {
    throw new Error(`workspace server configuration: ${message}`);
  };
  const secret = (name: string): string => {
    const v = env[name] ?? "";
    if (Buffer.byteLength(v) < 32) fail(`${name} must hold at least 32 bytes`);
    return v;
  };
  const dir = (name: string, value: string | undefined): string => {
    if (!value || !isAbsolute(value) || value.includes(":")) fail(`${name} must be an absolute path without ':'`);
    return resolve(value as string);
  };
  const positive = (name: string, fallback: number): number => {
    const v = env[name] === undefined ? fallback : Number(env[name]);
    if (!Number.isInteger(v) || v <= 0) fail(`${name} must be a positive integer`);
    return v;
  };

  if (env.WORKSPACE_DATA_VOLUME) fail("volume mode is not supported in stage 1; use a bind-mounted WORKSPACE_DATA_DIR");
  const serviceToken = secret("WORKSPACE_SERVICE_TOKEN");
  const linkKey = secret("WORKSPACE_LINK_KEY");
  if (serviceToken === linkKey) fail("WORKSPACE_SERVICE_TOKEN and WORKSPACE_LINK_KEY must differ");
  const dataDir = dir("WORKSPACE_DATA_DIR", env.WORKSPACE_DATA_DIR);
  const variants = (env.WORKSPACE_VARIANTS ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  if (variants.length === 0 || !variants.every((v) => VARIANT_RE.test(v))) fail("WORKSPACE_VARIANTS must list team names such as co-consult");

  const dockerEnv: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "DOCKER_HOST"]) if (env[k]) dockerEnv[k] = env[k] as string;

  const linkPort = positive("WORKSPACE_LINK_PORT", 9041);
  const publicUrl = (env.WORKSPACE_PUBLIC_URL || `http://127.0.0.1:${linkPort}`).replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s?#]+$/.test(publicUrl)) fail("WORKSPACE_PUBLIC_URL must be an http or https URL");

  return {
    serviceToken,
    linkKey,
    dataDir,
    dataDirHost: env.WORKSPACE_DATA_DIR_HOST ? dir("WORKSPACE_DATA_DIR_HOST", env.WORKSPACE_DATA_DIR_HOST) : dataDir,
    variants,
    toolImage: env.WORKSPACE_TOOL_IMAGE || "co-workspace-tools:dev",
    instanceId: env.WORKSPACE_INSTANCE_ID || "workspace",
    dockerBin: env.WORKSPACE_DOCKER_BIN || "docker",
    dockerEnv,
    host: env.WORKSPACE_HOST || "127.0.0.1",
    port: positive("WORKSPACE_PORT", 9040),
    toolTimeoutMs: positive("WORKSPACE_TOOL_TIMEOUT_MS", 150_000),
    quotaBytes: positive("WORKSPACE_QUOTA_BYTES", 1024 ** 3),
    maxFiles: positive("WORKSPACE_MAX_FILES", 20_000),
    userContainers: positive("WORKSPACE_USER_CONTAINERS", 4),
    jobTimeoutMs: positive("WORKSPACE_JOB_TIMEOUT_MS", 30 * 60_000),
    linkHost: env.WORKSPACE_LINK_HOST || "127.0.0.1",
    linkPort,
    publicUrl,
    redaction: buildRedactionSet([
      { name: "WORKSPACE_SERVICE_TOKEN", value: serviceToken },
      { name: "WORKSPACE_LINK_KEY", value: linkKey },
    ]),
  };
}
