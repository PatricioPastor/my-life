// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/features/work/work-experience", () => ({ WorkExperience: () => null }))

class NotFound extends Error {
  constructor() {
    super("NEXT_HTTP_ERROR_FALLBACK;404")
  }
}
vi.mock("next/navigation", () => ({
  notFound: (): never => {
    throw new NotFound()
  },
}))

import { PROJECT } from "@/features/projects/project-fixture"

const SECOND = {
  ...PROJECT,
  meta: { ...PROJECT.meta, slug: "otra", title: "Otra consola", summary: "Otra consola, para otro equipo.", order: 2 },
}
const WRITTEN = { slug: "nueva", title: "Escrita en el sitio", summary: "Publicada sin desplegar." }
const load = vi.fn(async (): Promise<{ published: unknown[] | null; projects: unknown[] }> => ({ published: [], projects: [PROJECT, SECOND] }))
vi.mock("@/features/projects/load-work", () => ({ loadWork: () => load() }))

import * as page from "./page"
import Page, { generateMetadata, generateStaticParams } from "./page"

const params = (slug: string) => ({ params: Promise.resolve({ slug }) })

describe("/trabajo/[slug] page", () => {
  it("builds one page per case study, written on the site or in Markdown", async () => {
    load.mockResolvedValueOnce({ published: [WRITTEN], projects: [PROJECT, SECOND] })
    expect(await generateStaticParams()).toEqual([{ slug: "nueva" }, { slug: "consola" }, { slug: "otra" }])
  })

  it("builds with no database: the Markdown ones", async () => {
    load.mockResolvedValueOnce({ published: null, projects: [PROJECT] })
    expect(await generateStaticParams()).toEqual([{ slug: "consola" }])
  })

  it("answers for a project published after the site was built, without a deploy", async () => {
    expect("dynamicParams" in page).toBe(false)
    load.mockResolvedValue({ published: [WRITTEN], projects: [PROJECT] })
    const element = (await Page(params("nueva"))) as unknown as { props: Record<string, unknown> }
    expect(element.props).toEqual({ published: [WRITTEN], projects: [PROJECT], openProject: "nueva" })
    expect((await generateMetadata(params("nueva"))).title).toBe("Escrita en el sitio · patriciopastor")
    load.mockResolvedValue({ published: [], projects: [PROJECT, SECOND] })
  })

  it("never takes a database that does not answer for a project that does not exist: it fails, and the page there was stays", async () => {
    load.mockResolvedValue({ published: null, projects: [PROJECT] })
    const failure = await Page(params("nueva")).catch((e: unknown) => e)
    expect(failure).toBeInstanceOf(Error)
    expect(failure).not.toBeInstanceOf(NotFound)
    // A Markdown one needs no database.
    expect(await Page(params("consola"))).toBeTruthy()
    load.mockResolvedValue({ published: [], projects: [PROJECT, SECOND] })
  })

  it("renders the work galaxy opened straight on that case study", async () => {
    const element = (await Page(params("otra"))) as unknown as { props: { projects: unknown; openProject: string } }
    expect(element.props.openProject).toBe("otra")
    expect(element.props.projects).toEqual([PROJECT, SECOND])
  })

  it("is not found for a slug that is no case study", async () => {
    await expect(Page(params("nope"))).rejects.toBeInstanceOf(NotFound)
  })
})

describe("/trabajo/[slug] metadata", () => {
  it("titles the page with the case study and describes it with its summary", async () => {
    const meta = await generateMetadata(params("otra"))
    expect(meta.title).toBe("Otra consola · patriciopastor")
    expect(meta.description).toBe("Otra consola, para otro equipo.")
    expect(meta.openGraph).toMatchObject({ title: "Otra consola · patriciopastor", description: meta.description })
    expect(meta.twitter).toMatchObject({ title: "Otra consola · patriciopastor", description: meta.description })
    expect(meta.openGraph?.images).toEqual([expect.objectContaining({ url: "/opengraph-image" })])
  })

  it("is open to search engines under the case study's own canonical URL", async () => {
    const meta = await generateMetadata(params("otra"))
    expect(meta.robots).toEqual({ index: true, follow: true })
    expect(meta.alternates).toEqual({ canonical: "/trabajo/otra" })
  })

  it("says nothing about a case study that does not exist", async () => {
    await expect(generateMetadata(params("nope"))).rejects.toBeInstanceOf(NotFound)
  })
})
