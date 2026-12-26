import type { Editor } from "@tiptap/core"
import type { AssetKind, EntryForEditing, OwnerEntrySummary } from "@/features/content"
import * as contentActions from "@/features/content/actions"
import { uploadToCloudinary } from "@/features/memories/ui/cloudinary-upload"
import { AssetLibrary } from "./assets/asset-library"
import { fromEditor, toEditor, type EditorNode } from "./document/bridge"
import { addTarget, dropTarget, landAsset, targetsOf } from "./document/targets"
import { EntrySession } from "./session/entry-session"
import { Cell } from "./ui/store"
import { createUploads, type UploadJob, type Uploads, type UploadView } from "./uploads/uploads"

/** Marks, while a dialog is open, the phrase or the gap it was opened for: it follows the text like an upload's. */
const CHOOSING = "choosing"

const ARRIVED: Record<AssetKind, string> = { image: "La imagen", video: "El video", audio: "El audio" }

function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Everything an open entry is written with, put together. React draws it and tells it what was asked. */
export class Desk {
  readonly session: EntrySession
  readonly library: AssetLibrary
  readonly uploads = new Cell<UploadView[]>([])
  readonly entries: Cell<readonly OwnerEntrySummary[]>
  /** One line said once: an edit that did not go in, where a file landed. */
  readonly notice = new Cell<{ text: string } | null>(null)
  /** Elements the editor holds and React draws in, by slot (see document/targets). */
  private readonly slots = new Map<string, HTMLElement>()
  private readonly queue: Uploads
  private editor: Editor | null = null

  constructor(entry: EntryForEditing, entries: readonly OwnerEntrySummary[], actions: typeof contentActions = contentActions) {
    this.entries = new Cell(entries)
    this.library = new AssetLibrary(entry.assets, { load: actions.loadAssets, describe: actions.describeAsset })
    this.session = new EntrySession(entry, {
      actions,
      storage: browserStorage(),
      isOnline: () => navigator.onLine,
      uploading: () => this.uploads.getSnapshot().length,
    })
    this.queue = createUploads({
      prepare: actions.prepareAssetUpload,
      complete: actions.completeAssetUpload,
      send: uploadToCloudinary,
      onChange: (uploads) => this.uploads.set(uploads),
      onDone: (id, asset, caption) => {
        this.library.add(asset)
        if (!this.editor) return
        const landed = landAsset(this.editor, id, { kind: asset.kind, assetId: asset.id, caption: caption === "" ? null : caption })
        if (landed === "end") this.say(`${ARRIVED[asset.kind]} quedó al final del texto: su lugar ya no estaba.`)
      },
    })
    this.refresh = async () => {
      const result = await actions.listForOwner().catch(() => null)
      if (result?.ok) this.entries.set(result.entries)
    }
  }

  /** Reads the entries again: another tab may have published or renamed one. */
  readonly refresh: () => Promise<void>

  readonly slot = (name: string): HTMLElement => {
    let element = this.slots.get(name)
    if (!element) {
      element = document.createElement("div")
      element.contentEditable = "false"
      element.className = "st-slot"
      this.slots.set(name, element)
    }
    return element
  }

  readonly say = (text: string) => this.notice.set({ text })

  attach(editor: Editor) {
    this.editor = editor
    this.session.attach({
      read: () => fromEditor(editor.getJSON() as EditorNode),
      // An edit like any other, so it can be undone.
      write: (body) => {
        const next = editor.schema.nodeFromJSON(toEditor(body))
        editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, next.content))
      },
    })
  }

  // --- Choosing something for a place in the text

  choose(range: { from: number; to: number }) {
    if (this.editor) addTarget(this.editor, { id: CHOOSING, ...range })
  }
  /** Where it was opened for, by now, and forgets it. Null when that is gone. */
  chosen(): { from: number; to: number } | null {
    if (!this.editor) return null
    const target = targetsOf(this.editor.state).find(({ id }) => id === CHOOSING)
    dropTarget(this.editor, CHOOSING)
    return target ? { from: target.from, to: target.to } : null
  }

  upload(job: UploadJob, place: { from: number; to: number } | null) {
    const id = this.queue.add(job)
    if (this.editor && place) addTarget(this.editor, { id, ...place })
  }
  retryUpload(id: string) {
    this.queue.retry(id)
  }
  cancelUpload(id: string) {
    this.queue.cancel(id)
    if (this.editor) dropTarget(this.editor, id)
  }

  /** Closing the page now would lose something. */
  hasPending() {
    return this.session.getSnapshot().save.unsaved || this.uploads.getSnapshot().length > 0
  }
}
