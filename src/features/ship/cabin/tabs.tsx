import { useRef, useSyncExternalStore, type KeyboardEvent } from "react"
import { nextOf } from "./choices"

/** What a ship is made of, in the order it is chosen. */
export const GROUPS = [
  { of: "models", label: "Nave" },
  { of: "paints", label: "Color" },
  { of: "auras", label: "Aura" },
  { of: "trails", label: "Estela" },
] as const
export type Group = (typeof GROUPS)[number]["of"]

export const tabOf = (group: Group) => `cabin-tab-${group}`
export const groupOf = (group: Group) => `cabin-${group}`

/** Where not everything fits in sight at once. The same screens as in globals.css. */
export const NARROW = "(max-width: 899px), (max-height: 759px)"
const narrow = () => (typeof matchMedia === "function" ? matchMedia(NARROW) : null)

/** Whether the cabin shows one group at a time. */
export const useTabs = () =>
  useSyncExternalStore(
    (heard) => {
      const query = narrow()
      query?.addEventListener("change", heard)
      return () => query?.removeEventListener("change", heard)
    },
    () => narrow()?.matches ?? false,
    () => false,
  )

/** One quiet line that says what is being chosen. The arrows go along it, and bring each group as they do. */
export function Tabs({ open, onOpen }: { open: Group; onOpen: (group: Group) => void }) {
  const line = useRef<HTMLDivElement>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    const next = nextOf(e, GROUPS.findIndex(({ of }) => of === open), GROUPS.length)
    if (next === null) return
    line.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus({ preventScroll: true })
    onOpen(GROUPS[next].of)
  }
  return (
    <div ref={line} role="tablist" aria-label="Qué cambiar" className="cabin-tabs" onKeyDown={onKeyDown}>
      {GROUPS.map(({ of, label }) => (
        <button
          key={of}
          type="button"
          role="tab"
          id={tabOf(of)}
          aria-selected={of === open}
          aria-controls={groupOf(of)}
          tabIndex={of === open ? 0 : -1}
          data-magnetic="light"
          className="cabin-tab press"
          onClick={() => onOpen(of)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
