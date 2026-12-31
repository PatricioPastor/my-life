"use client"

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react"
import { createSkyRenderer, type NameReach, type SkyOrb, type SkyRenderer } from "./create-sky-renderer"
import { resolveSkyParams } from "./sky-params"
import { stillSky } from "./still-sky"
import type { SparkleAnchor } from "./sparkles"
import type { Offset } from "./world"

export interface HalftoneSkyHandle {
  /** Move the lamp and send a shock ring through the gas (0..1, y up). */
  pulse: (x: number, y: number) => void
  /** Move the lamp only (0..1, y up). */
  aim: (x: number, y: number) => void
  /** Focus an anchor by index (dims the gas, reveals the star), or null to release. */
  focus: (index: number | null) => void
  /** Hang the memory orb in the sky (CSS px, y down), or take it down with null. */
  orb: (glow: SkyOrb | null) => void
  /** Something flies through the dust, which parts and closes again; answers with the loose stars it shakes (CSS px, y down). */
  part: (from: Offset, to: Offset, seconds: number) => readonly Offset[]
  /** A small shock ring from a point of the screen (CSS px, y down). */
  ring: (at: Offset) => void
  /** Say that `pan` gives another answer now. While the sky animates it reads it anyway, and this costs nothing. */
  moved: () => void
}

export interface HalftoneSkyProps {
  ref?: Ref<HalftoneSkyHandle>
  pixel?: number
  /** Facet star positions the bright sparkles hang on. */
  anchors?: readonly SparkleAnchor[]
  /** How far its name goes to each side of each of those stars (CSS px), read on every frame: the gas makes room for it. */
  names?: () => readonly NameReach[]
  /** Pause painting (the loop idles) while another screen covers the sky. */
  hidden?: boolean
  /** Whether a click on open sky hangs a sparkle. */
  allowSparkles?: boolean
  /**
   * How far the sky has been moved (CSS px, y down), read on every frame. Without it the sky never moves. Keep it given
   * or not for the life of the sky.
   */
  pan?: () => Offset
  /** Parallax offset in CSS px, for a label layer that should ride with the sparkles, and the pan as it was drawn. */
  onLayerShift?: (x: number, y: number, pan: Offset) => void
  /** The sky stepped down (or back up) to keep its pace on a slow device; 0 is its full look. */
  onQuality?: (level: number) => void
  /** Called once if WebGL2 or the shader is unavailable and the sky falls back to a still image. */
  onUnavailable?: () => void
  /** Called once when there is a sky to show: its first frame is drawn, or it fell back to the image. */
  onReady?: () => void
  className?: string
  /** Overlays (labels, stars) rendered inside the stage so their pointer events reach the sky. */
  children?: ReactNode
}

const NO_ANCHORS: readonly SparkleAnchor[] = []

export function HalftoneSky({
  ref,
  pixel,
  anchors = NO_ANCHORS,
  names,
  hidden = false,
  allowSparkles = true,
  pan,
  onLayerShift,
  onQuality,
  onUnavailable,
  onReady,
  className,
  children,
}: HalftoneSkyProps) {
  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<SkyRenderer | null>(null)
  const [failed, setFailed] = useState(false)
  const failedRef = useRef(false)

  const params = useMemo(() => resolveSkyParams({ pixel }), [pixel])
  const still = useMemo(() => (failed ? stillSky() : undefined), [failed])

  // The render loop reads the latest props through this ref, so a prop change never restarts WebGL.
  const live = useRef({ params, anchors, names, hidden, allowSparkles, pan, onLayerShift, onQuality, onUnavailable, onReady })
  useEffect(() => {
    live.current = { params, anchors, names, hidden, allowSparkles, pan, onLayerShift, onQuality, onUnavailable, onReady }
  })

  useImperativeHandle(
    ref,
    () => ({
      pulse: (x, y) => rendererRef.current?.pulse(x, y),
      aim: (x, y) => rendererRef.current?.aim(x, y),
      focus: (index) => rendererRef.current?.focus(index),
      orb: (glow) => rendererRef.current?.orb(glow),
      part: (from, to, seconds) => rendererRef.current?.part(from, to, seconds) ?? [],
      ring: (at) => rendererRef.current?.ring(at),
      moved: () => {
        if (rendererRef.current && !failedRef.current) rendererRef.current.moved()
        // Nobody draws the fallback, so what hangs over it is moved here.
        else if (live.current.pan) live.current.onLayerShift?.(0, 0, live.current.pan())
      },
    }),
    [],
  )

  useEffect(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return
    const fail = () => {
      failedRef.current = true
      setFailed(true)
      live.current.onUnavailable?.()
      live.current.onReady?.()
    }
    const renderer = createSkyRenderer(canvas, stage, {
      getParams: () => live.current.params,
      getAnchors: () => live.current.anchors,
      getNames: () => live.current.names?.() ?? [],
      isHidden: () => live.current.hidden,
      canDropSparkle: () => live.current.allowSparkles,
      getPan: live.current.pan && (() => live.current.pan?.() ?? { x: 0, y: 0 }),
      onLayerShift: (x, y, moved) => live.current.onLayerShift?.(x, y, moved),
      onQuality: (level) => live.current.onQuality?.(level),
      onReady: () => live.current.onReady?.(),
      onFailed: fail,
    })
    rendererRef.current = renderer
    if (!renderer) fail()
    return () => {
      renderer?.stop()
      rendererRef.current = null
    }
  }, [])

  return (
    <div
      ref={stageRef}
      className={className ?? "relative h-full w-full clip-overflow"}
      style={{ background: params.voidColor, cursor: allowSparkles && !hidden ? "crosshair" : "default" }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 block h-full w-full"
        style={{ imageRendering: "pixelated" }}
      />
      {failed && (
        <div
          data-testid="sky-fallback"
          className="absolute inset-0"
          style={{ backgroundColor: params.voidColor, backgroundImage: still, backgroundSize: "cover", backgroundPosition: "center" }}
        />
      )}
      {children}
    </div>
  )
}
