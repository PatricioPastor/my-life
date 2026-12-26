"use client"

import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { Toolbar } from "radix-ui"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react"
import type { Annotation } from "@/features/content"
import { toLink } from "../document/links"
import { phraseAt, selectedPhrase } from "../document/phrases"
import { bubbleLeft } from "./bubble-place"
import { ROOMY, TOUCH, useMedia } from "./use-media"
import { useTool } from "./use-tool"

type Kind = Annotation["type"]
const CARRIES: readonly [Kind, string][] = [
  ["audio", "Audio"],
  ["image", "Imagen"],
  ["video", "Video"],
  ["entry", "Otra entrada"],
]

interface TextBubbleProps {
  editor: Editor
  /** What the bubble is placed in: the text's own box. */
  room: RefObject<HTMLElement | null>
  /** Something was asked for these words. */
  onAttach: (kind: Kind, range: { from: number; to: number }) => void
}

/** Between the bubble and the words. */
const GAP = 10
/** The handles a phone draws under a selection. */
const HANDLES = 28

/**
 * What can be done with the selected words, beside them: over them with a mouse, under them on a touch screen, whose own
 * menu goes over. From the keyboard, Tab enters it, the arrows move in it and Escape goes back to the text.
 */
export function TextBubble({ editor, room, onAttach }: TextBubbleProps) {
  const roomy = useMedia(ROOMY)
  const touch = useMedia(TOUCH)
  const box = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<"main" | "style" | "attach" | "link">("main")
  /** The step was taken from the keyboard: the focus goes on to the first tool of the next one. */
  const byKeys = useRef(false)
  useEffect(() => {
    if (byKeys.current && stage !== "link") box.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
    byKeys.current = false
  }, [stage])
  const now = useEditorState({
    editor,
    selector: ({ editor: { state }, editor: now }) => ({
      from: state.selection.from,
      to: state.selection.to,
      text: !state.selection.empty && state.doc.textBetween(state.selection.from, state.selection.to, " ").trim() !== "",
      phrase: selectedPhrase(state),
      carries: phraseAt(state) !== null,
      bold: now.isActive("bold"),
      italic: now.isActive("italic"),
      link: now.isActive("link") ? String(now.getAttributes("link").href ?? "") : null,
      block: now.isActive("heading", { level: 2 }) ? "section" : now.isActive("heading", { level: 3 }) ? "subsection" : now.isActive("quote") ? "quote" : "paragraph",
    }),
  })
  const { shown, onBlur } = useTool(editor, box, now.text)

  // Another selection starts from the first step.
  const [last, setLast] = useState(`${now.from} ${now.to}`)
  if (last !== `${now.from} ${now.to}`) {
    setLast(`${now.from} ${now.to}`)
    setStage("main")
  }

  const placed = shown && stage
  useLayoutEffect(() => {
    const bubble = box.current
    const parent = room.current
    if (!placed || !bubble || !parent) return
    const place = () => {
      const origin = parent.getBoundingClientRect()
      const start = editor.view.coordsAtPos(now.from)
      const end = editor.view.coordsAtPos(now.to, -1)
      const { offsetWidth: width, offsetHeight: height } = bubble
      const above = start.top - height - GAP
      // Over the words, unless the bar or the top of the screen is there.
      const top = touch || above < 56 ? end.bottom + (touch ? HANDLES : GAP) : above
      const left = bubbleLeft({ words: start.left, width, column: origin, screen: document.documentElement.clientWidth, roomy })
      bubble.style.left = `${Math.round(left - origin.left)}px`
      bubble.style.top = `${Math.round(top - origin.top)}px`
    }
    place()
    window.addEventListener("resize", place)
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
    observer?.observe(bubble)
    observer?.observe(parent)
    return () => {
      window.removeEventListener("resize", place)
      observer?.disconnect()
    }
  }, [placed, now.from, now.to, touch, roomy, editor, room])

  if (!shown) return null

  const leave = () => editor.commands.focus()
  const run = (change: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => () => {
    change(editor.chain().focus()).run()
    setStage("main")
  }
  const toggle = (label: string, pressed: boolean, onClick: () => void, face?: "bold" | "italic") => (
    <Toolbar.Button className="st-tool" data-face={face} aria-pressed={pressed} onClick={onClick} data-magnetic="light" data-cursor-label={label}>
      {face ? <span aria-hidden="true">{label[0]}</span> : label}
      {face && <span className="sr-only">{label}</span>}
    </Toolbar.Button>
  )
  const step = (label: string, to: typeof stage, pressed = false) => (
    <Toolbar.Button className="st-tool" aria-pressed={pressed || undefined} onClick={() => setStage(to)} data-magnetic="light" data-cursor-label={label}>
      {label}
    </Toolbar.Button>
  )
  const back = (
    <Toolbar.Button className="st-tool" onClick={() => setStage("main")} data-magnetic="light" data-cursor-label="Volver">
      <span aria-hidden="true">‹</span>
      <span className="sr-only">Volver</span>
    </Toolbar.Button>
  )
  const carry = now.phrase ? (
    CARRIES.map(([kind, label]) => (
      <Toolbar.Button key={kind} className="st-tool" onClick={() => onAttach(kind, now.phrase!)} data-magnetic="light" data-cursor-label={`Sumar a la frase: ${label.toLowerCase()}`}>
        <span className="sr-only">Sumar a la frase: </span>
        {label}
      </Toolbar.Button>
    ))
  ) : (
    <span className="st-tool-note">Elige una frase de un solo párrafo</span>
  )

  return (
    <div
      ref={box}
      className="st-bubble"
      onBlur={onBlur}
      onKeyDown={(event: KeyboardEvent) => {
        byKeys.current = true
        if (event.key !== "Escape") return
        event.preventDefault()
        if (stage === "main") leave()
        else setStage("main")
      }}
      // A press here must not take the selection away.
      onMouseDown={(event) => {
        byKeys.current = false
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
      }}
    >
      {stage === "link" ? (
        <LinkField
          current={now.link}
          onDone={(href) => run((chain) => (href === null ? chain.extendMarkRange("link").unsetLink() : chain.extendMarkRange("link").setLink({ href })))()}
        />
      ) : (
        <Toolbar.Root aria-label="Lo seleccionado" className="st-tools">
          {stage === "main" && (
            <>
              {toggle("Negrita", now.bold, run((chain) => chain.toggleBold()), "bold")}
              {toggle("Cursiva", now.italic, run((chain) => chain.toggleItalic()), "italic")}
              {step("Enlace", "link", now.link !== null)}
              {step("Estilo", "style")}
              {roomy ? (
                <>
                  <Toolbar.Separator className="st-tool-line" />
                  {carry}
                </>
              ) : (
                step("Sumar", "attach", now.carries)
              )}
            </>
          )}
          {stage === "style" && (
            <>
              {back}
              {toggle("Párrafo", now.block === "paragraph", run((chain) => chain.setParagraph()))}
              {toggle("Sección", now.block === "section", run((chain) => chain.setHeading({ level: 2 })))}
              {toggle("Subsección", now.block === "subsection", run((chain) => chain.setHeading({ level: 3 })))}
              {toggle("Cita", now.block === "quote", run((chain) => chain.setNode("quote")))}
            </>
          )}
          {stage === "attach" && (
            <>
              {back}
              {carry}
            </>
          )}
        </Toolbar.Root>
      )}
    </div>
  )
}

function LinkField({ current, onDone }: { current: string | null; onDone: (href: string | null) => void }) {
  const [typed, setTyped] = useState(current ?? "")
  const [wrong, setWrong] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus({ preventScroll: true }), [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const href = toLink(typed)
    if (href === null) setWrong(true)
    else onDone(href)
  }
  return (
    <form onSubmit={submit} noValidate className="st-link">
      <input
        ref={field}
        type="url"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value)
          setWrong(false)
        }}
        placeholder="ejemplo.com"
        aria-label="Dirección del enlace"
        aria-invalid={wrong || undefined}
        aria-describedby={wrong ? "st-link-wrong" : undefined}
      />
      <button type="submit" className="st-tool">
        Enlazar
      </button>
      {current !== null && (
        <button type="button" className="st-tool" onClick={() => onDone(null)}>
          Quitar
        </button>
      )}
      {wrong && (
        <p id="st-link-wrong" role="alert">
          No es una dirección completa. Prueba con ejemplo.com o tu@correo.com.
        </p>
      )}
    </form>
  )
}
