import { isTap } from "@/shared/lib/pan-physics"
import { shortcutsBlocked } from "@/shared/lib/shortcuts"
import { IDLE_HELM, type Helm, type Intent, type Point } from "../flight/flight"

export interface HandOptions {
  stage: HTMLElement
  steer(intent: Partial<Omit<Intent, "pace">>): void
  letGo(): void
  /** Goes into what the ship is near; false when it is near nothing. */
  enter(): boolean
  /** The ship is going into something right now: that press is its own, not a finger's. */
  entering(): boolean
  /** The trigger: a shot, and more while it is held. */
  fire(on: boolean): void
  /** A shot toward a point of the stage. */
  shootAt(at: Point): void
  /** The visitor asked for the mouse to lead the ship. Otherwise it is the same mouse as over the sky. */
  followsMouse(): boolean
  /** The visitor did something with the ship: whatever it is on now was chosen. */
  touched(by: "keys" | "pointer"): void
}

export interface Hand {
  /** What the keys held down say right now. */
  helm(): Helm
  detach(): void
}

const AHEAD: Helm = { thrust: 1, turn: 0 }
const BACK: Helm = { thrust: -1, turn: 0 }
const LEFT: Helm = { thrust: 0, turn: -1 }
const RIGHT: Helm = { thrust: 0, turn: 1 }
const WAYS: Record<string, Helm> = {
  ArrowUp: AHEAD, KeyW: AHEAD, ArrowDown: BACK, KeyS: BACK, ArrowLeft: LEFT, KeyA: LEFT, ArrowRight: RIGHT, KeyD: RIGHT,
}
const OWN = "[data-ship-ui]"
/** A tap on one of these is for it. */
const PRESSABLE = "a, button, input, textarea, select, label, summary, [role='button']"
/** A finger down longer than this was leading the ship, not choosing what it touched. */
const TAP_MS = 260
/** The browser's click comes some ms after the finger lifts, in a task of its own. Past this it is not coming. */
const CLICK_MS = 400

/**
 * The visitor's hands on the ship, while they have it: the arrows or WASD fly it, the space bar shoots, a finger leads it
 * while it is down and shoots with a quick tap, and a mouse leads it only if they asked for that. What it uses never
 * reaches the sky or the page under it.
 */
export function attachHand({ stage, steer, letGo, enter, entering, fire, shootAt, followsMouse, touched }: HandOptions): Hand {
  const held = new Set<string>()
  let firing = false
  let press: { id: number; x: number; y: number; type: string; at: number; led: boolean; on: Element } | null = null
  /** From the end of a press through the click the browser makes of it, if it makes one, or the next press. */
  let ended: { led: boolean; clock: ReturnType<typeof setTimeout> } | null = null
  const forget = () => {
    clearTimeout(ended?.clock)
    ended = null
  }

  const helm = (): Helm => {
    if (held.size === 0) return IDLE_HELM
    const ways = [...new Set([...held].map((code) => WAYS[code]))]
    return { thrust: ways.reduce((n, way) => n + way.thrust, 0), turn: ways.reduce((n, way) => n + way.turn, 0) }
  }
  const push = () => {
    touched("keys")
    steer({ helm: helm(), target: null, brake: false })
  }
  const trigger = (on: boolean) => {
    if (on === firing) return
    firing = on
    fire(on)
  }
  const placeOf = (e: PointerEvent): Point => {
    const { left, top } = stage.getBoundingClientRect()
    return { x: e.clientX - left, y: e.clientY - top }
  }
  const lead = (e: PointerEvent) => {
    touched("pointer")
    if (held.size === 0) steer({ helm: null, target: placeOf(e), brake: false })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    // While Command is down a Mac does not tell that another key was let go.
    if (e.key === "Meta" && (held.size > 0 || firing)) drop()
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || shortcutsBlocked(document)) return
    if (e.code === "Tab") return letGo()
    if (e.code === "Escape") letGo()
    else if (WAYS[e.code]) {
      if (!held.has(e.code)) {
        held.add(e.code)
        push()
      }
    } else if (e.code === "Space") trigger(true)
    // Pressed too soon it would press the ship, which has the focus, and let go of it.
    else if (e.code !== "Enter" || !(enter() || document.activeElement?.closest(OWN))) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space" && firing) {
      // Or the button that has the focus would take it for a press.
      e.preventDefault()
      trigger(false)
    } else if (held.delete(e.code)) push()
  }
  const drop = () => {
    held.clear()
    trigger(false)
    press = null
    steer({ helm: IDLE_HELM, target: null, brake: false })
  }
  const onHidden = () => {
    if (document.hidden) drop()
  }

  const onDown = (e: PointerEvent) => {
    forget()
    if (!(e.target instanceof Element) || !stage.contains(e.target) || e.target.closest(OWN) || shortcutsBlocked(document)) return
    if (e.pointerType === "mouse" && !followsMouse()) return
    e.stopPropagation()
    if (e.pointerType === "mouse" || press) return
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, at: performance.now(), led: false, on: e.target }
    lead(e)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse" ? !followsMouse() : press?.id !== e.pointerId) return
    if (shortcutsBlocked(document) || !(e.target instanceof Node) || !stage.contains(e.target)) return
    if (press) press.led ||= !isTap(e.clientX - press.x, e.clientY - press.y, press.type)
    lead(e)
  }
  const onUp = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return
    forget()
    const { on, at } = press
    const led = press.led || performance.now() - at > TAP_MS
    ended = { led, clock: setTimeout(forget, CLICK_MS) }
    press = null
    steer({ target: null, brake: true })
    if (!led && e.type === "pointerup" && !on.closest(PRESSABLE) && !shortcutsBlocked(document)) shootAt(placeOf(e))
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
  const onLeave = () => {
    if (followsMouse()) steer({ target: null })
  }

  window.addEventListener("keydown", onKeyDown, { capture: true })
  window.addEventListener("keyup", onKeyUp, { capture: true })
  window.addEventListener("blur", drop)
  document.addEventListener("visibilitychange", onHidden)
  window.addEventListener("pointerdown", onDown, { capture: true })
  window.addEventListener("pointermove", onMove, { capture: true, passive: true })
  window.addEventListener("pointerup", onUp, { capture: true })
  window.addEventListener("pointercancel", onUp, { capture: true })
  window.addEventListener("click", onClick, { capture: true })
  document.documentElement.addEventListener("mouseleave", onLeave)
  return {
    helm,
    detach() {
      forget()
      window.removeEventListener("keydown", onKeyDown, { capture: true })
      window.removeEventListener("keyup", onKeyUp, { capture: true })
      window.removeEventListener("blur", drop)
      document.removeEventListener("visibilitychange", onHidden)
      window.removeEventListener("pointerdown", onDown, { capture: true })
      window.removeEventListener("pointermove", onMove, { capture: true })
      window.removeEventListener("pointerup", onUp, { capture: true })
      window.removeEventListener("pointercancel", onUp, { capture: true })
      window.removeEventListener("click", onClick, { capture: true })
      document.documentElement.removeEventListener("mouseleave", onLeave)
    },
  }
}
