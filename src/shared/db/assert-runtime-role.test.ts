import { describe, expect, it } from "vitest"
import { assertAuthRole, assertRuntimeRole } from "./assert-runtime-role"

const url = (user: string, host = "ep-x-pooler.neon.tech") =>
  `postgresql://${user}:secret@${host}/db?sslmode=require`

describe("assertRuntimeRole", () => {
  it("accepts a restricted runtime role", () => {
    expect(() => assertRuntimeRole(url("app_user"))).not.toThrow()
  })

  it("accepts a restricted role when it differs from the direct role", () => {
    expect(() =>
      assertRuntimeRole(url("app_user"), url("neondb_owner", "ep-x.neon.tech")),
    ).not.toThrow()
  })

  it("rejects neondb_owner", () => {
    expect(() => assertRuntimeRole(url("neondb_owner"))).toThrow(/owner/i)
  })

  it("rejects postgres", () => {
    expect(() => assertRuntimeRole(url("postgres"))).toThrow(/owner/i)
  })

  it("rejects the same role as DIRECT_URL, whatever it is", () => {
    expect(() => assertRuntimeRole(url("migrator"), url("migrator", "ep-x.neon.tech"))).toThrow(
      /DIRECT_URL/,
    )
  })

  it("decodes percent-encoded usernames", () => {
    expect(() => assertRuntimeRole(url("neondb%5Fowner"))).toThrow(/owner/i)
  })

  it("never echoes the connection string in the error", () => {
    expect(() => assertRuntimeRole(url("neondb_owner"))).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret") }),
    )
  })

  it("rejects an unparsable URL without leaking it", () => {
    expect(() => assertRuntimeRole("not a url with secret")).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("secret") }),
    )
  })

  it("ignores an unparsable DIRECT_URL", () => {
    expect(() => assertRuntimeRole(url("app_user"), "garbage")).not.toThrow()
  })
})

describe("assertAuthRole", () => {
  const roles = { directUrl: url("neondb_owner", "ep-x.neon.tech"), appUrl: url("app_user") }

  it("accepts the restricted auth role", () => {
    expect(() => assertAuthRole(url("auth_user"), roles)).not.toThrow()
  })

  it.each(["neondb_owner", "postgres", "neondb%5Fowner"])("rejects the owner role %s", (user) => {
    expect(() => assertAuthRole(url(user), roles)).toThrow(/AUTH_DATABASE_URL.*owner/)
  })

  it("rejects the role of DIRECT_URL and the role of DATABASE_URL", () => {
    expect(() => assertAuthRole(url("migrator"), { ...roles, directUrl: url("migrator") })).toThrow(/DIRECT_URL/)
    expect(() => assertAuthRole(url("app_user"), roles)).toThrow(/DATABASE_URL/)
  })

  it("accepts only auth_user: any other role is refused, even without the other URLs to compare", () => {
    expect(() => assertAuthRole(url("some_admin"), {})).toThrow(/AUTH_DATABASE_URL.*auth_user/)
  })

  it("never echoes the connection string", () => {
    for (const bad of [url("neondb_owner"), url("app_user"), "not a url with secret"]) {
      expect(() => assertAuthRole(bad, roles)).toThrow(expect.objectContaining({ message: expect.not.stringContaining("secret") }))
    }
  })
})
