import {
  DRAFT_LIMITS,
  publishIssues,
  type ArchiveResult,
  type ContentDocument,
  type ContentFacet,
  type ContentStatus,
  type ContentVisibility,
  type CreateEntryResult,
  type EntryDraft,
  type EntryForEditing,
  type GetForEditingResult,
  type PublishIssue,
  type PublishResult,
  type SaveDraftResult,
} from "@/features/content"
import { createAutosave, type Autosave, type SaveState } from "../autosave/autosave"
import { openLocalCopy, type LocalCopy, type OfferedCopy } from "../autosave/local-copy"
import { sameDraft } from "../autosave/same-draft"
import { cleanText } from "../document/bridge"

/**
 * One entry open in the editor: its fields, what is saved, what is published, and the way out when two pages wrote over
 * the same version. It holds everything that is not the text itself, which it asks the editor for. React only draws it.
 */

export type EntryFields = Omit<EntryDraft, "body">

export interface SessionActions {
  saveDraft: (id: string, revision: number, draft: EntryDraft) => Promise<SaveDraftResult>
  getForEditing: (id: string) => Promise<GetForEditingResult>
  createEntry: (facet: ContentFacet) => Promise<CreateEntryResult>
  publish: (id: string, revision: number) => Promise<PublishResult>
  unpublish: (id: string) => Promise<ArchiveResult>
  setVisibility: (id: string, visibility: ContentVisibility) => Promise<ArchiveResult>
}

export interface SessionDeps {
  actions: SessionActions
  storage: Storage | null
  isOnline: () => boolean
  /** How many files are on their way. */
  uploading: () => number
}

/** The editor, as the session sees it. */
export interface TextHolder {
  read: () => ContentDocument
  write: (body: ContentDocument) => void
}

export interface Publishing {
  phase: "idle" | "busy" | "done" | "missing" | "taken" | "uploading" | "unsaved" | "failed"
  issues: PublishIssue[]
  /** The text the issues are about, to name its phrases. */
  body?: ContentDocument
  /** The address that is taken. */
  slug?: string
}

export interface SessionView {
  fields: EntryFields
  save: SaveState
  status: ContentStatus
  visibility: ContentVisibility
  /** The live address, or the last one it had. A placeholder while it has none (`hasAddress`). */
  slug: string
  hasAddress: boolean
  hasUnpublishedChanges: boolean
  publishing: Publishing
  offer: OfferedCopy | null
  /** Open while someone decides. `failed`: the version to put apart could not be kept, so nothing changed. */
  conflict: { mine: EntryDraft; theirs: EntryForEditing; busy: boolean; failed: boolean } | null
}

const IDLE: Publishing = { phase: "idle", issues: [] }
const OTHER_VERSION = " (otra versión)"

const oneLine = (value: string) => cleanText(value.replace(/\s*\n\s*|\t/g, " "))

function cleanFields(change: Partial<EntryFields>): Partial<EntryFields> {
  const { project, ...lines } = change
  const cleaned = Object.fromEntries(Object.entries(lines).map(([key, value]) => [key, typeof value === "string" ? oneLine(value) : value]))
  return { ...cleaned, ...(project === undefined ? {} : { project }) }
}

export class EntrySession {
  readonly id: string
  readonly facet: ContentFacet
  private view: SessionView
  private readonly listeners = new Set<() => void>()
  private readonly autosave: Autosave
  private readonly copy: LocalCopy
  private publishedRevision: number | null
  private text: TextHolder
  /** The entry made for the version put apart, when the first try got half way. */
  private apart: string | null = null

  constructor(entry: EntryForEditing, private readonly deps: SessionDeps) {
    this.id = entry.id
    this.facet = entry.facet
    this.publishedRevision = entry.hasUnpublishedChanges ? null : entry.revision
    this.text = { read: () => entry.draft.body, write: () => {} }
    this.copy = openLocalCopy(entry.id, deps.storage)
    this.autosave = createAutosave({
      revision: entry.revision,
      read: () => this.draft(),
      save: (revision, draft) => deps.actions.saveDraft(entry.id, revision, draft),
      load: () => this.load(),
      backup: this.copy,
      isOnline: deps.isOnline,
      onState: () => this.set({}),
    })
    const { slug, title, dateLabel, summary, project } = entry.draft
    this.view = {
      fields: { slug, title, dateLabel, summary, project },
      save: this.autosave.state(),
      status: entry.status,
      visibility: entry.visibility,
      slug: entry.slug,
      hasAddress: entry.publishedAt !== null,
      hasUnpublishedChanges: entry.hasUnpublishedChanges,
      publishing: IDLE,
      offer: this.copy.offer(entry),
      conflict: null,
    }
  }

  // --- What React needs

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  readonly getSnapshot = (): SessionView => this.view

  start() {
    this.autosave.resume()
  }
  stop() {
    this.autosave.dispose()
  }

  private set(change: Partial<SessionView>) {
    const save = this.autosave.state()
    this.view = { ...this.view, ...change, save, hasUnpublishedChanges: save.unsaved || save.revision !== this.publishedRevision }
    for (const listener of this.listeners) listener()
  }

  // --- Writing

  attach(text: TextHolder) {
    this.text = text
  }

  draft(): EntryDraft {
    return { ...this.view.fields, body: this.text.read() }
  }

  setFields(change: Partial<EntryFields>) {
    this.view = { ...this.view, fields: { ...this.view.fields, ...cleanFields(change) } }
    this.autosave.changed()
  }

  bodyChanged() {
    this.autosave.changed()
  }

  flush() {
    return this.autosave.flush()
  }

  retry() {
    this.autosave.retry()
  }

  private show({ body, ...fields }: EntryDraft) {
    this.text.write(body)
    this.set({ fields })
  }

  private async load(): Promise<EntryForEditing | null> {
    const result = await this.deps.actions.getForEditing(this.id)
    return result.ok ? result.entry : null
  }

  // --- The copy on the device

  acceptOffer() {
    const { offer } = this.view
    if (!offer) return
    this.show(offer.draft)
    this.autosave.changed()
    // Forgotten only once the text is also in the copy of this page.
    this.copy.write(this.draft(), this.autosave.state().revision)
    this.discardOffer()
  }

  discardOffer() {
    this.copy.dismiss()
    this.set({ offer: null })
  }

  // --- Two versions

  /** Reads the other version, for someone to decide. */
  async openConflict() {
    const theirs = await this.load().catch(() => null)
    if (!theirs) return this.set({})
    const mine = this.draft()
    if (sameDraft(theirs.draft, mine)) {
      this.autosave.rebase(theirs.revision, { unsaved: false })
      return this.set({ conflict: null })
    }
    this.set({ conflict: { mine, theirs, busy: false, failed: false } })
  }

  closeConflict() {
    if (!this.view.conflict?.busy) this.set({ conflict: null })
  }

  /** Keeps one version here. The other one is first saved as a draft of its own: if that fails, nothing changes. */
  async settle(keep: "mine" | "theirs") {
    const { conflict } = this.view
    if (!conflict || conflict.busy) return
    const { theirs } = conflict
    this.set({ conflict: { ...conflict, busy: true, failed: false } })
    if (!(await this.putApart(keep === "mine" ? theirs.draft : this.draft()))) {
      return this.set({ conflict: { ...conflict, busy: false, failed: true } })
    }
    if (keep === "theirs") this.show(theirs.draft)
    this.autosave.rebase(theirs.revision, { unsaved: keep === "mine" })
    this.set({ conflict: null })
    if (keep === "mine") await this.flush()
  }

  private async putApart(draft: EntryDraft): Promise<boolean> {
    const { createEntry, saveDraft } = this.deps.actions
    try {
      if (!this.apart) {
        const created = await createEntry(this.facet)
        if (!created.ok) return false
        this.apart = created.entry.id
      }
      const title = `${draft.title.slice(0, DRAFT_LIMITS.title - OTHER_VERSION.length)}${OTHER_VERSION}`
      const saved = await saveDraft(this.apart, 1, { ...draft, title, slug: null })
      // A conflict on an entry nobody else knows: an earlier try did arrive.
      if (!saved.ok && saved.error !== "conflict") return false
      this.apart = null
      return true
    } catch {
      return false
    }
  }

  // --- Readers

  async publish() {
    if (this.view.publishing.phase === "busy") return
    const say = (phase: Publishing["phase"], more: Partial<Publishing> = {}) => this.set({ publishing: { phase, issues: [], ...more } })
    if (this.deps.uploading() > 0) return say("uploading")
    say("busy")
    if (!(await this.flush())) return say(this.view.save.status === "conflict" ? "idle" : "unsaved")
    const { revision } = this.autosave.state()
    const draft = this.draft()
    const issues = publishIssues(this.facet, draft, this.view.hasAddress)
    if (issues.length > 0) return say("missing", { issues, body: draft.body })
    let result: PublishResult
    try {
      result = await this.deps.actions.publish(this.id, revision)
    } catch {
      return say("failed")
    }
    if (result.ok) {
      this.publishedRevision = revision
      return this.set({ status: "published", slug: result.slug, hasAddress: true, publishing: { phase: "done", issues: [] } })
    }
    switch (result.error) {
      case "not_ready":
        return say("missing", { issues: result.issues, body: draft.body })
      case "slug_taken":
        return say("taken", { slug: result.slug })
      case "conflict":
        this.autosave.conflicted()
        return say("idle")
      default:
        return say("failed")
    }
  }

  /** Takes it away from readers. It stays here, as a draft. */
  async unpublish() {
    this.set({ publishing: { phase: "busy", issues: [] } })
    const result = await this.deps.actions.unpublish(this.id).catch(() => null)
    this.set(result?.ok ? { status: "draft", publishing: IDLE } : { publishing: { phase: "failed", issues: [] } })
  }

  forgetPublishing() {
    if (this.view.publishing.phase !== "busy") this.set({ publishing: IDLE })
  }

  /** False when it could not be changed: it is then as it was. */
  async setVisibility(visibility: ContentVisibility): Promise<boolean> {
    const before = this.view.visibility
    this.set({ visibility })
    const result = await this.deps.actions.setVisibility(this.id, visibility).catch(() => null)
    if (!result?.ok) this.set({ visibility: before })
    return result?.ok === true
  }
}
