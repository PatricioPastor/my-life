// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
const mocks = vi.hoisted(() => ({ read: vi.fn(), work: vi.fn() }))
vi.mock("@/features/content/public-content", () => ({ readPublicEntries: mocks.read }))
vi.mock("@/features/projects/load-work", () => ({ loadWork: mocks.work }))
vi.mock("@/features/journey/entry-experience", () => ({ EntryExperience: () => null }))
vi.mock("@/features/work/work-experience", () => ({ WorkExperience: () => null }))
vi.mock("next/navigation", () => ({
  notFound: (): never => {
    throw new Error("404")
  },
  redirect: (to: string): never => {
    throw new Error(`to ${to}`)
  },
}))

import Page, { generateMetadata, generateStaticParams } from "./page"

const at = (star: string, slug: string) => ({ params: Promise.resolve({ star, slug }) })
const UNO = { id: "1", facet: "stories", slug: "uno", visibility: "public", title: "La cocina", summary: "Una mañana." }
/** What a page gives: its outcome and its metadata, as a visitor or a crawler would have them. */
const outcome = async (star: string, slug: string) => [
  await Page(at(star, slug)).then((el) => el.props, (e: Error) => e.message),
  await generateMetadata(at(star, slug)).catch((e: Error) => e.message),
]

beforeEach(() => {
  // As the public reads answer: a restricted entry is not in them.
  mocks.read.mockReset().mockImplementation(async (facet) => (facet === "stories" ? [UNO] : []))
  mocks.work.mockReset().mockResolvedValue({ published: [], projects: [{ meta: { slug: "voltaicco" } }] })
})

describe("/leer/[star]/[slug]", () => {
  it("opens the galaxy on a public entry, with its own title, summary and address", async () => {
    const [props, meta] = await outcome("historias", "uno")
    expect(props).toMatchObject({ openEntry: { facet: "stories", slug: "uno" }, published: { stories: [UNO] } })
    expect(meta).toMatchObject({
      title: "La cocina · patriciopastor",
      description: "Una mañana.",
      alternates: { canonical: "/leer/historias/uno" },
      openGraph: { title: "La cocina · patriciopastor", description: "Una mañana." },
    })
    // Like the home, out of search engines: the root layout says so and this does not change it.
    expect(meta).not.toHaveProperty("robots")
  })

  it("answers the same for a restricted entry, a missing one and an address that is no star, and says nothing of any", async () => {
    for (const [star, slug] of [["historias", "restringida"], ["historias", "nada"], ["escritos", "uno"], ["stories", "uno"], ["constructor", "x"]]) {
      expect(await outcome(star!, slug!)).toEqual(["404", {}])
    }
  })

  it("sends a public project on to the work, a Markdown one too, and never a restricted one", async () => {
    mocks.work.mockResolvedValue({ published: [{ slug: "nueva" }], projects: [{ meta: { slug: "voltaicco" } }] })
    expect((await outcome("proyectos", "nueva"))[0]).toBe("to /trabajo/nueva")
    expect((await outcome("proyectos", "voltaicco"))[0]).toBe("to /trabajo/voltaicco")
    expect(await outcome("proyectos", "restringido")).toEqual(["404", {}])
  })

  it("fails, instead of saying it does not exist, when the database does not answer", async () => {
    mocks.read.mockResolvedValue(null)
    expect((await outcome("historias", "uno"))[0]).toBe("The public entries could not be read.")
  })

  it("builds none ahead: each is made on its first visit", () => {
    expect(generateStaticParams()).toEqual([])
  })
})
