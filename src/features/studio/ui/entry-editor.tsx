"use client"

import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type UseEditorOptions } from "@tiptap/react"
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { referencedAssetIds, resolveForReader, type AssetKind, type ContentVisibility, type EntryForEditing, type EntryLink, type OwnerEntrySummary } from "@/features/content"
import { checkFile } from "@/features/content/media/upload/limits"
import { EntryReader } from "@/features/content/reader/entry-reader"
import { marginFor, stackCards } from "@/features/content/reader/margin-layout"
import { Desk } from "../desk"
import { toEditor } from "../document/bridge"
import { addPhrase, findPhrases, phraseAt, removePhrase, updatePhrase, type Phrase } from "../document/phrases"
import { PASTE_PROPS, studioExtensions } from "../document/schema"
import { phraseSlot, setNarrow, targetsOf, uploadSlot } from "../document/targets"
import type { UploadView } from "../uploads/uploads"
import { CarriedContext, MediaBlock, PhraseCard, UploadCard, type EditedBlock } from "./carried"
import { ConflictPanel, moment } from "./conflict-panel"
import { EditorBar } from "./editor-bar"
import { EntryPicker } from "./entry-picker"
import { Details, Heading } from "./fields"
import { InsertRow, LineMenu } from "./insert-tools"
import { MediaDialog, type MediaAnswer } from "./media-dialog"
import { Panel } from "./panel"
import { PublishPanel } from "./publish-panel"
import { useStore } from "./store"
import { TextBubble } from "./text-bubble"

export interface EntryEditorProps {
  entry: EntryForEditing
  /** The owner's entries, for the ones a phrase can lead to. */
  entries: readonly OwnerEntrySummary[]
  /** The server, when it is not the real one: for the tests. */
  actions?: ConstructorParameters<typeof Desk>[2]
}

/** What a dialog was opened for. */
type Asking =
  | { type: "file"; kind: AssetKind; forPhrase: boolean; file?: File }
  | { type: "entry" }
  | { type: "phrase"; phrase: Phrase }
  | { type: "block"; block: EditedBlock }
  | { type: "open" }

const KIND_OF_FILE: readonly AssetKind[] = ["image", "video", "audio"]

export function EntryEditor({ entry, entries, actions }: EntryEditorProps) {
  // Once for the page: what the server renders again after an action must not touch what is being written.
  const [desk] = useState(() => new Desk(entry, entries, actions))
  const { session } = desk
  const view = useStore(session)
  const files = useStore(desk.library)
  const [reading, setReading] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)

  const askForFile = (kind: AssetKind, range: { from: number; to: number }, file?: File) => {
    desk.choose(range)
    setAsking({ type: "file", kind, forPhrase: range.from !== range.to, file })
  }
  const takeFile = (files: FileList | undefined | null, at: number): boolean => {
    const file = files?.[0]
    const kind = file && KIND_OF_FILE.find((candidate) => file.type.startsWith(`${candidate}/`) && checkFile(candidate, file).ok)
    if (!file || !kind) return false
    askForFile(kind, { from: at, to: at }, file)
    return true
  }
  // Made once: the editor keeps its own state, and none of this changes while the page is open.
  const [options] = useState<UseEditorOptions>(() => ({
    immediatelyRender: true,
    extensions: studioExtensions({ onRefused: desk.say, mediaView: ReactNodeViewRenderer(MediaBlock), slot: desk.slot }),
    content: toEditor(entry.draft.body),
    editorProps: {
      ...PASTE_PROPS,
      attributes: { class: "st-text", role: "textbox", "aria-multiline": "true", "aria-label": "Texto", "data-writes": "", spellcheck: "true" },
      handlePaste: (pasteView, event) => {
        // Office puts a picture of the text next to the text: a file only counts when it is all there is.
        if (event.clipboardData?.types.includes("text/html") || event.clipboardData?.types.includes("text/plain")) return false
        const { $to } = pasteView.state.selection
        return takeFile(event.clipboardData?.files, $to.depth === 0 ? $to.pos : $to.after(1))
      },
      handleDrop: (dropView, event) => {
        const at = dropView.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        if (at === undefined || !event.dataTransfer?.files.length) return false
        const $at = dropView.state.doc.resolve(at)
        const taken = takeFile(event.dataTransfer.files, $at.depth === 0 ? at : $at.after(1))
        if (taken) event.preventDefault()
        return taken
      },
    },
    onUpdate: () => session.bodyChanged(),
  }))
  const editor = useEditor(options) as Editor

  useEffect(() => {
    desk.attach(editor)
    session.start()
    return () => session.stop()
  }, [desk, editor, session])
  usePageEvents(desk)
  const { title } = view.fields
  useEffect(() => {
    document.title = `${title.trim() || "Sin título"} · Estudio`
  }, [title])

  const closeAsking = () => {
    desk.chosen()
    setAsking(null)
  }
  const toText = () => editor.commands.focus()
  /** The words are no longer selected: the cursor stays in the phrase, so what it carries is in sight. */
  const settleOn = (at: number) => editor.commands.setTextSelection(at)
  const changePhrase = (phrase: Phrase, { file, alt, caption }: MediaAnswer) => {
    const kind = phrase.kind as AssetKind
    if (file) desk.upload({ kind, file, alt, caption }, phrase)
    else {
      updatePhrase(editor, phrase.id, { caption: caption === "" ? null : caption })
      describe(kind, phrase.target, alt)
    }
    setAsking(null)
  }
  const altOf = (id: string) => {
    const known = files.get(id)
    return known && known !== "missing" ? known.asset.alt : ""
  }
  const describe = (kind: AssetKind, id: string, alt: string) => {
    if (kind !== "image" || alt === altOf(id)) return
    void desk.library.describe(id, alt).then((done) => done || desk.say("No pudimos guardar qué se ve en la imagen. Vuelve a intentarlo."))
  }

  const publish = () => {
    setPublishOpen(true)
    if (view.status !== "published") void session.publish()
    else session.forgetPublishing()
  }
  const setVisibility = async (visibility: ContentVisibility) => {
    if (!(await session.setVisibility(visibility))) desk.say("No pudimos cambiar quién puede leerla. Sigue como estaba.")
  }
  const goTo = (field: string) => {
    if (field === "body") toText()
    else document.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()
  }

  return (
    <CarriedContext
      value={{
        desk,
        onEditPhrase: (phrase) => setAsking({ type: "phrase", phrase }),
        onRemovePhrase: (phrase) => {
          removePhrase(editor, phrase.id)
          toText()
        },
        onEditBlock: (block) => setAsking({ type: "block", block }),
      }}
    >
      <EditorBar
        session={session}
        view={view}
        reading={reading}
        onRead={setReading}
        onPublish={publish}
        onVisibility={(next) => (next === "public" && view.status === "published" ? setAsking({ type: "open" }) : void setVisibility(next))}
        onConflict={() => void session.openConflict()}
      />
      {reading && <Preview desk={desk} />}
      <div className="st-page" hidden={reading} onBlur={() => void session.flush()}>
        <Written desk={desk} editor={editor} onAttach={(kind, range) => {
          if (kind !== "entry") return askForFile(kind, range)
          desk.choose(range)
          setAsking({ type: "entry" })
        }} onFile={(kind, gap) => askForFile(kind, { from: gap, to: gap })} after={<Details session={session} view={view} />}>
          {view.offer && (
            <div role="status" className="st-offer">
              <p>En este dispositivo hay un texto más nuevo que el guardado, del {moment(view.offer.at)}.</p>
              <div className="st-row">
                <button type="button" className="st-small st-primary" onClick={() => session.acceptOffer()}>
                  Recuperarlo
                </button>
                <button type="button" className="st-small" onClick={() => session.discardOffer()}>
                  Descartarlo
                </button>
              </div>
            </div>
          )}
          <Heading session={session} view={view} onEnter={() => editor.commands.focus("start")} />
        </Written>
      </div>
      <Notice desk={desk} />

      {asking?.type === "file" && (
        <MediaDialog
          kind={asking.kind}
          forPhrase={asking.forPhrase}
          picked={asking.file}
          returnTo={toText}
          onClose={closeAsking}
          onAnswer={({ file, alt, caption }) => {
            const place = desk.chosen()
            if (file) desk.upload({ kind: asking.kind, file, alt, caption }, place)
            if (place && place.from < place.to) settleOn(place.from)
            setAsking(null)
          }}
        />
      )}
      {asking?.type === "entry" && (
        <EntryPicker
          desk={desk}
          returnTo={toText}
          onClose={closeAsking}
          onPick={({ id }) => {
            const place = desk.chosen()
            if (place && place.from < place.to) {
              addPhrase(editor, place, { kind: "entry", target: id, caption: null })
              settleOn(place.from)
            }
            setAsking(null)
          }}
        />
      )}
      {asking?.type === "phrase" && asking.phrase.kind === "entry" && (
        <EntryPicker
          desk={desk}
          onClose={() => setAsking(null)}
          onPick={({ id }) => {
            updatePhrase(editor, asking.phrase.id, { target: id })
            setAsking(null)
          }}
        />
      )}
      {asking?.type === "phrase" && asking.phrase.kind !== "entry" && (
        <MediaDialog
          kind={asking.phrase.kind}
          forPhrase
          current={{ alt: altOf(asking.phrase.target), caption: asking.phrase.caption ?? "", canReplace: true }}
          onClose={() => setAsking(null)}
          onAnswer={(answer) => changePhrase(asking.phrase, answer)}
        />
      )}
      {asking?.type === "block" && (
        <MediaDialog
          kind={asking.block.kind}
          forPhrase={false}
          current={{ alt: altOf(asking.block.assetId), caption: asking.block.caption, canReplace: false }}
          onClose={() => setAsking(null)}
          onAnswer={({ alt, caption }) => {
            asking.block.setCaption(caption === "" ? null : caption)
            describe(asking.block.kind, asking.block.assetId, alt)
            setAsking(null)
          }}
        />
      )}
      {asking?.type === "open" && (
        <Panel title="Abrirlo a cualquiera" place="bar" onClose={() => setAsking(null)}>
          <p className="st-read">Ya está publicado. Desde ahora lo podrá leer cualquiera, también sin cuenta.</p>
          <div className="st-row">
            <button
              type="button"
              className="st-button st-primary"
              onClick={() => {
                setAsking(null)
                void setVisibility("public")
              }}
              data-magnetic="light"
              data-cursor-label="Abrirlo a cualquiera"
            >
              Abrirlo a cualquiera
            </button>
          </div>
        </Panel>
      )}
      {publishOpen && view.publishing.phase !== "busy" && view.save.status !== "conflict" && (
        <PublishPanel
          session={session}
          view={view}
          onGo={goTo}
          onClose={() => {
            setPublishOpen(false)
            session.forgetPublishing()
          }}
        />
      )}
      {view.conflict && <ConflictPanel session={session} view={view} />}
    </CarriedContext>
  )
}

/** Saves when the page is left or hidden, goes on when the connection is back, and warns before losing something. */
function usePageEvents(desk: Desk) {
  useEffect(() => {
    const { session } = desk
    const save = () => void session.flush()
    const retry = () => session.retry()
    const onVisibility = () => (document.visibilityState === "hidden" ? save() : retry())
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!desk.hasPending()) return
      save()
      event.preventDefault()
    }
    window.addEventListener("online", retry)
    window.addEventListener("pagehide", save)
    window.addEventListener("beforeunload", onLeave)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("online", retry)
      window.removeEventListener("pagehide", save)
      window.removeEventListener("beforeunload", onLeave)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [desk])
}

interface WrittenProps {
  desk: Desk
  editor: Editor
  onAttach: (kind: Phrase["kind"], range: { from: number; to: number }) => void
  onFile: (kind: AssetKind, gap: number) => void
  /** Over the text: what the reader opens on. */
  children: ReactNode
  /** Under it, in the same column. */
  after: ReactNode
}

/** The text with what its phrases carry: beside it where there is room, and under each paragraph where there is none. */
function Written({ desk, editor, onAttach, onFile, children, after }: WrittenProps) {
  const room = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const uploads = useStore(desk.uploads)
  const margin = useRoom(room)
  const wide = margin !== null
  const { phrases, active, places, empty } = useEditorState({
    editor,
    selector: ({ editor: { state } }) => ({
      phrases: findPhrases(state.doc),
      active: phraseAt(state)?.id ?? null,
      places: targetsOf(state).map((target) => ({ ...target })),
      empty: state.doc.childCount === 1 && state.doc.firstChild!.isTextblock && state.doc.firstChild!.content.size === 0,
    }),
  })
  useEffect(() => setNarrow(editor, !wide), [editor, wide])

  const cards = useMemo(() => {
    const beside = [
      ...phrases.map((phrase) => ({ key: phraseSlot(phrase.id), at: phrase.from, phrase, upload: null })),
      ...uploads.flatMap((upload) => {
        const place = places.find(({ id }) => id === upload.id)
        return place && place.from < place.to ? [{ key: uploadSlot(upload.id), at: place.from, phrase: null, upload }] : []
      }),
    ]
    return beside.sort((a, b) => a.at - b.at)
  }, [phrases, uploads, places])
  /** The uploads drawn between blocks: every one where there is no margin, and always those that go there. */
  const inText = uploads.filter(({ id }) => {
    const place = places.find((target) => target.id === id)
    return place && (!wide || place.from === place.to)
  })
  /** With no place left in the text, they are still somewhere. */
  const loose = uploads.filter(({ id }) => !places.some((target) => target.id === id))
  const opened = !wide && phrases.find(({ id }) => id === active)

  return (
    <div ref={room} className="st-room-wide">
      <div className="st-columns" style={margin ? { gridTemplateColumns: `minmax(0, 640px) ${margin.card}px`, columnGap: margin.gap } : undefined}>
        <div>
          {children}
          <div ref={text} className="st-written" data-empty={empty || undefined}>
            <EditorContent editor={editor} />
            <TextBubble editor={editor} room={text} onAttach={onAttach} />
            <LineMenu editor={editor} room={text} onFile={onFile} />
          </div>
          {loose.map((upload) => (
            <div key={upload.id} className="st-under">
              <UploadCard upload={upload} />
            </div>
          ))}
          <InsertRow editor={editor} onFile={onFile} />
          {(!wide || cards.length > 0) && <Hint />}
          {after}
        </div>
        {wide && (
          <Beside editor={editor} text={text} cards={cards} active={active}>
            {cards.length === 0 && <Hint />}
          </Beside>
        )}
      </div>
      {opened && createPortal(<div className="st-under"><PhraseCard phrase={opened} wide={false} /></div>, desk.slot(phraseSlot(opened.id)))}
      {inText.map((upload) => (
        <Fragment key={upload.id}>{createPortal(<div className="st-under"><UploadCard upload={upload} /></div>, desk.slot(uploadSlot(upload.id)))}</Fragment>
      ))}
    </div>
  )
}

const Hint = () => (
  <p className="st-hint">
    Selecciona una frase para sumarle un audio, una imagen, un video u otra entrada.
    <span className="st-keys"> Con el teclado, selecciónala y pulsa Tab.</span>
  </p>
)

interface Card {
  key: string
  at: number
  phrase: Phrase | null
  upload: UploadView | null
}

/** The margin: each card level with the line its phrase starts on, or as close under it as the one above leaves. */
function Beside({ editor, text, cards, active, children }: { editor: Editor; text: RefObject<HTMLElement | null>; cards: readonly Card[]; active: string | null; children: ReactNode }) {
  const aside = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const box = aside.current
      if (!box || editor.isDestroyed) return
      const top = box.getBoundingClientRect().top
      const drawn = [...box.querySelectorAll<HTMLElement>("[data-at]")]
      const anchors = drawn.map((card) => Math.max(0, Math.round(editor.view.coordsAtPos(Math.min(Number(card.dataset.at), editor.state.doc.content.size)).bottom - top)))
      const tops = stackCards(anchors, drawn.map((card) => card.offsetHeight))
      drawn.forEach((card, i) => {
        card.style.top = `${tops[i]}px`
        card.toggleAttribute("data-level", tops[i] === anchors[i])
      })
      box.style.minHeight = drawn.length > 0 ? `${tops.at(-1)! + drawn.at(-1)!.offsetHeight}px` : ""
    }
    place()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
    if (text.current) observer?.observe(text.current)
    for (const card of aside.current?.querySelectorAll("[data-at]") ?? []) observer?.observe(card)
    document.fonts?.addEventListener("loadingdone", place)
    return () => {
      observer?.disconnect()
      document.fonts?.removeEventListener("loadingdone", place)
    }
  }, [editor, text, cards])

  return (
    <aside ref={aside} aria-label="Lo que acompaña al texto" className="st-beside">
      {children}
      {cards.map(({ key, at, phrase, upload }) => (
        <div key={key} data-at={at} data-on={(phrase !== null && phrase.id === active) || undefined} role="group" aria-label={phrase ? `Lo que lleva «${phrase.text}»` : undefined} className="st-card">
          {phrase ? <PhraseCard phrase={phrase} wide /> : <UploadCard upload={upload!} />}
        </div>
      ))}
    </aside>
  )
}

/** The margin that fits, measured on the room the text has. */
function useRoom(room: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const box = room.current
    if (!box) return
    const measure = () => {
      // Hidden while reading: what it was is what it will be.
      if (box.clientWidth > 0) setWidth(box.clientWidth)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [room])
  return useMemo(() => marginFor(width), [width])
}

/** The entry as its readers will have it: a link they could not follow is plain text here too. */
function Preview({ desk }: { desk: Desk }) {
  const { session, library } = desk
  const { visibility } = useStore(session)
  const entries = useStore(desk.entries)
  const known = useStore(library)
  const [draft] = useState(() => session.draft())
  useEffect(() => referencedAssetIds(draft.body).forEach((id) => library.ensure(id)), [draft, library])
  const assets = useMemo(
    () => referencedAssetIds(draft.body).flatMap((id) => {
      const found = known.get(id)
      return found && found !== "missing" ? [found.asset] : []
    }),
    [draft, known],
  )
  const readable = entries.filter((entry) => entry.status === "published" && (entry.visibility === "public" || visibility === "approved"))
  const links: Record<string, EntryLink> = Object.fromEntries(readable.map(({ id, facet, slug, title }) => [id, { id, facet, slug, title }]))
  const body = resolveForReader(draft.body, Object.keys(links), assets)
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [])
  return (
    <div className="st-reading">
      <EntryReader title={draft.title.trim() || "Sin título"} dateLabel={draft.dateLabel} body={body} assets={assets} links={links} />
    </div>
  )
}

/** One line at the foot, said once and gone in a moment. */
function Notice({ desk }: { desk: Desk }) {
  const notice = useStore(desk.notice)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => desk.notice.set(null), 7000)
    return () => clearTimeout(timer)
  }, [desk, notice])
  return (
    <p role="status" className="st-notice" data-shown={notice !== null || undefined}>
      {notice?.text}
    </p>
  )
}
