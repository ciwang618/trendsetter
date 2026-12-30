/**
 * Cloudflare Access check for /api/admin. Access sits in front of /admin and /api/admin; this verifies the
 * token it adds (`Cf-Access-Jwt-Assertion`) on every request anyway, so a misconfigured Access policy or a
 * request that bypasses it is refused. Refuses by default: no settings, no token or any failed check → null.
 */

export interface AccessConfig {
  /** e.g. "https://<team>.cloudflareaccess.com" */
  teamDomain: string;
  /** The Access application's audience (AUD) tag. */
  aud: string;
}

interface Jwk extends JsonWebKey {
  kid?: string;
}

export type FetchKeys = (teamDomain: string) => Promise<Jwk[]>;

/** Access publishes its signing keys here; they rotate, so unknown key ids trigger one refetch. */
export const fetchAccessKeys: FetchKeys = async (teamDomain) => {
  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) return [];
  const body = (await response.json()) as { keys?: Jwk[] };
  return body.keys ?? [];
};

const LEEWAY_S = 60;
const KEYS_TTL_MS = 60 * 60_000;
const REFETCH_MS = 60_000;
let cache: { teamDomain: string; at: number; keys: Map<string, Promise<CryptoKey>> } | undefined;

/** For tests. */
export function clearAccessKeys(): void {
  cache = undefined;
}

function decode(part: string): Uint8Array {
  const b64 = part.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((part.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function parseJson(part: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(decode(part)));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function keyFor(config: AccessConfig, kid: string, fetchKeys: FetchKeys, nowMs: number): Promise<CryptoKey | null> {
  const age = cache && cache.teamDomain === config.teamDomain ? nowMs - cache.at : Number.POSITIVE_INFINITY;
  // Reload when stale, or for an unknown key id (keys rotate), but at most once a minute for unknown ids.
  if (age > KEYS_TTL_MS || (!cache?.keys.has(kid) && age > REFETCH_MS)) {
    const keys = new Map<string, Promise<CryptoKey>>();
    for (const jwk of await fetchKeys(config.teamDomain)) {
      if (jwk.kid && jwk.kty === "RSA") {
        keys.set(jwk.kid, crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
      }
    }
    cache = { teamDomain: config.teamDomain, at: nowMs, keys };
  }
  return (await cache?.keys.get(kid)) ?? null;
}

/** The signed-in email if the request carries a valid Access token for this application, otherwise null. */
export async function verifyAccess(
  request: Request,
  config: AccessConfig | null,
  nowMs: number,
  fetchKeys: FetchKeys = fetchAccessKeys,
): Promise<string | null> {
  if (!config?.teamDomain || !config.aud) return null;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const parts = token?.split(".");
  if (!parts || parts.length !== 3) return null;
  const [h, p, sig] = parts as [string, string, string];
  const header = parseJson(h);
  const payload = parseJson(p);
  if (!header || !payload || header.alg !== "RS256" || typeof header.kid !== "string") return null;

  const key = await keyFor(config, header.kid, fetchKeys, nowMs).catch(() => null);
  if (!key) return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decode(sig), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return null;
  }
  if (!valid) return null;

  const now = nowMs / 1000;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(config.aud)) return null;
  if (payload.iss !== config.teamDomain) return null;
  if (typeof payload.exp !== "number" || payload.exp + LEEWAY_S < now) return null;
  if (typeof payload.nbf === "number" && payload.nbf - LEEWAY_S > now) return null;
  return typeof payload.email === "string" ? payload.email : "";
}
