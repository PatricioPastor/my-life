import { expect, it } from "vitest"
import { parseDocument, resolveForReader, type InlineRun } from "./document"

const HIDDEN = "00000000-0000-4000-8000-000000000001"
const VISIBLE = "00000000-0000-4000-8000-000000000002"

/** S2, S4: a document with a hidden link, resolved, is byte for byte the one that never had it. */
it("leaves no trace of a hidden link, whatever surrounds it", () => {
  let seed = 7
  const pick = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % n
  for (let round = 0; round < 1000; round++) {
    const notes: Record<string, unknown> = {}
    const twinNotes: Record<string, unknown> = {}
    const runs: InlineRun[] = []
    const twin: InlineRun[] = []
    for (let i = 0; i < 1 + pick(8); i++) {
      const run: InlineRun = { text: "abcd"[pick(4)], ...(pick(3) === 0 && { strong: true as const }) }
      const kind = pick(3)
      const id = `z${99 - i}`
      if (kind === 0) notes[id] = { type: "entry", entryId: HIDDEN }
      if (kind === 1) notes[id] = twinNotes[id] = { type: "entry", entryId: VISIBLE }
      runs.push(kind < 2 ? { ...run, annotation: id } : run)
      twin.push(kind === 1 ? { ...run, annotation: id } : { ...run })
    }
    const resolve = (content: InlineRun[], annotations: Record<string, unknown>) => {
      const parsed = parseDocument({ version: 1, blocks: [{ type: "paragraph", content }], annotations })
      if (!parsed.ok) throw new Error(parsed.error.message)
      return JSON.stringify(resolveForReader(parsed.document, [VISIBLE], []))
    }
    expect(resolve(runs, notes)).toBe(resolve(twin, twinNotes))
  }
})
