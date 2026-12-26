import "server-only"
import type { ContentAsset as AssetRow, Prisma, PrismaClient } from "@/generated/prisma/client"
import { getPrisma } from "@/shared/db/client"
import type { VerifiedOwner } from "@/shared/db/verified-owner"
import { withOwner, withVisitor } from "@/shared/db/with-visitor"
import type { ContentAsset } from "../../entry"
import type { AssetFinder } from "./serve-asset"

function toAsset({ id, kind, publicId, format, bytes, width, height, durationMs, alt, caption }: AssetRow): ContentAsset {
  return { id, kind, publicId, format, bytes, width, height, durationMs, alt, caption }
}

/**
 * Finds assets as app_user. Row-level security decides (the content_assets policy: through a published entry the reader
 * can read), and the query says the same again next to it, so a loosened policy cannot widen what this returns.
 * Constructing it never connects.
 */
export class PrismaAssetFinder implements AssetFinder {
  constructor(private readonly getDb: () => Pick<PrismaClient, "$transaction"> = getPrisma) {}

  async asReader(handle: string | null, id: string): Promise<ContentAsset | null> {
    return withVisitor(this.getDb(), handle ?? "", async (tx) => {
      const readable = { status: "published", ...(handle ? {} : { visibility: "public" }) } satisfies Prisma.ContentEntryWhereInput
      const entry = await tx.contentEntry.findFirst({ where: { assetIds: { has: id }, ...readable }, select: { id: true } })
      const row = entry && (await tx.contentAsset.findUnique({ where: { id } }))
      return row && toAsset(row)
    })
  }

  async asOwner(owner: VerifiedOwner, id: string): Promise<ContentAsset | null> {
    const row = await withOwner(this.getDb(), owner, (tx) => tx.contentAsset.findUnique({ where: { id } }))
    return row && toAsset(row)
  }
}
