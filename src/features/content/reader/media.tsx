"use client"

import type { MouseEvent, Ref } from "react"
import type { AssetKind } from "../document"
import type { DeliveredAsset } from "../media/delivered"
import { AudioPlayer, type CarriedHandle } from "./audio-player"
import { FACET_NAMES, KIND_NAMES, type Carried } from "./carried"
import { entryPath } from "./entry-path"
import { Picture } from "./picture"
import { VideoPlayer } from "./video-player"

/** A picture, a video or an audio with its caption: the same in the text, in the margin and under a phrase. */
export function Media({ type, asset, caption, sizes, ref }: { type: AssetKind; asset: DeliveredAsset; caption: string; sizes: string; ref?: Ref<CarriedHandle> }) {
  const name = caption || asset.alt || KIND_NAMES[type]
  return (
    <figure className="m-0">
      {type === "audio" && <AudioPlayer ref={ref} asset={asset} name={name} />}
      {type === "image" && <Picture ref={ref} asset={asset} caption={caption} sizes={sizes} />}
      {type === "video" && <VideoPlayer ref={ref} asset={asset} name={name} />}
      {caption && <figcaption className="mt-2 font-serif text-base leading-snug text-ink-muted">{caption}</figcaption>}
    </figure>
  )
}

const GO: Record<keyof typeof FACET_NAMES, string> = {
  stories: "Ir a la historia",
  writings: "Ir al escrito",
  projects: "Ir al proyecto",
  now: "Ir a la entrada",
}

/** Follows a link inside the galaxy, and leaves a new tab or window to the browser. */
export function followEntry(event: MouseEvent, id: string, onOpenEntry: ((id: string) => void) | undefined) {
  if (!onOpenEntry || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  onOpenEntry(id)
}

interface CarriedCardProps {
  carried: Carried
  sizes: string
  onOpenEntry?: (id: string) => void
  ref?: Ref<CarriedHandle>
}

/** What a phrase carries, ready to see, hear or follow. */
export function CarriedCard({ carried, sizes, onOpenEntry, ref }: CarriedCardProps) {
  if (carried.type !== "entry") return <Media ref={ref} type={carried.type} asset={carried.asset} caption={carried.caption} sizes={sizes} />
  const { link } = carried
  return (
    <a
      href={entryPath(link)}
      data-entry={link.id}
      onClick={(event) => followEntry(event, link.id, onOpenEntry)}
      data-magnetic="light"
      data-cursor-label={GO[link.facet]}
      className="press block py-1 text-ink"
    >
      <span className="block font-sans text-xs tracking-[0.06em] text-ink-muted">{FACET_NAMES[link.facet]}</span>
      <span className="mt-1 block font-serif text-[20px] leading-[1.3]">{link.title}</span>
      <span className="mt-1 block font-serif text-base text-ink-muted underline decoration-ink-faint underline-offset-4">{GO[link.facet]}</span>
    </a>
  )
}
