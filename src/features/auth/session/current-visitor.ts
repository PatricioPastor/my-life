import "server-only"
import { headers } from "next/headers"
import { readSessionAccount, type SessionAccount } from "@/features/auth/server"
import { isValidUsername } from "@/features/auth/username"

export interface Visitor {
  handle: string
}

export interface CurrentVisitorDeps {
  /** The account behind the session, or null; throws on an actual failure. */
  readAccount: () => Promise<SessionAccount | null>
  log: (message: string) => void
}

/**
 * Only an approved account is a visitor: its username is the handle the memory code and its row-level security use.
 * Approval is read fresh on every call, so a rejection revokes access at once. Fails closed: no session, a pending or
 * rejected account, or an error all give null. The old `ml_visitor` cookie is not read at all.
 */
export async function currentVisitorWith(deps: CurrentVisitorDeps): Promise<Visitor | null> {
  const account = await approvedAccountWith(deps)
  return account && { handle: account.username }
}

/** The approved account behind the request, read fresh, or null: what a visitor and the owner both start from. */
export async function approvedAccountWith(deps: CurrentVisitorDeps): Promise<SessionAccount | null> {
  let account: SessionAccount | null
  try {
    account = await deps.readAccount()
  } catch (error) {
    // The name only: a driver's message can carry connection details.
    deps.log(`could not read the session (${error instanceof Error ? error.name : "unknown error"})`)
    return null
  }
  if (!account || account.approval !== "approved" || !isValidUsername(account.username)) return null
  return account
}

/** Default wiring: the request headers and the Better Auth session (`null` when accounts are not configured). */
export async function requestDeps(): Promise<CurrentVisitorDeps> {
  const requestHeaders = await headers()
  return {
    readAccount: () => readSessionAccount(requestHeaders),
    log: (message) => console.warn(`[auth] ${message}`),
  }
}

export async function currentVisitor(): Promise<Visitor | null> {
  return currentVisitorWith(await requestDeps())
}
