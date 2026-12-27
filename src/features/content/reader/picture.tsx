"use client"

import { Dialog } from "radix-ui"
import { useImperativeHandle, useRef, useState, type Ref } from "react"
import { BAR_CONTROL, BAR_RIGHT, BAR_TOP } from "@/shared/lib/top-bar"
import type { DeliveredAsset } from "../media/delivered"
import type { CarriedHandle } from "./audio-player"

const srcSetOf = (asset: DeliveredAsset) => asset.sources?.map(({ src, width }) => `${src} ${width}w`).join(", ")

interface PictureProps {
  asset: DeliveredAsset
  caption: string
  /** How wide it is shown, for the browser to choose a file. */
  sizes: string
  ref?: Ref<CarriedHandle>
}

/**
 * A picture that opens larger when pressed. Its size is known before it arrives, so nothing moves when it does; a small
 * one is never enlarged and a tall one never fills more than the screen.
 */
export function Picture({ asset, caption, sizes, ref }: PictureProps) {
  const button = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  const [stage, setStage] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const width = asset.width ?? 1
  const height = asset.height ?? 1
  const enlarge = () => {
    // A marked phrase opens it too: whoever asked gets the focus back.
    const asked = document.activeElement
    returnTo.current = asked instanceof HTMLElement && asked !== document.body ? asked : button.current
    // Inside the stage, so the reticle stays above it.
    setStage(button.current?.closest("main") ?? null)
    setOpen(true)
  }
  useImperativeHandle(ref, () => ({ activate: enlarge }))

  if (failed) {
    return (
      <p role="alert" className="m-0 flex items-center justify-center border border-ink-faint p-4 font-serif text-base text-ink-muted" style={{ aspectRatio: `${width} / ${height}` }}>
        No se pudo cargar la imagen.
      </p>
    )
  }
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <button
        ref={button}
        type="button"
        onClick={enlarge}
        data-magnetic="light"
        data-cursor-label="Ampliar"
        className="press block w-full"
        style={{ maxWidth: `min(${width}px, ${((80 * width) / height).toFixed(2)}svh)` }}
      >
        <span className="sr-only">Ampliar </span>
        {/* Already sized by our own route: next/image would fetch and store what only some may see. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={asset.src}
          srcSet={srcSetOf(asset)}
          sizes={sizes}
          width={width}
          height={height}
          alt={asset.alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="block h-auto w-full bg-ink/5"
        />
      </button>
      <Dialog.Portal container={stage ?? undefined}>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[rgba(7,7,11,0.97)] animate-in fade-in duration-200 motion-reduce:animate-none" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnTo.current?.focus({ preventScroll: true })
          }}
          onClick={() => setOpen(false)}
          className="ui fixed inset-0 z-[61] flex flex-col items-center justify-center gap-4 px-4 pt-[calc(var(--bar-top)+var(--bar-row)+1rem)] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink outline-none"
        >
          <Dialog.Title className="sr-only">{caption || asset.alt || "Imagen"}</Dialog.Title>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={asset.src}
            srcSet={srcSetOf(asset)}
            sizes="100vw"
            width={width}
            height={height}
            alt={asset.alt}
            draggable={false}
            className="block h-auto min-h-0 w-auto max-w-full shrink object-contain"
          />
          {caption && <p className="m-0 max-w-[640px] shrink-0 font-serif text-base leading-snug text-ink-muted">{caption}</p>}
          <Dialog.Close
            data-magnetic="light"
            data-cursor-label="Cerrar"
            className={`absolute font-sans ${BAR_TOP} ${BAR_RIGHT} ${BAR_CONTROL}`}
          >
            Cerrar
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
