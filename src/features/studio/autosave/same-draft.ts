import type { EntryDraft } from "@/features/content"

/** With the keys in one order: the database gives a JSON back with its own. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (typeof value !== "object" || value === null) return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, stable(item)]))
}

export const sameDraft = (a: EntryDraft, b: EntryDraft): boolean => JSON.stringify(stable(a)) === JSON.stringify(stable(b))
