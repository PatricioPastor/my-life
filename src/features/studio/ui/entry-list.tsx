"use client"

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { CONTENT_FACETS, type ContentFacet, type OwnerEntrySummary } from "@/features/content"
import * as contentActions from "@/features/content/actions"
import { FACET_COPY, STATUS_COPY, studioEntryPath, titleOf } from "../facets"

type ListActions = Pick<typeof contentActions, "createEntry" | "reorder" | "archive" | "unpublish">

interface EntryListProps {
  entries: readonly OwnerEntrySummary[]
  /** The server, when it is not the real one: for the tests. */
  actions?: ListActions
  open?: (path: string) => void
}

const TRY_AGAIN = "Vuelve a intentarlo."

/** A list with the item at `from` moved to `to`. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Every entry of the owner, by star and in the order readers see them. */
export function EntryList({ entries: given, actions = contentActions, open = (path) => window.location.assign(path) }: EntryListProps) {
  const [entries, setEntries] = useState(given)
  const [creating, setCreating] = useState<ContentFacet | null>(null)
  const [said, setSaid] = useState<{ text: string; undo?: OwnerEntrySummary } | null>(null)

  // Going back with the browser can bring this page as it was: what it lists may have changed since.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  const create = async (facet: ContentFacet) => {
    if (creating) return
    setCreating(facet)
    const result = await actions.createEntry(facet).catch(() => null)
    if (result?.ok) return open(studioEntryPath(result.entry.id))
    setCreating(null)
    setSaid({ text: `No pudimos crear la entrada. ${TRY_AGAIN}` })
  }

  const change = (id: string, status: OwnerEntrySummary["status"]) => setEntries((now) => now.map((entry) => (entry.id === id ? { ...entry, status } : entry)))
  const archive = async (entry: OwnerEntrySummary) => {
    change(entry.id, "archived")
    setSaid({ text: `Archivaste «${titleOf(entry.title)}».${entry.status === "published" ? " Ya nadie puede leerlo." : ""}`, undo: entry })
    const result = await actions.archive(entry.id).catch(() => null)
    if (result?.ok) return
    change(entry.id, entry.status)
    setSaid({ text: `No pudimos archivar «${titleOf(entry.title)}». ${TRY_AGAIN}` })
  }
  const recover = async (entry: OwnerEntrySummary) => {
    change(entry.id, "draft")
    setSaid({ text: `«${titleOf(entry.title)}» volvió, como borrador.` })
    const result = await actions.unpublish(entry.id).catch(() => null)
    if (result?.ok) return
    change(entry.id, "archived")
    setSaid({ text: `No pudimos recuperar «${titleOf(entry.title)}». ${TRY_AGAIN}` })
  }

  const reorder = async (facet: ContentFacet, ids: string[]) => {
    const before = entries
    const place = new Map(ids.map((id, i) => [id, i]))
    const rank = (entry: OwnerEntrySummary) => place.get(entry.id) ?? ids.length
    setEntries([...entries].sort((a, b) => (a.facet === facet && b.facet === facet ? rank(a) - rank(b) : 0)))
    const result = await actions.reorder(facet, ids).catch(() => null)
    if (result?.ok) return
    setEntries(before)
    setSaid({ text: `No pudimos guardar el orden. ${TRY_AGAIN}` })
  }

  const archived = entries.filter((entry) => entry.status === "archived")
  return (
    <div className="st-list-page">
      <header className="st-list-head">
        {/* A whole page load on purpose: the galaxy starts again from its portal. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="st-quiet" data-magnetic="light" data-cursor-label="Volver al sitio">
          <span aria-hidden="true">‹&nbsp;</span>Volver al sitio
        </a>
        <h1>Estudio</h1>
      </header>
      {CONTENT_FACETS.map((facet) => (
        <FacetGroup
          key={facet}
          facet={facet}
          entries={entries.filter((entry) => entry.facet === facet && entry.status !== "archived")}
          creating={creating === facet}
          onCreate={() => void create(facet)}
          onArchive={(entry) => void archive(entry)}
          onReorder={(ids) => void reorder(facet, ids)}
        />
      ))}
      {archived.length > 0 && (
        <details className="st-archived">
          <summary className="st-quiet">Archivadas ({archived.length})</summary>
          <ul className="st-entries">
            {archived.map((entry) => (
              <li key={entry.id} className="st-entry">
                <div className="st-entry-main">
                  <span className="st-entry-name">{titleOf(entry.title)}</span>
                  <span className="st-meta">{FACET_COPY[entry.facet].name}</span>
                </div>
                <button type="button" className="st-quiet" onClick={() => void recover(entry)} data-magnetic="light" data-cursor-label="Recuperar">
                  Recuperar<span className="sr-only"> {titleOf(entry.title)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div role="status" className="st-notice" data-shown={said !== null || undefined}>
        {said?.text}
        {said?.undo && (
          <button type="button" className="st-quiet" onClick={() => void recover(said.undo!)}>
            Deshacer
          </button>
        )}
      </div>
    </div>
  )
}

interface FacetGroupProps {
  facet: ContentFacet
  entries: readonly OwnerEntrySummary[]
  creating: boolean
  onCreate: () => void
  onArchive: (entry: OwnerEntrySummary) => void
  onReorder: (ids: string[]) => void
}

const STEPS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 }

/** One star. The order is changed by dragging the handle of an entry, or with the arrows on it. */
function FacetGroup({ facet, entries, creating, onCreate, onArchive, onReorder }: FacetGroupProps) {
  const copy = FACET_COPY[facet]
  const list = useRef<HTMLUListElement>(null)
  /** While one is dragged, the order it would leave. */
  const [dragged, setDragged] = useState<{ id: string; ids: string[] } | null>(null)
  const [place, setPlace] = useState("")
  const ids = entries.map(({ id }) => id)
  const shown = dragged ? dragged.ids.flatMap((id) => entries.find((entry) => entry.id === id) ?? []) : entries

  const grab = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragged({ id, ids })
  }
  const drag = (event: PointerEvent) => {
    if (!dragged) return
    // Past the middle of another row, it takes its place.
    const middles = [...(list.current?.children ?? [])].map((row) => {
      const { top, height } = row.getBoundingClientRect()
      return top + height / 2
    })
    const from = dragged.ids.indexOf(dragged.id)
    const to = middles.filter((middle, i) => i !== from && middle < event.clientY).length
    if (to !== from) setDragged({ ...dragged, ids: moved(dragged.ids, from, to) })
  }
  const drop = () => {
    if (dragged && dragged.ids.join() !== ids.join()) onReorder(dragged.ids)
    setDragged(null)
  }
  const step = (event: KeyboardEvent, entry: OwnerEntrySummary) => {
    const by = STEPS[event.key]
    if (by === undefined) return
    event.preventDefault()
    const from = ids.indexOf(entry.id)
    const to = from + by
    if (to < 0 || to >= ids.length) return
    onReorder(moved(ids, from, to))
    setPlace(`${titleOf(entry.title)}, lugar ${to + 1} de ${ids.length}`)
  }

  return (
    <section aria-labelledby={`st-${facet}`} className="st-facet">
      <div className="st-facet-head">
        <h2 id={`st-${facet}`}>{copy.name}</h2>
        <button type="button" className="st-button" onClick={onCreate} disabled={creating} data-magnetic="light" data-cursor-label={copy.create}>
          {creating ? "Creando" : copy.create}
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="st-hint">{copy.empty}</p>
      ) : (
        <ul ref={list} className="st-entries">
          {shown.map((entry) => (
            <li key={entry.id} className="st-entry" data-dragged={dragged?.id === entry.id || undefined}>
              {entries.length > 1 && (
                <button
                  type="button"
                  className="st-handle"
                  aria-label={`Mover ${titleOf(entry.title)}. Usa las flechas`}
                  onPointerDown={(event) => grab(event, entry.id)}
                  onPointerMove={drag}
                  onPointerUp={drop}
                  onPointerCancel={() => setDragged(null)}
                  onKeyDown={(event) => step(event, entry)}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                    <path d="M2 1h2v2H2zM8 1h2v2H8zM2 5h2v2H2zM8 5h2v2H8zM2 9h2v2H2zM8 9h2v2H8z" />
                  </svg>
                </button>
              )}
              <a href={studioEntryPath(entry.id)} className="st-entry-main" data-magnetic="light" data-cursor-label="Abrir">
                <span className="st-entry-name">{titleOf(entry.title)}</span>
                <span className="st-meta">
                  {STATUS_COPY[entry.status]}
                  {" · "}
                  {entry.visibility === "public" ? "Para cualquiera" : "Solo aprobados"}
                  {entry.status === "published" && entry.hasUnpublishedChanges && <strong> · Cambios sin publicar</strong>}
                </span>
              </a>
              <button type="button" className="st-quiet" onClick={() => onArchive(entry)} data-magnetic="light" data-cursor-label="Archivar">
                Archivar<span className="sr-only"> {titleOf(entry.title)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="sr-only">
        {place}
      </p>
    </section>
  )
}
