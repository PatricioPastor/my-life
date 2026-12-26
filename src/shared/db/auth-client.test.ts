import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// `server-only` throws outside the react-server condition; tests run in plain node.
vi.mock("server-only", () => ({}))

const created = vi.hoisted(() => ({ clients: 0, urls: [] as string[] }))

vi.mock("@prisma/adapter-neon", () => ({
  PrismaNeon: class {
    constructor({ connectionString }: { connectionString: string }) {
      created.urls.push(connectionString)
    }
  },
}))

vi.mock("@/generated/prisma/client", () => ({
  PrismaClient: class {
    constructor() {
      created.clients++
    }
  },
}))

const AUTH_URL = "postgresql://auth_user:secret@ep-x-pooler.neon.tech/neondb"

beforeEach(() => {
  vi.resetModules()
  created.clients = 0
  created.urls = []
  delete (globalThis as { authPrisma?: unknown }).authPrisma
  vi.stubEnv("AUTH_DATABASE_URL", AUTH_URL)
  vi.stubEnv("DATABASE_URL", "postgresql://app_user:secret@ep-x-pooler.neon.tech/neondb")
  vi.stubEnv("DIRECT_URL", "postgresql://neondb_owner:secret@ep-x.neon.tech/neondb")
})

afterEach(() => {
  vi.unstubAllEnvs()
  delete (globalThis as { authPrisma?: unknown }).authPrisma
})

describe("getAuthPrisma", () => {
  it("builds nothing at import time", async () => {
    await import("./auth-client")
    expect(created.clients).toBe(0)
  })

  it("builds one client over AUTH_DATABASE_URL, separate from the app's", async () => {
    const { getAuthPrisma } = await import("./auth-client")
    const first = getAuthPrisma()
    expect(getAuthPrisma()).toBe(first)
    expect(created.clients).toBe(1)
    expect(created.urls).toEqual([AUTH_URL])
    expect((globalThis as { prisma?: unknown }).prisma).toBeUndefined()
  })

  it("refuses the owner role and the app role", async () => {
    const { getAuthPrisma } = await import("./auth-client")
    vi.stubEnv("AUTH_DATABASE_URL", "postgresql://neondb_owner:secret@ep-x-pooler.neon.tech/neondb")
    expect(() => getAuthPrisma()).toThrow(/owner/)
    vi.stubEnv("AUTH_DATABASE_URL", "postgresql://app_user:other@ep-x-pooler.neon.tech/neondb")
    expect(() => getAuthPrisma()).toThrow(/DATABASE_URL/)
    expect(created.clients).toBe(0)
  })

  it("fails clearly when AUTH_DATABASE_URL is missing", async () => {
    vi.stubEnv("AUTH_DATABASE_URL", "")
    const { getAuthPrisma } = await import("./auth-client")
    expect(() => getAuthPrisma()).toThrow("AUTH_DATABASE_URL is not set.")
  })
})
