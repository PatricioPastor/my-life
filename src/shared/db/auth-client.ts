import "server-only"
import { PrismaNeon } from "@prisma/adapter-neon"
import { PrismaClient } from "@/generated/prisma/client"
import { assertAuthRole } from "./assert-runtime-role"

const globalForAuthPrisma = globalThis as unknown as { authPrisma?: PrismaClient }

/**
 * Lazy Prisma client for Better Auth, the twin of `getPrisma` (client.ts) on its own connection: AUTH_DATABASE_URL,
 * which must belong to the restricted `auth_user` role (checked here). Nothing connects at import time or during
 * `next build`. Over `PrismaNeon` (a WebSocket pool) because sign-up runs in an interactive transaction.
 */
export function getAuthPrisma(): PrismaClient {
  if (globalForAuthPrisma.authPrisma) return globalForAuthPrisma.authPrisma

  const connectionString = process.env.AUTH_DATABASE_URL
  if (!connectionString) throw new Error("AUTH_DATABASE_URL is not set.")
  assertAuthRole(connectionString, { directUrl: process.env.DIRECT_URL, appUrl: process.env.DATABASE_URL })

  globalForAuthPrisma.authPrisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString }) })
  return globalForAuthPrisma.authPrisma
}
