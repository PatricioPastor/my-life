"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { useEffect, useState } from "react"
import { useVisitor } from "@/features/auth"
import { askForEntry } from "@/features/content/reader/ask"
import { facetOfStar } from "@/features/content/reader/entry-path"
import type { Galaxy } from "@/features/facets/load-galaxy"
import { resolveSkyParams } from "@/features/sky/sky-params"
import { EntryExperience } from "./entry-experience"
import { themeVars } from "./theme"

/**
 * An address that is not a public entry. The page is the same whatever the reason. An approved visitor may have it, so
 * only for them, once their session is known, the browser asks the server again, and opens it if there is one. For
 * anyone else nothing is asked and nothing changes.
 */
export function EntryNotFound(galaxy: Galaxy) {
  const { star, slug } = useParams<{ star: string; slug: string }>()
  const { visitor } = useVisitor()
  const reader = visitor.status === "approved" ? visitor.username : null
  const facet = facetOfStar(star)
  /** Who it was found for: it is nobody else's. */
  const [foundFor, setFoundFor] = useState<string | null>(null)

  useEffect(() => {
    if (!reader || !facet) return
    let here = true
    void askForEntry(facet, slug).then((answer) => {
      if (here && answer.ok && answer.entry) setFoundFor(reader)
    })
    return () => {
      here = false
    }
  }, [reader, facet, slug])

  if (facet && reader && foundFor === reader) return <EntryExperience {...galaxy} openEntry={{ facet, slug }} />
  return (
    <main className="ui flex min-h-svh flex-col justify-center gap-6 bg-void px-6 py-24 text-ink md:px-12" style={themeVars(resolveSkyParams("ember"))}>
      <h1 className="m-0 max-w-[640px] font-display text-[clamp(36px,5vw,64px)] leading-none font-black tracking-[-0.01em]">No hay nada aquí</h1>
      <p className="m-0 max-w-[640px] font-serif text-[length:var(--type-2)] leading-[1.5] text-ink-muted">
        Esta página no existe o no está disponible. Revisa el enlace o vuelve al inicio.
      </p>
      <Link href="/" className="press flex h-12 w-fit items-center border border-signal px-4 font-sans text-xs tracking-[0.08em] text-ink">
        Ir al inicio
      </Link>
    </main>
  )
}
