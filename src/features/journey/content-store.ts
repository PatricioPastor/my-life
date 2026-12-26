import type { ContentFacet, PublishedSummary, ReaderEntry } from "@/features/content/entry"
import { askForEntries, askForEntry } from "@/features/content/reader/ask"

/** An entry by its address, which is all a list, a link or a page needs to know of it. */
export interface EntryRef {
  facet: ContentFacet
  slug: string
}
export const entryKey = ({ facet, slug }: EntryRef) => `${facet}/${slug}`

/** `entries` stays while asking again, and when that fails: a failure never empties what is on screen. */
export interface ListState {
  state: "ready" | "loading" | "failed"
  entries?: readonly PublishedSummary[]
}
export type EntryState = { state: "loading" } | { state: "failed" } | { state: "gone" } | { state: "ready"; entry: ReaderEntry }

export interface Content {
  lists: Partial<Record<ContentFacet, ListState>>
  entries: Record<string, EntryState>
}
/** Whose session it is: an approved account, null for nobody (or an account that opens nothing), undefined until known. */
export type Reader = string | null | undefined

const NOTHING: Content = { lists: {}, entries: {} }

/**
 * What this visitor has been given while here, in memory only. It belongs to one reader: the moment that changes, none
 * of it is shown, and an answer still on its way for whoever left is thrown away.
 */
export function createContentStore() {
  let reader: Reader
  let content = NOTHING
  // Bumped when the reader changes, for the answers of the one before.
  let turn = 0
  /** What is on its way, by the turn it was asked in: asking again meanwhile would bring the same. */
  const coming = new Map<string, number>()
  const listeners = new Set<() => void>()

  const isFor = (who: Reader) => who === reader || reader === undefined
  const set = (next: Content) => {
    content = next
    for (const listener of listeners) listener()
  }
  const arrive = (who: Reader): number => {
    // What was asked before the session was known was answered for whoever it turned out to be.
    if (!isFor(who)) {
      content = NOTHING
      turn++
    }
    reader = who
    return turn
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    read: (who: Reader): Content => (isFor(who) ? content : NOTHING),

    async askList(who: Reader, facet: ContentFacet): Promise<void> {
      const mine = arrive(who)
      if (coming.get(facet) === mine) return
      coming.set(facet, mine)
      const put = (list: ListState) => set({ ...content, lists: { ...content.lists, [facet]: list } })
      const kept = () => {
        const entries = content.lists[facet]?.entries
        return entries && { entries }
      }
      put({ state: "loading", ...kept() })
      const answer = await askForEntries(facet)
      if (mine !== turn) return
      coming.delete(facet)
      put(answer.ok ? { state: "ready", entries: answer.entries } : { state: "failed", ...kept() })
    },

    async askEntry(who: Reader, ref: EntryRef): Promise<void> {
      const mine = arrive(who)
      const key = entryKey(ref)
      if (coming.get(key) === mine) return
      coming.set(key, mine)
      const put = (entry: EntryState) => set({ ...content, entries: { ...content.entries, [key]: entry } })
      if (content.entries[key]?.state !== "ready") put({ state: "loading" })
      const answer = await askForEntry(ref.facet, ref.slug)
      if (mine !== turn) return
      coming.delete(key)
      const now = content.entries[key]
      if (!answer.ok) {
        if (now?.state !== "ready") put({ state: "failed" })
      } else if (answer.entry === null) put({ state: "gone" })
      else if (now?.state !== "ready" || JSON.stringify(now.entry) !== JSON.stringify(answer.entry)) put({ state: "ready", entry: answer.entry })
    },
  }
}
export type ContentStore = ReturnType<typeof createContentStore>
