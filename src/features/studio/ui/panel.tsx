"use client"

import { Dialog } from "radix-ui"
import { useRef, type ReactNode } from "react"
import { useKeyboardInset } from "@/shared/lib/use-keyboard-inset"
import { useStage } from "./stage"

interface PanelProps {
  title: string
  onClose: () => void
  /** `bar`: under the header's right end, where it was asked for. */
  place?: "center" | "bar"
  /** Where the focus goes on closing. By default, or when this gives false, back to what had it. */
  returnTo?: () => unknown
  children: ReactNode
}

/** A dialog of the studio. Mounted only while open. It opens on what has `data-first`. */
export function Panel({ title, onClose, place = "center", returnTo, children }: PanelProps) {
  const stage = useStage()
  const keyboard = useKeyboardInset()
  const before = useRef<HTMLElement | null>(null)
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal container={stage}>
        <Dialog.Overlay className="st-scrim" />
        <div className="st-room" data-place={place} style={keyboard > 0 ? { paddingBottom: keyboard } : undefined}>
          <Dialog.Content
            aria-describedby={undefined}
            className="st-panel"
            onOpenAutoFocus={(event) => {
              before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
              const first = (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[data-first]")
              if (!first) return
              event.preventDefault()
              first.focus()
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (returnTo && returnTo() !== false) return
              if (before.current?.isConnected) before.current.focus({ preventScroll: true })
            }}
          >
            <div className="st-panel-head">
              <Dialog.Title className="st-label">{title}</Dialog.Title>
              <Dialog.Close className="st-quiet" data-magnetic="light" data-cursor-label="Cerrar">
                Cerrar
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
