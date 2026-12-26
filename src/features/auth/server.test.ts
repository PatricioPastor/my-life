import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const built = vi.hoisted(() => ({ getSession: vi.fn(), auths: 0, prismaError: null as Error | null }))
vi.mock("@/shared/db/auth-client", () => ({
  getAuthPrisma: () => {
    if (built.prismaError) throw built.prismaError
    return {}
  },
}))
vi.mock("./create-auth", () => ({
  createAuth: () => {
    built.auths++
    return { api: { getSession: built.getSession } }
  },
}))

const OK = { AUTH_DATABASE_URL: "postgresql://auth_user:pw@h/db", BETTER_AUTH_SECRET: "z".repeat(32) }

beforeEach(() => {
  vi.resetModules()
  built.auths = 0
  built.prismaError = null
  delete (globalThis as { auth?: unknown }).auth
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (globalThis as { auth?: unknown }).auth
})

describe("getAuth", () => {
  it("builds nothing at import time, then one instance", async () => {
    const { getAuth } = await import("./server")
    expect(built.auths).toBe(0)
    const auth = getAuth(OK)
    expect(getAuth(OK)).toBe(auth)
    expect(built.auths).toBe(1)
  })

  it("is null and silent without any auth variable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { getAuth } = await import("./server")
    expect(getAuth({})).toBeNull()
    expect(warn).not.toHaveBeenCalled()
  })

  it("is null and warns without values on a half or wrong configuration", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { getAuth } = await import("./server")
    expect(getAuth({ ...OK, BETTER_AUTH_SECRET: "short" })).toBeNull()
    built.prismaError = new Error("AUTH_DATABASE_URL must use the restricted auth_user role")
    expect(getAuth(OK)).toBeNull()
    expect(built.auths).toBe(0)
    expect(warn.mock.calls.flat().join(" ")).not.toMatch(/short|pw@/)
  })
})

describe("readSessionAccount", () => {
  it("reads without renewing: a renewed cookie could not reach the browser from here", async () => {
    vi.stubEnv("AUTH_DATABASE_URL", OK.AUTH_DATABASE_URL)
    vi.stubEnv("BETTER_AUTH_SECRET", OK.BETTER_AUTH_SECRET)
    built.getSession.mockResolvedValue({ user: { username: "ana", approval: "approved" } })
    const { readSessionAccount } = await import("./server")
    expect(await readSessionAccount(new Headers())).toEqual({ username: "ana", approval: "approved" })
    expect(built.getSession.mock.calls[0][0].query).toEqual({ disableCookieCache: true, disableRefresh: true })
    vi.unstubAllEnvs()
  })

  it.each([
    [true, true],
    [false, undefined],
    ["true", undefined],
    [undefined, undefined],
  ])("reads isOwner %j as %j: only the boolean true makes an owner", async (isOwner, expected) => {
    vi.stubEnv("AUTH_DATABASE_URL", OK.AUTH_DATABASE_URL)
    vi.stubEnv("BETTER_AUTH_SECRET", OK.BETTER_AUTH_SECRET)
    built.getSession.mockResolvedValue({ user: { username: "ana", approval: "approved", isOwner } })
    const { readSessionAccount } = await import("./server")
    expect((await readSessionAccount(new Headers()))?.isOwner).toBe(expected)
    vi.unstubAllEnvs()
  })
})
