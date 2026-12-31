import { isDoubleTap, isTap, type Tap } from "@/shared/lib/pan-physics"
import { arrowsTaken, shortcutsBlocked } from "@/shared/lib/shortcuts"
import { EDGE_STAY_MS, edgePush } from "./edge-scroll"
import type { SkyPan } from "./pan-controller"
import { foldedOffset, type Offset } from "./world"

interface PanInput {
  /** The whole screen: the wheel works over all of it. It is marked with `data-panning` while the sky moves. */
  stage: HTMLElement
  /** The sky itself, with its stars: a drag has to start on it, never on a control. */
  sky: HTMLElement
  pan: SkyPan
  /** The visitor is moving the sky: once per drag or edge, and for every step of a wheel or a key. */
  onExplore: () => void
  /** The reticle is on something that can be pressed, although the pointer itself may not be. */
  caught?: () => boolean
}

interface Press {
  id: number
  type: string
  from: { x: number; y: number }
  last: { x: number; y: number }
  lastAt: number
  dragging: boolean
}

/** A flick only coasts if the hand was still moving this recently (ms) when it let go. */
const FLICK_WINDOW_MS = 90
const LINE_PX = 16
/** While an edge moves the sky, how often it is checked that nothing opened over it. */
const LOOK_MS = 100
/** One arrow press; held down, the presses add up into one glide. */
const KEY_STEP_PX = 80
const ARROWS: Record<string, readonly [number, number]> = {
  ArrowLeft: [KEY_STEP_PX, 0],
  ArrowRight: [-KEY_STEP_PX, 0],
  ArrowUp: [0, KEY_STEP_PX],
  ArrowDown: [0, -KEY_STEP_PX],
}
/** Something that hangs over the sky and is dragged with it: the ship at rest. */
const DRAGS = "[data-drags-sky]"
const PRESSABLE = "a,button,input,textarea,select,label"

/**
 * Wires the hand, the trackpad and the keys to the pan, and runs its frames while it moves on its own and at no other
 * time. Returns the way to undo it. The listeners are on the window, on the way down: the reticle stops a press beside a
 * captured star from reaching the sky, and a drag may well start there.
 */
export function attachPan({ stage, sky, pan, onExplore, caught = () => false }: PanInput): () => void {
  let press: Press | null = null
  let lastTap: Tap | null = null
  /** From the end of a drag through the click the browser makes of it. */
  let ending: ReturnType<typeof setTimeout> | undefined
  let raf = 0
  let last = 0
  /** Where the mouse is in the outer strip, and the wait before the sky starts; null out of it. */
  let strip: { at: Offset; wait?: ReturnType<typeof setTimeout> } | null = null
  /** The mouse has been away from the edges since it came in: one that is just there, after a way back or on its way in, asks for nothing. */
  let inside = false
  let lookedAt = 0

  /** `drag` while a hand moves the sky, `edge` while the mouse at one does, `glide` while it moves by itself; the reticle reads it. */
  const mark = () => {
    const state = press?.dragging || ending !== undefined ? "drag" : pan.pushed() ? "edge" : raf ? "glide" : null
    // Written only when it changes: the reticle listens to it.
    if (state === (stage.dataset.panning ?? null)) return
    if (state) stage.dataset.panning = state
    else delete stage.dataset.panning
  }

  const tick = (now: number) => {
    raf = 0
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1)
    last = now
    if (pan.step(dt)) raf = requestAnimationFrame(tick)
    mark()
  }
  const run = () => {
    if (raf || !pan.moving()) return
    last = performance.now()
    raf = requestAnimationFrame(tick)
    mark()
  }

  /** The mouse is not in the strip any more, or may not move the sky from there. */
  const offEdge = () => {
    clearTimeout(strip?.wait)
    strip = null
    if (!pan.pushed()) return
    pan.push(null)
    mark()
  }
  /** It went out of the window: the sky does not go on without it. */
  const onGone = () => {
    if (pan.pushed()) pan.halt()
    offEdge()
    inside = false
    mark()
  }
  const pushOff = () => {
    const push = strip && pan.enabled() && !press && !caught() && !shortcutsBlocked(document) ? edgePush(strip.at, pan.size()) : null
    if (!push) return offEdge()
    const starts = !pan.pushed()
    pan.push(push)
    mark()
    if (starts) onExplore()
  }
  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons !== 0 || !pan.enabled()) {
      if (!pan.enabled()) inside = false
      return offEdge()
    }
    const { left, top } = stage.getBoundingClientRect()
    const at = { x: e.clientX - left, y: e.clientY - top }
    const near = edgePush(at, pan.size()) !== null
    if (!near) inside = true
    if (!near || !inside || !(e.target instanceof Element) || !sky.contains(e.target) || e.target.closest(PRESSABLE)) return offEdge()
    if (!strip) strip = { at, wait: setTimeout(pushOff, EDGE_STAY_MS) }
    strip.at = at
    if (pan.pushed()) pushOff()
  }
  /** A dialog the keyboard opened: what is behind it holds still. */
  const onPanned = () => {
    const now = performance.now()
    if (pan.pushed() && now - lookedAt > LOOK_MS) {
      lookedAt = now
      if (shortcutsBlocked(document)) offEdge()
    }
    run()
  }

  const letGo = (coast: boolean) => {
    const far = press?.type === "touch"
    press = null
    pan.release(coast, far)
    mark()
  }
  /** Nobody will tell that a finger came up: the window went away under it. */
  const onLost = () => {
    if (press) letGo(false)
  }
  const onHidden = () => {
    if (document.hidden) onLost()
  }

  const onDown = (e: PointerEvent) => {
    offEdge()
    if (!pan.enabled() || !(e.target instanceof Element) || !(sky.contains(e.target) || e.target.closest(DRAGS))) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    // The first finger of all is down again: the one before came up without a word.
    if (press && e.isPrimary && e.pointerType === press.type) letGo(false)
    if (press && press.id !== e.pointerId) {
      // Two fingers are the browser's own zoom.
      lastTap = null
      letGo(false)
      return
    }
    const at = { x: e.clientX, y: e.clientY }
    press = { id: e.pointerId, type: e.pointerType, from: at, last: at, lastAt: performance.now(), dragging: false }
    pan.grab()
  }

  const onMove = (e: PointerEvent) => {
    if (!press || press.id !== e.pointerId) return
    // Let go outside the window, or switched off meanwhile.
    if ((e.pointerType === "mouse" && e.buttons === 0) || !pan.enabled()) {
      letGo(false)
      return
    }
    const at = { x: e.clientX, y: e.clientY }
    const now = performance.now()
    if (!press.dragging) {
      if (isTap(at.x - press.from.x, at.y - press.from.y, press.type)) return
      press = { ...press, dragging: true, last: at, lastAt: now }
      // The star it began on took the focus with the press; it was not chosen.
      const { activeElement } = document
      if (activeElement instanceof HTMLElement && sky.contains(activeElement)) activeElement.blur()
      mark()
      onExplore()
      return
    }
    pan.drag(at.x - press.last.x, at.y - press.last.y, (now - press.lastAt) / 1000)
    press.last = at
    press.lastAt = now
  }

  const onUp = (e: PointerEvent) => {
    if (!press || press.id !== e.pointerId) return
    const was = press
    const now = performance.now()
    if (was.dragging) {
      clearTimeout(ending)
      ending = setTimeout(() => {
        ending = undefined
        mark()
      }, 0)
      lastTap = null
      letGo(e.type === "pointerup" && now - was.lastAt <= FLICK_WINDOW_MS)
      return
    }
    letGo(false)
    if (e.type !== "pointerup" || (e.target instanceof Element && e.target.closest(PRESSABLE))) {
      lastTap = null
      return
    }
    const tap: Tap = { t: now, x: e.clientX, y: e.clientY }
    if (isDoubleTap(lastTap, tap)) {
      lastTap = null
      pan.home()
    } else lastTap = tap
  }

  const onClick = (e: MouseEvent) => {
    if (ending === undefined) return
    e.preventDefault()
    e.stopPropagation()
  }

  const onWheel = (e: WheelEvent) => {
    // A pinch arrives as a wheel with ctrl held, and on a page zoomed that way two fingers already move the page.
    if (!pan.enabled() || e.defaultPrevented || e.ctrlKey || (window.visualViewport?.scale ?? 1) > 1.01) return
    // A dialog is in the stage too: its wheel is its own, and what is behind it holds still.
    if (shortcutsBlocked(document)) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? stage.clientHeight : 1
    const sideways = e.shiftKey && e.deltaX === 0
    const [dx, dy] = sideways ? [e.deltaY, 0] : [e.deltaX, e.deltaY]
    if (dx === 0 && dy === 0) return
    pan.scroll(-dx * unit, -dy * unit)
    onExplore()
  }

  const onKey = (e: KeyboardEvent) => {
    if (!pan.enabled() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
    const step = ARROWS[e.key]
    if (!step && e.key !== "Home") return
    if (shortcutsBlocked(document) || arrowsTaken(document)) return
    if (step) {
      e.preventDefault()
      pan.scroll(...step)
      onExplore()
      return
    }
    const { x, y } = foldedOffset(pan.offset(), pan.size())
    if (x === 0 && y === 0) return
    e.preventDefault()
    pan.home()
  }

  const unsubscribe = pan.subscribe(onPanned)
  window.addEventListener("pointermove", onHover, { capture: true, passive: true })
  window.addEventListener("blur", onGone)
  window.addEventListener("blur", onLost)
  document.addEventListener("visibilitychange", onHidden)
  document.documentElement.addEventListener("mouseleave", onGone)
  window.addEventListener("pointerdown", onDown, { capture: true })
  window.addEventListener("pointermove", onMove, { capture: true, passive: true })
  window.addEventListener("pointerup", onUp, { capture: true })
  window.addEventListener("pointercancel", onUp, { capture: true })
  window.addEventListener("click", onClick, { capture: true })
  window.addEventListener("keydown", onKey)
  stage.addEventListener("wheel", onWheel, { passive: false })
  return () => {
    unsubscribe()
    cancelAnimationFrame(raf)
    clearTimeout(ending)
    raf = 0
    ending = undefined
    onGone()
    letGo(false)
    window.removeEventListener("pointermove", onHover, { capture: true })
    window.removeEventListener("blur", onGone)
    window.removeEventListener("blur", onLost)
    document.removeEventListener("visibilitychange", onHidden)
    document.documentElement.removeEventListener("mouseleave", onGone)
    window.removeEventListener("pointerdown", onDown, { capture: true })
    window.removeEventListener("pointermove", onMove, { capture: true })
    window.removeEventListener("pointerup", onUp, { capture: true })
    window.removeEventListener("pointercancel", onUp, { capture: true })
    window.removeEventListener("click", onClick, { capture: true })
    window.removeEventListener("keydown", onKey)
    stage.removeEventListener("wheel", onWheel)
  }
}
