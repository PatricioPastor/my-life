import type { AssetKind } from "../../document"
import type { ReaderAsset } from "../../entry"

/** What the browser and the server say to each other about an upload. Client-safe: no secret is ever in here. */

export interface UploadRequest {
  kind: AssetKind
  /** One `checkFile` gave. */
  format: string
  bytes: number
}

export interface UploadGrant {
  cloudName: string
  /** Cloudinary keeps an audio as a `video`. */
  resource: "image" | "video"
  /** The signed form fields, sent as they are next to the file. */
  fields: Record<string, string>
  /** Given back once the file is up: it says which file the server allowed, and to whom. */
  ticket: string
}

export type PrepareUploadResult =
  | { ok: true; upload: UploadGrant }
  | { ok: false; error: "type" | "too_large" | "unavailable" }

export interface CompleteUploadInput {
  ticket: string
  /** What an image shows, for who cannot see it. Required for an image. */
  alt: string
}

export type CompleteUploadResult =
  | { ok: true; asset: ReaderAsset }
  /** `missing`: the file is not there. `ticket`: it expired (an hour) or is not one of ours. */
  | { ok: false; error: "ticket" | "alt" | "missing" | "type" | "too_large" | "too_long" | "unavailable" }
