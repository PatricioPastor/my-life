"use client"

import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from "react"
import { focusedByKeyboard } from "@/shared/lib/focus-visible"
import { orbClear } from "./orb-cover"
import { createOrbMotion, orbMetrics, type OrbFrame, type OrbMotion } from "./orb-motion"
import type { Point, Rect } from "./orb-path"
import { orbReach, orbTagLayout, tagCopies, type OrbTagLayout } from "./orb-tag"
import { isSummonKeyEvent, summonBlocked } from "./orb-summon"

/** The cursor id the journey reads to know the orb is captured. */
export const ORB_CURSOR_ID = "memory-orb"
/** What the orb says when a click takes the visitor into the memories. */
export const ORB_LABEL = "Agregar recuerdo"
export const ORB_CONTEXT = "Deja un recuerdo en este universo. Pulsa R para llamarlo."
const DESCRIPTION_ID = "memory-orb-description"

// Every visit paints the same wander. Fixed, so a path that is checked once is checked for good.
export const ORB_SEED = 2026
// How far apart the red and blue falloffs of the glow sit, as a share of its radius.
const FRINGE = 0.06
// Under reduced motion the sky has no frame loop, so the orb repaints it on this slow clock instead. A slow
// device (software GL) is given breathing room: the wait is never less than a few times what the last repaint cost.
const REDUCED_TICK_MS = 250
const REDUCED_IDLE_SHARE = 4

/** The glow as the sky paints it (CSS px from the top-left of the sky where it rests, y down). */
export interface OrbGlow {
  x: number
  y: number
  radius: number
  energy: number
  color: readonly [number, number, number]
  fringe: number
  /** 0 floating as a glow, 1 fully grown into the window onto the memories dimension. */
  peek: number
  /** The lens sphere's radius in CSS px. */
  lens: number
}

/** The slice of the sky the orb talks to; the halftone sky's handle satisfies it. */
export interface OrbSky {
  orb: (glow: OrbGlow | null) => void
  pulse?: (x: number, y: number) => void
  aim?: (x: number, y: number) => void
}

/** A sky that can be moved under the screen, and what stays put on it. Keep it referentially stable. */
export interface OrbSkyView {
  /** How far the sky has been moved, in CSS px, y down. */
  offset: () => Point
  /** The world comes round every so many px. */
  world: () => Point
  /** How far from its resting place something at `at` is drawn: at its copy nearest to the view. */
  offsetOf: (at: Point) => Point
  /** Called whenever that changes. Returns the way to stop listening. */
  subscribe: (listener: () => void) => () => void
  /** The controls the orb steps back under. */
  controls: (width: number, height: number) => readonly Rect[]
  /** The keyboard reached the orb, which may be out of the view (0..1 fractions of the resting view, y up). */
  onReach: (at: { x: number; y: number }) => void
}

/** The layer the orb hangs on, moved by whoever draws the sky. */
export interface OrbLayer {
  /** The sky was just drawn moved by this much (CSS px, y down), and the orb goes with it. */
  place: (drawn: Point) => void
}

/** Where the orb is on the screen: its centre, the radius of its window, and how much of it shows (0 to 1). */
export interface OrbPlace extends Point {
  lens: number
  shown: number
}

const REST: Point = { x: 0, y: 0 }

export interface OrbProps {
  /** Lit and moving. When it turns false the orb fades out, then its loop stops. */
  active: boolean
  /** Whether the real button exists. Off while the portal opens, so nothing can be pressed twice. */
  interactive: boolean
  /** The magnetic cursor has captured it: it eases to a stop so it is easy to click, and it peeks. */
  held: boolean
  /** A trip is under way: it waits where it is, without peeking. */
  parked?: boolean
  sky: RefObject<OrbSky | null>
  /**
   * The boxes it must float clear of, for a viewport of this size and a sky moved by `pan` (none: where it rests). Keep it
   * referentially stable.
   */
  keepOut: (width: number, height: number, pan?: Point) => readonly Rect[]
  /** Only in a sky that can be moved. */
  view?: OrbSkyView
  /** The layer the orb hangs on: whoever draws the sky moves it along with the pan. */
  layerRef?: Ref<OrbLayer>
  /** The boxes its touch tag must not touch, read on every frame because labels move with the sky. Defaults to `keepOut`. */
  tagKeepOut?: (width: number, height: number) => readonly Rect[]
  /** Called with where the orb was (0..1 stage fractions, y up, like the facet stars). */
  onOpen: (at: { x: number; y: number }) => void
  /** Draws a plain CSS glow in the button, for a sky that has no WebGL to paint one. */
  fallbackGlow?: boolean
  /** The visitor pressed R and the orb is on its way to the cursor: once per summon. */
  onSummon?: () => void
  /** Called on every frame of the orb with where it is, for the ship to fly to it; null once it is taken down. */
  onPlace?: (at: OrbPlace | null) => void
  /** What a click will do, on the button, the cursor and the touch tag. Defaults to adding a memory. */
  label?: string
  /** The same in fewer words, for the touch tag where the whole label has no room; the name stays whole. */
  shortLabel?: string
  /** The longer explanation (Ctrl with the cursor, and the button's description). */
  context?: string
  /** The memories are closed to this visitor: the orb wears a padlock and a dashed ring, a shape and not a colour. */
  locked?: boolean
}

function place(mover: HTMLElement, frame: OrbFrame, clear: number) {
  mover.style.transform = `translate3d(${frame.x.toFixed(2)}px, ${frame.y.toFixed(2)}px, 0)`
  mover.style.setProperty("--orb", frame.hex)
  // The button is the lens at rest and grows with it, so the cursor's frame hugs the window.
  mover.style.setProperty("--orb-d", `${((2 * frame.lens) / frame.zoom).toFixed(1)}px`)
  mover.style.setProperty("--orb-zoom", frame.zoom.toFixed(3))
  const opacity = clear === 1 ? "" : clear.toFixed(2)
  if (mover.style.opacity !== opacity) mover.style.opacity = opacity
  // Gone under a control: nothing to press or to catch the cursor, but the keyboard still finds it, and brings it back.
  if (clear === 0) mover.dataset.covered = "true"
  else delete mover.dataset.covered
}

/** Puts the tag in its box, or takes it off screen when there is no room for it. */
function placeTag(mover: HTMLElement, tag: OrbTagLayout | null) {
  mover.dataset.side = tag?.side ?? "none"
  if (!tag) return
  mover.style.setProperty("--orb-tag-x", `${tag.left.toFixed(1)}px`)
  mover.style.setProperty("--orb-tag-y", `${tag.top.toFixed(1)}px`)
  mover.style.setProperty("--orb-tag-w", `${tag.width}px`)
  mover.style.setProperty("--orb-tag-h", `${tag.height}px`)
}

/**
 * The memory orb: a color-shifting glow that wanders the whole sky, with a real button riding on it.
 * The sky paints the glow (so it shares the halftone texture); this owns the motion and the hit target.
 */
export function Orb({
  active,
  interactive,
  held,
  parked = false,
  sky,
  keepOut,
  tagKeepOut,
  view,
  layerRef,
  onOpen,
  fallbackGlow = false,
  onSummon,
  onPlace,
  label = ORB_LABEL,
  shortLabel,
  context = ORB_CONTEXT,
  locked = false,
}: OrbProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const moverRef = useRef<HTMLDivElement | null>(null)
  const frameRef = useRef<OrbFrame | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const clearRef = useRef(1)
  const sizeRef = useRef({ width: 1, height: 1 })
  const touchRef = useRef({ hover: false, focus: false })
  const wakeRef = useRef<(() => void) | null>(null)
  const motionRef = useRef<OrbMotion | null>(null)
  // The cursor on the screen, from the corner of the sky's; null until it has moved (a touch-only visitor never has one).
  const pointerRef = useRef<Point | null>(null)
  const tagRef = useRef<OrbTagLayout | null>(null)
  // What the tag says right now; it only changes when the room around the orb forces the other copy.
  const [tagText, setTagText] = useState<string | null>(null)
  const live = useRef({ active, held, parked, keepOut, tagKeepOut, view, interactive, onSummon, onPlace, label, shortLabel })

  useEffect(() => {
    live.current = { active, held, parked, keepOut, tagKeepOut, view, interactive, onSummon, onPlace, label, shortLabel }
    wakeRef.current?.()
  })

  useImperativeHandle(
    layerRef,
    () => ({
      place: (drawn) => {
        const [at, { view: sky }] = [frameRef.current, live.current]
        if (!layer.current || !sky) return
        const [now, own] = [sky.offset(), at ? sky.offsetOf(at) : sky.offset()]
        const [x, y] = [drawn.x + own.x - now.x, drawn.y + own.y - now.y]
        const transform = x === 0 && y === 0 ? "" : `translate(${x}px, ${y}px)`
        if (layer.current.style.transform !== transform) layer.current.style.transform = transform
      },
    }),
    [],
  )

  // Leaving the sky (a facet, the portal) drops a summon where the orb is, so it is never stale when it returns.
  useEffect(() => {
    if (!interactive) motionRef.current?.cancelSummon()
  }, [interactive])

  // The button is removed while the portal opens, with no mouseleave or blur to say the pointer or focus left it;
  // forget them, or a stale hover would keep the orb stopped and peeking when it comes back.
  useEffect(() => {
    if (!interactive) touchRef.current = { hover: false, focus: false }
  }, [interactive])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    const motion: OrbMotion = createOrbMotion({ seed: ORB_SEED, reduced })
    motionRef.current = motion
    let raf = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let last = performance.now()
    let running = false
    let tookMs = 0
    let shown = false
    let alive = true
    let boxes: readonly Rect[] = []

    const measure = () => {
      const width = root.clientWidth || window.innerWidth
      const height = root.clientHeight || window.innerHeight
      sizeRef.current = { width, height }
      boxes = live.current.keepOut(width, height)
      motion.setViewport(width, height, boxes)
    }

    /** Puts the button and its tag on the screen for a frame of the orb, and says how much of it shows there. */
    const show = (frame: OrbFrame): number => {
      const { width, height } = sizeRef.current
      const { view: sky, label: whole, shortLabel: short, tagKeepOut: tagBoxes } = live.current
      const pan = sky?.offsetOf(frame) ?? REST
      const at = { x: frame.x + pan.x, y: frame.y + pan.y }
      // Where the sky rests, the path is clear of the controls already.
      const moved = pan.x !== 0 || pan.y !== 0
      const clear = sky && moved ? orbClear(at, frame.lens, orbMetrics(width, height).clearance, sky.controls(width, height)) : 1
      clearRef.current = clear
      live.current.onPlace?.({ ...at, lens: frame.lens, shown: clear })
      if (moverRef.current) {
        place(moverRef.current, frame, clear)
        const tag =
          clear === 0
            ? null
            : orbTagLayout({
                ...at,
                reach: orbReach(frame.lens, frame.zoom),
                width,
                height,
                copies: tagCopies(whole, short, width),
                keepOut: tagBoxes?.(width, height) ?? boxes,
                previous: tagRef.current,
              })
        tagRef.current = tag
        placeTag(moverRef.current, tag)
        if (tag) setTagText(tag.text)
      }
      return clear
    }

    const tick = () => {
      raf = 0
      timer = undefined
      if (!alive) return
      const now = performance.now()
      const dt = (now - last) / 1000
      last = now
      const startedAt = now
      const { active: on, held: isHeld, parked: isParked } = live.current
      const touch = touchRef.current
      const pan = live.current.view?.offset() ?? REST
      const { width, height } = sizeRef.current
      const frame = motion.step(dt, {
        held: isHeld || touch.hover || touch.focus,
        active: on,
        parked: isParked,
        pointer: pointerRef.current,
        // At rest these are the boxes it was planned around.
        view: pan.x === 0 && pan.y === 0 ? null : { offset: pan, world: live.current.view?.world(), keepOut: live.current.keepOut(width, height, pan) },
      })
      frameRef.current = frame
      const energy = frame.energy * show(frame)
      if (energy > 0) {
        shown = true
        sky.current?.orb({
          x: frame.x,
          y: frame.y,
          radius: frame.radius,
          energy,
          color: frame.rgb,
          fringe: FRINGE,
          peek: frame.peek,
          lens: frame.lens,
        })
      } else if (shown) {
        shown = false
        sky.current?.orb(null)
      }
      tookMs = performance.now() - startedAt
      // Once it has faded out with nothing asking for it, the loop rests until it is wanted again.
      if (!on && frame.energy <= 0) {
        running = false
        return
      }
      schedule()
    }

    function schedule() {
      // The wait is a timer, but the repaint itself rides a frame, so a busy compositor holds it back.
      if (reduced) {
        timer = setTimeout(() => {
          raf = requestAnimationFrame(tick)
        }, Math.max(REDUCED_TICK_MS, tookMs * REDUCED_IDLE_SHARE))
      } else {
        raf = requestAnimationFrame(tick)
      }
    }

    const wake = () => {
      if (!alive || running || !live.current.active) return
      running = true
      last = performance.now()
      schedule()
    }
    wakeRef.current = wake

    measure()
    wake()
    const onPointerMove = (e: PointerEvent | MouseEvent) => {
      const box = root.getBoundingClientRect()
      pointerRef.current = { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    // R calls the orb to the cursor, on the sky only and never while typing or with a dialog open.
    const onKeyDown = (e: KeyboardEvent) => {
      const { active: on, interactive: onSky, onSummon: report } = live.current
      if (!on || !onSky || e.defaultPrevented || !isSummonKeyEvent(e) || summonBlocked(document)) return
      motion.summon()
      wake()
      report?.()
    }
    // The slow clock is too slow for a sky under a hand: the label follows each move, and the light the next tick.
    const unsubscribe = live.current.view?.subscribe(() => {
      if (reduced && running && frameRef.current) show(frameRef.current)
    })
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("keydown", onKeyDown)
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null
    ro?.observe(root)

    return () => {
      alive = false
      wakeRef.current = null
      motionRef.current = null
      unsubscribe?.()
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("keydown", onKeyDown)
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      ro?.disconnect()
      // The ref holds the sky's stable imperative handle, not a node React may swap, so reading it now is right.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      sky.current?.orb(null)
      // The latest listener on purpose: it is told the orb is gone, whoever it is by then.
      live.current.onPlace?.(null)
    }
  }, [sky])

  const open = () => {
    const frame = frameRef.current
    const { width, height } = sizeRef.current
    // The journey decides what the click does (and pulses the sky only when it opens the portal).
    onOpen(frame ? { x: frame.x / width, y: 1 - frame.y / height } : { x: 0.5, y: 0.5 })
  }

  const aimAtOrb = () => {
    const frame = frameRef.current
    const { width, height } = sizeRef.current
    if (frame) sky.current?.aim?.(frame.x / width, 1 - frame.y / height)
  }

  const reach = () => {
    const frame = frameRef.current
    const { width, height } = sizeRef.current
    if (frame) view?.onReach({ x: frame.x / width, y: 1 - frame.y / height })
  }

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0">
      <div ref={layer} data-orb-layer className="absolute inset-0">
        {interactive && (
          <div
            ref={(el) => {
              moverRef.current = el
              if (el && frameRef.current) place(el, frameRef.current, clearRef.current)
            }}
            className="orb-mover group absolute top-0 left-0"
            data-side="none"
            data-locked={locked ? "true" : undefined}
          >
            <button
              type="button"
              aria-label={label}
              aria-describedby={DESCRIPTION_ID}
              data-magnetic="strong"
              data-cursor-id={ORB_CURSOR_ID}
              data-cursor-label={label}
              data-cursor-context={context}
              className="press pointer-events-auto absolute top-0 left-0 rounded-full text-ink group-data-covered:pointer-events-none"
              style={{
                width: "var(--orb-d, 56px)",
                height: "var(--orb-d, 56px)",
                translate: "-50% -50%",
                scale: "var(--orb-zoom, 1)",
                ...(fallbackGlow
                  ? { background: "radial-gradient(closest-side, color-mix(in srgb, var(--orb) 55%, transparent), transparent)" }
                  : null),
              }}
              onClick={open}
              onMouseEnter={() => {
                touchRef.current.hover = true
              }}
              onMouseLeave={() => {
                touchRef.current.hover = false
              }}
              onFocus={(e) => {
                touchRef.current.focus = true
                aimAtOrb()
                if (view && focusedByKeyboard(e.currentTarget)) reach()
              }}
              onBlur={() => {
                touchRef.current.focus = false
              }}
            />
            {locked && (
              // A dashed ring and a padlock on the orb's shoulder: the memories are closed, whatever the colours.
              <span data-orb-lock aria-hidden="true" className="orb-lock pointer-events-none absolute top-0 left-0">
                <span className="orb-lock-ring absolute rounded-full" />
                <svg className="orb-lock-mark absolute" width="10" height="12" viewBox="0 0 10 12" fill="none">
                  <path d="M2.5 5.5V3.5a2.5 2.5 0 0 1 5 0v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                  <rect x="1" y="5.5" width="8" height="6" fill="currentColor" />
                </svg>
              </span>
            )}
            {/* Touch has no hover, so no cursor label: the orb is named on screen, wherever its label covers nothing. */}
            <span
              data-orb-tag
              aria-hidden="true"
              className="orb-tag t-label pointer-events-none text-ink [@media(hover:hover)_and_(pointer:fine)]:hidden [text-shadow:0_0_2px_#0B0613,0_0_5px_rgba(11,6,19,0.95),0_1px_14px_rgba(11,6,19,0.95)]"
            >
              {tagText === shortLabel || tagText === label ? tagText : label}
            </span>
            {/* Outside the button, so it describes it without becoming part of its name. */}
            <span id={DESCRIPTION_ID} className="sr-only">
              {context}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
