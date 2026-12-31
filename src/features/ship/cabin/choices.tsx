import { useRef, type KeyboardEvent, type ReactNode } from "react"

/** The arrows go through a group and round its ends. */
const STEPS: Record<string, (i: number, count: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowDown: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  ArrowUp: (i) => i - 1,
  Home: () => 0,
  End: (_, count) => count - 1,
}

/** Where a key goes from one of a group; null when it is not for the group, and then it goes on to whoever listens. */
export function nextOf(e: KeyboardEvent, from: number, count: number): number | null {
  const step = STEPS[e.key]
  if (!step || e.ctrlKey || e.metaKey || e.altKey) return null
  e.preventDefault()
  // The sky and the ship listen for the arrows too.
  e.nativeEvent.stopImmediatePropagation()
  return (step(from, count) + count) % count
}

interface ChoicesProps<T extends string> {
  /** What is chosen here, for who cannot see it. */
  label: string
  /** Where it goes in the cabin. */
  of: "models" | "paints" | "auras" | "trails"
  id?: string
  /** Another group is in its place: it keeps the room, and nothing of it is seen or reached. */
  away?: boolean
  ids: readonly T[]
  chosen: T
  nameOf: (id: T) => string
  /** Drawn beside the name. */
  markOf: (id: T) => ReactNode
  /** What says more about the chosen one. */
  describedBy?: string
  onChoose: (id: T) => void
}

/** One of a few, all of them in sight: the chosen one is lit and has a line. */
export function Choices<T extends string>({ label, of, id: name, away = false, ids, chosen, nameOf, markOf, describedBy, onChoose }: ChoicesProps<T>) {
  const group = useRef<HTMLDivElement>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    const next = nextOf(e, ids.indexOf(chosen), ids.length)
    if (next === null) return
    group.current?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus({ preventScroll: true })
    onChoose(ids[next])
  }
  return (
    <div
      ref={group}
      id={name}
      role="radiogroup"
      aria-label={label}
      data-of={of}
      className="cabin-choices"
      style={away ? { visibility: "hidden" } : undefined}
      onKeyDown={onKeyDown}
    >
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === chosen}
          aria-describedby={id === chosen ? describedBy : undefined}
          tabIndex={id === chosen ? 0 : -1}
          data-magnetic="light"
          className="cabin-choice press"
          onClick={() => onChoose(id)}
        >
          <span aria-hidden="true" className="cabin-mark">
            {markOf(id)}
          </span>
          <span className="cabin-word">{nameOf(id)}</span>
        </button>
      ))}
    </div>
  )
}
