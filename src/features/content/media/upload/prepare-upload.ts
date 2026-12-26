import "server-only"
import type { CloudinaryConfig } from "@/features/memories/cloudinary-admin-assets"
import { signCloudinaryParams } from "@/features/memories/cloudinary-signature"
import { EAGER_TRANSFORMS } from "../delivery/transforms"
import { CONTENT_FOLDER, signedFormats, UPLOAD_LIMITS } from "./limits"
import { signContentTicket } from "./ticket"
import type { PrepareUploadResult, UploadRequest } from "./upload-view"

export interface PrepareUploadDeps {
  /** The owner's, already verified. */
  handle: string
  /** Null when a variable is missing. */
  cloudinary: CloudinaryConfig | null
  ticketSecret: string | null
  now: () => number
  newId: () => string
}

/**
 * How long the ticket can record the file. Cloudinary honours the signature that goes with it for an hour, and a file
 * that started within it can take longer to arrive, or wait for a connection to be recorded.
 */
export const COMPLETION_SECONDS = 24 * 60 * 60

/**
 * Lets the owner's browser send one file straight to Cloudinary. The server picks the public id and signs it with
 * everything else the upload carries, so the browser can change none of it, and gives a ticket for this kind, format and
 * size that `completeUploadWith` asks back. The API secret never leaves the server.
 */
export function prepareUploadWith(deps: PrepareUploadDeps, input: UploadRequest): PrepareUploadResult {
  const { kind, format, bytes } = (input ?? {}) as Partial<UploadRequest>
  const formats = typeof kind === "string" && typeof format === "string" ? signedFormats(kind, format) : null
  if (!kind || !format || !formats || !Number.isInteger(bytes) || bytes! <= 0) return { ok: false, error: "type" }
  if (bytes! > UPLOAD_LIMITS[kind].bytes) return { ok: false, error: "too_large" }
  if (!deps.cloudinary || !deps.ticketSecret) return { ok: false, error: "unavailable" }

  const timestamp = Math.floor(deps.now() / 1000)
  const publicId = `${CONTENT_FOLDER}/${deps.newId()}`
  // What a player asks for is made once, in the background, at upload: a long file is too big to convert on the first
  // play, and Cloudinary would refuse it.
  const eager = EAGER_TRANSFORMS[kind].join("|")
  const signed: Record<string, string> = {
    allowed_formats: formats,
    ...(eager === "" ? {} : { eager, eager_async: "true" }),
    overwrite: "false",
    public_id: publicId,
    timestamp: String(timestamp),
    // Never `upload`: the original keeps its EXIF, and the entry can turn restricted at any time.
    type: "authenticated",
  }
  const { cloudName, apiKey, apiSecret } = deps.cloudinary
  return {
    ok: true,
    upload: {
      cloudName,
      resource: kind === "image" ? "image" : "video",
      fields: { ...signed, api_key: apiKey, signature: signCloudinaryParams(signed, apiSecret) },
      ticket: signContentTicket({ h: deps.handle, k: kind, f: format, b: bytes!, pid: publicId, exp: timestamp + COMPLETION_SECONDS }, deps.ticketSecret),
    },
  }
}
