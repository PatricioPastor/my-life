"use client"

import { Dialog } from "radix-ui"
import { lazy, Suspense, useState, type ComponentType } from "react"
import type { HangarProps } from "../hangar/hangar"
import type { ShipId } from "../ships/catalog"

const Failed = () => (
  <p role="alert" className="m-0 py-12 text-center font-serif text-base leading-snug text-ink">
    No se pudo cargar el hangar. Revisa tu conexión y vuelve a abrirlo.
  </p>
)
const bring = () =>
  lazy<ComponentType<HangarProps>>(() =>
    import("../hangar/hangar").then((m) => ({ default: m.Hangar })).catch(() => ({ default: Failed })),
  )

interface HangarPanelProps {
  open: boolean
  container: HTMLElement | null
  onClose: () => void
  onChoose: (id: ShipId) => void
  /** Who gets the keyboard back. */
  onClosed: () => void
}

/** The ships to choose from, over the sky. They come when it is first opened. */
export function HangarPanel({ open, container, onClose, onChoose, onClosed }: HangarPanelProps) {
  const [Hangar, setHangar] = useState(bring)
  const [was, setWas] = useState(open)
  if (open !== was) {
    setWas(open)
    // Opened again after a failure, it is asked for again; what is here already comes at once.
    if (open) setHangar(bring)
  }
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal container={container ?? undefined}>
        {/* The panel is inside what scrolls, and that is the overlay itself: it is the only thing the dialog lets the wheel move. */}
        <Dialog.Overlay className="ship-scrim ui fixed inset-0 z-[60] overflow-y-auto overscroll-contain">
          <div className="flex min-h-full items-center justify-center px-4 py-[max(1.5rem,env(safe-area-inset-top))]">
            <Dialog.Content
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                onClosed()
              }}
              onPointerDownOutside={(event) => {
                // On the scrollbar, it is scrolling and not leaving.
                const { target, clientX } = event.detail.originalEvent
                if (target instanceof HTMLElement && clientX > target.clientWidth) event.preventDefault()
              }}
              className="ship-panel relative w-full max-w-[44rem] border border-ink-faint px-6 pt-5 pb-8 font-sans text-ink outline-none sm:px-8"
            >
              <Dialog.Title className="m-0 flex h-8 items-center text-xs font-normal tracking-[0.08em] text-ink">Cambiar nave</Dialog.Title>
              <div className="mt-6 min-h-52">
                <Suspense fallback={null}>
                  <Hangar onChoose={onChoose} takeFocus />
                </Suspense>
              </div>
              <Dialog.Close
                className="press absolute top-2 right-3 flex h-11 items-center px-3 text-xs tracking-[0.08em] text-ink-muted sm:right-5"
                data-magnetic="light"
                data-cursor-label="Cerrar"
              >
                Cerrar
              </Dialog.Close>
            </Dialog.Content>
          </div>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
