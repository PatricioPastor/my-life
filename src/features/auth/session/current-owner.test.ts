import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))

import { isVerifiedOwner } from "@/shared/db/verified-owner"
import { currentOwner, currentOwnerWith } from "./current-owner"

type Account = { username: string; approval: string; isOwner?: boolean }
const reading = (account: Account | null) => ({ readAccount: vi.fn(async () => account), log: vi.fn() })

describe("currentOwnerWith", () => {
  it("is the approved account with the owner flag, as a verified owner", async () => {
    const owner = await currentOwnerWith(reading({ username: "ana", approval: "approved", isOwner: true }))
    expect(owner).toEqual({ handle: "ana" })
    expect(isVerifiedOwner(owner)).toBe(true)
  })

  it.each([
    ["no session", null],
    ["an approved visitor", { username: "ana", approval: "approved" }],
    ["an approved visitor with the flag off", { username: "ana", approval: "approved", isOwner: false }],
    ["a truthy flag that is not true", { username: "ana", approval: "approved", isOwner: "true" as unknown as boolean }],
    ["a pending owner", { username: "ana", approval: "pending", isOwner: true }],
    ["a rejected owner", { username: "ana", approval: "rejected", isOwner: true }],
    ["an invalid username", { username: "Ana", approval: "approved", isOwner: true }],
  ])("is null for %s", async (_label, account) => {
    expect(await currentOwnerWith(reading(account))).toBeNull()
  })

  it("fails closed when the session cannot be read, logging no detail", async () => {
    const log = vi.fn()
    const readAccount = async () => {
      throw new Error("connect failed postgresql://auth_user:hunter2@db")
    }
    expect(await currentOwnerWith({ readAccount, log })).toBeNull()
    expect(log.mock.calls.flat().join(" ")).not.toContain("hunter2")
  })

  it("reads the account on every call: taking the flag away takes effect at once", async () => {
    const deps = reading({ username: "ana", approval: "approved", isOwner: true })
    expect(await currentOwnerWith(deps)).not.toBeNull()
    deps.readAccount.mockResolvedValue({ username: "ana", approval: "approved" })
    expect(await currentOwnerWith(deps)).toBeNull()
  })
})

describe("currentOwner", () => {
  it("is null when accounts are not configured", async () => {
    vi.stubEnv("AUTH_DATABASE_URL", "")
    vi.stubEnv("BETTER_AUTH_SECRET", "")
    expect(await currentOwner()).toBeNull()
    vi.unstubAllEnvs()
  })
})

describe("who can make a verified owner", () => {
  it("is current-owner.ts alone, in the whole source", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.startsWith("generated"),
    )
    const makers = files.filter((file) => /\bverifyOwner\b/.test(readFileSync(path.join("src", file), "utf8")))
    expect(makers.sort()).toEqual(["features/auth/session/current-owner.ts", "shared/db/verified-owner.ts"])
  })
})
