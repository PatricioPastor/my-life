import "server-only"
import type { Prisma, PrismaClient } from "@/generated/prisma/client"
import { isVerifiedOwner, type VerifiedOwner } from "./verified-owner"

/** What `withVisitor` needs from a client: interactive transactions. */
export type TransactionRunner = Pick<PrismaClient, "$transaction">

/**
 * Runs `fn` in an interactive transaction whose row-level security policies see `handle` as the
 * visitor. `set_config(..., true)` is transaction-local, so the handle cannot leak to the next
 * user of a pooled connection. The handle is a bound parameter, never interpolated into SQL.
 *
 * Every write the visitor can make goes through here; the policies read it with
 * `current_setting('app.handle', true)`.
 */
export function withVisitor<T>(
  db: TransactionRunner,
  handle: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.handle', ${handle}, true)`
    return fn(tx)
  })
}

/**
 * `withVisitor` for the owner: the same transaction, whose policies also see `app.owner = 'on'` and therefore let it read
 * drafts and write content. Only `currentOwner()` (features/auth/session) makes a `VerifiedOwner`, from an account it has
 * just read; anything else, a copy included, is refused before a transaction opens.
 */
export async function withOwner<T>(
  db: TransactionRunner,
  owner: VerifiedOwner,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!isVerifiedOwner(owner)) throw new Error("withOwner needs the owner currentOwner() verified.")
  return withVisitor(db, owner.handle, async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.owner', 'on', true)`
    return fn(tx)
  })
}
