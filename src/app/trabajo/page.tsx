import type { Metadata } from "next"
import { loadWork } from "@/features/projects/load-work"
import { WORK_DESCRIPTION, WORK_PATH, WORK_TITLE, WorkExperience, workMetadata } from "@/features/work"

/**
 * The public galaxy: no onboarding, no portal, no memories, only Proyectos lit. What is published
 * and the Markdown case studies are read on the server, like on "/", and reach the client as plain props. Nothing here is
 * per request, so the page is static, and is built again when what the public sees changes.
 */
export const metadata: Metadata = workMetadata(WORK_TITLE, WORK_DESCRIPTION, WORK_PATH)

export default async function WorkPage() {
  return <WorkExperience {...(await loadWork())} />
}
