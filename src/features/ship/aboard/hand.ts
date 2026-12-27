import { isTap } from "@/shared/lib/pan-physics"
import { shortcutsBlocked } from "@/shared/lib/shortcuts"
import type { Intent } from "../flight/flight"

export interface HandOptions {
  stage: HTMLElement
  steer(intent: Partial<Omit<Intent, "pace">>): void
  letGo(): void
  /** Goes into what the ship is near; false when it is near nothing. */
  enter(): boolean
  /** The ship is going into something right now: that press is its own, not a finger's. */
  entering(): boolean
  /** The visitor did something with the ship: whatever it is on now was chosen. */
  touched(by: "keys" | "pointer"): void
}

const WAYS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
}
const OWN = "[data-ship-ui]"
/** A finger down longer than this was leading the ship, not choosing what it touched. */
const TAP_MS = 260
/** The browser's click comes some ms after the finger lifts, in a task of its own. Past this it is not coming. */
const CLICK_MS = 400

/**
 * The visitor's hands on the ship, while they have it: a mouse leads just by moving, a finger while it is down, and the
 * arrows or WASD push. What it uses never reaches the sky or the page under it. Returns the way to undo it.
 */
export function attachHand({ stage, steer, letGo, enter, entering, touched }: HandOptions): () => void {
  const held = new Set<string>()
  let braking = false
  let press: { id: number; x: number; y: number; type: string; at: number; led: boolean } | null = null
  /** From the end of a press through the click the browser makes of it, if it makes one, or the next press. */
  let ended: { led: boolean; clock: ReturnType<typeof setTimeout> } | null = null
  const forget = () => {
    clearTimeout(ended?.clock)
    ended = null
  }

  const push = () => {
    let [x, y] = [0, 0]
    for (const code of held) {
      x += WAYS[code][0]
      y += WAYS[code][1]
    }
    const length = Math.hypot(x, y)
    touched("keys")
    steer({ move: length > 0 ? { x: x / length, y: y / length } : null, target: null, brake: braking })
  }
  const lead = (e: PointerEvent) => {
    const { left, top } = stage.getBoundingClientRect()
    touched("pointer")
    if (held.size === 0) steer({ move: null, target: { x: e.clientX - left, y: e.clientY - top }, brake: braking })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || shortcutsBlocked(document)) return
    if (e.code === "Tab") return letGo()
    if (e.code === "Escape") letGo()
    else if (WAYS[e.code]) {
      if (!held.has(e.code)) {
        held.add(e.code)
        push()
      }
    } else if (e.code === "Space") {
      braking = true
      push()
    } else if (e.code !== "Enter" || !enter()) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space" && braking) {
      braking = false
      // Or the button that has the focus would take it for a press.
      e.preventDefault()
      push()
    } else if (held.delete(e.code)) push()
  }
  const drop = () => {
    held.clear()
    braking = false
    press = null
    steer({ move: null, target: null, brake: false })
  }

  const onDown = (e: PointerEvent) => {
    forget()
    if (!(e.target instanceof Element) || !stage.contains(e.target) || e.target.closest(OWN) || shortcutsBlocked(document)) return
    e.stopPropagation()
    if (e.pointerType === "mouse" || press) return
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, at: performance.now(), led: false }
    lead(e)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" && press?.id !== e.pointerId) return
    if (shortcutsBlocked(document) || !(e.target instanceof Node) || !stage.contains(e.target)) return
    if (press) press.led ||= !isTap(e.clientX - press.x, e.clientY - press.y, press.type)
    lead(e)
  }
  const onUp = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return
    forget()
    ended = { led: press.led || performance.now() - press.at > TAP_MS, clock: setTimeout(forget, CLICK_MS) }
    press = null
    steer({ target: null, brake: true })
  }
  /**
   * The browser makes a click of a finger that led the ship and lifted: it chose nothing. Nor did a quick one choose the
   * ship, if it began anywhere else and the ship came under it.
   */
  const onClick = (e: MouseEvent) => {
    if (!ended || entering()) return
    const { led } = ended
    forget()
    if (!led && !(e.target instanceof Element && e.target.closest(OWN))) return
    e.preventDefault()
    e.stopPropagation()
  }
  const onLeave = () => steer({ target: null })

  window.addEventListener("keydown", onKeyDown, { capture: true })
  window.addEventListener("keyup", onKeyUp, { capture: true })
  window.addEventListener("blur", drop)
  window.addEventListener("pointerdown", onDown, { capture: true })
  window.addEventListener("pointermove", onMove, { capture: true, passive: true })
  window.addEventListener("pointerup", onUp, { capture: true })
  window.addEventListener("pointercancel", onUp, { capture: true })
  window.addEventListener("click", onClick, { capture: true })
  document.documentElement.addEventListener("mouseleave", onLeave)
  return () => {
    forget()
    window.removeEventListener("keydown", onKeyDown, { capture: true })
    window.removeEventListener("keyup", onKeyUp, { capture: true })
    window.removeEventListener("blur", drop)
    window.removeEventListener("pointerdown", onDown, { capture: true })
    window.removeEventListener("pointermove", onMove, { capture: true })
    window.removeEventListener("pointerup", onUp, { capture: true })
    window.removeEventListener("pointercancel", onUp, { capture: true })
    window.removeEventListener("click", onClick, { capture: true })
    document.documentElement.removeEventListener("mouseleave", onLeave)
  }
}
