import type { ReaderAsset } from "../../entry"
import type { DeliveredAsset, DeliveredSource } from "../delivered"
import { IMAGE_WIDTHS, type ImageWidth } from "./transforms"

/** Where a browser loads an asset from: our own route, which checks who is asking on every request. Never Cloudinary. */
export const assetPath = (id: string): string => `/api/content/assets/${encodeURIComponent(id)}`
const imagePath = (id: string, width: ImageWidth) => `${assetPath(id)}?w=${width}`
const posterPath = (id: string) => `${assetPath(id)}?poster=1`

/** What fits a reading column twice over (640 px on a 2x screen): what a browser without `srcset` gets. */
const DEFAULT_WIDTH = 1280

function imageSources(id: string, natural: number): DeliveredSource[] {
  // The first size past the picture's own is the whole picture: nothing is enlarged, and the rest would repeat it.
  const last = IMAGE_WIDTHS.findIndex((width) => width >= natural)
  const useful = last === -1 ? IMAGE_WIDTHS : IMAGE_WIDTHS.slice(0, last + 1)
  return useful.map((width) => ({ src: imagePath(id, width), width: Math.min(width, natural) }))
}

/**
 * The assets of an entry with the URLs a browser may load. Pure and client-safe: the addresses are ours and say nothing
 * but the asset's id, so an address copied from an entry stops working when the entry does. Only the reader's fields are
 * copied, so handing it the server's own assets never lets a public id out.
 */
export function deliverAssets({ assets }: { assets: readonly ReaderAsset[] }): DeliveredAsset[] {
  return assets.map(({ id, kind, width, height, durationMs, alt, caption }) => {
    const asset = { id, kind, width, height, durationMs, alt, caption }
    if (kind === "video") return { ...asset, src: assetPath(id), poster: posterPath(id) }
    if (kind === "audio") return { ...asset, src: assetPath(id) }
    const sources = imageSources(id, width ?? DEFAULT_WIDTH)
    return { ...asset, src: (sources.find((s) => s.width >= DEFAULT_WIDTH) ?? sources.at(-1)!).src, sources }
  })
}
