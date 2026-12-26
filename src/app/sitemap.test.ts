// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { PROJECT } from "@/features/projects/project-fixture"

const OLDER = { ...PROJECT, meta: { ...PROJECT.meta, slug: "otra", updated: "2026-09-01", order: 2 } }
const WRITTEN = { slug: "nueva", publishedAt: "2026-12-26T10:00:00.000Z" }
const load = vi.fn(async (): Promise<{ published: unknown[] | null; projects: unknown[] }> => ({ published: null, projects: [PROJECT, OLDER] }))
vi.mock("@/features/projects/load-work", () => ({ loadWork: () => load() }))

import sitemap from "./sitemap"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("sitemap", () => {
  it("lists the work galaxy and every case study, with absolute URLs on the site's origin", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://patriciopastor.dev")
    expect((await sitemap()).map((e) => e.url)).toEqual([
      "https://patriciopastor.dev/trabajo",
      "https://patriciopastor.dev/trabajo/consola",
      "https://patriciopastor.dev/trabajo/otra",
    ])
  })

  it("dates each case study by its own update, and the galaxy by the latest of them", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://patriciopastor.dev")
    expect((await sitemap()).map((e) => e.lastModified)).toEqual(["2026-10-06", "2026-10-06", "2026-09-01"])
  })

  it("lists neither the home nor anything shared by link: only the work", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://patriciopastor.dev")
    for (const { url } of await sitemap()) expect(new URL(url).pathname).toMatch(/^\/trabajo(\/[a-z0-9-]+)?$/)
  })

  it("still lists the galaxy, undated, when there is no case study", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://patriciopastor.dev")
    load.mockResolvedValueOnce({ published: [], projects: [] })
    expect(await sitemap()).toEqual([{ url: "https://patriciopastor.dev/trabajo" }])
  })

  it("lists the projects written on the site first, dated by when they were published", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://patriciopastor.dev")
    load.mockResolvedValueOnce({ published: [WRITTEN], projects: [OLDER] })
    expect(await sitemap()).toEqual([
      { url: "https://patriciopastor.dev/trabajo", lastModified: "2026-12-26" },
      { url: "https://patriciopastor.dev/trabajo/nueva", lastModified: "2026-12-26" },
      { url: "https://patriciopastor.dev/trabajo/otra", lastModified: "2026-09-01" },
    ])
  })
})
