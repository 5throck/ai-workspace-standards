// @version 1.0.0
// Pure IP normalization/rate-key helpers, split out of lib/mcp/request-meta.ts
// so the shared client-identity resolver (lib/client-identity.ts) can use them
// without importing the OAuth request-metadata module (which now imports the
// resolver, and would otherwise form a cycle).

import { isIP } from "node:net";

/** Expand an IPv6 address to its 8 hextets (null when it is not IPv6). */
function expandV6(ip: string): number[] | null {
  if (isIP(ip) !== 6) return null;
  let addr = ip.split("%")[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (v4) {
    const o = v4[1].split(".").map(Number);
    addr = `${addr.slice(0, -v4[1].length)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const [head, tail] = addr.split("::");
  const h = head ? head.split(":") : [];
  const t = tail === undefined ? [] : tail ? tail.split(":") : [];
  const fill = tail === undefined ? [] : Array(8 - h.length - t.length).fill("0");
  const parts = [...h, ...fill, ...t].map((x) => Number.parseInt(x, 16));
  return parts.length === 8 && parts.every((n) => Number.isFinite(n)) ? parts : null;
}

/** Canonical form: IPv4 as-is, IPv4-mapped IPv6 as IPv4, other IPv6 as full hextets. */
export function normalizeIp(ip: string): string | null {
  if (isIP(ip) === 4) return ip;
  const parts = expandV6(ip);
  if (!parts) return null;
  if (parts.slice(0, 5).every((n) => n === 0) && parts[5] === 0xffff) {
    return `${parts[6] >> 8}.${parts[6] & 255}.${parts[7] >> 8}.${parts[7] & 255}`;
  }
  return parts.map((n) => n.toString(16)).join(":");
}

/** Rate-limit bucket: IPv4 per address, IPv6 per /64, anything else one shared "unknown" bucket. */
export function rateKey(ip: string): string {
  const n = normalizeIp(ip);
  if (!n) return "unknown";
  if (!n.includes(":")) return n;
  return `${n.split(":").slice(0, 4).join(":")}::/64`;
}
