import { describe, expect, it } from "vitest"
import { isValidUsername, normalizeUsername } from "./username"

describe("usernames", () => {
  it("normalize like a handle (no spaces, no leading @, lowercase) without being cut", () => {
    expect(normalizeUsername("  @@Ana.B_1 ")).toBe("ana.b_1")
    expect(normalizeUsername("a".repeat(40))).toHaveLength(40)
    expect(normalizeUsername(undefined)).toBe("")
  })

  it("are 3 to 30 of [a-z0-9._]", () => {
    for (const ok of ["ana", "a.b_c9", "a".repeat(30)]) expect(isValidUsername(ok), ok).toBe(true)
    for (const ok of ["bea.", ".bea", "_a_", "..7"]) expect(isValidUsername(ok), ok).toBe(true)
    for (const bad of ["ab", "a".repeat(31), "Ana", "an-a", "an@a", "añ", "a b", ""]) expect(isValidUsername(bad), bad).toBe(false)
  })

  it("need at least one letter or digit: dots and underscores alone name nobody", () => {
    for (const bad of ["...", "___", "._.", ".".repeat(30)]) expect(isValidUsername(bad), bad).toBe(false)
  })
})
