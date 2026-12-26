// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const mocks = vi.hoisted(() => ({ currentVisitor: vi.fn(), currentOwner: vi.fn(), asReader: vi.fn(), asOwner: vi.fn() }))
vi.mock("@/features/auth/session", () => ({ currentVisitor: mocks.currentVisitor, currentOwner: mocks.currentOwner }))
vi.mock("@/features/content/media/delivery/find-asset", () => ({
  PrismaAssetFinder: class {
    asReader = mocks.asReader
    asOwner = mocks.asOwner
  },
}))

import * as route from "./route"

const ID = "11111111-1111-4111-8111-111111111111"
const get = () => route.GET(new Request(`https://site.test/api/content/assets/${ID}?w=640`), { params: Promise.resolve({ id: ID }) })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.currentVisitor.mockResolvedValue(null)
  mocks.currentOwner.mockResolvedValue(null)
  mocks.asReader.mockResolvedValue(null)
})

describe("GET /api/content/assets/[id]", () => {
  it("is decided on every request, never prerendered", () => {
    expect(route.dynamic).toBe("force-dynamic")
  })

  it("answers an empty 404 that nothing keeps, asking as a guest first", async () => {
    const response = await get()
    expect([response.status, await response.text(), response.headers.get("cache-control")]).toEqual([404, "", "private, no-store"])
    expect(mocks.asReader.mock.calls).toEqual([[null, ID]])
  })

  it("asks again as the approved visitor of the session", async () => {
    mocks.currentVisitor.mockResolvedValue({ handle: "ana" })
    expect((await get()).status).toBe(404)
    expect(mocks.asReader.mock.calls).toEqual([[null, ID], ["ana", ID]])
  })
})
