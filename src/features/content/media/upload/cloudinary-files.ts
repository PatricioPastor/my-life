import "server-only"
import { CloudinaryAdminAssets, type CloudinaryConfig } from "@/features/memories/cloudinary-admin-assets"
import type { AssetKind } from "../../document"
import type { StoredUpload } from "./complete-upload"

/**
 * The owner's files as Cloudinary's Admin API describes them. Images, audios and deletions go through the memories'
 * adapter, which already knows them; a video is the one thing it does not read (its size and its length together).
 */
export class CloudinaryFiles {
  private readonly shared: CloudinaryAdminAssets

  constructor(
    private readonly config: CloudinaryConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.shared = new CloudinaryAdminAssets(config, fetchFn)
  }

  /** Null when there is no such file. Throws when Cloudinary cannot answer. */
  async describe(kind: AssetKind, publicId: string): Promise<StoredUpload | null> {
    if (kind === "image") {
      const info = await this.shared.describe(publicId)
      if (!info) return null
      const { resourceType, type, format, bytes, width, height } = info
      return { publicId: info.publicId, resourceType, type, format, bytes, width, height, durationSeconds: null, isAudio: false }
    }
    // Both are `video` resources there. The same answer is read twice: for what the adapter makes of it, and for the size.
    let body: Record<string, unknown> = {}
    const reader = new CloudinaryAdminAssets(this.config, async (input, init) => {
      const response = await this.fetchFn(input, init)
      if (response.ok) body = (await response.clone().json()) as Record<string, unknown>
      return response
    })
    const info = await reader.describeAudio(publicId)
    if (!info) return null
    const pixels = (value: unknown) => (typeof value === "number" ? value : null)
    return { ...info, width: pixels(body.width), height: pixels(body.height) }
  }

  destroy(kind: AssetKind, publicId: string): Promise<void> {
    return kind === "image" ? this.shared.destroy(publicId) : this.shared.destroyAudio(publicId)
  }
}
