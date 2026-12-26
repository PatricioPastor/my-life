import type { Visitor } from "@/features/auth"
import { ORB_CONTEXT, ORB_LABEL } from "@/features/orb"

export interface StarCopy {
  /** What a click will do: the star's accessible name and its label on screen. */
  label: string
  /** The words of `label` a phone has room for. */
  short?: string
  context: string
  locked: boolean
}

/** What the memory star says it will do, for each visitor: go in, ask to sign in, or say why it stays closed. */
export function starCopy(visitor: Visitor): StarCopy {
  switch (visitor.status) {
    case "approved":
      return { label: ORB_LABEL, context: ORB_CONTEXT, locked: false }
    case "pending":
      return {
        label: "Tu cuenta espera aprobación",
        short: "Espera aprobación",
        context: "Los recuerdos se abren cuando apruebe tu cuenta. Pulsa R para llamarlo.",
        locked: true,
      }
    case "rejected":
      return {
        label: "Sin acceso a los recuerdos",
        short: "Sin acceso",
        context: "Esta cuenta no tiene acceso a los recuerdos.",
        locked: true,
      }
    default:
      return {
        label: "Inicia sesión para ver los recuerdos",
        short: "Inicia sesión",
        context: "Los recuerdos son para quienes conozco. Pulsa R para llamarlo.",
        locked: true,
      }
  }
}
