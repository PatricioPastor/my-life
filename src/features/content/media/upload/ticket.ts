import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import type { AssetKind } from "../../document"
import { CONTENT_FOLDER, signedFormats } from "./limits"

/** One upload the server allowed: whose it is, the kind, the format and the most bytes of the file, and when it expires. */
export interface ContentTicket {
  h: string
  k: AssetKind
  f: string
  b: number
  /** The public id the server chose. */
  pid: string
  /** Unix seconds. */
  exp: number
}

// Domain separation: a memory's ticket or a share link, signed with the same secret, never passes for one of these.
const DOMAIN = "content-upload-ticket:"
const BASE64URL = /^[A-Za-z0-9_-]+$/

const mac = (encoded: string, secret: string) => createHmac("sha256", secret).update(`${DOMAIN}${encoded}`).digest()

export function signContentTicket({ h, k, f, b, pid, exp }: ContentTicket, secret: string): string {
  const encoded = Buffer.from(JSON.stringify({ h, k, f, b, pid, exp })).toString("base64url")
  return `${encoded}.${mac(encoded, secret).toString("base64url")}`
}

function isTicket(value: unknown): value is ContentTicket {
  if (typeof value !== "object" || value === null || Object.keys(value).sort().join() !== "b,exp,f,h,k,pid") return false
  const { h, k, f, b, pid, exp } = value as Record<string, unknown>
  return (
    typeof h === "string" && h !== "" &&
    typeof k === "string" && typeof f === "string" && signedFormats(k, f) !== null &&
    Number.isInteger(b) && Number.isInteger(exp) &&
    typeof pid === "string" && pid.startsWith(`${CONTENT_FOLDER}/`)
  )
}

/** The ticket of a genuine token that has not expired, or null. `now` is unix seconds. */
export function verifyContentTicket(token: string, secret: string, now: number): ContentTicket | null {
  if (typeof token !== "string") return null
  const [encoded, signature, ...rest] = token.split(".")
  if (rest.length > 0 || !BASE64URL.test(encoded) || !BASE64URL.test(signature ?? "")) return null
  const expected = mac(encoded, secret)
  const given = Buffer.from(signature, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const ticket: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"))
    return isTicket(ticket) && ticket.exp > now ? ticket : null
  } catch {
    return null
  }
}
