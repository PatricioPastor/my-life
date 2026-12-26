"use client"

import { createContext, use, useEffect, useState } from "react"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import type { AssetKind } from "@/features/content"
import type { DeliveredAsset } from "@/features/content/media/delivered"
import { KIND_NAMES } from "@/features/content/reader/carried"
import { Media } from "@/features/content/reader/media"
import type { KnownAsset } from "../assets/asset-library"
import { watchAsset, type Readiness } from "../assets/readiness"
import type { Desk } from "../desk"
import type { Phrase } from "../document/phrases"
import { FACET_COPY, studioEntryPath, titleOf } from "../facets"
import { linkNote, tagsOf } from "../links/entries"
import type { UploadView } from "../uploads/uploads"
import { useStore } from "./store"

/** What a phrase carries and the files in the text, as the owner sees them: the same players, and what can be done. */

export interface CarriedContextValue {
  desk: Desk
  onEditPhrase: (phrase: Phrase) => void
  onRemovePhrase: (phrase: Phrase) => void
  onEditBlock: (block: EditedBlock) => void
}
export interface EditedBlock {
  kind: AssetKind
  assetId: string
  caption: string
  setCaption: (caption: string | null) => void
}
export const CarriedContext = createContext<CarriedContextValue | null>(null)
const useCarried = () => use(CarriedContext)!

const IN_TEXT = "(min-width: 688px) 640px, calc(100vw - 40px)"
const IN_MARGIN = "300px"

function useKnown(id: string): KnownAsset | "missing" | undefined {
  const { library } = useCarried().desk
  const known = useStore(library).get(id)
  useEffect(() => library.ensure(id), [library, id])
  return known
}

/** A video or an audio, once Cloudinary has made what the player plays. Until then, a line that says so. */
function WhenReady({ known: { asset, fresh }, caption, sizes }: { known: KnownAsset; caption: string; sizes: string }) {
  const [state, setState] = useState<Readiness | null>(null)
  useEffect(() => watchAsset(asset.src, setState), [asset.src])
  if (state === "ready" || (state === null && !fresh)) return <Player asset={asset} caption={caption} sizes={sizes} />
  const what = asset.kind === "video" ? "el video" : "el audio"
  return (
    <p role="status" className="st-waiting">
      {state === "unavailable" ? `No pudimos abrir ${what}. Vuelve a abrir la página para intentarlo.` : `Procesando ${what}. Aparece solo en un momento.`}
    </p>
  )
}

const Player = ({ asset, caption, sizes }: { asset: DeliveredAsset; caption: string; sizes: string }) => (
  <Media type={asset.kind} asset={asset} caption={caption} sizes={sizes} />
)

function AssetView({ kind, id, caption, sizes }: { kind: AssetKind; id: string; caption: string | null; sizes: string }) {
  const known = useKnown(id)
  if (known === undefined) return <p className="st-waiting">Abriendo…</p>
  if (known === "missing" || known.asset.kind !== kind) return <p className="st-waiting">Este archivo ya no existe. Quítalo o súbelo otra vez.</p>
  const shown = caption ?? known.asset.caption
  return kind === "image" ? <Player asset={known.asset} caption={shown} sizes={sizes} /> : <WhenReady known={known} caption={shown} sizes={sizes} />
}

/** The entry a phrase leads to, and who will not be able to follow it. */
function EntryView({ id }: { id: string }) {
  const { desk } = useCarried()
  const entries = useStore(desk.entries)
  const { visibility } = useStore(desk.session)
  const target = entries.find((entry) => entry.id === id)
  if (!target) return <p className="st-waiting">Esta entrada ya no existe.</p>
  const note = linkNote(target, visibility)
  return (
    <>
      <p className="st-meta">{[FACET_COPY[target.facet].name, ...tagsOf(target)].join(" · ")}</p>
      <a className="st-entry-title" href={studioEntryPath(target.id)} target="_blank" rel="noopener">
        {titleOf(target.title)}
        <span className="sr-only"> (se abre en otra pestaña)</span>
      </a>
      {note && <p className="st-note">{note}</p>}
    </>
  )
}

function Actions({ about, onEdit, onRemove }: { about: string; onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="st-actions">
      <button type="button" className="st-quiet" onClick={onEdit} data-magnetic="light" data-cursor-label="Cambiar">
        Cambiar<span className="sr-only"> {about}</span>
      </button>
      <button type="button" className="st-quiet" onClick={onRemove} data-magnetic="light" data-cursor-label="Quitar">
        Quitar<span className="sr-only"> {about}</span>
      </button>
    </div>
  )
}

export function PhraseCard({ phrase, wide }: { phrase: Phrase; wide: boolean }) {
  const { onEditPhrase, onRemovePhrase } = useCarried()
  return (
    <>
      {phrase.kind === "entry" ? <EntryView id={phrase.target} /> : <AssetView kind={phrase.kind} id={phrase.target} caption={phrase.caption} sizes={wide ? IN_MARGIN : IN_TEXT} />}
      <Actions about={`lo que lleva «${phrase.text}»`} onEdit={() => onEditPhrase(phrase)} onRemove={() => onRemovePhrase(phrase)} />
    </>
  )
}

const PHASE: Record<UploadView["phase"], string> = { preparing: "Preparando", sending: "Subiendo", checking: "Revisando", failed: "No subió" }

/** A file on its way, wherever it is going to land. */
export function UploadCard({ upload }: { upload: UploadView }) {
  const { desk } = useCarried()
  const failed = upload.phase === "failed"
  return (
    <>
      <p className="st-meta">
        {PHASE[upload.phase]} {KIND_NAMES[upload.kind]}
        {upload.phase === "sending" && `, ${upload.percent} %`}
      </p>
      <p className="st-file">{upload.name}</p>
      {failed ? (
        <p role="alert" className="st-note">
          {upload.error}
        </p>
      ) : (
        <progress className="st-progress" max={100} value={upload.phase === "preparing" ? undefined : upload.percent} aria-label={`Subiendo ${upload.name}`} />
      )}
      <div className="st-actions">
        {failed && (
          <button type="button" className="st-quiet" onClick={() => desk.retryUpload(upload.id)} data-magnetic="light" data-cursor-label="Reintentar">
            Reintentar
          </button>
        )}
        <button type="button" className="st-quiet" onClick={() => desk.cancelUpload(upload.id)} data-magnetic="light" data-cursor-label={failed ? "Quitar" : "Cancelar"}>
          {failed ? "Quitar" : "Cancelar"}
        </button>
      </div>
    </>
  )
}

/** An image, a video or an audio of its own, in the text. */
export function MediaBlock({ node, selected, updateAttributes, deleteNode }: NodeViewProps) {
  const { onEditBlock } = useCarried()
  const kind = node.type.name as AssetKind
  const { assetId, caption } = node.attrs as { assetId: string; caption: string | null }
  return (
    <NodeViewWrapper className="st-media" data-selected={selected || undefined} contentEditable={false}>
      <AssetView kind={kind} id={assetId} caption={caption} sizes={IN_TEXT} />
      <Actions
        about={KIND_NAMES[kind]}
        onEdit={() => onEditBlock({ kind, assetId, caption: caption ?? "", setCaption: (next) => updateAttributes({ caption: next }) })}
        onRemove={deleteNode}
      />
    </NodeViewWrapper>
  )
}
