import type { Visitor } from "@/features/auth"

interface AccountControlProps {
  visitor: Visitor
  onSignIn: () => void
  onSignOut: () => void
  /** The last sign-out did not go through: the session is still open, and the same button tries again. */
  signOutFailed?: boolean
}

const CONTROL = "press flex h-12 items-center px-3 text-xs tracking-[0.08em] text-ink-muted"

/**
 * Bottom-right, mirroring "Ver intro": who is signed in and the way out, or the way in for an incognito visitor.
 * Nothing while the session is still unknown, so it never flips from one to the other under the pointer.
 */
export function AccountControl({ visitor, onSignIn, onSignOut, signOutFailed = false }: AccountControlProps) {
  if (visitor.status === "loading") return null
  return (
    <div className="rise absolute right-[max(1.5rem,calc(env(safe-area-inset-right)+0.5rem))] bottom-[max(1.75rem,calc(env(safe-area-inset-bottom)+0.5rem))] flex max-w-[calc(100%-9rem)] items-center">
      {visitor.status === "anonymous" ? (
        <button type="button" onClick={onSignIn} data-magnetic="light" data-cursor-label="Iniciar sesión" className={CONTROL}>
          Iniciar sesión
        </button>
      ) : (
        <>
          {/* The username gives way first on a narrow screen: it ellipsizes, the way out never does. */}
          {signOutFailed ? (
            <span role="alert" className="min-w-0 truncate pl-3 font-serif text-sm text-ink">
              No se cerró la sesión.
            </span>
          ) : (
            <span className="min-w-0 truncate pl-3 font-serif text-sm text-ink-muted">@{visitor.username}</span>
          )}
          <button
            type="button"
            onClick={onSignOut}
            data-magnetic="light"
            data-cursor-label={signOutFailed ? "Reintentar" : "Cerrar sesión"}
            className={CONTROL}
          >
            {signOutFailed ? "Reintentar" : "Cerrar sesión"}
          </button>
        </>
      )}
    </div>
  )
}
