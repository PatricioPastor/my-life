"use client"

import { useEffect, useRef, useState } from "react"
import { AsciiTunnel } from "@/features/portal/ascii-tunnel"
import { useReducedMotion } from "@/features/onboarding/reader/use-reduced-motion"
import { cn } from "@/shared/lib/utils"
import { detectAcceleration, type Acceleration } from "./acceleration"
import { createPortalBuild } from "./portal-build"

export type PortalEntryProps = {
  /** "loading" while the session is unknown; "known" goes through without interaction; "none" shows the CTAs. */
  session: "loading" | "known" | "none"
  /** Called immediately on click; the parent owns the transition out. */
  onIncognito(): void
  /** The parent opens the sign-in panel over the portal. */
  onSignIn(): void
  /** Called once for "known", after a short portal beat. */
  onAutoEnter(): void
  /** The parent is crossing: the portal accelerates and the UI fades. */
  leaving?: boolean
}

/** Longest a visitor waits for an unknown session before the CTAs show. */
export const LOADING_WAIT_MS = 600
/** The portal beat a known visitor sees before going through, counted from mount. */
export const AUTO_ENTER_MS = 900
/** The light version's frame rate. */
const LIGHT_FPS = 20
/** The light version gathers fewer particles. */
const LIGHT_PARTICLES = 120

const NOTICE = "Para verlo como fue pensado, activa la aceleración por hardware de tu navegador."
const SHADOW = "[text-shadow:0_1px_10px_rgba(0,0,0,0.9)]"

/** The first screen: a portal that builds itself behind two ways in, incognito or with an account. */
export function PortalEntry({ session, onIncognito, onSignIn, onAutoEnter, leaving = false }: PortalEntryProps) {
  const reduced = useReducedMotion()
  // Checked before anything moves; null until the check answers.
  const [accel, setAccel] = useState<Acceleration | null>(null)
  const [canvasDown, setCanvasDown] = useState(false)
  const [build, setBuild] = useState<ReturnType<typeof createPortalBuild> | undefined>(undefined)
  // Once shown, the CTAs stay: a late "known" never pulls them away from under a visitor.
  const [shown, setShown] = useState(session === "none")
  if (session === "none" && !shown) setShown(true)

  const acted = useRef(false)
  const left = useRef(false)
  const entered = useRef(false)
  const mountedAt = useRef(0)

  useEffect(() => {
    if (!mountedAt.current) mountedAt.current = performance.now()
  }, [])

  // The check runs right after the first paint, so the CTAs are already on screen while it answers.
  useEffect(() => {
    const id = setTimeout(() => {
      const verdict = detectAcceleration()
      setBuild(() => createPortalBuild(Math.floor(Math.random() * 0x100000000), verdict === "light" ? LIGHT_PARTICLES : undefined))
      setAccel(verdict)
    }, 0)
    return () => clearTimeout(id)
  }, [])

  useEffect(() => {
    if (session !== "loading" || shown) return
    const id = setTimeout(() => setShown(true), LOADING_WAIT_MS)
    return () => clearTimeout(id)
  }, [session, shown])

  useEffect(() => {
    if (session !== "known" || entered.current || acted.current) return
    const wait = Math.max(0, AUTO_ENTER_MS - (performance.now() - mountedAt.current))
    const id = setTimeout(() => {
      if (entered.current || acted.current) return
      entered.current = true
      onAutoEnter()
    }, wait)
    return () => clearTimeout(id)
  }, [session, onAutoEnter])

  const incognito = () => {
    if (left.current || entered.current) return
    acted.current = true
    left.current = true
    onIncognito()
  }

  const signIn = () => {
    if (left.current || entered.current) return
    acted.current = true
    onSignIn()
  }

  const light = accel === "light" || canvasDown
  // A known visitor never sees the CTAs; one who already sees them keeps them until someone crosses.
  const ctas = shown && !leaving

  return (
    <div className="entry ui absolute inset-0 clip-overflow font-sans text-ink" data-leaving={leaving ? "true" : undefined}>
      <div data-entry-stage data-reduced={reduced ? "true" : undefined} className="entry-stage absolute inset-0">
        {accel &&
          (canvasDown ? (
            <div data-entry-fallback aria-hidden="true" className="entry-fallback absolute inset-0" />
          ) : (
            <AsciiTunnel
              state={leaving ? "granted" : "idle"}
              build={build}
              maxFps={accel === "light" ? LIGHT_FPS : undefined}
              onUnavailable={() => setCanvasDown(true)}
            />
          ))}
      </div>
      <div aria-hidden="true" className="entry-scrim pointer-events-none absolute inset-x-0 bottom-0 h-[55%]" />

      <div className="entry-ui">
        <p
          className={cn(
            "absolute top-[max(2.5rem,calc(env(safe-area-inset-top)+0.75rem))] left-[max(1.5rem,calc(env(safe-area-inset-left)+1rem))] m-0 text-xs tracking-[0.12em] text-ink-muted sm:left-12",
            SHADOW,
          )}
        >
          patriciopastor
        </p>
        {light && (
          <p
            className={cn(
              "entry-notice absolute top-[max(4.5rem,calc(env(safe-area-inset-top)+2.75rem))] left-[max(1.5rem,calc(env(safe-area-inset-left)+1rem))] m-0 max-w-[30ch] text-[11px] leading-[1.6] tracking-[0.04em] text-ink-muted sm:left-12",
              SHADOW,
            )}
          >
            {NOTICE}
          </p>
        )}

        <div
          className="entry-ctas absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 px-[max(1.5rem,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[max(11vh,calc(env(safe-area-inset-bottom)+1.5rem))]"
          data-shown={ctas ? "true" : "false"}
          inert={!ctas}
        >
          <div className="flex w-full max-w-[20rem] flex-col items-stretch gap-3 sm:max-w-none sm:w-auto sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={incognito}
              data-magnetic="light"
              data-cursor-label="Entrar"
              className="entry-primary press flex h-12 items-center justify-center gap-3 border border-signal px-6 text-xs tracking-[0.08em] text-ink"
            >
              Entrar de incógnito
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2 8h11M9 3.5L13.5 8 9 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
              </svg>
            </button>
            <button
              type="button"
              onClick={signIn}
              data-magnetic="light"
              data-cursor-label="Iniciar sesión"
              className="entry-secondary press flex h-12 items-center justify-center border border-ink-faint px-6 text-xs tracking-[0.08em] text-ink-muted"
            >
              Iniciar sesión
            </button>
          </div>
          <p className={cn("m-0 text-center text-[11px] leading-[1.6] tracking-[0.04em] text-ink-muted", SHADOW)}>
            De incógnito puedes recorrer todo, menos los recuerdos.
          </p>
        </div>
      </div>
    </div>
  )
}
