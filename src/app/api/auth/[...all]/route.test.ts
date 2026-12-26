import { beforeEach, describe, expect, it, vi } from "vitest"

const getAuth = vi.hoisted(() => vi.fn())
vi.mock("@/features/auth/server", () => ({ getAuth }))

import { GET, POST } from "./route"

const request = (method: string) => new Request("http://localhost:3000/api/auth/get-session", { method })

beforeEach(() => getAuth.mockReset())

describe("/api/auth/[...all]", () => {
  it("hands GET and POST to Better Auth", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }))
    getAuth.mockReturnValue({ handler })
    expect((await GET(request("GET"))).status).toBe(200)
    expect((await POST(request("POST"))).status).toBe(200)
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it("answers 503 when accounts are not configured", async () => {
    getAuth.mockReturnValue(null)
    const response = await POST(request("POST"))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ code: "AUTH_UNAVAILABLE", message: "Accounts are not available." })
  })
})
