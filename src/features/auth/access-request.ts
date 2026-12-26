import { OWNER_HANDLE } from "@/shared/site/owner"
import { normalizeUsername } from "./username"

export { OWNER_HANDLE }

export interface AccessRequest {
  href: string
  message: string
}

/** The Instagram DM a waiting account sends the owner, naming the username to approve. */
export function buildAccessRequest(username: string): AccessRequest {
  return {
    href: `https://ig.me/m/${OWNER_HANDLE}`,
    message: `¡Hola! Creé una cuenta en tu sitio con el usuario @${normalizeUsername(username)}. ¿Me la apruebas?`,
  }
}

/** Best effort: a missing or rejected clipboard resolves false and never throws. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
