"use client"

import { plainText, type EntryDraft } from "@/features/content"
import { titleOf } from "../facets"
import type { EntrySession, SessionView } from "../session/entry-session"
import { Panel } from "./panel"

const words = (draft: EntryDraft) => plainText(draft.body).split(/\s+/).filter(Boolean).length
const count = (n: number) => `${new Intl.NumberFormat("es").format(n)} ${n === 1 ? "palabra" : "palabras"}`
export const moment = (at: string | number) => new Date(at).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

/** Two versions of one entry: which one goes on here. The other one is first kept as a draft of its own. */
export function ConflictPanel({ session, view }: { session: EntrySession; view: SessionView }) {
  const { conflict } = view
  if (!conflict) return null
  const { mine, theirs, busy, failed } = conflict
  const version = (name: string, draft: EntryDraft, when: string, keep: "mine" | "theirs", action: string) => (
    <section className="st-version" aria-label={name}>
      <h3 className="st-label">{name}</h3>
      <p className="st-option-title">{titleOf(draft.title)}</p>
      <p className="st-hint">
        {count(words(draft))}. {when}
      </p>
      <p className="st-excerpt">{plainText(draft.body).slice(-180)}</p>
      <button type="button" className="st-button" disabled={busy} onClick={() => void session.settle(keep)} data-magnetic="light" data-cursor-label={action}>
        {action}
      </button>
    </section>
  )
  return (
    <Panel title="Dos versiones" onClose={() => session.closeConflict()}>
      <p className="st-read">Elige con cuál sigues aquí. La otra queda en el estudio como borrador, con «otra versión» en el título.</p>
      {version("La de esta página", mine, "Sin guardar.", "mine", "Seguir con esta")}
      {version("La otra", theirs.draft, `Guardada ${moment(theirs.updatedAt)}.`, "theirs", "Seguir con la otra")}
      {busy && <p role="status" className="st-hint">Guardando las dos</p>}
      {failed && (
        <p role="alert" className="st-problem">
          No pudimos guardar la otra versión, así que no cambiamos nada. Vuelve a intentarlo.
        </p>
      )}
    </Panel>
  )
}
