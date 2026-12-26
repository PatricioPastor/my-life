import { loadGalaxy } from "@/features/facets/load-galaxy"
import { EntryNotFound } from "@/features/journey/entry-not-found"

/** One answer for every address that is not a public entry. What it carries is public and the same for all of them. */
export default async function NotFound() {
  return <EntryNotFound {...(await loadGalaxy())} />
}
