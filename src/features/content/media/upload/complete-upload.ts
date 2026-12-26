import "server-only"
import { isCleanText, type AssetKind } from "../../document"
import type { ContentAsset, NewContentAsset, ReaderAsset } from "../../entry"
import { ALT_CHARS, isStoredAs, LENGTH_TOLERANCE_MS, UPLOAD_LIMITS } from "./limits"
import { verifyContentTicket, type ContentTicket } from "./ticket"
import type { CompleteUploadInput, CompleteUploadResult } from "./upload-view"

/** A file as Cloudinary describes it. */
export interface StoredUpload {
  publicId: string
  resourceType: string
  type: string
  format: string
  bytes: number
  width: number | null
  height: number | null
  durationSeconds: number | null
  /** It has no picture. */
  isAudio: boolean
}

export interface CompleteUploadDeps {
  /** The owner's, already verified. */
  handle: string
  ticketSecret: string | null
  now: () => number
  describe: (kind: AssetKind, publicId: string) => Promise<StoredUpload | null>
  destroy: (kind: AssetKind, publicId: string) => Promise<void>
  findByPublicId: (publicId: string) => Promise<ContentAsset | null>
  create: (asset: NewContentAsset) => Promise<ContentAsset>
  /** One short line, never with an address or what the provider said. */
  log: (message: string) => void
}

export const isAltText = (alt: unknown): alt is string =>
  typeof alt === "string" && alt.length <= ALT_CHARS && isCleanText(alt) && !/[\t\n]/.test(alt)

const positive = (value: number | null) => value !== null && Number.isInteger(value) && value > 0

type Verified =
  | { ok: true; measures: Pick<NewContentAsset, "format" | "bytes" | "width" | "height" | "durationMs"> }
  | { ok: false; error: "missing" | "type" | "too_large" | "too_long" }

/** Whether a stored file is the one the ticket allowed. Pure; every measure it gives comes from Cloudinary. */
function verifyUpload(info: StoredUpload | null, { k: kind, f: format, b: bytes, pid }: ContentTicket): Verified {
  if (!info || info.publicId !== pid) return { ok: false, error: "missing" }
  const wrong = { ok: false, error: "type" } as const
  if (info.resourceType !== (kind === "image" ? "image" : "video") || info.type !== "authenticated") return wrong
  if (!isStoredAs(kind, format, info.format) || (kind === "audio") !== info.isAudio) return wrong
  if (info.bytes > bytes || info.bytes > UPLOAD_LIMITS[kind].bytes) return { ok: false, error: "too_large" }
  if (kind !== "audio" && !(positive(info.width) && positive(info.height))) return wrong

  let durationMs: number | null = null
  if (kind !== "image") {
    durationMs = Math.round((info.durationSeconds ?? 0) * 1000)
    if (!(durationMs > 0)) return wrong
    if (durationMs > UPLOAD_LIMITS[kind].ms + LENGTH_TOLERANCE_MS) return { ok: false, error: "too_long" }
  }
  const size = kind === "audio" ? { width: null, height: null } : { width: info.width, height: info.height }
  return { ok: true, measures: { format: info.format.toLowerCase(), bytes: info.bytes, ...size, durationMs } }
}

const toReader = ({ id, kind, width, height, durationMs, alt, caption }: ContentAsset): ReaderAsset => ({ id, kind, width, height, durationMs, alt, caption })

/**
 * Records a file the owner's browser has sent to Cloudinary. Nothing the browser says about it counts: the ticket says
 * which file it is, and Cloudinary what it turned out to be. One that does not match is deleted there. Asked twice, it
 * gives the same asset, even once the ticket's time has passed: the first answer may have been lost. Throws when
 * Cloudinary or the database cannot answer, leaving the file to be tried again.
 */
export async function completeUploadWith(deps: CompleteUploadDeps, input: CompleteUploadInput): Promise<CompleteUploadResult> {
  if (!deps.ticketSecret) return { ok: false, error: "unavailable" }
  const ticket = verifyContentTicket(input?.ticket, deps.ticketSecret)
  if (!ticket || ticket.h !== deps.handle) return { ok: false, error: "ticket" }
  const known = await deps.findByPublicId(ticket.pid)
  if (known) return { ok: true, asset: toReader(known) }
  if (ticket.exp <= deps.now() / 1000) return { ok: false, error: "ticket" }

  const alt = input.alt
  if (!isAltText(alt) || (ticket.k === "image" && alt.trim() === "")) return { ok: false, error: "alt" }

  const verified = verifyUpload(await deps.describe(ticket.k, ticket.pid), ticket)
  if (!verified.ok) {
    // Best effort: what is reported matters more than a clean-up that also failed.
    if (verified.error !== "missing") {
      await deps.destroy(ticket.k, ticket.pid).catch((error: unknown) => {
        deps.log(`a refused ${ticket.k} could not be deleted from Cloudinary (${error instanceof Error ? error.name : "unknown error"})`)
      })
    }
    return verified
  }
  try {
    const asset = await deps.create({ kind: ticket.k, publicId: ticket.pid, ...verified.measures, alt: alt.trim(), caption: "" })
    return { ok: true, asset: toReader(asset) }
  } catch (error) {
    // P2002: the same file was recorded a moment ago, by the same request sent twice.
    const twin = (error as { code?: unknown } | null)?.code === "P2002" ? await deps.findByPublicId(ticket.pid) : null
    if (!twin) throw error
    return { ok: true, asset: toReader(twin) }
  }
}
