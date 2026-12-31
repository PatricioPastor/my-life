"use client"

import { Fragment, useImperativeHandle, useRef, useSyncExternalStore, type Ref, type RefObject } from "react"
import type { HalftoneSkyHandle, Offset, Size } from "@/features/sky"
import { foldedOffset, offsetOfPlace } from "@/features/sky/world"
import { focusedByKeyboard } from "@/shared/lib/focus-visible"
import { starInk, type Facet } from "./content"
import { estimateLabelWidth, labelSide } from "./label-side"
import { labelBox, labelShown, labelTurned, otherSide } from "./star-label"

function subscribeResize(notify: () => void) {
  window.addEventListener("resize", notify)
  return () => window.removeEventListener("resize", notify)
}
const viewportWidth = () => window.innerWidth
// Before hydration there is no window; desktop is the safe guess (the stars only mount past the portal).
const SERVER_WIDTH = 1280

const HIT = "absolute -mt-6 -ml-6 size-12"
const LABEL_SHADOW = "[text-shadow:0_0_2px_#0B0613,0_0_5px_rgba(11,6,19,0.95),0_1px_14px_rgba(11,6,19,0.95)]"

/** A star's name, on whichever side of it fits; `ink` is the lit star's full ink or an off star's faint one. */
const labelClass = (side: "left" | "right", ink: string) =>
  `absolute top-1/2 -translate-y-1/2 text-xs ${side === "right" ? "left-11" : "right-11"} tracking-[0.08em] whitespace-nowrap name-ground ${ink} ${LABEL_SHADOW}`

const positionOf = (f: Facet) => ({ left: `${(f.x * 100).toFixed(2)}%`, top: `${((1 - f.y) * 100).toFixed(2)}%` })

/** The stars and their names, moved by the sky that draws them. */
export interface StarLayer {
  /** Puts the layer where the sky was just drawn: its parallax, and in a sky that moves how far that was, and the screen. */
  place: (parallax: Offset, pan?: Offset, size?: Size) => void
  /** Whether a star's name is on its other side right now, because the edge left it no room on its own. */
  turned: (id: string) => boolean
}

/** `left-11` and `right-11`, how far a name's near end is from the far end of its star's target. */
const LABEL_AT = "2.75rem"
const TURN_MS = 200

interface FacetStarsProps {
  facets: readonly Facet[]
  hovered: string | null
  sky: RefObject<HalftoneSkyHandle | null>
  onHover: (id: string | null) => void
  onOpen: (facet: Facet) => void
  /** The label layer; the sky moves it, so labels ride with the sparkles they name. */
  layerRef?: Ref<StarLayer>
  /** The keyboard reached this star: it may be out of the view. */
  onReach?: (facet: Facet) => void
}

export function FacetStars({ facets, hovered, sky, onHover, onOpen, layerRef, onReach }: FacetStarsProps) {
  const width = useSyncExternalStore(subscribeResize, viewportWidth, () => SERVER_WIDTH)
  const layer = useRef<HTMLDivElement>(null)
  const labels = useRef(new Map<string, HTMLSpanElement>())
  const hung = useRef(new Map<string, HTMLElement>())
  // The names the pan pushed to the other side of their star.
  const turned = useRef(new Set<string>())
  const atRest = useRef(true)

  useImperativeHandle(
    layerRef,
    () => ({
      place: (parallax, pan, size) => {
        // The whole rounds the sky has made of its world are left out: the layer is never far, however far the view went.
        const near = pan && size ? foldedOffset(pan, size) : { x: 0, y: 0 }
        if (layer.current) layer.current.style.transform = `translate(${parallax.x + near.x}px, ${parallax.y + near.y}px)`
        if (!pan || !size) return
        const moved = near.x !== 0 || near.y !== 0
        // At rest every name is as its class has it, so once they are back there is nothing to work out.
        if (!moved && atRest.current) return
        atRest.current = !moved
        for (const f of facets) {
          const [label, star] = [labels.current.get(f.id), hung.current.get(f.id)]
          if (!label || !star) continue
          // Each one hangs where its copy nearest to the view is: it changes far out of the screen.
          const at = offsetOfPlace(f, near, size)
          const round = at.x === near.x && at.y === near.y ? "" : `${at.x - near.x}px ${at.y - near.y}px`
          if (star.style.translate !== round) star.style.translate = round
          const shift = { x: parallax.x + at.x, y: parallax.y + at.y }
          const [restX, labelWidth, was] = [f.x * size.width, estimateLabelWidth(f.name), turned.current.has(f.id)]
          const home = labelSide(restX, labelWidth, size.width)
          const turns = labelTurned({ restX, panX: at.x, labelWidth, width: size.width, turned: was })
          const side = turns ? otherSide(home) : home
          if (turns !== was) {
            if (turns) turned.current.add(f.id)
            else turned.current.delete(f.id)
            label.animate?.([{ opacity: 0 }, {}], TURN_MS)
          }
          // Over its class, in the frame that moved the sky: it is never drawn on the old side of the new place.
          const [left, right] = !turns ? ["", ""] : side === "right" ? [LABEL_AT, "auto"] : ["auto", LABEL_AT]
          if (label.style.left !== left) label.style.left = left
          if (label.style.right !== right) label.style.right = right
          const shown = moved ? labelShown(labelBox(f, side, shift, size), size) : 1
          const opacity = shown === 1 ? "" : shown.toFixed(2)
          if (label.style.opacity !== opacity) label.style.opacity = opacity
        }
      },
      turned: (id) => turned.current.has(id),
    }),
    [facets],
  )

  return (
    <div className="pointer-events-none absolute inset-0">
      <div ref={layer} data-stars className="absolute inset-0">
        {facets.map((f) => {
          const side = labelSide(f.x * width, estimateLabelWidth(f.name), width)
          // An off star is only drawn: no button, nothing the cursor can capture, and hidden from assistive tech.
          if (f.off) {
            return (
              <span key={f.id} aria-hidden="true" className={`pointer-events-none ${HIT}`} style={positionOf(f)}>
                <span className={labelClass(side, "text-ink-faint")}>{f.name}</span>
              </span>
            )
          }
          const descId = `facet-${f.id}-description`
          return (
            <Fragment key={f.id}>
              <button
                ref={(el) => {
                  if (el) hung.current.set(f.id, el)
                  else hung.current.delete(f.id)
                }}
                type="button"
                className={`press pointer-events-auto ${HIT}`}
                aria-describedby={descId}
                data-magnetic="strong"
                data-cursor-id={f.id}
                data-cursor-label={f.name}
                data-cursor-context={f.description}
                style={positionOf(f)}
                onClick={() => {
                  sky.current?.pulse(f.x, f.y)
                  onOpen(f)
                }}
                onMouseEnter={() => onHover(f.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={(e) => {
                  sky.current?.aim(f.x, f.y)
                  onHover(f.id)
                  if (onReach && focusedByKeyboard(e.currentTarget)) onReach(f)
                }}
                onBlur={() => onHover(null)}
              >
                <span
                  ref={(el) => {
                    if (el) labels.current.set(f.id, el)
                    else labels.current.delete(f.id)
                  }}
                  className={labelClass(side, "text-ink")}
                  style={hovered === f.id ? { color: starInk(f.color) } : undefined}
                >
                  {f.name}
                </span>
              </button>
              {/* Outside the button, so it describes it without becoming part of its name. */}
              <span id={descId} className="sr-only">
                {f.description}
              </span>
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}
