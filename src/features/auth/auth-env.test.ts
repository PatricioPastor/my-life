import { describe, expect, it } from "vitest"
import { readAuthEnv } from "./auth-env"

const DB = "postgresql://auth_user:pw@host/db"
const SECRET = "x".repeat(32)

describe("readAuthEnv", () => {
  it("is configured with AUTH_DATABASE_URL and a 32-byte BETTER_AUTH_SECRET, on the site URL", () => {
    expect(readAuthEnv({ AUTH_DATABASE_URL: DB, BETTER_AUTH_SECRET: SECRET, NEXT_PUBLIC_SITE_URL: "https://example.com/" })).toEqual({
      ok: true,
      env: { secret: SECRET, baseURL: "https://example.com" },
    })
    expect(readAuthEnv({ AUTH_DATABASE_URL: DB, BETTER_AUTH_SECRET: SECRET })).toMatchObject({ env: { baseURL: "http://localhost:3000" } })
  })

  it("is off without the database URL or the secret, or with a secret under 32 bytes, and never echoes a value", () => {
    for (const env of [
      { BETTER_AUTH_SECRET: SECRET },
      { AUTH_DATABASE_URL: DB },
      { AUTH_DATABASE_URL: DB, BETTER_AUTH_SECRET: "   " },
      { AUTH_DATABASE_URL: DB, BETTER_AUTH_SECRET: "y".repeat(31) },
    ]) {
      const result = readAuthEnv(env)
      expect(result.ok, JSON.stringify(env)).toBe(false)
      expect(JSON.stringify(result)).not.toMatch(/pw@|yyyy|xxxx/)
    }
  })
})
