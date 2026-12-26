import "server-only"
import { randomBytes } from "node:crypto"
import { Prisma, type ContentAsset as AssetRow, type ContentDraft as DraftRow, type ContentEntry as EntryRow, type PrismaClient } from "@/generated/prisma/client"
import { getPrisma } from "@/shared/db/client"
import type { VerifiedOwner } from "@/shared/db/verified-owner"
import { withOwner, withVisitor } from "@/shared/db/with-visitor"
import type { ContentRepository, PublishedContentReader, PublishOutcome, SaveDraftOutcome } from "./content-repository"
import { parseDocument, readingMinutes, referencedAssetIds, referencedAssets, referencedEntryIds, resolveForReader, type ContentDocument } from "./document"
import type {
  ContentAsset,
  ContentFacet,
  ContentVisibility,
  EntryForEditing,
  NewContentAsset,
  OwnerEntrySummary,
  PublishedEntry,
  PublishedSummary,
} from "./entry"
import { emptyDraft, parseEntryDraft, publishIssues, slugify, type EntryDraft, type ProjectFields, type PublishIssue } from "./entry-draft"

type Db = Pick<PrismaClient, "$transaction">
type Tx = Prisma.TransactionClient

/** Lowest first; on a tie, the one created first. */
const IN_ORDER = [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.ContentEntryOrderByWithRelationInput[]

const json = (value: ContentDocument | ProjectFields) => value as unknown as Prisma.InputJsonValue
const jsonOrNull = (value: ProjectFields | null) => (value === null ? Prisma.DbNull : json(value))

function toAsset(row: AssetRow): ContentAsset {
  const { id, kind, publicId, format, bytes, width, height, durationMs, alt, caption } = row
  return { id, kind, publicId, format, bytes, width, height, durationMs, alt, caption }
}

/** A stored draft, parsed again: a row edited by hand cannot bring in what the format refuses. */
function toDraft(row: DraftRow): EntryDraft {
  const { slug, title, dateLabel, summary, project, body } = row
  const parsed = parseEntryDraft({ slug, title, dateLabel, summary, project, body })
  if (!parsed.ok) throw new Error(`The stored draft ${row.entryId} is malformed (${parsed.error.path}).`)
  return parsed.draft
}

function toPublishedBody(row: Pick<EntryRow, "id" | "body">): ContentDocument {
  const parsed = parseDocument(row.body)
  if (!parsed.ok) throw new Error(`The published entry ${row.id} is malformed (${parsed.error.path}).`)
  return parsed.document
}

function toPublishedSummary(row: EntryRow, body: ContentDocument): PublishedSummary {
  if (row.title === null || row.publishedAt === null) throw new Error(`The published entry ${row.id} is incomplete.`)
  return {
    id: row.id,
    facet: row.facet,
    slug: row.slug,
    visibility: row.visibility,
    title: row.title,
    dateLabel: row.dateLabel ?? "",
    summary: row.summary ?? "",
    project: row.project as ProjectFields | null,
    minutes: readingMinutes(body),
    publishedAt: row.publishedAt.toISOString(),
  }
}

function ownerState(entry: EntryRow, draft: Pick<DraftRow, "revision" | "updatedAt">) {
  return {
    id: entry.id,
    facet: entry.facet,
    slug: entry.slug,
    status: entry.status,
    visibility: entry.visibility,
    revision: draft.revision,
    hasUnpublishedChanges: draft.revision !== entry.publishedRevision,
    publishedAt: entry.publishedAt?.toISOString() ?? null,
    updatedAt: draft.updatedAt.toISOString(),
  }
}

const findAssets = async (tx: Tx, ids: string[]) =>
  ids.length === 0 ? [] : (await tx.contentAsset.findMany({ where: { id: { in: ids } } })).map(toAsset)

/**
 * What a reader may see, restated next to the row-level security (the content_entries policy), so a loosened policy
 * cannot widen what a query returns.
 */
const readable = (handle: string | null) =>
  ({ status: "published", ...(handle ? {} : { visibility: "public" }) }) satisfies Prisma.ContentEntryWhereInput

/** What the database knows that the draft does not: whether what the body refers to exists, and is what it is used as. */
async function referenceIssues(tx: Tx, body: ContentDocument): Promise<PublishIssue[]> {
  const kinds = new Map((await findAssets(tx, referencedAssetIds(body))).map((asset) => [asset.id, asset.kind]))
  const linked = referencedEntryIds(body)
  const found = linked.length === 0 ? [] : await tx.contentEntry.findMany({ where: { id: { in: linked } }, select: { id: true } })
  const entries = new Set(found.map((entry) => entry.id))
  return [
    ...referencedAssets(body).flatMap(({ id, kind }): PublishIssue[] => {
      if (!kinds.has(id)) return [{ field: "body", code: "asset_missing", id }]
      return kinds.get(id) === kind ? [] : [{ field: "body", code: "asset_kind", id }]
    }),
    // A link to an entry that is not published yet is fine: readers get plain text until it is.
    ...linked.flatMap((id): PublishIssue[] => (entries.has(id) ? [] : [{ field: "body", code: "entry_missing", id }])),
  ]
}

/** The project fields as they are shown: without the spaces around each name. */
function trimmedProject(project: ProjectFields): ProjectFields {
  return {
    ...project,
    role: project.role.trim(),
    period: project.period.trim(),
    stack: project.stack.map((group) => ({ name: group.name.trim(), items: group.items.map((item) => item.trim()) })),
  }
}

/**
 * Adapter over Prisma, as app_user. Constructing it never connects. Row-level security authorizes everything: what the
 * owner does runs through `withOwner`, which refuses anything but the result of `currentOwner()`, and what a reader gets
 * through `withVisitor`, where the policies hide drafts, archived and (from a guest) restricted entries.
 */
export class PrismaContentRepository implements ContentRepository, PublishedContentReader {
  constructor(private readonly getDb: () => Db = getPrisma) {}

  async createEntry(owner: VerifiedOwner, facet: ContentFacet): Promise<EntryForEditing> {
    const draft = emptyDraft(facet)
    return withOwner(this.getDb(), owner, async (tx) => {
      const last = await tx.contentEntry.aggregate({ where: { facet }, _max: { sortOrder: true } })
      const entry = await tx.contentEntry.create({
        // The address is a placeholder: the first publish gives it one from the title, or the one written.
        data: { facet, slug: `borrador-${randomBytes(6).toString("hex")}`, sortOrder: (last._max.sortOrder ?? 0) + 1 },
      })
      const row = await tx.contentDraft.create({ data: { entryId: entry.id, project: jsonOrNull(draft.project), body: json(draft.body) } })
      return { ...ownerState(entry, row), draft, assets: [] }
    })
  }

  async saveDraft(owner: VerifiedOwner, id: string, revision: number, draft: EntryDraft): Promise<SaveDraftOutcome> {
    return withOwner(this.getDb(), owner, async (tx) => {
      const entry = await tx.contentEntry.findUnique({ where: { id }, select: { facet: true } })
      if (!entry) return { ok: false, error: "not_found" }
      if ((entry.facet === "projects") !== (draft.project !== null)) return { ok: false, error: "invalid" }
      const updatedAt = new Date()
      // One statement decides: of two saves over the same revision, the second one finds no row to change.
      const { count } = await tx.contentDraft.updateMany({
        where: { entryId: id, revision },
        data: {
          slug: draft.slug,
          title: draft.title,
          dateLabel: draft.dateLabel,
          summary: draft.summary,
          project: jsonOrNull(draft.project),
          body: json(draft.body),
          revision: { increment: 1 },
          updatedAt,
        },
      })
      if (count === 1) return { ok: true, revision: revision + 1, updatedAt: updatedAt.toISOString() }
      const current = await tx.contentDraft.findUnique({ where: { entryId: id }, select: { revision: true } })
      return current ? { ok: false, error: "conflict", revision: current.revision } : { ok: false, error: "not_found" }
    })
  }

  async publish(owner: VerifiedOwner, id: string, revision?: number): Promise<PublishOutcome> {
    let slug = ""
    try {
      return await withOwner(this.getDb(), owner, async (tx): Promise<PublishOutcome> => {
        // Locked until the end, so what is checked is what is published and an older draft never lands on a newer one.
        await tx.$queryRaw`SELECT 1 FROM content_drafts WHERE entry_id = ${id}::uuid FOR UPDATE`
        const entry = await tx.contentEntry.findUnique({ where: { id }, include: { draft: true } })
        if (!entry?.draft) return { ok: false, error: "not_found" }
        if (revision !== undefined && revision !== entry.draft.revision) {
          return { ok: false, error: "conflict", revision: entry.draft.revision }
        }

        const draft = toDraft(entry.draft)
        const hasAddress = entry.publishedAt !== null
        const issues = [...publishIssues(entry.facet, draft, hasAddress), ...(await referenceIssues(tx, draft.body))]
        if (issues.length > 0) return { ok: false, error: "not_ready", issues }

        slug = draft.slug ?? (hasAddress ? entry.slug : slugify(draft.title))
        const now = new Date()
        await tx.contentEntry.update({
          where: { id },
          data: {
            slug,
            status: "published",
            title: draft.title.trim(),
            dateLabel: draft.dateLabel.trim(),
            summary: draft.summary.trim(),
            project: jsonOrNull(draft.project && trimmedProject(draft.project)),
            body: json(draft.body),
            // What makes these assets readable, and only these: see the content_assets policy.
            assetIds: referencedAssetIds(draft.body),
            publishedRevision: entry.draft.revision,
            publishedAt: now,
            updatedAt: now,
          },
        })
        return { ok: true, slug }
      })
    } catch (error) {
      // P2002 is the unique-constraint violation, and the address is the only unique thing written here.
      if ((error as { code?: unknown } | null)?.code === "P2002") return { ok: false, error: "slug_taken", slug }
      throw error
    }
  }

  async setStatus(owner: VerifiedOwner, id: string, status: "draft" | "archived"): Promise<boolean> {
    return this.change(owner, id, { status })
  }

  async setVisibility(owner: VerifiedOwner, id: string, visibility: ContentVisibility): Promise<boolean> {
    return this.change(owner, id, { visibility })
  }

  private async change(owner: VerifiedOwner, id: string, data: Pick<Prisma.ContentEntryUpdateManyMutationInput, "status" | "visibility">) {
    const { count } = await withOwner(this.getDb(), owner, (tx) =>
      tx.contentEntry.updateMany({ where: { id }, data: { ...data, updatedAt: new Date() } }),
    )
    return count === 1
  }

  async reorder(owner: VerifiedOwner, facet: ContentFacet, ids: readonly string[]): Promise<boolean> {
    return withOwner(this.getDb(), owner, async (tx) => {
      const current = (await tx.contentEntry.findMany({ where: { facet }, select: { id: true }, orderBy: IN_ORDER })).map((e) => e.id)
      if (!ids.every((id) => current.includes(id))) return false
      const order = [...ids, ...current.filter((id) => !ids.includes(id))]
      await tx.$executeRaw`
        UPDATE content_entries AS entry SET sort_order = wanted.position
        FROM unnest(${order}::uuid[]) WITH ORDINALITY AS wanted(id, position)
        WHERE entry.id = wanted.id`
      return true
    })
  }

  async listForOwner(owner: VerifiedOwner): Promise<OwnerEntrySummary[]> {
    const rows = await withOwner(this.getDb(), owner, (tx) =>
      tx.contentEntry.findMany({
        // The body is heavy and the list does not show it.
        include: { draft: { select: { title: true, dateLabel: true, summary: true, revision: true, updatedAt: true } } },
        omit: { body: true },
        orderBy: [{ facet: "asc" }, ...IN_ORDER],
      }),
    )
    return rows.flatMap(({ draft, ...entry }) =>
      draft
        ? [{ ...ownerState({ ...entry, body: null }, draft), title: draft.title, dateLabel: draft.dateLabel, summary: draft.summary }]
        : [],
    )
  }

  async getForEditing(owner: VerifiedOwner, id: string): Promise<EntryForEditing | null> {
    return withOwner(this.getDb(), owner, async (tx) => {
      const entry = await tx.contentEntry.findUnique({ where: { id }, include: { draft: true } })
      if (!entry?.draft) return null
      const draft = toDraft(entry.draft)
      return { ...ownerState(entry, entry.draft), draft, assets: await findAssets(tx, referencedAssetIds(draft.body)) }
    })
  }

  async createAsset(owner: VerifiedOwner, asset: NewContentAsset): Promise<ContentAsset> {
    const { kind, publicId, format, bytes, width, height, durationMs, alt, caption } = asset
    const data = { kind, publicId, format, bytes, width, height, durationMs, alt, caption }
    return toAsset(await withOwner(this.getDb(), owner, (tx) => tx.contentAsset.create({ data })))
  }

  // The studio's own reads of files, beyond the port: getForEditing gives the ones a saved draft uses.

  async findAssets(owner: VerifiedOwner, ids: string[]): Promise<ContentAsset[]> {
    return withOwner(this.getDb(), owner, (tx) => findAssets(tx, ids))
  }

  /** The file recorded at this address on Cloudinary. */
  async findAssetByPublicId(owner: VerifiedOwner, publicId: string): Promise<ContentAsset | null> {
    const row = await withOwner(this.getDb(), owner, (tx) => tx.contentAsset.findUnique({ where: { publicId } }))
    return row && toAsset(row)
  }

  /** What an image shows. It belongs to the file, not to a draft: every entry that uses it has it at once. */
  async describeAsset(owner: VerifiedOwner, id: string, alt: string): Promise<boolean> {
    const { count } = await withOwner(this.getDb(), owner, (tx) => tx.contentAsset.updateMany({ where: { id }, data: { alt } }))
    return count === 1
  }

  async listPublished(handle: string | null, facet: ContentFacet): Promise<PublishedSummary[]> {
    const rows = await withVisitor(this.getDb(), handle ?? "", (tx) =>
      tx.contentEntry.findMany({ where: { facet, ...readable(handle) }, orderBy: IN_ORDER }),
    )
    return rows.map((row) => toPublishedSummary(row, toPublishedBody(row)))
  }

  async getPublished(handle: string | null, facet: ContentFacet, slug: string): Promise<PublishedEntry | null> {
    return withVisitor(this.getDb(), handle ?? "", async (tx) => {
      const row = await tx.contentEntry.findFirst({ where: { facet, slug, ...readable(handle) } })
      if (!row) return null
      const stored = toPublishedBody(row)
      const linked = referencedEntryIds(stored)
      const targets =
        linked.length === 0
          ? []
          : await tx.contentEntry.findMany({
              where: { id: { in: linked }, ...readable(handle) },
              select: { id: true, facet: true, slug: true, title: true },
            })
      const assets = await findAssets(tx, referencedAssetIds(stored))
      const body = resolveForReader(stored, targets.map((target) => target.id), assets)
      const used = referencedAssetIds(body)
      return {
        ...toPublishedSummary(row, body),
        body,
        assets: assets.filter((asset) => used.includes(asset.id)),
        links: Object.fromEntries(targets.map((target) => [target.id, { ...target, title: target.title ?? "" }])),
      }
    })
  }
}
