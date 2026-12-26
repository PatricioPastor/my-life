import { useCallback, useEffect, useSyncExternalStore } from "react"
import { isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername } from "../username"

const AUTH_BASE = "/api/auth"

export type Visitor =
  | { status: "loading" }
  | { status: "anonymous" }
  /** `isOwner` is only ever set, to true, on the owner's approved account. It shows tools; the server decides again. */
  | { status: "pending" | "approved" | "rejected"; username: string; isOwner?: boolean }

export type AuthError = "invalid_credentials" | "username_taken" | "invalid_username" | "weak_password" | "rate_limited" | "unavailable"
export type AuthResult = { ok: true; visitor: Visitor } | { ok: false; error: AuthError }

const LOADING: Visitor = { status: "loading" }
const ANONYMOUS: Visitor = { status: "anonymous" }

// One store per page: every useVisitor instance reads it, and signIn/signUp/signOut write it.
let current: Visitor = LOADING
let loading: Promise<Visitor> | null = null
// Counts sign-ins and sign-outs, so a session read started before one knows its answer is old.
let settled = 0
const listeners = new Set<() => void>()

function publish(visitor: Visitor): Visitor {
  current = visitor
  for (const listener of listeners) listener()
  return visitor
}

/** A Better Auth user (from a session or a sign-in/up answer) as a Visitor. An unknown approval grants nothing. */
function visitorFrom(user: unknown): Visitor {
  if (!user || typeof user !== "object") return ANONYMOUS
  const { username, approval, isOwner } = user as { username?: unknown; approval?: unknown; isOwner?: unknown }
  if (typeof username !== "string" || !username) return ANONYMOUS
  const status = approval === "approved" || approval === "rejected" ? approval : "pending"
  return status === "approved" && isOwner === true ? { status, username, isOwner } : { status, username }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/** A session read or a sign-out that takes longer than this counts as failed. */
const TIMEOUT_MS = 8000

/** A sign-in, sign-up or sign-out: newer than any session read still in flight, whose answer no longer counts. */
function settle(visitor: Visitor): Visitor {
  settled++
  loading = null
  return publish(visitor)
}

/**
 * Re-reads the session. A failure (network, a timeout, accounts off) never leaves the page loading: a visitor not known
 * yet is anonymous, and one already known stays as they were, because nothing says the session ended.
 */
function refresh(): Promise<Visitor> {
  if (loading) return loading
  const startedAt = settled
  loading = (async () => {
    let visitor: Visitor | null = null
    try {
      const response = await fetch(`${AUTH_BASE}/get-session`, {
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout?.(TIMEOUT_MS),
      })
      // Parsed strictly: a body cut short is a failure, not "no session".
      if (response.ok) visitor = visitorFrom(((await response.json()) as { user?: unknown } | null)?.user)
    } catch {
      // Handled below, like any other failure.
    }
    // Something newer settled the visitor while this read was on its way.
    if (settled !== startedAt) return current
    loading = null
    return publish(visitor ?? (current.status === "loading" ? ANONYMOUS : current))
  })()
  return loading
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useVisitor(): { visitor: Visitor; refresh(): Promise<Visitor> } {
  const visitor = useSyncExternalStore(subscribe, () => current, () => LOADING)
  useEffect(() => {
    if (current.status === "loading") void refresh()
  }, [])
  return { visitor, refresh: useCallback(() => refresh(), []) }
}

type Action = "signIn" | "signUp"

function errorFor(action: Action, status: number, code: unknown): AuthError {
  if (status === 429) return "rate_limited"
  switch (code) {
    case "INVALID_USERNAME_OR_PASSWORD":
      return "invalid_credentials"
    case "USERNAME_IS_ALREADY_TAKEN":
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "username_taken"
    case "USERNAME_TOO_SHORT":
    case "USERNAME_TOO_LONG":
    case "INVALID_USERNAME":
      // At sign-in a malformed username is just an account that does not exist.
      return action === "signIn" ? "invalid_credentials" : "invalid_username"
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_TOO_LONG":
      return "weak_password"
    default:
      return "unavailable"
  }
}

async function post(action: Action, route: string, body: Record<string, string>): Promise<AuthResult> {
  let response: Response
  try {
    response = await fetch(`${AUTH_BASE}${route}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  } catch {
    return { ok: false, error: "unavailable" }
  }
  const answer = (await readJson(response)) as { code?: unknown; user?: unknown } | null
  if (!response.ok) return { ok: false, error: errorFor(action, response.status, answer?.code) }
  const visitor = visitorFrom(answer?.user)
  return visitor.status === "anonymous" ? { ok: false, error: "unavailable" } : { ok: true, visitor: settle(visitor) }
}

export function signIn({ username, password }: { username: string; password: string }): Promise<AuthResult> {
  return post("signIn", "/sign-in/username", { username, password })
}

/** Only a username and a password: the server derives everything else. Checks the format before asking. */
export async function signUp(input: { username: string; password: string }): Promise<AuthResult> {
  const username = normalizeUsername(input.username)
  if (!isValidUsername(username)) return { ok: false, error: "invalid_username" }
  if (input.password.length < MIN_PASSWORD_LENGTH) return { ok: false, error: "weak_password" }
  return post("signUp", "/sign-up/email", { username, password: input.password })
}

/** False when the session may still be open (the request failed): the visitor then stays as they were. */
export async function signOut(): Promise<boolean> {
  try {
    const response = await fetch(`${AUTH_BASE}/sign-out`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout?.(TIMEOUT_MS),
    })
    if (response.ok) {
      settle(ANONYMOUS)
      return true
    }
  } catch {
    // Fall through: whatever the server kept is what the next read shows.
  }
  return (await refresh()).status === "anonymous"
}
