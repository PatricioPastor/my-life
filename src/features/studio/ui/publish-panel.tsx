"use client"

import { useRef, useState } from "react"
import { emptyDocument } from "@/features/content"
import { entryPath } from "@/features/content/reader/entry-path"
import { issueLine } from "../publish/issue-copy"
import type { EntrySession, SessionView } from "../session/entry-session"
import { Panel } from "./panel"

interface PublishPanelProps {
  session: EntrySession
  view: SessionView
  onClose: () => void
  /** Goes to a field that needs something, once the panel has closed. */
  onGo: (field: string) => void
}

/** What publishing said: what is missing, field by field, or where the entry is and how to take it back. */
export function PublishPanel({ session, view, onClose, onGo }: PublishPanelProps) {
  const { publishing, status, slug, visibility, hasUnpublishedChanges } = view
  const { phase, issues } = publishing
  const busy = phase === "busy"
  const going = useRef<string | null>(null)
  const returnTo = () => {
    if (going.current === null) return false
    onGo(going.current)
  }

  if (phase === "missing" || phase === "taken") {
    const { body = emptyDocument() } = publishing
    const lines =
      phase === "taken"
        ? [{ field: "slug", text: `Otra entrada ya usa la dirección «${publishing.slug}». Escribe otra.` }]
        : issues.map((issue) => ({ field: issue.field, text: issueLine(issue, body) }))
    return (
      <Panel title="Falta para publicar" place="bar" onClose={onClose} returnTo={returnTo}>
        <ul className="st-issues">
          {lines.map(({ field, text }, i) => (
            <li key={i}>
              <button type="button" data-first={i === 0 || undefined} className="st-issue" onClick={() => {
                  going.current = field
                  onClose()
                }}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      </Panel>
    )
  }
  const trouble = { unsaved: "No pudimos guardar los últimos cambios, y sin eso no publicamos. Inténtalo otra vez cuando se guarde.", uploading: "Hay un archivo subiendo. Espera a que termine o cancélalo, y publica.", failed: "No pudimos hacerlo. La entrada está como estaba: vuelve a intentarlo." }[phase as string]
  const published = status === "published"
  const address = entryPath({ facet: session.facet, slug, visibility })
  return (
    <Panel title={published ? "Publicado" : "Publicar"} place="bar" onClose={onClose}>
      {trouble && (
        <p role="alert" className="st-problem">
          {trouble}
        </p>
      )}
      {published && (
        <>
          <p className="st-read">{visibility === "public" ? "Cualquiera puede leerlo en:" : "Las cuentas aprobadas pueden leerlo en:"}</p>
          <Address path={address} />
          <p role="status" className="st-read">
            {hasUnpublishedChanges ? "Hiciste cambios que los lectores todavía no ven." : "Los lectores ven la última versión."}
          </p>
        </>
      )}
      <div className="st-row">
        {(hasUnpublishedChanges || !published) && (
          <button type="button" data-first className="st-button st-primary" disabled={busy} onClick={() => void session.publish()} data-magnetic="light" data-cursor-label="Publicar">
            {busy ? "Un momento" : published ? "Publicar los cambios" : "Publicar"}
          </button>
        )}
        {published && (
          <button type="button" className="st-button" disabled={busy} onClick={() => void session.unpublish()} data-magnetic="light" data-cursor-label="Retirar">
            Retirar
          </button>
        )}
      </div>
      {published && <p className="st-hint">Al retirarlo nadie más puede leerlo. Queda aquí como borrador, con su dirección.</p>}
    </Panel>
  )
}

function Address({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="st-address-row">
      <a href={path} target="_blank" rel="noopener">
        {path}
        <span className="sr-only"> (se abre en otra pestaña)</span>
      </a>
      <button
        type="button"
        className="st-quiet"
        onClick={() => void navigator.clipboard?.writeText(new URL(path, window.location.origin).href).then(() => setCopied(true), () => {})}
        data-magnetic="light"
        data-cursor-label="Copiar la dirección"
      >
        {copied ? "Copiada" : "Copiar"}
      </button>
    </div>
  )
}
