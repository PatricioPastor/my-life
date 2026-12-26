import { Experience } from "@/features/onboarding"
import { loadGalaxy } from "@/features/facets/load-galaxy"
import { loadStory } from "@/shared/content/load-story"

// Everything here is read on the server, at build time and again when what the public sees changes (or a Server Action
// re-renders "/"; the Markdown ships with the function through next.config.ts). A malformed file fails the build with the
// parser's message. The page stays static: it holds the titles of the public entries, and nothing of the restricted ones.
const INTRO_STORY = "content/intro/por-que-cree-esto.md"

export default async function Home() {
  const story = loadStory(INTRO_STORY)
  return <Experience story={story} {...(await loadGalaxy())} />
}
