import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { emptyDraft, type EntryDraft, type EntryForEditing, type SaveDraftResult } from "@/features/content"
import { createAutosave, type Autosave, type SaveState } from "./autosave"

const draft = (title: string): EntryDraft => ({ ...emptyDraft("writings"), title })
const saved = (revision: number): SaveDraftResult => ({ ok: true, revision, updatedAt: "2026-12-26T12:00:00.000Z" })

/** A server that answers when it is told to. */
function setup({ revision = 4 } = {}) {
  let current = draft("A")
  let online = true
  let safe = true
  const states: SaveState[] = []
  const calls: { revision: number; title: string; answer: (result: SaveDraftResult) => Promise<void>; fail: () => Promise<void> }[] = []
  const settle = () => vi.advanceTimersByTimeAsync(0)
  const save = vi.fn(
    (base: number, sent: EntryDraft) =>
      new Promise<SaveDraftResult>((resolve, reject) => {
        calls.push({
          revision: base,
          title: sent.title,
          answer: (result) => (resolve(result), settle().then(() => {})),
          fail: () => (reject(new Error("network")), settle().then(() => {})),
        })
      }),
  )
  const load = vi.fn<() => Promise<EntryForEditing | null>>(async () => null)
  const backup = { write: vi.fn<(draft: EntryDraft, revision: number) => boolean>(() => safe), clear: vi.fn() }
  const autosave: Autosave = createAutosave({
    revision,
    read: () => current,
    save,
    load,
    backup,
    isOnline: () => online,
    onState: (state) => states.push(state),
  })
  return {
    autosave,
    calls,
    save,
    load,
    backup,
    state: () => states.at(-1)!,
    type: (title: string) => {
      current = draft(title)
      autosave.changed()
    },
    goOffline: () => void (online = false),
    goOnline: () => {
      online = true
      autosave.retry()
    },
    fullDisk: () => void (safe = false),
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe("saving on its own", () => {
  it("waits for a pause in the writing and sends the last text over the revision it started from", async () => {
    const t = setup()
    t.type("B")
    expect(t.state()).toMatchObject({ status: "pending", unsaved: true })
    await wait(1000)
    t.type("C")
    await wait(1400)
    expect(t.save).not.toHaveBeenCalled()
    await wait(100)
    expect(t.calls).toMatchObject([{ revision: 4, title: "C" }])
    expect(t.state().status).toBe("saving")
    await t.calls[0].answer(saved(5))
    expect(t.state()).toMatchObject({ status: "saved", unsaved: false, revision: 5 })
    expect(t.backup.clear).toHaveBeenCalledOnce()
  })

  it("does not wait for ever when the writing never pauses", async () => {
    const t = setup()
    for (let i = 0; i < 20; i++) {
      t.type(`${i}`)
      await wait(600)
    }
    expect(t.save).toHaveBeenCalledOnce()
  })

  it("keeps one request in flight: what is typed meanwhile goes after it, over the new revision", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    t.type("C")
    await wait(20_000)
    expect(t.save).toHaveBeenCalledOnce()
    await t.calls[0].answer(saved(5))
    expect(t.state()).toMatchObject({ status: "pending", unsaved: true })
    expect(t.backup.clear).not.toHaveBeenCalled()
    await wait(1500)
    expect(t.calls[1]).toMatchObject({ revision: 5, title: "C" })
    await t.calls[1].answer(saved(6))
    expect(t.state()).toMatchObject({ status: "saved", revision: 6 })
  })

  it("does nothing when nothing changed", async () => {
    const t = setup()
    await expect(t.autosave.flush()).resolves.toBe(true)
    await wait(60_000)
    expect(t.save).not.toHaveBeenCalled()
  })

  it("keeps a copy on the device soon after typing, before the server has it", async () => {
    const t = setup()
    t.type("B")
    await wait(400)
    expect(t.backup.write).toHaveBeenCalledExactlyOnceWith(draft("B"), 4)
    expect(t.save).not.toHaveBeenCalled()
  })

  it("stops with the page", async () => {
    const t = setup()
    t.type("B")
    t.autosave.dispose()
    await wait(60_000)
    expect(t.save).not.toHaveBeenCalled()
  })
})

describe("flush", () => {
  it("saves now, and says whether everything is on the server", async () => {
    const t = setup()
    t.type("B")
    const done = t.autosave.flush()
    expect(t.backup.write).toHaveBeenCalledOnce()
    await wait(0)
    await t.calls[0].answer(saved(5))
    await expect(done).resolves.toBe(true)
    await wait(60_000)
    expect(t.save).toHaveBeenCalledOnce()
  })

  it("waits for the request in flight and then sends the rest", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    t.type("C")
    const done = t.autosave.flush()
    await wait(0)
    expect(t.save).toHaveBeenCalledOnce()
    await t.calls[0].answer(saved(5))
    expect(t.calls[1]).toMatchObject({ revision: 5, title: "C" })
    await t.calls[1].answer(saved(6))
    await expect(done).resolves.toBe(true)
  })

  it("says no when it could not save", async () => {
    const t = setup()
    t.type("B")
    const done = t.autosave.flush()
    await wait(0)
    await t.calls[0].fail()
    await expect(done).resolves.toBe(false)
  })
})

describe("when it cannot save", () => {
  it.each<[string, (t: ReturnType<typeof setup>) => Promise<void>, string]>([
    ["the network fails", (t) => t.calls[0].fail(), "failed"],
    ["the database is out of reach", (t) => t.calls[0].answer({ ok: false, error: "unavailable" }), "failed"],
    ["the session is over", (t) => t.calls[0].answer({ ok: false, error: "not_owner" }), "signed_out"],
  ])("tries again by itself, waiting longer each time, when %s", async (_label, answer, status) => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await answer(t)
    expect(t.state()).toMatchObject({ status, unsaved: true, onDevice: true })
    await wait(3000)
    expect(t.save).toHaveBeenCalledTimes(2)
    await t.calls[1].fail()
    await wait(9000)
    expect(t.save).toHaveBeenCalledTimes(2)
    await wait(1000)
    expect(t.save).toHaveBeenCalledTimes(3)
    await t.calls[2].answer(saved(5))
    expect(t.state()).toMatchObject({ status: "saved", revision: 5 })
  })

  it("typing meanwhile neither hides the failure nor hurries the next try", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].fail()
    t.type("C")
    expect(t.state().status).toBe("failed")
    await wait(2000)
    expect(t.save).toHaveBeenCalledOnce()
    await wait(1000)
    expect(t.calls[1]).toMatchObject({ title: "C" })
  })

  it("sends nothing offline, and goes on when the connection is back", async () => {
    const t = setup()
    t.goOffline()
    t.type("B")
    await wait(1500)
    expect(t.save).not.toHaveBeenCalled()
    expect(t.state()).toMatchObject({ status: "offline", unsaved: true, onDevice: true })
    t.goOnline()
    await wait(0)
    expect(t.calls).toMatchObject([{ title: "B" }])
  })

  it("does not claim a copy on the device when there is no room for one", async () => {
    const t = setup()
    t.fullDisk()
    t.type("B")
    await wait(1500)
    await t.calls[0].fail()
    expect(t.state()).toMatchObject({ status: "failed", onDevice: false })
  })

  it("does not send a malformed draft, and tries with the next change", async () => {
    const t = setup()
    t.type("x".repeat(161))
    await wait(1500)
    expect(t.save).not.toHaveBeenCalled()
    expect(t.state()).toMatchObject({ status: "invalid", problem: { path: "title", code: "too_large" } })
    t.type("x")
    await wait(1500)
    expect(t.save).toHaveBeenCalledOnce()
  })

  it("stops when the entry does not exist", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].answer({ ok: false, error: "not_found" })
    t.type("C")
    await wait(120_000)
    expect(t.save).toHaveBeenCalledOnce()
    expect(t.state()).toMatchObject({ status: "gone", unsaved: true })
  })
})

describe("a conflict", () => {
  it("stops saving, whatever is typed, until someone decides", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].answer({ ok: false, error: "conflict", revision: 7 })
    expect(t.state()).toMatchObject({ status: "conflict", unsaved: true })
    t.type("C")
    t.autosave.retry()
    await wait(120_000)
    await expect(t.autosave.flush()).resolves.toBe(false)
    expect(t.save).toHaveBeenCalledOnce()
    expect(t.backup.write).toHaveBeenLastCalledWith(draft("C"), 4)
  })

  it("keeping mine saves it over the other one's revision", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].answer({ ok: false, error: "conflict", revision: 7 })
    t.autosave.rebase(7, { unsaved: true })
    const done = t.autosave.flush()
    await wait(0)
    expect(t.calls[1]).toMatchObject({ revision: 7, title: "B" })
    await t.calls[1].answer(saved(8))
    await expect(done).resolves.toBe(true)
  })

  it("taking the other one leaves nothing to save", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].answer({ ok: false, error: "conflict", revision: 7 })
    t.autosave.rebase(7, { unsaved: false })
    expect(t.state()).toMatchObject({ status: "saved", revision: 7, unsaved: false })
    expect(t.backup.clear).toHaveBeenCalled()
    await wait(60_000)
    expect(t.save).toHaveBeenCalledOnce()
  })

  it("is not one when the other version is this very text: the answer to an earlier save got lost", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].fail()
    t.type("C")
    t.load.mockResolvedValue({ revision: 5, draft: draft("B") } as EntryForEditing)
    await wait(3000)
    await t.calls[1].answer({ ok: false, error: "conflict", revision: 5 })
    await wait(0)
    expect(t.state().status).not.toBe("conflict")
    expect(t.calls[2]).toMatchObject({ revision: 5, title: "C" })
  })

  it("is one when an earlier save got lost but the other version is someone else's", async () => {
    const t = setup()
    t.type("B")
    await wait(1500)
    await t.calls[0].fail()
    t.load.mockResolvedValue({ revision: 5, draft: draft("Otra") } as EntryForEditing)
    await wait(3000)
    await t.calls[1].answer({ ok: false, error: "conflict", revision: 5 })
    expect(t.state().status).toBe("conflict")
  })
})
