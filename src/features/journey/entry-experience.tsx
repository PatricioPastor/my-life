"use client"

import dynamic from "next/dynamic"
import { useVisitor } from "@/features/auth"
import type { Galaxy } from "@/features/facets/load-galaxy"
import type { EntryRef } from "./content-store"

const LazyJourney = dynamic(() => import("./journey").then((m) => m.Journey), { ssr: false })

/** The galaxy opened on one entry, by its address: whoever follows a link came to read, so there is no portal. */
export function EntryExperience({ published, projects, openEntry }: Galaxy & { openEntry: EntryRef }) {
  const { visitor, refresh } = useVisitor()
  return <LazyJourney published={published} projects={projects} openEntry={openEntry} visitor={visitor} refreshVisitor={refresh} />
}
