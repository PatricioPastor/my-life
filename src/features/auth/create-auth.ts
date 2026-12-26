import "server-only"
import { APIError, betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { createAuthMiddleware } from "better-auth/api"
import { username, USERNAME_ERROR_CODES } from "better-auth/plugins/username"
import type { PrismaClient } from "@/generated/prisma/client"
import { isValidUsername, MIN_PASSWORD_LENGTH, normalizeUsername, USERNAME_MAX, USERNAME_MIN } from "./username"

/** Reserved, non-deliverable (RFC 2606). A CHECK in the migration enforces the exact same derivation. */
export const SYNTHETIC_EMAIL_DOMAIN = "users.invalid"

/** Better Auth needs an email; ours is derived from the username. Dots become dashes (never in a username). */
export function syntheticEmail(normalizedUsername: string): string {
  return `${normalizedUsername.replace(/\./g, "-")}@${SYNTHETIC_EMAIL_DOMAIN}`
}

export const SESSION_DAYS = 30
/** Strict on the two endpoints that guess or create: per client IP, kept in the database (serverless). */
export const SIGN_IN_RATE_LIMIT = { window: 60, max: 5 }
export const SIGN_UP_RATE_LIMIT = { window: 60 * 60, max: 5 }

/** The only endpoints a visitor (or server code) can reach. Everything else answers 404. */
const ALLOWED_PATHS: ReadonlySet<string> = new Set(["/sign-up/email", "/sign-in/username", "/sign-out", "/get-session", "/ok", "/error"])
/** What sign-up keeps from the request body; email and name are then derived from the username. */
const SIGN_UP_FIELDS: ReadonlySet<string> = new Set(["username", "password", "rememberMe"])

export interface CreateAuthOptions {
  prisma: PrismaClient
  secret: string
  baseURL: string
}

/**
 * Username and password accounts. Every account starts `pending` (the database default, which auth_user cannot
 * write) and only the owner approves it; which account is the owner's is not writable from here either. Server-only: built lazily by `getAuth` (server.ts), or directly in tests.
 */
export function createAuth({ prisma, secret, baseURL }: CreateAuthOptions) {
  return betterAuth({
    appName: "my-life",
    secret,
    baseURL,
    basePath: "/api/auth",
    // Sign-up runs in one interactive transaction, so a failed credential insert never leaves a user behind.
    database: prismaAdapter(prisma, { provider: "postgresql", transaction: true }),
    telemetry: { enabled: false },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: MIN_PASSWORD_LENGTH,
    },
    user: {
      additionalFields: {
        // Never returned: it is synthetic and says nothing the username does not.
        email: { type: "string", required: false, unique: true, returned: false, fieldName: "email" },
        approval: { type: ["pending", "approved", "rejected"], required: false, input: false },
        isOwner: { type: "boolean", required: false, input: false },
      },
    },
    session: {
      expiresIn: SESSION_DAYS * 24 * 60 * 60,
      updateAge: 24 * 60 * 60,
      // Approval is read from the database on every request, so a rejection revokes access at once.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "rateLimit",
      window: 60,
      max: 60,
      customRules: {
        "/sign-in/username": SIGN_IN_RATE_LIMIT,
        "/sign-up/email": SIGN_UP_RATE_LIMIT,
        // A read the client makes once per page: not worth a database write each time.
        "/get-session": false,
      },
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN,
        maxUsernameLength: USERNAME_MAX,
        usernameNormalization: normalizeUsername,
        usernameValidator: (value) => isValidUsername(value),
        validationOrder: { username: "post-normalization" },
        immutableUsername: true,
        displayUsername: false,
      }),
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!ALLOWED_PATHS.has(ctx.path)) throw new APIError("NOT_FOUND")
        if (ctx.path !== "/sign-up/email") return
        const body = (ctx.body ?? {}) as Record<string, unknown>
        for (const key of Object.keys(body)) if (!SIGN_UP_FIELDS.has(key)) delete body[key]
        if (typeof body.username !== "string") throw APIError.from("BAD_REQUEST", USERNAME_ERROR_CODES.INVALID_USERNAME)
        // The plugin validates the format (too short, too long, invalid) and the duplicate right after this hook.
        const normalized = normalizeUsername(body.username)
        Object.assign(body, { name: normalized, email: syntheticEmail(normalized) })
        ctx.body = body
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // Whatever path creates a user, its email and name come from the username, and nothing else is accepted.
          async before(user) {
            const normalized = normalizeUsername((user as { username?: unknown }).username)
            if (!isValidUsername(normalized)) throw APIError.from("BAD_REQUEST", USERNAME_ERROR_CODES.INVALID_USERNAME)
            return {
              data: {
                ...user,
                username: normalized,
                name: normalized,
                email: syntheticEmail(normalized),
                emailVerified: false,
                image: undefined,
                approval: undefined,
                isOwner: undefined,
              },
            }
          },
        },
        update: {
          // The identity never changes from the app (the database has no UPDATE grant on users either).
          async before(data) {
            return {
              data: {
                ...data,
                email: undefined,
                name: undefined,
                username: undefined,
                image: undefined,
                approval: undefined,
                isOwner: undefined,
              },
            }
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
