import { parseEntryDraft, type DraftProblem, type EntryDraft, type EntryForEditing, type SaveDraftResult } from "@/features/content"
import { sameDraft } from "./same-draft"

/**
 * Saves the draft by itself while it is written. No React and no DOM: it is told that something changed and asks for the
 * text when it needs it.
 *
 *  - One request at a time, always over the last revision the server gave.
 *  - The text is on the device a moment after it is typed, and until the server has all of it.
 *  - A failure is tried again by itself, waiting longer each time. A conflict is not: someone has to decide (`rebase`).
 */

export type SaveStatus =
  | "saved"
  /** Changed, and about to be sent. */
  | "pending"
  | "saving"
  | "offline"
  | "failed"
  /** The session ended or the account is not the owner's any more. */
  | "signed_out"
  /** The draft goes over a limit of the format. */
  | "invalid"
  | "conflict"
  | "gone"

export interface SaveState {
  status: SaveStatus
  /** The last revision this page knows the server has. */
  revision: number
  unsaved: boolean
  /** What is not on the server is on this device. False when the browser has no room or allows none. */
  onDevice: boolean
  problem?: DraftProblem
}

export interface AutosaveDeps {
  revision: number
  read: () => EntryDraft
  save: (revision: number, draft: EntryDraft) => Promise<SaveDraftResult>
  /** The entry as the server has it, to tell a real conflict from an answer that got lost. */
  load: () => Promise<EntryForEditing | null>
  backup: { write: (draft: EntryDraft, revision: number) => boolean; clear: () => void }
  isOnline: () => boolean
  onState: (state: SaveState) => void
}

export interface Autosave {
  changed: () => void
  /** Saves what there is now. True when the server has all of it. */
  flush: () => Promise<boolean>
  /** Another go now, after a failure or when the connection is back. */
  retry: () => void
  /** Starts again over another revision, once a conflict is settled. */
  rebase: (revision: number, options: { unsaved: boolean }) => void
  /** The server said, somewhere else, that the draft moved on. */
  conflicted: () => void
  state: () => SaveState
  dispose: () => void
  /** After `dispose`: React mounts, unmounts and mounts again in development. */
  resume: () => void
}

/** A pause in the writing this long saves it. */
const PAUSE_MS = 1500
/** Writing without a pause saves this often. */
const MOST_MS = 10_000
const BACKUP_MS = 400
const RETRY_MS = [3000, 10_000, 30_000, 60_000]
/** These end only with a decision, not with another try. */
const SETTLED: readonly SaveStatus[] = ["conflict", "gone"]
const FAILING: readonly SaveStatus[] = ["offline", "failed", "signed_out"]

export function createAutosave({ revision, read, save, load, backup, isOnline, onState }: AutosaveDeps): Autosave {
  let state: SaveState = { status: "saved", revision, unsaved: false, onDevice: false }
  /** Counts the changes, so it is known whether one arrived while an earlier text was on its way. */
  let edits = 0
  let savedEdits = 0
  let firstUnsavedAt = 0
  let failures = 0
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let backupTimer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<boolean> | null = null
  let disposed = false
  /** Texts sent over the current revision whose answer never came: any of them may have been saved. */
  let unsure: EntryDraft[] = []

  const set = (change: Partial<SaveState>) => {
    state = { ...state, problem: undefined, ...change, unsaved: edits !== savedEdits }
    if (!disposed) onState(state)
  }

  const keep = () => {
    clearTimeout(backupTimer)
    backupTimer = undefined
    if (edits !== savedEdits) state = { ...state, onDevice: backup.write(read(), state.revision) }
  }

  const schedule = (ms: number) => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void run(), ms)
  }

  const failed = (status: SaveStatus) => {
    keep()
    set({ status })
    schedule(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
    return false
  }

  const succeeded = (nextRevision: number, at: number) => {
    unsure = []
    failures = 0
    savedEdits = at
    state = { ...state, revision: nextRevision }
    if (edits === savedEdits) {
      clearTimeout(backupTimer)
      backup.clear()
      set({ status: "saved", onDevice: false })
    } else {
      firstUnsavedAt = Date.now()
      set({ status: "pending" })
      schedule(PAUSE_MS)
    }
    return true
  }

  /** A conflict with a text of ours that did arrive, though its answer did not. */
  const isOwnEcho = async (current: number): Promise<boolean> => {
    if (unsure.length === 0) return false
    try {
      const theirs = await load()
      return theirs?.revision === current && unsure.some((sent) => sameDraft(sent, theirs.draft))
    } catch {
      return false
    }
  }

  const attempt = async (): Promise<boolean> => {
    const at = edits
    const parsed = parseEntryDraft(read())
    if (!parsed.ok) {
      keep()
      set({ status: "invalid", problem: parsed.error })
      return false
    }
    if (!isOnline()) return failed("offline")
    set({ status: "saving" })
    let result: SaveDraftResult
    try {
      result = await save(state.revision, parsed.draft)
    } catch {
      result = { ok: false, error: "unavailable" }
    }
    if (disposed) return false
    if (result.ok) return succeeded(result.revision, at)
    switch (result.error) {
      case "conflict":
        if (await isOwnEcho(result.revision)) {
          // The server has an earlier text of this page: the one now goes over it.
          unsure = []
          state = { ...state, revision: result.revision }
          return attempt()
        }
        keep()
        set({ status: "conflict" })
        return false
      case "unavailable":
        unsure.push(parsed.draft)
        return failed("failed")
      case "not_owner":
        return failed("signed_out")
      case "not_found":
        keep()
        set({ status: "gone" })
        return false
      default:
        keep()
        set({ status: "invalid", problem: "problem" in result ? result.problem : undefined })
        return false
    }
  }

  const run = (): Promise<boolean> => {
    clearTimeout(saveTimer)
    if (inFlight) return inFlight
    if (disposed || SETTLED.includes(state.status)) return Promise.resolve(false)
    if (edits === savedEdits) return Promise.resolve(true)
    inFlight = attempt().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  return {
    state: () => state,
    changed() {
      if (disposed) return
      if (edits === savedEdits) firstUnsavedAt = Date.now()
      edits++
      backupTimer ??= setTimeout(keep, BACKUP_MS)
      if (SETTLED.includes(state.status) || FAILING.includes(state.status)) return set({ problem: state.problem })
      if (inFlight) return set({})
      set({ status: "pending" })
      schedule(Math.min(PAUSE_MS, Math.max(0, firstUnsavedAt + MOST_MS - Date.now())))
    },
    async flush() {
      keep()
      // The request in flight may carry an older text: what is left goes after it.
      while (await run()) if (edits === savedEdits) return true
      return false
    },
    retry() {
      if (FAILING.includes(state.status)) void run()
    },
    rebase(next, { unsaved }) {
      unsure = []
      failures = 0
      clearTimeout(saveTimer)
      if (unsaved) {
        edits++
        set({ status: "pending", revision: next })
        schedule(PAUSE_MS)
      } else succeeded(next, edits)
    },
    conflicted() {
      clearTimeout(saveTimer)
      set({ status: "conflict" })
    },
    dispose() {
      disposed = true
      clearTimeout(saveTimer)
      clearTimeout(backupTimer)
      backupTimer = undefined
    },
    resume() {
      disposed = false
      if (edits !== savedEdits) schedule(PAUSE_MS)
    },
  }
}
