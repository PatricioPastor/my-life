import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Port = typeof import("../index")

let port: Port
const fetchMock = vi.fn<typeof fetch>()

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const session = (username: string, approval: string) => json(200, { session: { id: "s" }, user: { id: "u", username, name: username, approval } })

beforeEach(async () => {
  vi.resetModules()
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  port = await import("../index")
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("useVisitor", () => {
  it("starts loading, then reads the session once for every hook instance", async () => {
    fetchMock.mockResolvedValue(session("ana", "pending"))
    const a = renderHook(() => port.useVisitor())
    const b = renderHook(() => port.useVisitor())
    expect(a.result.current.visitor).toEqual({ status: "loading" })
    await waitFor(() => expect(a.result.current.visitor).toEqual({ status: "pending", username: "ana" }))
    expect(b.result.current.visitor).toEqual({ status: "pending", username: "ana" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/auth/get-session")
  })

  it.each([
    ["no session", () => Promise.resolve(json(200, null))],
    ["accounts off (503)", () => Promise.resolve(json(503, { code: "AUTH_UNAVAILABLE" }))],
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a broken body", () => Promise.resolve(new Response("<html>", { status: 200 }))],
  ])("is anonymous on %s, never stuck loading", async (_label, answer) => {
    fetchMock.mockImplementation(answer)
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor).toEqual({ status: "anonymous" }))
  })

  it("maps approval to the status, and refresh() re-reads it", async () => {
    fetchMock.mockResolvedValueOnce(session("ana", "pending")).mockResolvedValueOnce(session("ana", "approved"))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor.status).toBe("pending"))
    let refreshed
    await act(async () => {
      refreshed = await result.current.refresh()
    })
    expect(refreshed).toEqual({ status: "approved", username: "ana" })
    expect(result.current.visitor).toEqual({ status: "approved", username: "ana" })
  })
})

describe("the owner", () => {
  const withOwner = (approval: string, isOwner: unknown) => json(200, { user: { username: "ana", approval, isOwner } })

  it("is an approved visitor with isOwner, from the session or from signing in", async () => {
    fetchMock.mockResolvedValueOnce(withOwner("approved", true)).mockResolvedValueOnce(withOwner("approved", true))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor).toStrictEqual({ status: "approved", username: "ana", isOwner: true }))
    let signedIn
    await act(async () => void (signedIn = await port.signIn({ username: "ana", password: "correct horse" })))
    expect(signedIn).toStrictEqual({ ok: true, visitor: { status: "approved", username: "ana", isOwner: true } })
  })

  it.each([
    ["approved", false],
    ["approved", "true"],
    ["approved", 1],
    ["pending", true],
    ["rejected", true],
  ])("is not a visitor %s with isOwner %j: nothing says owner", async (approval, isOwner) => {
    fetchMock.mockResolvedValueOnce(withOwner(approval, isOwner))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor).toStrictEqual({ status: approval, username: "ana" }))
  })
})

describe("signIn, signUp and signOut", () => {
  it("signIn posts the username and password and updates every hook instance", async () => {
    fetchMock.mockResolvedValueOnce(json(200, null))
    const a = renderHook(() => port.useVisitor())
    const b = renderHook(() => port.useVisitor())
    await waitFor(() => expect(a.result.current.visitor.status).toBe("anonymous"))

    fetchMock.mockResolvedValueOnce(json(200, { token: "t", user: { username: "ana", approval: "approved" } }))
    let result
    await act(async () => {
      result = await port.signIn({ username: "ana", password: "correct horse" })
    })
    expect(result).toEqual({ ok: true, visitor: { status: "approved", username: "ana" } })
    expect(a.result.current.visitor).toEqual({ status: "approved", username: "ana" })
    expect(b.result.current.visitor).toEqual({ status: "approved", username: "ana" })
    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe("/api/auth/sign-in/username")
    expect(init?.method).toBe("POST")
    expect(JSON.parse(String(init?.body))).toEqual({ username: "ana", password: "correct horse" })
  })

  it("signUp sends only the username and password (no email) and a new account is pending", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { token: "t", user: { username: "bea", approval: "pending" } }))
    const result = await port.signUp({ username: " @Bea ", password: "correct horse" })
    expect(result).toEqual({ ok: true, visitor: { status: "pending", username: "bea" } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("/api/auth/sign-up/email")
    expect(JSON.parse(String(init?.body))).toEqual({ username: "bea", password: "correct horse" })
  })

  it("signUp refuses an invalid username or a short password without a request", async () => {
    expect(await port.signUp({ username: "ab", password: "correct horse" })).toEqual({ ok: false, error: "invalid_username" })
    expect(await port.signUp({ username: "an-a", password: "correct horse" })).toEqual({ ok: false, error: "invalid_username" })
    expect(await port.signUp({ username: "._.", password: "correct horse" })).toEqual({ ok: false, error: "invalid_username" })
    expect(await port.signUp({ username: "ana", password: "1234567" })).toEqual({ ok: false, error: "weak_password" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ["signIn", 401, { code: "INVALID_USERNAME_OR_PASSWORD" }, "invalid_credentials"],
    ["signIn", 422, { code: "USERNAME_TOO_SHORT" }, "invalid_credentials"],
    ["signUp", 400, { code: "USERNAME_IS_ALREADY_TAKEN" }, "username_taken"],
    ["signUp", 422, { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" }, "username_taken"],
    ["signUp", 400, { code: "INVALID_USERNAME" }, "invalid_username"],
    ["signUp", 400, { code: "USERNAME_TOO_LONG" }, "invalid_username"],
    ["signUp", 400, { code: "PASSWORD_TOO_SHORT" }, "weak_password"],
    ["signUp", 400, { code: "PASSWORD_TOO_LONG" }, "weak_password"],
    ["signIn", 429, { message: "Too many requests." }, "rate_limited"],
    ["signUp", 429, undefined, "rate_limited"],
    ["signIn", 503, { code: "AUTH_UNAVAILABLE" }, "unavailable"],
    ["signUp", 500, undefined, "unavailable"],
  ] as const)("%s maps %i %j to %s and leaves the visitor as it was", async (action, status, body, error) => {
    fetchMock.mockResolvedValueOnce(json(200, null))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor.status).toBe("anonymous"))
    fetchMock.mockResolvedValueOnce(json(status, body))
    expect(await port[action]({ username: "ana", password: "correct horse" })).toEqual({ ok: false, error })
    expect(result.current.visitor).toEqual({ status: "anonymous" })
  })

  it("maps a network failure to unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"))
    expect(await port.signIn({ username: "ana", password: "correct horse" })).toEqual({ ok: false, error: "unavailable" })
  })

  it("signOut posts to sign-out and makes every hook instance anonymous", async () => {
    fetchMock.mockResolvedValueOnce(session("ana", "approved"))
    const a = renderHook(() => port.useVisitor())
    const b = renderHook(() => port.useVisitor())
    await waitFor(() => expect(a.result.current.visitor.status).toBe("approved"))
    fetchMock.mockResolvedValueOnce(json(200, { success: true }))
    await act(async () => {
      await port.signOut()
    })
    expect(fetchMock.mock.calls[1][0]).toBe("/api/auth/sign-out")
    expect(a.result.current.visitor).toEqual({ status: "anonymous" })
    expect(b.result.current.visitor).toEqual({ status: "anonymous" })
  })

  it("signIn during a slow session read wins: the older answer is discarded", async () => {
    let answerRead!: (r: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answerRead = resolve)))
    const { result } = renderHook(() => port.useVisitor())
    fetchMock.mockResolvedValueOnce(json(200, { user: { username: "ana", approval: "approved" } }))
    await act(async () => void (await port.signIn({ username: "ana", password: "correct horse" })))
    // A refresh after signing in asks again instead of joining the stale read.
    fetchMock.mockResolvedValueOnce(session("ana", "approved"))
    await act(async () => void (await result.current.refresh()))
    expect(fetchMock).toHaveBeenCalledTimes(3)
    await act(async () => answerRead(json(200, null)))
    expect(result.current.visitor).toEqual({ status: "approved", username: "ana" })
  })

  it.each([
    ["a network failure", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a server error", () => Promise.resolve(json(500, {}))],
    ["an answer cut short", (url: unknown) => Promise.resolve(String(url).endsWith("/sign-out") ? json(500, {}) : new Response("{\"user\":", { status: 200 }))],
  ])("signOut reports %s and keeps showing the open session", async (_label, answer) => {
    fetchMock.mockResolvedValueOnce(session("ana", "approved"))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor.status).toBe("approved"))
    fetchMock.mockImplementation(answer)
    let done
    await act(async () => {
      done = await port.signOut()
    })
    expect(done).toBe(false)
    expect(result.current.visitor).toEqual({ status: "approved", username: "ana" })
  })

  it("a sign-out that never answers gives up and is reported", async () => {
    fetchMock.mockResolvedValueOnce(session("ana", "approved"))
    const { result } = renderHook(() => port.useVisitor())
    await waitFor(() => expect(result.current.visitor.status).toBe("approved"))
    const timeout = new AbortController()
    const spy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal)
    fetchMock.mockImplementationOnce((_url, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason))))
    fetchMock.mockResolvedValueOnce(session("ana", "approved"))
    const leaving = port.signOut()
    await act(async () => timeout.abort())
    expect(await leaving).toBe(false)
    spy.mockRestore()
  })

  it("a session read that never answers gives up and is anonymous", async () => {
    const timeout = new AbortController()
    const spy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal)
    fetchMock.mockImplementation((_url, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason))))
    const { result } = renderHook(() => port.useVisitor())
    expect(result.current.visitor.status).toBe("loading")
    await act(async () => timeout.abort())
    expect(result.current.visitor).toEqual({ status: "anonymous" })
    spy.mockRestore()
  })
})
