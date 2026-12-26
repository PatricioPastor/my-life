"use client"

import { useEffect, useReducer, type MouseEvent, type ReactNode } from "react"
import type { ContentVisibility } from "@/features/content"
import type { SaveStatus } from "../autosave/autosave"
import { FACET_COPY, STUDIO_PATH, VISIBILITY_COPY } from "../facets"
import { HEADER_AT_REST, headerReducer } from "../header/header-state"
import type { EntrySession, SessionView } from "../session/entry-session"

const STATE: Record<SaveStatus, string> = {
  saved: "Guardado",
  pending: "Guardando",
  saving: "Guardando",
  offline: "Sin conexión",
  failed: "Sin guardar",
  signed_out: "Sin guardar",
  invalid: "Sin guardar",
  conflict: "Dos versiones",
  gone: "Sin guardar",
}
const FINE: readonly SaveStatus[] = ["saved", "pending", "saving"]

interface EditorBarProps {
  session: EntrySession
  view: SessionView
  reading: boolean
  onRead: (reading: boolean) => void
  onPublish: () => void
  onVisibility: (visibility: ContentVisibility) => void
  onConflict: () => void
}

/**
 * The editor's one line: where you are, whether it is saved, and what can be done. It moves away while writing, leaving a
 * dot, and returns on the way up, near the top, with Tab, from the dot, and always when something could not be saved.
 */
export function EditorBar({ session, view, reading, onRead, onPublish, onVisibility, onConflict }: EditorBarProps) {
  const { save, status, visibility, hasUnpublishedChanges, publishing } = view
  const [header, tell] = useReducer(headerReducer, HEADER_AT_REST)
  const alert = !FINE.includes(save.status)

  useEffect(() => tell({ type: "alert", on: alert }), [alert])
  useEffect(() => {
    const onScroll = () => tell({ type: "scroll", y: window.scrollY })
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "touch") tell({ type: "pointer", y: event.clientY })
    }
    const onInput = (event: Event) => {
      if ((event.target as Element | null)?.closest?.("[data-writes]")) tell({ type: "typed" })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("pointermove", onPointer, { passive: true })
    document.addEventListener("input", onInput)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("input", onInput)
    }
  }, [])

  // Everything goes to the server before leaving; if it cannot, the browser asks (beforeunload).
  const leave = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !save.unsaved) return
    event.preventDefault()
    const { href } = event.currentTarget
    void session.flush().finally(() => window.location.assign(href))
  }

  const state = STATE[save.status]
  const published = status === "published"
  const pending = published && hasUnpublishedChanges && save.status === "saved"
  return (
    <>
      <header className="st-bar" data-away={header.away || undefined}>
        <div className="st-bar-line">
          <p className="st-where">
            <a href={STUDIO_PATH} onClick={leave} data-magnetic="light" data-cursor-label="Volver al estudio">
              <span aria-hidden="true">‹&nbsp;</span>
              {FACET_COPY[session.facet].name}
            </a>
            <span aria-hidden="true" className="st-square" data-state={save.status} />
            <span className="st-state" data-alert={alert || undefined}>
              {state}
              {pending && <span className="st-pending">, con cambios sin publicar</span>}
            </span>
          </p>
          <button type="button" className="st-quiet" aria-pressed={reading} onClick={() => onRead(!reading)} data-magnetic="light" data-cursor-label={reading ? "Seguir escribiendo" : "Leer"}>
            {reading ? "Seguir escribiendo" : "Leer"}
          </button>
          {!reading && (
            <>
              <label className="st-who">
                <span className="sr-only">Quién puede leerla</span>
                <select value={visibility} onChange={(event) => onVisibility(event.target.value as ContentVisibility)}>
                  <option value="public">{VISIBILITY_COPY.public}</option>
                  <option value="approved">{VISIBILITY_COPY.approved}</option>
                </select>
              </label>
              <button
                type="button"
                className="st-publish"
                onClick={onPublish}
                aria-disabled={publishing.phase === "busy" || undefined}
                aria-haspopup="dialog"
                data-magnetic="light"
                data-cursor-label={published && !hasUnpublishedChanges ? "Ver la publicación" : "Publicar"}
              >
                {publishing.phase === "busy" ? "Un momento" : published && !hasUnpublishedChanges ? "Publicado" : "Publicar"}
              </button>
            </>
          )}
        </div>
        {alert && <SaveAlert view={view} onRetry={() => session.retry()} onConflict={onConflict} />}
      </header>
      <button type="button" className="st-dot" data-shown={header.away || undefined} data-state={save.status} tabIndex={-1} onClick={() => tell({ type: "asked" })} aria-hidden={!header.away}>
        <span className="sr-only">{state}. Mostrar las acciones</span>
      </button>
    </>
  )
}

/** What could not be saved, where the text is meanwhile, and what to do. */
function SaveAlert({ view: { save }, onRetry, onConflict }: { view: SessionView; onRetry: () => void; onConflict: () => void }) {
  const kept = save.onDevice ? "Tu texto está en este dispositivo" : "Tu texto solo está en esta página: no la cierres"
  const say = (text: string, action?: ReactNode) => (
    <div role="alert" className="st-alert">
      <p>{text}</p>
      {action}
    </div>
  )
  const retry = (
    <button type="button" className="st-small" onClick={onRetry} data-magnetic="light" data-cursor-label="Reintentar">
      Reintentar
    </button>
  )
  switch (save.status) {
    case "offline":
      return say(`Sin conexión. ${kept} y se guarda solo cuando vuelva.`)
    case "failed":
      return say(`No pudimos guardar. ${kept}. Lo intentamos otra vez en un momento.`, retry)
    case "signed_out":
      return say(`Tu sesión terminó. ${kept}. Entra de nuevo en otra pestaña y vuelve aquí.`, retry)
    case "conflict":
      return say(
        "Esta entrada cambió en otra pestaña o en otro dispositivo. Elige con cuál sigues: la otra no se pierde.",
        <button type="button" className="st-small st-primary" onClick={onConflict} data-magnetic="light" data-cursor-label="Ver las dos">
          Ver las dos
        </button>,
      )
    case "gone":
      return say("Esta entrada ya no existe. Copia tu texto antes de salir.")
    default:
      return say(`Algo en la entrada no se puede guardar${save.problem ? ` (${save.problem.path})` : ""}. ${kept}. Cámbialo y se guarda solo.`)
  }
}
