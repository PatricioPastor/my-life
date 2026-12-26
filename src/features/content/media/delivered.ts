import type { ReaderAsset } from "../entry"

/** One file an `<img srcset>` can pick. */
export interface DeliveredSource {
  src: string
  width: number
}

/**
 * An asset with the URLs a browser may load. For a public entry they are signed Cloudinary URLs; for a restricted one,
 * same-origin URLs that check access on every request, so a copied link stops working when the entry does.
 */
export interface DeliveredAsset extends ReaderAsset {
  src: string
  /** Images: smaller sizes, ascending. */
  sources?: readonly DeliveredSource[]
  /** Videos: a still frame. */
  poster?: string
}
