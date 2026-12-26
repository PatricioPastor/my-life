import { useCallback, useEffect, useSyncExternalStore } from "react"
import { isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername } from "../username"

const AUTH_BASE = "/api/auth"

export type Visitor =
  | { status: "loading" }
  | { status: "anonymous" }
  | { status: "pending" | "approved" | "rejected"; username: string }

export type AuthError = "invalid_credentials" | "username_taken" | "invalid_username" | "weak_password" | "rate_limited" | "unavailable"
export type AuthResult = { ok: true; visitor: Visitor } | { ok: false; error: AuthError }

const LOADING: Visitor = { status: "loading" }
const ANONYMOUS: Visitor = { status: "anonymous" }

// One store per page: every useVisitor instance reads it, and signIn/signUp/signOut write it.
let current: Visitor = LOADING
let loading: Promise<Visitor> | null = null
const listeners = new Set<() => void>()

function publish(visitor: Visitor): Visitor {
  current = visitor
  for (const listener of listeners) listener()
  return visitor
}

/** A Better Auth user (from a session or a sign-in/up answer) as a Visitor. An unknown approval grants nothing. */
function visitorFrom(user: unknown): Visitor {
  if (!user || typeof user !== "object") return ANONYMOUS
  const { username, approval } = user as { username?: unknown; approval?: unknown }
  if (typeof username !== "string" || !username) return ANONYMOUS
  const status = approval === "approved" || approval === "rejected" ? approval : "pending"
  return { status, username }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/** Re-reads the session. Any failure (network, accounts off, a broken answer) is anonymous, never loading. */
function refresh(): Promise<Visitor> {
  loading ??= (async () => {
    try {
      const response = await fetch(`${AUTH_BASE}/get-session`, { credentials: "same-origin", cache: "no-store" })
      const body = response.ok ? ((await readJson(response)) as { user?: unknown } | null) : null
      return publish(visitorFrom(body?.user))
    } catch {
      return publish(ANONYMOUS)
    } finally {
      loading = null
    }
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
  return visitor.status === "anonymous" ? { ok: false, error: "unavailable" } : { ok: true, visitor: publish(visitor) }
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

export async function signOut(): Promise<void> {
  try {
    const response = await fetch(`${AUTH_BASE}/sign-out`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
    if (response.ok) {
      publish(ANONYMOUS)
      return
    }
  } catch {
    // Fall through: whatever the server kept is what the next read shows.
  }
  await refresh()
}
