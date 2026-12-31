import { focusedByKeyboard } from "@/shared/lib/focus-visible"
import { isTap } from "@/shared/lib/pan-physics"
import { shortcutsBlocked } from "@/shared/lib/shortcuts"
import { IDLE_HELM, type Helm, type Intent, type Point } from "../flight/flight"
import { helmOf, pullStick, type Stick } from "./stick"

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
  /** Where the stick under a finger is, to be drawn; null when there is none. */
  stick(at: Stick | null): void
  /** The visitor asked for the mouse to lead the ship. Otherwise it is the same mouse as over the sky. */
  followsMouse(): boolean
  /** The reticle is on something that Ctrl explains: while nothing flies the ship, Ctrl is for that. */
  explains(): boolean
  /** The visitor did something with the ship: whatever it is on now was chosen. */
  touched(by: "keys" | "pointer"): void
}

export interface Hand {
  /** What the keys held down, or the finger, say right now. */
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
/** Held with the others. */
const MODS: Record<string, "drift" | "boost"> = { ShiftLeft: "drift", ShiftRight: "drift", ControlLeft: "boost", ControlRight: "boost" }
/** A tap ahead no longer than this, another this soon after it began, and that one held for this long: it boosts (ms). */
const DASH_TAP_MS = 180
const DASH_GAP_MS = 300
const DASH_HOLD_MS = 130
/** This long after the last flight key (ms), or with the boost held for as long, they are flying: before that Ctrl+W is what it is anywhere. */
const FLYING_MS = 2500
const BOOSTING_MS = 600
const OWN = "[data-ship-ui]"
/** A tap on one of these is for it. */
const PRESSABLE = "a, button, input, textarea, select, label, summary, [role='button']"
/** The ship's own words that can be pressed, and are not the ship. */
const APART = "[data-lesson]"
/** A finger down longer than this was at the stick, not choosing what it touched. */
const TAP_MS = 260
/** The browser's click comes some ms after the finger lifts, in a task of its own. Past this it is not coming. */
const CLICK_MS = 400

interface Finger {
  /** Where it landed on the window, on what, and when. */
  x: number
  y: number
  at: number
  on: Element
  type: string
  /** It has moved: it is not a tap any more. */
  moved: boolean
  stick: Stick
}

/**
 * The visitor's hands on the ship, while they have it: the arrows or WASD fly it, with Shift it drifts and with Ctrl it
 * boosts, the space bar shoots; a finger steers from wherever it lands and shoots with a quick tap; and a mouse leads it
 * only if they asked for that. What it uses never reaches the sky or the page under it, and Tab goes round the controls as
 * ever: the one the keyboard is on is pressed with Enter and the space bar, until the ship is flown again.
 */
export function attachHand({ stage, steer, letGo, enter, entering, fire, shootAt, stick, followsMouse, explains, touched }: HandOptions): Hand {
  const held = new Set<string>()
  const mods = { drift: false, boost: false }
  let firing = false
  /** Ctrl went down for something else. */
  let lent = false
  /** The last tap ahead, and the key of the one that boosts: null until it has been held for long enough. */
  let tapped: { code: string; at: number; short: boolean } | null = null
  let dash: { code: string; clock: ReturnType<typeof setTimeout>; on: boolean } | null = null
  const fingers = new Map<number, Finger>()
  /** The finger at the stick: the first one that moves, or the one that is left. */
  let steering: number | null = null
  /** From the end of a press through the click the browser makes of it, if it makes one, or the next press. */
  let ended: { led: boolean; clock: ReturnType<typeof setTimeout> } | null = null
  const forget = () => {
    clearTimeout(ended?.clock)
    ended = null
  }

  /** The control the keyboard is on, if it is not the ship: Enter and the space bar are for it. */
  const chosen = (): HTMLElement | null => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || !stage.contains(el) || !el.matches(PRESSABLE)) return null
    return (el.closest(OWN) && !el.closest(APART)) || !focusedByKeyboard(el) ? null : el
  }

  const keyed = () => held.size > 0 || mods.drift || mods.boost
  const helm = (): Helm => {
    if (!keyed()) {
      const finger = steering === null ? undefined : fingers.get(steering)
      return (finger?.moved && helmOf(finger.stick)) || IDLE_HELM
    }
    const ways = [...new Set([...held].map((code) => WAYS[code]))]
    const boosts = mods.boost || dash?.on === true
    // By itself the boost pushes too.
    const thrust = ways.some((way) => way.thrust !== 0) ? ways.reduce((n, way) => n + way.thrust, 0) : boosts ? 1 : 0
    return { thrust, turn: ways.reduce((n, way) => n + way.turn, 0), ...(mods.drift && { drift: true }), ...(boosts && thrust > 0 && { boost: true }) }
  }
  const push = () => {
    guard()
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

  /** When the keys last flew it, and when the boost went down. */
  let flownAt = -Infinity
  let boostAt = -Infinity
  /** This W came with Ctrl from someone who was not flying: they are closing the page. */
  let closing = false
  /** Ctrl+W closes the page and nothing can stop it but this question, which is there only while both are down in flight. */
  let guarded = false
  function guard() {
    const both = mods.boost && held.has("KeyW") && !closing
    if (both === guarded) return
    guarded = both
    if (both) window.addEventListener("beforeunload", onUnload)
    else window.removeEventListener("beforeunload", onUnload)
  }
  function onUnload(e: BeforeUnloadEvent) {
    e.preventDefault()
    // The question takes the keyboard: nobody will tell that the keys were let go.
    drop()
  }

  const endDash = () => {
    clearTimeout(dash?.clock)
    dash = null
  }
  /** One more press of a key: the second of a double one ahead boosts, once it is clear that it stays. */
  function press(code: string) {
    const now = performance.now()
    if (code === "KeyW") closing = mods.boost && held.size === 0 && now - flownAt > FLYING_MS && now - boostAt < BOOSTING_MS
    held.add(code)
    flownAt = now
    if (WAYS[code] !== AHEAD) return
    const again = tapped?.code === code && tapped.short && now - tapped.at <= DASH_GAP_MS
    tapped = { code, at: now, short: false }
    if (!again) return
    const mine = { code, on: false, clock: setTimeout(() => {
      mine.on = true
      push()
    }, DASH_HOLD_MS) }
    endDash()
    dash = mine
  }
  function lift(code: string): boolean {
    if (!held.delete(code)) return false
    flownAt = performance.now()
    if (tapped?.code === code) tapped.short = performance.now() - tapped.at <= DASH_TAP_MS
    if (dash?.code === code) endDash()
    return true
  }
  /** A modifier that is not down any more, though nobody told: the browser or the system kept its end. */
  function heal(e: KeyboardEvent | PointerEvent, own?: "drift" | "boost"): boolean {
    let healed = false
    for (const [mod, down] of [["drift", e.shiftKey], ["boost", e.ctrlKey]] as const) {
      if (!mods[mod] || down || mod === own) continue
      mods[mod] = false
      healed = true
    }
    if (healed) guard()
    return healed
  }

  const onKeyDown = (e: KeyboardEvent) => {
    // While Command is down a Mac does not tell that another key was let go.
    if (e.key === "Meta" && (keyed() || firing)) drop()
    const mod = MODS[e.code]
    const healed = heal(e, mod)
    if (e.defaultPrevented || e.metaKey || e.altKey || e.isComposing || shortcutsBlocked(document)) return void (healed && push())
    if (e.code === "Enter" || e.code === "Space") {
      const control = chosen()
      if (control && (e.code === "Enter" || !control.matches("a"))) return void (healed && push())
    }
    if (mod === "boost" && !mods.boost && !keyed() && explains()) {
      lent = true
      boostAt = performance.now()
      return
    }
    if (e.code === "Escape") letGo()
    else if (mod || WAYS[e.code]) {
      if (WAYS[e.code]) {
        // Flying it again, the keys are the ship's.
        chosen()?.blur()
        if (lent && e.ctrlKey) mods.boost = true
        lent = false
      }
      if (mod ? !mods[mod] : !held.has(e.code)) {
        if (mod === "boost") boostAt = performance.now()
        if (mod) mods[mod] = true
        else press(e.code)
        push()
      } else if (healed) push()
    } else {
      if (healed) push()
      if (e.code === "Space") trigger(true)
      // Pressed too soon it would press the ship, which has the focus, and let go of it.
      else if (e.code !== "Enter" || !(enter() || document.activeElement?.closest(OWN))) return
    }
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const onKeyUp = (e: KeyboardEvent) => {
    const mod = MODS[e.code]
    let changed = heal(e, mod)
    if (mod === "boost") lent = false
    // One of the two on the keyboard may still be down.
    if (mod && mods[mod] && !(mod === "drift" ? e.shiftKey : e.ctrlKey)) {
      mods[mod] = false
      changed = true
    }
    if (e.code === "Space" && firing) {
      // Or the button that has the focus would take it for a press.
      e.preventDefault()
      trigger(false)
    } else if (lift(e.code)) changed = true
    if (changed) push()
  }
  function drop() {
    held.clear()
    mods.drift = mods.boost = lent = false
    tapped = null
    endDash()
    guard()
    trigger(false)
    letFingersGo()
    steer({ helm: IDLE_HELM, target: null, brake: false })
  }
  const onHidden = () => {
    if (document.hidden) drop()
  }
  /** After a menu of the browser no key is told. A finger that stays opens none: it is at the stick. */
  const onMenu = (e: MouseEvent) => {
    if (fingers.size > 0) e.preventDefault()
    else if (keyed() || firing) drop()
  }

  function letFingersGo() {
    fingers.clear()
    if (steering === null) return
    steering = null
    stick(null)
  }
  const say = () => {
    touched("pointer")
    if (!keyed()) steer({ helm: helm(), target: null, brake: false })
  }

  const onDown = (e: PointerEvent) => {
    forget()
    if (!(e.target instanceof Element) || !stage.contains(e.target) || shortcutsBlocked(document)) return
    const own = e.target.closest(OWN) !== null
    if (e.pointerType === "mouse") {
      if (followsMouse() && !own) e.stopPropagation()
      return
    }
    if (!own) e.stopPropagation()
    const at = placeOf(e)
    const finger: Finger = {
      x: e.clientX, y: e.clientY, at: performance.now(), on: e.target, type: e.pointerType, moved: false, stick: pullStick(at, at, false),
    }
    fingers.set(e.pointerId, finger)
    if (steering !== null) return
    steering = e.pointerId
    stick(finger.stick)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") {
      if (heal(e)) push()
      if (!followsMouse() || shortcutsBlocked(document) || !(e.target instanceof Node) || !stage.contains(e.target)) return
      touched("pointer")
      if (!keyed()) steer({ helm: null, target: placeOf(e), brake: false })
      return
    }
    const finger = fingers.get(e.pointerId)
    if (!finger) return
    if (shortcutsBlocked(document)) {
      letFingersGo()
      return say()
    }
    const late = performance.now() - finger.at > TAP_MS
    const pulled = pullStick(finger.stick.origin, placeOf(e), finger.stick.boost, { width: stage.clientWidth || Infinity, height: stage.clientHeight || Infinity })
    finger.moved ||= !isTap(e.clientX - finger.x, e.clientY - finger.y, finger.type) || (late && pulled.amount > 0)
    if (!finger.moved) return
    if (steering === null || !fingers.get(steering)?.moved) steering = e.pointerId
    if (steering !== e.pointerId) return
    finger.stick = pulled
    stick(pulled)
    say()
  }
  const onUp = (e: PointerEvent) => {
    const finger = fingers.get(e.pointerId)
    if (!finger) return
    fingers.delete(e.pointerId)
    const { on, at, moved } = finger
    const own = on.closest(OWN) !== null
    // On the ship a press is a press, however long.
    const led = moved || (!own && performance.now() - at > TAP_MS)
    if (steering === e.pointerId) {
      steering = null
      stick(null)
      forget()
      if (led || !own) ended = { led, clock: setTimeout(forget, CLICK_MS) }
      if (moved) say()
    }
    if (!led && e.type === "pointerup" && !on.closest(PRESSABLE) && !shortcutsBlocked(document)) shootAt(placeOf(e))
  }
  /**
   * The browser makes a click of a finger that steered and lifted: it chose nothing. Nor did a quick one choose the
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
  window.addEventListener("contextmenu", onMenu, { capture: true })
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
      endDash()
      held.clear()
      guard()
      letFingersGo()
      window.removeEventListener("keydown", onKeyDown, { capture: true })
      window.removeEventListener("keyup", onKeyUp, { capture: true })
      window.removeEventListener("blur", drop)
      document.removeEventListener("visibilitychange", onHidden)
      window.removeEventListener("contextmenu", onMenu, { capture: true })
      window.removeEventListener("pointerdown", onDown, { capture: true })
      window.removeEventListener("pointermove", onMove, { capture: true })
      window.removeEventListener("pointerup", onUp, { capture: true })
      window.removeEventListener("pointercancel", onUp, { capture: true })
      window.removeEventListener("click", onClick, { capture: true })
      document.documentElement.removeEventListener("mouseleave", onLeave)
    },
  }
}
