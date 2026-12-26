"use client"

import { useId, type KeyboardEvent, type ReactNode } from "react"
import { DRAFT_LIMITS, isSlug, slugify, type ProjectFields } from "@/features/content"
import { entryPath } from "@/features/content/reader/entry-path"
import type { EntrySession, SessionView } from "../session/entry-session"

interface FieldsProps {
  session: EntrySession
  view: SessionView
}

/** Date and title, where the reader has them. Enter goes on to the next one, and from the title to the text. */
export function Heading({ session, view: { fields }, onEnter }: FieldsProps & { onEnter: () => void }) {
  const title = useId()
  const next = (go: () => void) => (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    go()
  }
  return (
    <header className="st-heading" data-writes>
      <input
        className="st-date"
        value={fields.dateLabel}
        maxLength={DRAFT_LIMITS.dateLabel}
        onChange={(event) => session.setFields({ dateLabel: event.target.value })}
        onKeyDown={next(() => document.getElementById(title)?.focus())}
        placeholder="Fecha, como quieras decirla"
        aria-label="Fecha, como quieras decirla"
      />
      <div className="st-grow st-title" data-value={fields.title || "Título"}>
        <textarea
          id={title}
          data-field="title"
          rows={1}
          value={fields.title}
          maxLength={DRAFT_LIMITS.title}
          onChange={(event) => session.setFields({ title: event.target.value })}
          onKeyDown={next(onEnter)}
          placeholder="Título"
          aria-label="Título"
        />
      </div>
    </header>
  )
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="st-field">
      {label}
      {children}
      {hint && <span className="st-hint">{hint}</span>}
    </label>
  )
}

/** What goes with the entry and is not in the text. */
export function Details({ session, view }: FieldsProps) {
  const { fields, hasAddress, visibility } = view
  const suggested = slugify(fields.title)
  // With no address written, the one it has stays; before the first publish, the title gives it.
  const automatic = hasAddress ? view.slug : suggested
  const address = fields.slug ?? automatic
  const moved = hasAddress && fields.slug !== null && fields.slug !== view.slug
  return (
    <section aria-labelledby="st-details" className="st-details" data-writes>
      <h2 id="st-details" className="st-label">
        Datos de la entrada
      </h2>
      <Field label="Resumen" hint="Se lee en la lista de entradas, no en el texto.">
        <div className="st-grow" data-value={fields.summary}>
          <textarea data-field="summary" rows={1} value={fields.summary} maxLength={DRAFT_LIMITS.summary} onChange={(event) => session.setFields({ summary: event.target.value })} />
        </div>
      </Field>
      <Field
        label="Dirección"
        hint={
          <>
            {address === "" ? "Sale del título. Puedes escribir otra." : <span className="st-address">{entryPath({ facet: session.facet, slug: address, visibility })}</span>}
            {address !== "" && !isSlug(address) && <strong role="status">Lleva minúsculas, números y guiones entre palabras.</strong>}
            {moved && <strong role="status">Ya está publicada en otra dirección: al publicar, los enlaces que compartiste dejan de funcionar.</strong>}
          </>
        }
      >
        <input
          data-field="slug"
          value={fields.slug ?? ""}
          maxLength={DRAFT_LIMITS.slug}
          placeholder={automatic}
          onChange={(event) => {
            const typed = event.target.value.toLowerCase().replace(/\s/g, "-")
            session.setFields({ slug: typed === "" ? null : typed })
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </Field>
      {fields.project && <Project project={fields.project} onChange={(change) => session.setFields({ project: { ...fields.project!, ...change } })} />}
    </section>
  )
}

function Project({ project, onChange }: { project: ProjectFields; onChange: (change: Partial<ProjectFields>) => void }) {
  const line = (label: string, field: "role" | "period", hint?: string) => (
    <Field label={label} hint={hint}>
      <input data-field={field} value={project[field]} maxLength={DRAFT_LIMITS[field]} onChange={(event) => onChange({ [field]: event.target.value })} />
    </Field>
  )
  const picture = (label: string, field: "logo" | "mark", hint: string) => (
    <Field label={label} hint={hint}>
      <input
        data-field={field}
        value={project[field] ?? ""}
        maxLength={DRAFT_LIMITS.path}
        placeholder={`/projects/nombre/${field}.svg`}
        onChange={(event) => onChange({ [field]: event.target.value.trim() === "" ? null : event.target.value.trim() })}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
    </Field>
  )
  const { stack } = project
  const group = (at: number, change: Partial<(typeof stack)[number]>) => onChange({ stack: stack.map((item, i) => (i === at ? { ...item, ...change } : item)) })
  return (
    <>
      <h3 className="st-label">Datos del proyecto</h3>
      {line("Rol", "role", "Qué clase de proyecto es y qué hiciste.")}
      {line("Período", "period", "Como se lee: 2026, o 2024–2026.")}
      <fieldset className="st-stack" data-field="stack" tabIndex={-1}>
        <legend>Tecnologías</legend>
        {stack.map((item, i) => (
          <div key={i} className="st-stack-group">
            <Field label="Categoría">
              <input value={item.name} maxLength={DRAFT_LIMITS.stackGroupName} onChange={(event) => group(i, { name: event.target.value })} />
            </Field>
            <Items items={item.items} onChange={(items) => group(i, { items })} />
            <button type="button" className="st-quiet" onClick={() => onChange({ stack: stack.filter((_, at) => at !== i) })} data-magnetic="light" data-cursor-label="Quitar categoría">
              Quitar<span className="sr-only"> la categoría {item.name || i + 1}</span>
            </button>
          </div>
        ))}
        {stack.length < DRAFT_LIMITS.stackGroups && (
          <button type="button" className="st-small" onClick={() => onChange({ stack: [...stack, { name: "", items: [] }] })} data-magnetic="light" data-cursor-label="Sumar categoría">
            Sumar categoría
          </button>
        )}
      </fieldset>
      {picture("Logo", "logo", "El logo completo, en lugar del título. Un SVG de public/projects.")}
      {picture("Símbolo", "mark", "Junto al nombre, en la lista. También un SVG.")}
    </>
  )
}

/** The technologies of a category, written in one line with commas. The comma being typed stays where it is. */
function Items({ items, onChange }: { items: readonly string[]; onChange: (items: string[]) => void }) {
  return (
    <Field label="Separadas por comas">
      <input
        value={items.join(",")}
        onChange={(event) => {
          const written = event.target.value === "" ? [] : event.target.value.split(",")
          onChange(written.slice(0, DRAFT_LIMITS.stackItems).map((item) => item.slice(0, DRAFT_LIMITS.stackItem)))
        }}
        onBlur={() => {
          const tidy = items.map((item) => item.trim()).filter(Boolean)
          if (tidy.join() !== items.join()) onChange(tidy)
        }}
      />
    </Field>
  )
}
