"use client"

import { useEffect, useRef } from "react"
import { createTunnelRenderer, type TunnelBuild, type TunnelPalette, type TunnelRenderer } from "./create-tunnel-renderer"
import type { TunnelState } from "./tunnel-state"

interface AsciiTunnelProps {
  state: TunnelState
  /** Fixes the ring color sequence; left out, each mount (each visit) draws its own. */
  seed?: number
  /** Tints the tunnel; left out, it is the portal in the colors of the sky. Keep it referentially stable (a constant). */
  palette?: TunnelPalette
  /** Grows the portal before it lives; read once, when the canvas starts. Left out, the tunnel is there at once. */
  build?: TunnelBuild
  /** Caps the frame rate (the light version); left out, only a device that cannot keep up is capped. */
  maxFps?: number
  /** Called when no canvas can start (neither WebGL2 nor 2D), so the caller can show something else. */
  onUnavailable?: () => void
}

export function AsciiTunnel({ state, seed, palette, build, maxFps, onUnavailable }: AsciiTunnelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const bloomRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<TunnelRenderer | null>(null)

  // The loop reads the state through a getter, so a state change never restarts the canvas.
  const live = useRef({ state, build, onUnavailable })
  useEffect(() => {
    live.current = { state, build, onUnavailable }
    // A static (reduced motion) frame has no loop to notice the change, so repaint it.
    rendererRef.current?.refresh()
  }, [state, build, onUnavailable])

  useEffect(() => {
    const canvas = canvasRef.current
    const stage = canvas?.parentElement
    if (!canvas || !stage) return
    const renderer = createTunnelRenderer(canvas, stage, {
      getState: () => live.current.state,
      seed,
      bloom: bloomRef.current,
      palette,
      build: live.current.build,
      maxFps,
    })
    if (!renderer) live.current.onUnavailable?.()
    rendererRef.current = renderer
    return () => {
      renderer?.stop()
      rendererRef.current = null
    }
  }, [seed, palette, maxFps])

  return (
    <>
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 block h-full w-full" />
      {/* Only the 2D fallback shows this one: a blurred half-resolution copy of the tunnel, screen-blended over it, whose
          opacity the renderer drives. The WebGL2 painter draws the same bloom itself and leaves it out of the page. */}
      <canvas
        ref={bloomRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block h-full w-full"
        style={{ mixBlendMode: "screen", filter: "blur(10px) contrast(1.5) brightness(1.3)", opacity: 0.4 }}
      />
    </>
  )
}
