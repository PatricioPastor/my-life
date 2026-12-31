/** What the visitor flies with. */
export type By = "keys" | "touch"

export interface HandsNow {
  by: By
  /** The ship's own keys that are down, by their codes. */
  held: readonly string[]
  /** Something of theirs is down: a key of the ship, a finger or a button of the mouse. */
  busy: boolean
}

export interface Hands {
  /** The same object until it changes. */
  now(): HandsNow
  subscribe(heard: () => void): () => void
  listen(): () => void
}

const KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "Space", "Enter",
])

/** Hears the keys and the fingers before whoever flies the ship, who keeps the ones it uses: it has to be listening by then. */
export function createHands(first: By): Hands {
  let now: HandsNow = { by: first, held: [], busy: false }
  const down = new Set<number>()
  const listeners = new Set<() => void>()
  const set = (by: By, held: readonly string[]) => {
    const busy = held.length > 0 || down.size > 0
    if (by === now.by && busy === now.busy && held.length === now.held.length) return
    now = { by, held, busy }
    for (const heard of [...listeners]) heard()
  }
  const onKeyDown = ({ code }: KeyboardEvent) => {
    if (KEYS.has(code) && !now.held.includes(code)) set("keys", [...now.held, code])
  }
  const onKeyUp = ({ code }: KeyboardEvent) => {
    // A Mac tells no key that is let go while Command is down.
    if (code.startsWith("Meta")) return set(now.by, [])
    if (now.held.includes(code)) set(now.by, now.held.filter((held) => held !== code))
  }
  const onDown = ({ pointerId, pointerType }: PointerEvent) => {
    down.add(pointerId)
    set(pointerType === "mouse" ? "keys" : "touch", now.held)
  }
  const onUp = ({ pointerId }: PointerEvent) => {
    if (down.delete(pointerId)) set(now.by, now.held)
  }
  /** Let go outside the window. */
  const onMove = (event: PointerEvent) => {
    if (down.size > 0 && event.pointerType === "mouse" && event.buttons === 0) onUp(event)
  }
  const onLost = () => {
    down.clear()
    set(now.by, [])
  }
  return {
    now: () => now,
    subscribe(heard) {
      listeners.add(heard)
      return () => listeners.delete(heard)
    },
    listen() {
      const heard = [
        ["keydown", onKeyDown], ["keyup", onKeyUp], ["pointerdown", onDown], ["pointerup", onUp], ["pointercancel", onUp],
        ["pointermove", onMove], ["blur", onLost],
      ] as const
      for (const [type, does] of heard) window.addEventListener(type, does as EventListener, { capture: true })
      return () => {
        for (const [type, does] of heard) window.removeEventListener(type, does as EventListener, { capture: true })
        onLost()
      }
    },
  }
}
