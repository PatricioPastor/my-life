// @vitest-environment node
import { expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const mocks = vi.hoisted(() => ({ read: vi.fn(), work: vi.fn() }))
vi.mock("@/features/content/public-content", () => ({ readPublicEntries: mocks.read }))
vi.mock("@/features/projects/load-work", () => ({ loadWork: mocks.work }))

import nextConfig from "../../../next.config"
import { loadGalaxy } from "./load-galaxy"

it("lists the four stars, leaving null the one that could not be read", async () => {
  mocks.read.mockImplementation(async (facet) => (facet === "now" ? null : [{ facet }]))
  mocks.work.mockResolvedValue({ published: [{ facet: "projects" }], projects: [] })
  expect(await loadGalaxy()).toEqual({
    published: { stories: [{ facet: "stories" }], writings: [{ facet: "writings" }], now: null, projects: [{ facet: "projects" }] },
    projects: [],
  })
})

it("ships the Markdown with every page that lists projects and may be built again at request time", () => {
  for (const route of ["/leer/**", "/sitemap.xml", "/trabajo", "/trabajo/[slug]"]) {
    expect(nextConfig.outputFileTracingIncludes?.[route]).toContain("./content/projects/**/*.md")
  }
})

// Next.js answers once with a page past its time. This is the most such a page, and the titles in it, can be out of date.
it("never answers with a static page older than a day", () => {
  expect(nextConfig.expireTime).toBe(24 * 60 * 60)
})
