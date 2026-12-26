import "server-only"
import { verifyOwner, type VerifiedOwner } from "@/shared/db/verified-owner"
import { approvedAccountWith, requestDeps, type CurrentVisitorDeps } from "./current-visitor"

/**
 * The owner, when the account behind the request is approved and has the owner flag. Both are read fresh on every call,
 * so rejecting the account or moving the ownership takes effect at once. Fails closed, like `currentVisitorWith`: no
 * session, any other account or an error give null. The result is what `withOwner` (shared/db) asks for.
 */
export async function currentOwnerWith(deps: CurrentVisitorDeps): Promise<VerifiedOwner | null> {
  const account = await approvedAccountWith(deps)
  return account && verifyOwner(account)
}

export async function currentOwner(): Promise<VerifiedOwner | null> {
  return currentOwnerWith(await requestDeps())
}
