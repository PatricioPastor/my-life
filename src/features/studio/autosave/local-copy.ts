import { parseEntryDraft, type EntryDraft } from "@/features/content"
import { sameDraft } from "./same-draft"

/**
 * The text of one entry on this device, while the server does not have it. When a page opens and finds a copy newer than
 * the server's it is offered, never applied by itself, and it is put apart so that what is typed before deciding does not
 * take its place.
 */

export interface OfferedCopy {
  draft: EntryDraft
  /** When it was made, in milliseconds. */
  at: number
}
interface Stored extends OfferedCopy {
  revision: number
  page: string
}

export interface LocalCopy {
  /** False when it could not be kept. */
  write: (draft: EntryDraft, revision: number) => boolean
  /** Forgets this page's copy, once the server has the text. */
  clear: () => void
  offer: (server: { revision: number; updatedAt: string; draft: EntryDraft }) => OfferedCopy | null
  /** Forgets the offered one, once decided. */
  dismiss: () => void
}

function parse(raw: string | null): Stored | null {
  if (raw === null) return null
  try {
    const { v, at, revision, page, draft } = JSON.parse(raw) as Record<string, unknown>
    const parsed = parseEntryDraft(draft)
    if (v !== 1 || typeof at !== "number" || typeof revision !== "number" || !parsed.ok) return null
    return { at, revision, page: String(page), draft: parsed.draft }
  } catch {
    return null
  }
}

/** `storage` is null where the browser gives none. */
export function openLocalCopy(entryId: string, storage: Storage | null, now: () => number = Date.now): LocalCopy {
  const key = `estudio:${entryId}`
  const apart = `${key}:pendiente`
  const page = crypto.randomUUID()

  const read = (from: string) => {
    try {
      return parse(storage?.getItem(from) ?? null)
    } catch {
      return null
    }
  }
  const put = (at: string, value: string): boolean => {
    try {
      if (!storage) return false
      storage.setItem(at, value)
      return true
    } catch {
      return false
    }
  }
  const remove = (from: string) => {
    try {
      storage?.removeItem(from)
    } catch {
      // Nothing to forget where nothing can be kept.
    }
  }

  return {
    write: (draft, revision) => put(key, JSON.stringify({ v: 1, at: now(), revision, page, draft })),
    clear: () => {
      if (read(key)?.page === page) remove(key)
    },
    offer: (server) => {
      const updated = Date.parse(server.updatedAt)
      const newest = [read(apart), read(key)]
        .filter((copy) => copy !== null)
        // Made over the version the server still has, it is newer even on a device whose clock is behind.
        .filter((copy) => (copy.revision >= server.revision || copy.at > updated) && !sameDraft(copy.draft, server.draft))
        .sort((a, b) => b.at - a.at)[0]
      if (!newest) return null
      if (put(apart, JSON.stringify({ v: 1, ...newest }))) remove(key)
      return { draft: newest.draft, at: newest.at }
    },
    dismiss: () => remove(apart),
  }
}
