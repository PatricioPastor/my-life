import type { AssetKind } from "../../document"

/** What the owner may upload. Shared by the browser, to say no early, and the server, to enforce it. */

const MINUTE = 60_000
/**
 * The most Cloudinary's free plan takes: 10 MB an image (the binary kind) and 100 MB a video or an audio (the decimal
 * kind, the safe reading of its docs). The lengths are ours.
 */
export const UPLOAD_LIMITS = {
  image: { bytes: 10 * 1024 * 1024, ms: 0 },
  video: { bytes: 100_000_000, ms: 10 * MINUTE },
  audio: { bytes: 100_000_000, ms: 60 * MINUTE },
} as const satisfies Record<AssetKind, { bytes: number; ms: number }>
/** What a recorder's clock may drift past its cap. */
export const LENGTH_TOLERANCE_MS = 5000

export const CONTENT_FOLDER = "my-life/content"
export const ALT_CHARS = 300

interface FileFormat {
  /** How browsers call it. */
  types: readonly string[]
  extensions: readonly string[]
  /** How Cloudinary calls it: what the upload is signed for. */
  stored: readonly string[]
  /** What Cloudinary may call it when read back, and could not be asked for. */
  alias?: readonly string[]
}

const FORMATS: Record<AssetKind, Readonly<Record<string, FileFormat>>> = {
  image: {
    jpg: { types: ["image/jpeg"], extensions: ["jpg", "jpeg"], stored: ["jpg"] },
    png: { types: ["image/png"], extensions: ["png"], stored: ["png"] },
    webp: { types: ["image/webp"], extensions: ["webp"], stored: ["webp"] },
    heic: { types: ["image/heic", "image/heif"], extensions: ["heic", "heif"], stored: ["heic", "heif"] },
  },
  video: {
    mp4: { types: ["video/mp4", "video/x-m4v"], extensions: ["mp4", "m4v"], stored: ["mp4"] },
    mov: { types: ["video/quicktime"], extensions: ["mov"], stored: ["mov"] },
    webm: { types: ["video/webm"], extensions: ["webm"], stored: ["webm"], alias: ["mkv"] },
  },
  audio: {
    mp3: { types: ["audio/mpeg", "audio/mp3"], extensions: ["mp3"], stored: ["mp3"] },
    // An .mp4 with only sound is a video for most systems. What it really holds is checked once it is up.
    m4a: { types: ["audio/mp4", "audio/x-m4a", "audio/m4a", "video/mp4"], extensions: ["m4a", "mp4"], stored: ["m4a", "mp4"] },
    aac: { types: ["audio/aac"], extensions: ["aac"], stored: ["aac"] },
    ogg: { types: ["audio/ogg", "audio/opus", "video/ogg"], extensions: ["ogg", "oga", "opus"], stored: ["ogg", "opus"] },
    wav: { types: ["audio/wav", "audio/x-wav", "audio/wave"], extensions: ["wav"], stored: ["wav"] },
    // A webm that holds only sound reads back as "mka" (seen on a Chrome recording).
    webm: { types: ["audio/webm", "video/webm"], extensions: ["webm"], stored: ["webm"], alias: ["mka"] },
  },
}

/** The formats of a kind, for the file field. */
export const acceptOf = (kind: AssetKind) =>
  Object.values(FORMATS[kind]).flatMap(({ types, extensions }) => [...types, ...extensions.map((extension) => `.${extension}`)]).join(",")

const formatOf = (kind: string, format: string): FileFormat | null => {
  const formats = Object.hasOwn(FORMATS, kind) ? FORMATS[kind as AssetKind] : {}
  return Object.hasOwn(formats, format) ? formats[format] : null
}

/** What to sign for a format: Cloudinary refuses anything else at the door. Null for one that is not taken. */
export const signedFormats = (kind: string, format: string): string | null => formatOf(kind, format)?.stored.join(",") ?? null

export function isStoredAs(kind: AssetKind, format: string, stored: string): boolean {
  const known = formatOf(kind, format)
  return known !== null && [...known.stored, ...(known.alias ?? [])].includes(stored.toLowerCase())
}

export type FileCheck = { ok: true; format: string } | { ok: false; error: "type" | "too_large" }

/** A picked file, by its type (or its extension, when the browser gives none) and its size. The server checks the real one. */
export function checkFile(kind: AssetKind, file: { name: string; type: string; size: number }): FileCheck {
  const type = file.type.split(";")[0].trim().toLowerCase()
  const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
  const unknown = type === "" || type === "application/octet-stream"
  const format = Object.entries(FORMATS[kind]).find(([, { types, extensions }]) => (unknown ? extensions.includes(extension) : types.includes(type)))?.[0]
  if (!format || file.size <= 0) return { ok: false, error: "type" }
  return file.size > UPLOAD_LIMITS[kind].bytes ? { ok: false, error: "too_large" } : { ok: true, format }
}
