import { resolveSiteUrl, type SiteUrlEnv } from "@/shared/site/site-url"

/** Better Auth signs cookies with it: at least 32 bytes. */
export const MIN_AUTH_SECRET_BYTES = 32

export interface AuthEnv {
  secret: string
  /** The site origin (the existing site-url helper); Better Auth serves under `${baseURL}/api/auth`. */
  baseURL: string
}

export type AuthEnvResult = { ok: true; env: AuthEnv } | { ok: false; reason: string }

/**
 * Reads the auth settings. Accounts are "not configured" (and every visitor anonymous) unless AUTH_DATABASE_URL and a
 * BETTER_AUTH_SECRET of at least 32 bytes are set. The reason never includes a value.
 */
export function readAuthEnv(env: SiteUrlEnv): AuthEnvResult {
  if (!env.AUTH_DATABASE_URL?.trim()) return { ok: false, reason: "AUTH_DATABASE_URL is not set." }
  const secret = env.BETTER_AUTH_SECRET?.trim()
  if (!secret) return { ok: false, reason: "BETTER_AUTH_SECRET is not set." }
  if (Buffer.byteLength(secret, "utf8") < MIN_AUTH_SECRET_BYTES) {
    return { ok: false, reason: `BETTER_AUTH_SECRET must be at least ${MIN_AUTH_SECRET_BYTES} bytes.` }
  }
  return { ok: true, env: { secret, baseURL: resolveSiteUrl(env) } }
}
