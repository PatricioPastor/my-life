"use client"

import { lazy, Suspense, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react"
import type { ReaderEntry } from "@/features/content/entry"
import { deliverAssets } from "@/features/content/media/delivery/deliver-assets"
import { EntryHeader } from "@/features/content/reader/entry-header"
import { entryPath } from "@/features/content/reader/entry-path"
import { projectEntries, type FacetEntry } from "@/features/facets"
import { cn } from "@/shared/lib/utils"
import type { EntryRef, EntryState } from "./content-store"
import { ShareEntry } from "./share-entry"

// The readers, their players and their fonts are not needed until something is read: they come when a star is opened.
const loadReader = () => import("@/features/content/reader/entry-reader")
const loadCaseStudy = () => import("@/features/reader/case-study")
const EntryReader = lazy(() => loadReader().then((m) => ({ default: m.EntryReader })))
const CaseStudy = lazy(() => loadCaseStudy().then((m) => ({ default: m.CaseStudy })))

/** Brings the reader a star's entries need, for it to be there by the time one is opened. */
export function preloadReader(project: boolean): void {
  // A failure is tried again, and shown, when the entry opens.
  void (project ? loadCaseStudy() : loadReader()).catch(() => {})
}

interface EntryLayerProps {
  entry: EntryRef
  /** What its star's list says of it, if it is there: enough to head the page while its text comes. */
  listed: FacetEntry | undefined
  /** Its text; undefined before it is asked for. */
  state: EntryState | undefined
  /** Under another entry, opened from a link in this one. It keeps everything as it was left, unseen and out of reach. */
  covered: boolean
  /** Follows a link in the text. */
  onFollow: (entry: EntryRef) => void
  onRetry: () => void
}

/** Where a page starts under the bar, and the void it scrolls into there. */
const PANEL =
  "absolute inset-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] px-6 pt-[calc(var(--bar-top)+var(--bar-row)+var(--space-3))] pb-[calc(var(--space-12)+env(safe-area-inset-bottom))] md:px-6 md:pt-[calc(var(--bar-top)+var(--bar-row)+var(--space-6))]"
const BAR_BACKDROP =
  "pointer-events-none absolute inset-x-0 top-0 mr-(--scrollbar-size) h-[calc(var(--bar-top)+var(--bar-row)+1rem)] bg-[linear-gradient(to_bottom,var(--void)_calc(100%_-_1rem),transparent)]"

/** One entry over the sky, with its own scroll: a project as a case study, anything else as a text. */
export function EntryLayer({ entry, listed, state, covered, onFollow, onRetry }: EntryLayerProps) {
  const layer = useRef<HTMLDivElement>(null)
  /** The link that was followed: where the reader comes back to. */
  const followed = useRef<HTMLElement | null>(null)
  const ready = state?.state === "ready" ? state.entry : undefined
  const assets = useMemo(() => (ready ? deliverAssets(ready) : []), [ready])

  useEffect(() => {
    const root = layer.current
    if (covered || !root) return
    if (followed.current?.isConnected) {
      // The scroll never moved, so neither does the page.
      followed.current.focus({ preventScroll: true })
      followed.current = null
    } else startAtTitle(root)
  }, [covered])

  const follow = (id: string) => {
    const link = ready?.links[id]
    if (!link) return
    const at = document.activeElement
    followed.current = at instanceof HTMLElement && layer.current?.contains(at) ? at : (layer.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`) ?? null)
    onFollow({ facet: link.facet, slug: link.slug })
  }

  return (
    // Unseen by its opacity and not its visibility: an open stack sets its own, and a card that fades in would take
    // moments to be visible again, and so to take the focus back. `inert` keeps it from everyone else.
    <div ref={layer} data-entry-layer={entry.slug} inert={covered} className={cn("absolute inset-0", covered && "opacity-0")}>
      {state?.state === "gone" ? (
        <Page>
          <EntryHeader title="Ya no está" dateLabel="" />
          <Notice>Esta entrada no existe o dejó de estar disponible.</Notice>
        </Page>
      ) : entry.facet === "projects" ? (
        <ProjectPage listed={listed} ready={ready} status={<Status state={state} onRetry={onRetry} />} assets={assets} onFollow={follow} />
      ) : (
        <Page>
          <Suspense fallback={<Pending title={ready?.title ?? listed?.title} dateLabel={ready?.dateLabel ?? listed?.meta} />}>
            {ready ? (
              <>
                <EntryReader
                  title={ready.title}
                  dateLabel={ready.dateLabel}
                  body={ready.body}
                  assets={assets}
                  links={ready.links}
                  onOpenEntry={follow}
                  footer={<ShareEntry path={entryPath(ready)} restricted={ready.visibility !== "public"} />}
                />
                <Arrived layer={layer} />
              </>
            ) : (
              <Pending title={listed?.title} dateLabel={listed?.meta}>
                <Status state={state} onRetry={onRetry} />
              </Pending>
            )}
          </Suspense>
        </Page>
      )}
    </div>
  )
}

/** What was pressed to get here is gone, focus and all: reading starts at the title, and the keys scroll the page. */
function startAtTitle(layer: HTMLElement) {
  if (document.activeElement && document.activeElement !== document.body) return
  layer.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true })
}

/** Mounts with the text, which takes the place of the title that held the focus while it came. */
function Arrived({ layer }: { layer: RefObject<HTMLElement | null> }) {
  useEffect(() => {
    if (layer.current && !layer.current.inert) startAtTitle(layer.current)
  }, [layer])
  return null
}

function Page({ children }: { children: ReactNode }) {
  return (
    <>
      <div className={PANEL}>
        <div className="rise-late">{children}</div>
      </div>
      <div aria-hidden="true" className={BAR_BACKDROP} />
    </>
  )
}

/** The head of an entry whose text is not here yet, where the reader will put it: only the text appears later. */
function Pending({ title, dateLabel, children }: { title?: string; dateLabel?: string; children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-[640px]">
      {title && <EntryHeader title={title} dateLabel={dateLabel ?? ""} />}
      {children ?? <Status state={undefined} />}
    </div>
  )
}

interface ProjectPageProps {
  listed: FacetEntry | undefined
  ready: ReaderEntry | undefined
  status: ReactNode
  assets: ReturnType<typeof deliverAssets>
  onFollow: (id: string) => void
}

function ProjectPage({ listed, ready, status, assets, onFollow }: ProjectPageProps) {
  // A link can lead to a project whose list was never opened: what came with its text says the same.
  const shown = listed ?? (ready && projectEntries([ready], [])[0])
  if (!shown) return <Page><Pending>{status}</Pending></Page>
  const body = shown.body ?? ready?.body ?? null
  return (
    <Suspense fallback={null}>
      <CaseStudy
        meta={shown.meta}
        title={shown.title}
        summary={shown.summary}
        logo={shown.logo}
        stack={shown.stack ?? []}
        body={body}
        assets={assets}
        links={ready?.links}
        onOpenEntry={onFollow}
      >
        {status}
      </CaseStudy>
    </Suspense>
  )
}

const Notice = ({ children }: { children: ReactNode }) => <p className="m-0 font-serif text-[length:var(--type-2)] leading-[1.4] text-ink">{children}</p>

function Status({ state, onRetry }: { state: EntryState | undefined; onRetry?: () => void }) {
  if (state?.state !== "failed") {
    return (
      <p role="status" className="m-0 font-serif text-[length:var(--type-1)] text-ink-muted">
        Cargando…
      </p>
    )
  }
  return (
    <div role="alert" className="font-serif text-[length:var(--type-1)] leading-[1.4] text-ink">
      <p className="m-0">No se pudo cargar el texto. Revisa tu conexión y vuelve a probar.</p>
      <button type="button" onClick={onRetry} data-magnetic="light" className="press mt-2 min-h-11 underline decoration-signal underline-offset-4">
        Reintentar
      </button>
    </div>
  )
}
