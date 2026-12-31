/** Whether the visitor has pressed anything yet: a browser lets no sound start before, and complains if it is asked to. */
export interface Gesture {
  made(): boolean
  /** They have just pressed something. */
  mark(): void
  subscribe(heard: () => void): () => void
  /** Listens for the first one. Returns the way to stop. */
  listen(): () => void
}

/** Keys that a browser does not take for a gesture. */
const NOT_ONE = ["Escape", "Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"]
const TYPES = ["keydown", "pointerdown", "pointerup"] as const

export function createGesture(): Gesture {
  let made = false
  const listeners = new Set<() => void>()
  const mark = () => {
    if (made) return
    made = true
    for (const heard of [...listeners]) heard()
  }
  return {
    made: () => made,
    mark,
    subscribe(heard) {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    listen() {
      const on = (event: Event) => {
        if (event instanceof KeyboardEvent && NOT_ONE.includes(event.key)) return
        // A finger is one as it lifts, and a mouse as it presses.
        if (event instanceof PointerEvent && (event.type === "pointerdown") !== (event.pointerType === "mouse")) return
        if (navigator.userActivation?.hasBeenActive === false) return
        stop()
        mark()
      }
      const stop = () => {
        for (const type of TYPES) window.removeEventListener(type, on, { capture: true })
      }
      for (const type of TYPES) window.addEventListener(type, on, { capture: true })
      return stop
    },
  }
}
