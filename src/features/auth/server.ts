import "server-only"
import { getAuthPrisma } from "@/shared/db/auth-client"
import { readAuthEnv } from "./auth-env"
import { createAuth, type Auth } from "./create-auth"

export type { Auth } from "./create-auth"

const globalForAuth = globalThis as unknown as { auth?: Auth }
let warned = false

function warnOnce(message: string) {
  if (warned) return
  warned = true
  console.warn(`[auth] ${message}`)
}

/**
 * The Better Auth server, built on first use (never at import time or during `next build`). Null when accounts are not
 * configured: nobody can sign in and every visitor is anonymous. A half or wrong configuration is logged once, without
 * any value; both variables missing is a plain "accounts off" and is not.
 */
export function getAuth(env: Record<string, string | undefined> = process.env): Auth | null {
  if (globalForAuth.auth) return globalForAuth.auth
  const settings = readAuthEnv(env)
  if (!settings.ok) {
    if (env.AUTH_DATABASE_URL || env.BETTER_AUTH_SECRET) warnOnce(`accounts are off: ${settings.reason}`)
    return null
  }
  try {
    globalForAuth.auth = createAuth({ prisma: getAuthPrisma(), ...settings.env })
  } catch (error) {
    // getAuthPrisma's messages never include the connection string.
    warnOnce(`accounts are off: ${error instanceof Error ? error.message : "the auth client could not be built"}`)
    return null
  }
  return globalForAuth.auth
}

export interface SessionAccount {
  username: string
  approval: string
  /** Present, and true, only for the owner's account. */
  isOwner?: boolean
}

/**
 * The account behind the request's session cookie, read from the database (never from a cookie cache), or null for no
 * session, an invalid one or accounts off. Throws only on an actual failure (the database is unreachable).
 */
export async function readSessionAccount(requestHeaders: Headers): Promise<SessionAccount | null> {
  const auth = getAuth()
  if (!auth) return null
  // No renewal here: a renewed cookie could not reach the browser from this read. The client's own read renews it.
  const session = await auth.api.getSession({ headers: requestHeaders, query: { disableCookieCache: true, disableRefresh: true } })
  if (!session) return null
  const { username, approval, isOwner } = session.user as { username?: unknown; approval?: unknown; isOwner?: unknown }
  if (typeof username !== "string" || typeof approval !== "string") return null
  return { username, approval, ...(isOwner === true && { isOwner }) }
}
