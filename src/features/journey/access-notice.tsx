import { useState } from "react"
import { buildAccessRequest, copyToClipboard } from "@/features/auth"
import { track } from "@/shared/analytics"

interface AccessNoticeProps {
  /** Why the memories stay closed: an account still waiting, or one that was turned down. */
  reason: "pending" | "rejected"
  username: string
  onClose: () => void
}

const COPY = {
  pending: "Tu cuenta espera aprobación. Los recuerdos se abren cuando la apruebe.",
  rejected: "Esta cuenta no tiene acceso a los recuerdos.",
} as const

/**
 * A small, quiet line over the sky after the memory star: the account is waiting (with a way to message the owner on
 * Instagram) or has no access. It never covers the sky's controls.
 */
export function AccessNotice({ reason, username, onClose }: AccessNoticeProps) {
  const [copied, setCopied] = useState(false)
  const request = buildAccessRequest(username)

  return (
    <div className="rise pointer-events-none absolute inset-x-0 bottom-[calc(max(1.75rem,calc(env(safe-area-inset-bottom)+0.5rem))+3.5rem)] flex justify-center px-4">
      <div
        role="status"
        className="access-notice pointer-events-auto flex max-w-[26rem] items-start gap-3 border border-ink-faint py-3 pr-1 pl-4"
      >
        <div className="flex min-w-0 flex-col gap-2">
          <p className="m-0 font-serif text-base leading-snug text-ink">{COPY[reason]}</p>
          {reason === "pending" && (
            <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
              {/* The link opens the DM on its own; copying the message is best effort and never holds it back. */}
              <a
                href={request.href}
                target="_blank"
                rel="noopener noreferrer"
                data-magnetic="light"
                data-cursor-label="Escríbeme por Instagram"
                onClick={() => {
                  track("access_requested")
                  void copyToClipboard(request.message).then(setCopied)
                }}
                className="press t-label inline-flex h-11 items-center text-signal underline decoration-ink-faint underline-offset-4"
              >
                Escríbeme por Instagram
              </a>
              {copied && <span className="font-serif text-sm text-ink-muted">Mensaje copiado: pégalo en el chat.</span>}
            </p>
          )}
        </div>
        <button
          type="button"
          aria-label="Cerrar aviso"
          onClick={onClose}
          data-magnetic="light"
          data-cursor-label="Cerrar"
          className="press flex h-11 w-11 shrink-0 items-center justify-center text-ink-muted"
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
          </svg>
        </button>
      </div>
    </div>
  )
}
