"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import type { OwnerEntrySummary } from "@/features/content"
import type { Desk } from "../desk"
import { FACET_COPY, titleOf } from "../facets"
import { findEntries, linkNote, tagsOf } from "../links/entries"
import { Panel } from "./panel"
import { useStore } from "./store"

interface EntryPickerProps {
  desk: Desk
  onPick: (entry: OwnerEntrySummary) => void
  onClose: () => void
  returnTo?: () => void
}

/** Finds the entry a phrase leads to. The arrows go from the search to the list and through it. */
export function EntryPicker({ desk, onPick, onClose, returnTo }: EntryPickerProps) {
  const entries = useStore(desk.entries)
  const { visibility } = useStore(desk.session)
  const [query, setQuery] = useState("")
  const list = useRef<HTMLUListElement>(null)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => void desk.refresh(), [desk])
  const found = findEntries(entries, query, desk.session.id)

  const move = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    const options = [...(list.current?.querySelectorAll("button") ?? [])]
    const at = options.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1)
    event.preventDefault()
    if (at < 0) search.current?.focus()
    else options[Math.min(at, options.length - 1)]?.focus()
  }

  return (
    <Panel title="Llevar a otra entrada" onClose={onClose} returnTo={returnTo}>
      <div onKeyDown={move}>
        <label className="st-field">
          Buscar
          <input ref={search} data-first type="search" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
        </label>
        <p role="status" className="sr-only">
          {found.length === 1 ? "1 entrada" : `${found.length} entradas`}
        </p>
        <ul ref={list} className="st-options">
          {found.map((entry) => {
            const note = linkNote(entry, visibility)
            return (
              <li key={entry.id}>
                <button type="button" className="st-option" onClick={() => onPick(entry)}>
                  <span className="st-meta">{[FACET_COPY[entry.facet].name, ...tagsOf(entry)].join(" · ")}</span>
                  <span className="st-option-title">{titleOf(entry.title)}</span>
                  {note && <span className="st-hint">{note}</span>}
                </button>
              </li>
            )
          })}
        </ul>
        {found.length === 0 && <p className="st-hint">{query.trim() === "" ? "Todavía no hay otra entrada." : "Ninguna entrada dice eso. Prueba con otra palabra."}</p>}
      </div>
    </Panel>
  )
}
