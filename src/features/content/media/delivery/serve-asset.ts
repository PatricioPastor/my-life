import "server-only"
import { signedUrl } from "@/features/memories/cloudinary-url"
import { parseRange, resolveRange, sliceStream, upstreamRange, type ByteRange } from "@/features/memories/serve-audio"
import type { VerifiedOwner } from "@/shared/db/verified-owner"
import { isUuid } from "../../document"
import type { ContentAsset } from "../../entry"
import { AUDIO_TRANSFORM, IMAGE_WIDTHS, imageTransform, POSTER_TRANSFORM, VIDEO_TRANSFORM } from "./transforms"

/** Finds an asset only for someone who may see it now (find-asset.ts). */
export interface AssetFinder {
  /** Through a published entry the reader may see. `handle` is null for a guest. */
  asReader(handle: string | null, id: string): Promise<ContentAsset | null>
  /** Any asset: a draft's is nobody else's. */
  asOwner(owner: VerifiedOwner, id: string): Promise<ContentAsset | null>
}

export interface ServeAssetDeps {
  /** Null for no session and for an account that is not, or is no longer, approved. */
  currentVisitor: () => Promise<{ handle: string } | null>
  currentOwner: () => Promise<VerifiedOwner | null>
  find: AssetFinder
  /** Null when a variable is missing. The secret only signs the address, which never leaves the server. */
  cloudinary: { cloudName: string; apiSecret: string } | null
  fetch: typeof fetch
  /** One short line, never with an address or a query. */
  log: (message: string) => void
}

/**
 * The most bytes of an audio or a video one response carries. A player asks for `bytes=N-` and, given less, asks for
 * what follows, so no request holds a function for a whole film.
 */
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024

/** The most Cloudinary may take to start answering. It includes making a size of a picture nobody had asked for yet. */
export const HEADERS_TIMEOUT_MS = 15_000

/** Seconds to wait before asking again while Cloudinary is still making a file. */
const RETRY_AFTER_SECONDS = 10

/** A minute at most, counting the CDN's and the browser's together (`Age`): what restricting an entry takes. */
const PUBLIC = "public, max-age=60, s-maxage=60"
const PRIVATE = "private, no-store"
/** Only our own pages embed an asset: another site can neither spend our traffic nor learn who is signed in here. */
const SAME_ORIGIN = { "Cross-Origin-Resource-Policy": "same-origin" }

const fail = (status: number, extra: Record<string, string> = {}) =>
  new Response(null, { status, headers: { "Cache-Control": PRIVATE, ...SAME_ORIGIN, ...extra } })

const discard = (response: Response) => void response.body?.cancel().catch(() => undefined)
const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown")

/** One of the files an asset is delivered as. */
interface Variant {
  resource: "image" | "video"
  transform: string
  type: string
  /** Tells this file from the asset's others, in its ETag. */
  key: string
  /** Sent by ranges, a chunk at a time. */
  ranged: boolean
}

/** What is asked for, or null for anything the reader's own addresses never say. */
function variantOf(asset: ContentAsset, query: URLSearchParams, accept: string): Variant | null {
  const asked = query.toString()
  if (asset.kind === "image") {
    const width = IMAGE_WIDTHS.find((w) => asked === `w=${w}`)
    if (!width) return null
    const webp = accept.includes("image/webp")
    const type = webp ? "image/webp" : "image/jpeg"
    return { resource: "image", transform: imageTransform(width, webp ? "webp" : "jpg"), type, key: `${width}-${webp ? "webp" : "jpg"}`, ranged: false }
  }
  if (asset.kind === "video" && asked === "poster=1") {
    return { resource: "video", transform: POSTER_TRANSFORM, type: "image/jpeg", key: "poster", ranged: false }
  }
  if (asked !== "") return null
  return asset.kind === "video"
    ? { resource: "video", transform: VIDEO_TRANSFORM, type: "video/mp4", key: "mp4", ranged: true }
    : { resource: "video", transform: AUDIO_TRANSFORM, type: "audio/mpeg", key: "mp3", ranged: true }
}

/** Asked from the least trusted up. What a guest can read is public; the session is only looked at for the rest. */
async function findFor(deps: ServeAssetDeps, id: string): Promise<{ asset: ContentAsset; isPublic: boolean } | null> {
  const open = await deps.find.asReader(null, id)
  if (open) return { asset: open, isPublic: true }
  const visitor = await deps.currentVisitor()
  if (!visitor) return null
  const restricted = await deps.find.asReader(visitor.handle, id)
  if (restricted) return { asset: restricted, isPublic: false }
  const owner = await deps.currentOwner()
  const draft = owner && (await deps.find.asOwner(owner, id))
  return draft && { asset: draft, isPublic: false }
}

const clamp = (range: ByteRange): ByteRange =>
  "suffix" in range
    ? { suffix: Math.min(range.suffix, MAX_CHUNK_BYTES) }
    : { start: range.start, end: Math.min(range.end ?? Number.POSITIVE_INFINITY, range.start + MAX_CHUNK_BYTES - 1) }

/**
 * An asset of an entry, brought from Cloudinary and sent on under our own address. Every request decides again who may
 * have it, so an address copied from an entry stops working when the entry is restricted, archived or unpublished, or
 * when the account stops being approved. A refusal is the same 404 as an asset that does not exist.
 *
 * An audio and a video go out by ranges, `MAX_CHUNK_BYTES` at a time. Neither the signed address nor any header of
 * Cloudinary's reaches the browser.
 */
export async function serveAssetWith(deps: ServeAssetDeps, input: { id: string; request: Request }): Promise<Response> {
  const { id, request } = input
  if (!isUuid(id)) return fail(404)
  let found: Awaited<ReturnType<typeof findFor>>
  try {
    found = await findFor(deps, id)
  } catch (error) {
    // The name only: messages from the database layer can carry connection details and parameters.
    deps.log(`Reading an asset failed (${nameOf(error)}).`)
    return fail(503)
  }
  const variant = found && variantOf(found.asset, new URL(request.url).searchParams, request.headers.get("accept") ?? "")
  if (!found || !variant) return fail(404)
  if (!deps.cloudinary) {
    deps.log("Cloudinary is not configured.")
    return fail(503)
  }

  const etag = `"${id}-${variant.key}"`
  const headers = new Headers({ "Cache-Control": found.isPublic ? PUBLIC : PRIVATE, ...SAME_ORIGIN })
  if (found.isPublic) headers.set("ETag", etag)
  if (found.asset.kind === "image") headers.set("Vary", "Accept")
  // A file never changes under its id, so whoever has it has the right one.
  const held = (request.headers.get("if-none-match") ?? "").split(",").map((tag) => tag.trim().replace(/^W\//, ""))
  if (found.isPublic && held.includes(etag)) return new Response(null, { status: 304, headers })
  headers.set("Content-Type", variant.type)

  let range: ByteRange | null = null
  let whole = false
  if (variant.ranged) {
    const resumes = request.headers.get("if-range")
    range = resumes === null || resumes === etag ? parseRange(request.headers.get("range")) : null
    whole = range === null
    range = clamp(range ?? { start: 0, end: null })
    headers.set("Accept-Ranges", "bytes")
  }

  const kind = NAMES[found.asset.kind]
  const late = new AbortController()
  const timer = setTimeout(() => late.abort(), HEADERS_TIMEOUT_MS)
  try {
    const url = signedUrl(variant.resource, deps.cloudinary.cloudName, found.asset.publicId, variant.transform, deps.cloudinary.apiSecret)
    const signal = AbortSignal.any([request.signal, late.signal])
    const upstream = await deps.fetch(url, { headers: range ? { Range: upstreamRange(range) } : {}, signal, cache: "no-store" })
    // Only for the headers: a long film may take as long as it needs.
    clearTimeout(timer)
    return await answer(deps, kind, upstream, headers, range, whole)
  } catch (error) {
    // The browser left: nobody is there to answer, and nothing went wrong.
    if (request.signal.aborted) return fail(499)
    if (late.signal.aborted) {
      deps.log(`Cloudinary did not answer in time for ${kind}.`)
      return fail(504)
    }
    // The name only: the message could carry the signed address.
    deps.log(`Fetching an asset from Cloudinary failed (${nameOf(error)}).`)
    return fail(502)
  } finally {
    clearTimeout(timer)
  }
}

const NAMES = { image: "an image", video: "a video", audio: "an audio" } as const

async function answer(deps: ServeAssetDeps, kind: string, upstream: Response, headers: Headers, range: ByteRange | null, whole: boolean): Promise<Response> {
  if (upstream.status === 423 || /pending|too large to process|processing/i.test(upstream.headers.get("x-cld-error") ?? "")) {
    discard(upstream)
    deps.log(`Cloudinary is still making ${kind} (${upstream.status}).`)
    return fail(503, { "Retry-After": String(RETRY_AFTER_SECONDS), "X-Asset-State": "processing" })
  }
  if (upstream.status === 416) {
    discard(upstream)
    const total = /\/(\d+)$/.exec(upstream.headers.get("content-range") ?? "")?.[1]
    return fail(416, total ? { "Content-Range": `bytes */${total}` } : {})
  }
  if (!upstream.ok) {
    discard(upstream)
    if (upstream.status === 404) return fail(404)
    deps.log(`Cloudinary answered ${upstream.status} for an asset.`)
    return fail(502)
  }

  const length = upstream.headers.get("content-length")
  if (upstream.status === 206) {
    const [, end, total] = /^bytes 0-(\d+)\/(\d+)$/.exec(upstream.headers.get("content-range") ?? "") ?? []
    if (length) headers.set("Content-Length", length)
    // Nobody asked for a range and this is all of it: a plain answer.
    if (whole && total !== undefined && Number(end) === Number(total) - 1) return new Response(upstream.body, { status: 200, headers })
    headers.set("Content-Range", upstream.headers.get("content-range") ?? "")
    return new Response(upstream.body, { status: 206, headers })
  }

  const total = Number(length)
  if (range && upstream.body && Number.isInteger(total) && total > 0) {
    // Cloudinary sent everything although a range was asked for: it is cut here.
    const part = resolveRange(range, total)
    if (!part) {
      discard(upstream)
      return fail(416, { "Content-Range": `bytes */${total}` })
    }
    const size = part.end - part.start + 1
    if (!whole || size < total) headers.set("Content-Range", `bytes ${part.start}-${part.end}/${total}`)
    headers.set("Content-Length", String(size))
    return new Response(sliceStream(upstream.body, part.start, size), { status: headers.has("Content-Range") ? 206 : 200, headers })
  }
  if (range && upstream.body) return answerUnmeasured(deps, upstream.body, headers, range, whole)
  if (length) headers.set("Content-Length", length)
  return new Response(upstream.body, { status: 200, headers })
}

/**
 * Cloudinary sent everything, although a range was asked for, and did not say how much that is. One chunk is read before
 * answering, since a range has to say where it ends; the rest is not read.
 */
async function answerUnmeasured(deps: ServeAssetDeps, body: ReadableStream<Uint8Array>, headers: Headers, range: ByteRange, whole: boolean): Promise<Response> {
  if ("suffix" in range) {
    // The end of it is only known after reading it all.
    void body.cancel().catch(() => undefined)
    deps.log("Cloudinary sent an asset without its size, and its end was asked for.")
    return fail(502)
  }
  const { start } = range
  const most = range.end! - start + 1
  const part = new Uint8Array(await new Response(sliceStream(body, start, most)).arrayBuffer())
  // Fewer than there was room for: it ends there, or before.
  const ended = part.length < most
  if (part.length === 0) return fail(416)
  headers.set("Content-Length", String(part.length))
  if (whole && ended) return new Response(part, { status: 200, headers })
  headers.set("Content-Range", `bytes ${start}-${start + part.length - 1}/${ended ? start + part.length : "*"}`)
  return new Response(part, { status: 206, headers })
}
