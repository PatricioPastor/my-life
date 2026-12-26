// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const mocks = vi.hoisted(() => ({ read: vi.fn(), markdown: vi.fn() }))
vi.mock("@/features/content/public-content", () => ({ readPublicEntries: mocks.read }))
vi.mock("./load-projects", () => ({ loadProjects: mocks.markdown }))

import { loadWork } from "./load-work"
import { PROJECT } from "./project-fixture"

const OTHER = { ...PROJECT, meta: { ...PROJECT.meta, slug: "otra", order: 2 } }
beforeEach(() => void mocks.markdown.mockReturnValue([PROJECT, OTHER]))

describe("loadWork", () => {
  it("gives what is published, and the Markdown only of the addresses nothing published has", async () => {
    const published = [{ slug: "consola", title: "La del sitio" }]
    mocks.read.mockResolvedValue(published)
    expect(await loadWork()).toEqual({ published, projects: [OTHER] })
    expect(mocks.read.mock.calls).toEqual([["projects"]])
  })

  it("gives all the Markdown before the import, and without a database, telling the two apart", async () => {
    mocks.read.mockResolvedValue([])
    expect(await loadWork()).toEqual({ published: [], projects: [PROJECT, OTHER] })
    mocks.read.mockResolvedValue(null)
    expect(await loadWork()).toEqual({ published: null, projects: [PROJECT, OTHER] })
  })
})
