"use client"

import dynamic from "next/dynamic"
import { useEffect } from "react"
import type { PublishedSummary } from "@/features/content/entry"
import type { Project } from "@/features/projects"

// The same heavy client tree as the story (sky, cursor, shaders), in its own chunk and never rendered on the server.
const LazyJourney = dynamic(() => import("@/features/journey").then((m) => m.Journey), { ssr: false })

interface WorkExperienceProps {
  /** The public projects written on the site, without their text; null when the server could not read them. */
  published: readonly PublishedSummary[] | null
  /** The Markdown case studies of the addresses none of them has. */
  projects: readonly Project[]
  /** The slug of a case study to open straight away (/trabajo/[slug]). */
  openProject?: string
}

/** The public galaxy at /trabajo: the journey in its work mode, with no onboarding over it and no gate. */
export function WorkExperience({ published, projects, openProject }: WorkExperienceProps) {
  // A deep link needs the case study's reader as soon as the journey is here: both come at once.
  useEffect(() => {
    if (openProject) void import("@/features/reader/case-study").catch(() => {})
  }, [openProject])
  return <LazyJourney mode="work" published={{ projects: published }} projects={projects} openProject={openProject} />
}
