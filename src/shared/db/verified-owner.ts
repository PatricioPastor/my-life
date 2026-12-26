import "server-only"

declare const verified: unique symbol

/** Proof that the account behind the request is the owner's. Made by `verifyOwner` only, and worth nothing if copied. */
export interface VerifiedOwner {
  readonly handle: string
  readonly [verified]: true
}

/** The very objects `verifyOwner` made: a cast, a copy or a value from outside is not in here. */
const owners = new WeakSet<object>()

/**
 * An account just read from the database, as the owner; null unless it is approved and has the flag. For
 * `currentOwner()` alone (current-owner.test.ts checks that nothing else in the source uses it).
 */
export function verifyOwner(account: { username: string; approval: string; isOwner?: boolean }): VerifiedOwner | null {
  if (account.approval !== "approved" || account.isOwner !== true || account.username === "") return null
  const owner = Object.freeze({ handle: account.username }) as VerifiedOwner
  owners.add(owner)
  return owner
}

export function isVerifiedOwner(value: unknown): value is VerifiedOwner {
  return typeof value === "object" && value !== null && owners.has(value)
}
