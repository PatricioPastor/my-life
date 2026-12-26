import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const requestHeaders = vi.hoisted(() => ({ value: new Headers() }))
vi.mock("next/headers", () => ({ headers: async () => requestHeaders.value }))

import { currentVisitor, currentVisitorWith } from "./current-visitor"
import { signSession } from "./session-token"
import { SESSION_COOKIE } from "./session-cookie"

const account = (approval: string, username = "ana") => async () => ({ username, approval })

function deps(over: Partial<Parameters<typeof currentVisitorWith>[0]> = {}) {
  return { readAccount: account("approved"), log: vi.fn(), ...over }
}

describe("currentVisitorWith", () => {
  it("returns the username as the handle for an approved account", async () => {
    expect(await currentVisitorWith(deps())).toEqual({ handle: "ana" })
  })

  it.each(["pending", "rejected", "", "APPROVED"])("is null for an account that is %s", async (approval) => {
    expect(await currentVisitorWith(deps({ readAccount: account(approval) }))).toBeNull()
  })

  it("is null without a session", async () => {
    expect(await currentVisitorWith(deps({ readAccount: async () => null }))).toBeNull()
  })

  it("is null for a username that is not a valid handle", async () => {
    expect(await currentVisitorWith(deps({ readAccount: account("approved", "Ana") }))).toBeNull()
  })

  it("fails closed when the session cannot be read, and logs it without the error's details", async () => {
    const log = vi.fn()
    const visitor = await currentVisitorWith({
      readAccount: async () => {
        throw new Error("connect failed postgresql://auth_user:hunter2@db")
      },
      log,
    })
    expect(visitor).toBeNull()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0][0]).not.toContain("hunter2")
  })
})

describe("currentVisitor", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_DATABASE_URL", "")
    vi.stubEnv("BETTER_AUTH_SECRET", "")
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("is null without auth configured, and the old ml_visitor cookie grants nothing", async () => {
    const secret = "a".repeat(43)
    vi.stubEnv("SESSION_SECRET", secret)
    const legacy = signSession({ h: "ana", exp: Math.floor(Date.now() / 1000) + 3600 }, secret)
    requestHeaders.value = new Headers({ cookie: `${SESSION_COOKIE}=${legacy}` })
    expect(await currentVisitor()).toBeNull()
  })
})
