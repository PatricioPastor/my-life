import type { AssetKind, ReaderAsset } from "@/features/content"
import type { CompleteAssetUploadResult, PrepareAssetUploadResult } from "@/features/content"
import { checkFile, UPLOAD_LIMITS } from "@/features/content/media/upload/limits"
import type { CompleteUploadInput, UploadRequest } from "@/features/content/media/upload/upload-view"
import type { UploadToCloudinary } from "@/features/memories/ui/cloudinary-upload"

/**
 * The files on their way, while the writing goes on. Each one asks for permission, goes straight to Cloudinary and is
 * checked by the server before it is an asset. One that fails stays, with its reason, until it is tried again or taken
 * out: it never touches the text. No React here.
 */

export interface UploadJob {
  kind: AssetKind
  file: Blob & { name: string }
  /** What an image shows. */
  alt: string
  caption: string
}

export interface UploadView {
  id: string
  kind: AssetKind
  name: string
  phase: "preparing" | "sending" | "checking" | "failed"
  /** A whole percentage of the file. */
  percent: number
  error: string | null
}

export interface UploadDeps {
  prepare: (input: UploadRequest) => Promise<PrepareAssetUploadResult>
  send: UploadToCloudinary
  complete: (input: CompleteUploadInput) => Promise<CompleteAssetUploadResult>
  onChange: (uploads: UploadView[]) => void
  onDone: (id: string, asset: ReaderAsset, caption: string) => void
}

const KIND_COPY = { image: "Una imagen", video: "Un video", audio: "Un audio" } as const
const megabytes = (bytes: number) => `${Math.floor(bytes / 1_000_000)} MB`
const minutes = (ms: number) => `${ms / 60_000} minutos`

/** What fits, said before choosing. */
export const LIMITS_COPY: Record<AssetKind, string> = {
  image: `JPG, PNG, WebP o HEIC, hasta ${megabytes(UPLOAD_LIMITS.image.bytes)}.`,
  video: `MP4, MOV o WebM, hasta ${megabytes(UPLOAD_LIMITS.video.bytes)} y ${minutes(UPLOAD_LIMITS.video.ms)}.`,
  audio: `MP3, M4A, AAC, OGG, WAV o WebM, hasta ${megabytes(UPLOAD_LIMITS.audio.bytes)} y ${minutes(UPLOAD_LIMITS.audio.ms)}.`,
}

export function uploadProblem(kind: AssetKind, error: string): string {
  switch (error) {
    case "type":
      return "Ese archivo no es lo que parece. Prueba con otro."
    case "too_large":
      return `${KIND_COPY[kind]} pesa hasta ${megabytes(UPLOAD_LIMITS[kind].bytes)}.`
    case "too_long":
      return `${KIND_COPY[kind]} dura hasta ${minutes(UPLOAD_LIMITS[kind].ms)}.`
    case "alt":
      return "Falta describir la imagen."
    case "not_owner":
      return "Tu sesión terminó. Entra de nuevo en otra pestaña y vuelve a intentarlo."
    default:
      return "No pudimos subir el archivo. Tu texto está bien: vuelve a intentarlo."
  }
}

export interface Uploads {
  add: (job: UploadJob) => string
  cancel: (id: string) => void
  retry: (id: string) => void
  cancelAll: () => void
}

interface Item {
  view: UploadView
  job: UploadJob
  abort: AbortController
  /** Set once the file is up: only the check is left. */
  ticket: string | null
}

export function createUploads({ prepare, send, complete, onChange, onDone }: UploadDeps): Uploads {
  const items = new Map<string, Item>()
  const publish = () => onChange([...items.values()].map((item) => item.view))
  const show = (item: Item, change: Partial<UploadView>) => {
    item.view = { ...item.view, ...change }
    if (items.get(item.view.id) === item) publish()
  }

  /** Runs it to the end. Gives the reason when it fails, and null when it was done or cancelled. */
  const attempt = async (item: Item): Promise<string | null> => {
    const { job } = item
    const gone = () => item.abort.signal.aborted
    if (item.ticket === null) {
      const checked = checkFile(job.kind, job.file)
      if (!checked.ok) return checked.error
      show(item, { phase: "preparing", percent: 0, error: null })
      const prepared = await prepare({ kind: job.kind, format: checked.format, bytes: job.file.size })
      if (gone()) return null
      if (!prepared.ok) return prepared.error
      const { cloudName, resource, fields, ticket } = prepared.upload
      show(item, { phase: "sending" })
      const sent = await send({
        file: job.file,
        name: job.file.name,
        cloudName,
        resource,
        fields,
        signal: item.abort.signal,
        onProgress: (percent) => show(item, { percent }),
      })
      if (gone()) return null
      if (!sent.ok) return sent.reason
      item.ticket = ticket
    }
    show(item, { phase: "checking", percent: 100, error: null })
    const done = await complete({ ticket: item.ticket, alt: job.alt })
    if (gone()) return null
    if (!done.ok) {
      // The file is still there only when nobody could look at it: anything else needs it sent again.
      if (done.error !== "unavailable" && done.error !== "not_owner") item.ticket = null
      return done.error
    }
    items.delete(item.view.id)
    publish()
    onDone(item.view.id, done.asset, job.caption)
    return null
  }

  const run = async (item: Item) => {
    const error = await attempt(item).catch(() => "unavailable")
    if (error !== null) show(item, { phase: "failed", error: uploadProblem(item.job.kind, error) })
  }

  const cancel = (id: string) => {
    items.get(id)?.abort.abort()
    if (items.delete(id)) publish()
  }

  return {
    add(job) {
      const id = crypto.randomUUID()
      const view: UploadView = { id, kind: job.kind, name: job.file.name, phase: "preparing", percent: 0, error: null }
      const item: Item = { view, job, abort: new AbortController(), ticket: null }
      items.set(id, item)
      void run(item)
      return id
    },
    retry(id) {
      const item = items.get(id)
      if (item?.view.phase === "failed") void run(item)
    },
    cancel,
    cancelAll: () => [...items.keys()].forEach(cancel),
  }
}
