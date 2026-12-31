"use client"

import { Dialog } from "radix-ui"
import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import { track, type SignInSource } from "@/shared/analytics"
import { useKeyboardInset } from "@/shared/lib/use-keyboard-inset"
import { cn } from "@/shared/lib/utils"
import { signIn, signUp, type AuthError, type Visitor } from "../client/visitor-store"

export type { SignInSource }

export interface SignInPanelProps {
  open: boolean
  /** Where it was opened from; only reported to analytics. */
  source: SignInSource
  /** Escape, the close button or a click outside. The caller sets `open` to false. */
  onClose(): void
  /** Signed in or registered, whatever the approval. The caller closes the panel and decides what follows. */
  onSignedIn(visitor: Visitor): void
  /** Where the dialog mounts, so it stays inside a stage (and its magnetic cursor). Defaults to the body. */
  container?: HTMLElement | null
}

type Mode = "signIn" | "signUp"

/** Every error of the accounts port, in plain Spanish. */
export const AUTH_ERROR_COPY: Record<AuthError, string> = {
  invalid_credentials: "Usuario o contraseña incorrectos.",
  username_taken: "Ese usuario ya existe. Prueba con otro o inicia sesión.",
  invalid_username: "El usuario lleva de 3 a 30 letras, números, puntos o guiones bajos, con al menos una letra o un número.",
  weak_password: "La contraseña necesita al menos 8 caracteres.",
  rate_limited: "Demasiados intentos. Espera un momento y vuelve a probar.",
  unavailable: "Las cuentas no están disponibles ahora. Prueba más tarde.",
}

const COPY: Record<Mode, { title: string; lead: string; submit: string; busy: string; switchLead: string; switchTo: string }> = {
  signIn: {
    title: "Iniciar sesión",
    lead: "Con tu cuenta se abren los recuerdos.",
    submit: "Entrar",
    busy: "Entrando…",
    switchLead: "¿Primera vez?",
    switchTo: "Crear cuenta",
  },
  signUp: {
    title: "Crear cuenta",
    lead: "Solo un usuario y una contraseña.",
    submit: "Crear cuenta",
    busy: "Creando…",
    switchLead: "",
    switchTo: "Ya tengo cuenta",
  },
}

const APPROVAL_NOTICE =
  "Apruebo cada cuenta a mano antes de abrir los recuerdos. Usa tu usuario de Instagram, así sé quién eres."

const LABEL = "t-label text-ink-muted"
const FIELD = "field relative flex items-center gap-3 border-b border-ink-faint pb-1"
// 16 px at least: a phone never zooms into the field.
const INPUT =
  "h-11 min-w-0 grow border-0 bg-transparent p-0 font-serif text-base text-ink caret-signal outline-none placeholder:text-ink-faint sm:text-lg"

/**
 * The one way to sign in or create an account, from the portal, the memory star, the sky or the memories: a modal
 * dialog with a username and a password and nothing else. It never decides what happens after; the caller does.
 */
export function SignInPanel({ open, source, onClose, onSignedIn, container }: SignInPanelProps) {
  // The keyboard covers the lower part of a phone: the dialog leaves that much room to scroll the form above it.
  const keyboard = useKeyboardInset()
  // Whatever had the focus before (the CTA, the star, the account control) gets it back on close, when still there.
  const returnTo = useRef<HTMLElement | null>(null)

  // Once per opening.
  useEffect(() => {
    if (open) track("sign_in_opened", { source })
  }, [open, source])

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal container={container ?? undefined}>
        <Dialog.Overlay data-source={source} className="signin-scrim fixed inset-0 z-[60]" />
        <div
          className="signin ui pointer-events-none fixed inset-0 z-[61] overflow-y-auto overscroll-contain"
          style={keyboard > 0 ? { paddingBottom: keyboard } : undefined}
        >
          <div className="flex min-h-full items-center justify-center px-4 py-[max(1.5rem,env(safe-area-inset-top))] max-sm:items-start">
            <Dialog.Content
              aria-modal="true"
              onOpenAutoFocus={() => {
                returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault()
                const target = returnTo.current
                returnTo.current = null
                if (target?.isConnected) target.focus({ preventScroll: true })
              }}
              className="signin-panel pointer-events-auto relative w-full max-w-[26rem] border border-ink-faint px-6 pt-6 pb-6 font-sans text-ink sm:px-8 sm:pb-8"
            >
              {/* Mounted only while open, so every opening starts clean: sign-in mode, nothing typed. */}
              <PanelForm onSignedIn={onSignedIn} />
              {/* Its line is the title's, and its cross ends where the fields do. */}
              <Dialog.Close
                className="press absolute top-2 right-2.5 sm:right-4.5 flex h-11 items-center gap-2 px-3 text-xs tracking-[0.08em] text-ink-muted"
                data-magnetic="light"
                data-cursor-label="Cerrar"
              >
                <span>Cerrar</span>
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                </svg>
              </Dialog.Close>
            </Dialog.Content>
          </div>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function PanelForm({ onSignedIn }: { onSignedIn: (visitor: Visitor) => void }) {
  const [mode, setMode] = useState<Mode>("signIn")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AuthError | null>(null)
  // The click and the state can race (two Enter presses in one frame): the ref is the real lock.
  const inFlight = useRef(false)
  const userId = useId()
  const passId = useId()
  const errorId = useId()
  const copy = COPY[mode]

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    const result = await (mode === "signIn" ? signIn : signUp)({ username, password })
    inFlight.current = false
    setBusy(false)
    if (result.ok) {
      track(mode === "signIn" ? "sign_in_succeeded" : "sign_up_succeeded")
      onSignedIn(result.visitor)
      return
    }
    track(mode === "signIn" ? "sign_in_failed" : "sign_up_failed", { error: result.error })
    // What was typed stays, so a typo is one edit away.
    setError(result.error)
  }

  const switchMode = () => {
    setMode((m) => (m === "signIn" ? "signUp" : "signIn"))
    setError(null)
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col">
      <Dialog.Title className="t-label m-0 pr-24 text-signal">{copy.title}</Dialog.Title>
      <Dialog.Description className="m-0 mt-3 font-serif text-base leading-snug text-ink-muted">{copy.lead}</Dialog.Description>

      <label htmlFor={userId} className={cn(LABEL, "mt-7")}>
        Usuario
      </label>
      <div className={cn(FIELD, "mt-2", error && "shake")}>
        <span aria-hidden="true" className="font-display text-xl leading-none font-black text-signal">
          @
        </span>
        <input
          id={userId}
          name="username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={64}
          aria-invalid={error === "invalid_username" || error === "username_taken" || undefined}
          aria-describedby={error ? errorId : undefined}
          className={INPUT}
        />
        <span aria-hidden="true" className="bar absolute right-0 -bottom-px left-0 h-px bg-signal" />
      </div>

      <label htmlFor={passId} className={cn(LABEL, "mt-6")}>
        Contraseña
      </label>
      <div className={cn(FIELD, "mt-2")}>
        <input
          id={passId}
          name="password"
          type={reveal ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "signIn" ? "current-password" : "new-password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error === "weak_password" || error === "invalid_credentials" || undefined}
          aria-describedby={error ? errorId : undefined}
          className={INPUT}
        />
        <button
          type="button"
          aria-label="Mostrar contraseña"
          aria-pressed={reveal}
          aria-controls={passId}
          onClick={() => setReveal((r) => !r)}
          className="press t-label flex h-11 shrink-0 items-center pl-3 text-ink-muted aria-pressed:text-ink aria-pressed:underline aria-pressed:underline-offset-4"
        >
          Mostrar
        </button>
        <span aria-hidden="true" className="bar absolute right-0 -bottom-px left-0 h-px bg-signal" />
      </div>

      {mode === "signUp" && (
        <p className="m-0 mt-6 border-l border-signal pl-3 font-serif text-base leading-snug text-ink">{APPROVAL_NOTICE}</p>
      )}

      <p id={errorId} role="alert" className="m-0 mt-4 min-h-6 font-serif text-base leading-snug text-signal">
        {error ? AUTH_ERROR_COPY[error] : ""}
      </p>

      <button
        type="submit"
        disabled={busy}
        data-magnetic="light"
        data-cursor-label={copy.submit}
        className="signin-submit press mt-2 flex h-12 items-center justify-center gap-3 border border-signal px-6 text-xs tracking-[0.08em] text-ink disabled:opacity-60"
      >
        {busy ? copy.busy : copy.submit}
        {!busy && (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M2 8h11M9 3.5L13.5 8 9 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
          </svg>
        )}
      </button>

      <p className="m-0 mt-5 flex flex-wrap items-center justify-center gap-x-2 font-serif text-base text-ink-muted">
        {copy.switchLead && <span>{copy.switchLead}</span>}
        <button
          type="button"
          onClick={switchMode}
          data-magnetic="light"
          data-cursor-label={copy.switchTo}
          className="press t-label inline-flex h-11 items-center px-2 text-ink underline decoration-ink-faint underline-offset-4"
        >
          {copy.switchTo}
        </button>
      </p>
    </form>
  )
}
