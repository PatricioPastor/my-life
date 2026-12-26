// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { verifyOwner, type VerifiedOwner } from "./verified-owner"
import { withOwner, withVisitor, type TransactionRunner } from "./with-visitor"

/** A client whose transaction records the settings made in it, name and value. */
function fakeDb() {
  const settings: string[][] = []
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: string[]) => {
      const names = [...strings.join("?").matchAll(/set_config\('([\w.]+)', (\?|'\w+'), true\)/g)]
      let next = 0
      for (const [, name, value] of names) settings.push([name, value === "?" ? values[next++] : value.slice(1, -1)])
    }),
  }
  const db = { $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) }
  return { db: db as unknown as TransactionRunner, settings, transactions: db.$transaction }
}

const owner = verifyOwner({ username: "ana", approval: "approved", isOwner: true })!

describe("withVisitor", () => {
  it("sets only the handle: a visitor's transaction never says owner", async () => {
    const { db, settings } = fakeDb()
    expect(await withVisitor(db, "ana", async () => 7)).toBe(7)
    expect(settings).toEqual([["app.handle", "ana"]])
  })
})

describe("withOwner", () => {
  it("sets the handle and the owner setting, both for the transaction only", async () => {
    const { db, settings } = fakeDb()
    expect(await withOwner(db, owner, async () => 7)).toBe(7)
    expect(settings).toEqual([["app.handle", "ana"], ["app.owner", "on"]])
  })

  it.each([
    ["a literal", { handle: "ana" }],
    ["a copy of a verified owner", { ...owner }],
    ["one that went through JSON", JSON.parse(JSON.stringify(owner))],
    ["nothing", null],
  ])("refuses %s, whatever the types were told, and opens no transaction", async (_label, forged) => {
    const { db, transactions } = fakeDb()
    await expect(withOwner(db, forged as unknown as VerifiedOwner, async () => 7)).rejects.toThrow(/currentOwner/)
    expect(transactions).not.toHaveBeenCalled()
  })
})

describe("verifyOwner", () => {
  it("only accepts an approved account with the flag, and freezes it", () => {
    expect(verifyOwner({ username: "ana", approval: "approved" })).toBeNull()
    expect(verifyOwner({ username: "ana", approval: "pending", isOwner: true })).toBeNull()
    expect(verifyOwner({ username: "", approval: "approved", isOwner: true })).toBeNull()
    expect(Object.isFrozen(owner)).toBe(true)
  })
})
