import type { Visitor } from "@/features/auth"

export interface Account {
  /** Who is here, as the cabin of the ship says it. */
  who: string | null
  alert: string | null
  /** What the session's action does: the way out for whoever is signed in, the way in for an incognito visitor. */
  action: { label: string; does: "signIn" | "signOut" } | null
}

/**
 * The visitor's session, for the cabin of the ship: the only place that says who is here. Nothing while it is unknown, so
 * it never flips from one to the other under the pointer. When the last sign-out did not go through, the session is still
 * open: that is said in place of the name, and the same action tries again.
 */
export function accountOf(visitor: Visitor, signOutFailed = false): Account {
  if (visitor.status === "loading") return { who: null, alert: null, action: null }
  if (visitor.status === "anonymous") return { who: "De incógnito", alert: null, action: { label: "Iniciar sesión", does: "signIn" } }
  return {
    who: `@${visitor.username}`,
    alert: signOutFailed ? "No se cerró la sesión." : null,
    action: { label: signOutFailed ? "Reintentar" : "Cerrar sesión", does: "signOut" },
  }
}
