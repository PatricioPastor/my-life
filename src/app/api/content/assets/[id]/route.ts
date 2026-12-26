import { currentOwner, currentVisitor } from "@/features/auth/session"
import { PrismaAssetFinder } from "@/features/content/media/delivery/find-asset"
import { serveAssetWith } from "@/features/content/media/delivery/serve-asset"
import { readCloudinaryConfig } from "@/features/memories/cloudinary-admin-assets"

/**
 * The picture, video or audio of an entry (see `serveAssetWith`). Decided on every request: it depends on the session
 * and on what the entry is right now.
 */
export const dynamic = "force-dynamic"
/** Enough to send one chunk over a slow connection, and no more. */
export const maxDuration = 60

export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await context.params
  return serveAssetWith(
    {
      currentVisitor,
      currentOwner,
      find: new PrismaAssetFinder(),
      cloudinary: readCloudinaryConfig(),
      fetch,
      log: (message) => console.warn(`[content] ${message}`),
    },
    { id, request },
  )
}
