"use client"

import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { DropdownMenu } from "radix-ui"
import { useLayoutEffect, useRef, useState, type RefObject } from "react"
import type { AssetKind } from "@/features/content"
import { gapAtCursor, insertBlock } from "../document/targets"
import { useStage } from "./stage"
import { useTool } from "./use-tool"

const FILES: readonly [AssetKind, string][] = [
  ["image", "Imagen"],
  ["video", "Video"],
  ["audio", "Audio"],
]

interface InsertProps {
  editor: Editor
  onFile: (kind: AssetKind, gap: number) => void
}

function insertSeparator(editor: Editor) {
  editor.view.dispatch(insertBlock(editor.state.tr, gapAtCursor(editor.state), "separator"))
  editor.commands.focus()
}

/** After the text: what can be put in it, where the cursor was. */
export function InsertRow({ editor, onFile }: InsertProps) {
  return (
    <div role="group" aria-label="Sumar al texto" className="st-insert">
      {FILES.map(([kind, label]) => (
        <button key={kind} type="button" className="st-small" onClick={() => onFile(kind, gapAtCursor(editor.state))} data-magnetic="light" data-cursor-label={`Sumar ${label.toLowerCase()}`}>
          {label}
        </button>
      ))}
      <button type="button" className="st-small" onClick={() => insertSeparator(editor)} data-magnetic="light" data-cursor-label="Sumar una línea">
        Separador
      </button>
    </div>
  )
}

/** On an empty line, at its end: the same and the kinds of line, without leaving where the writing is. */
export function LineMenu({ editor, onFile, room }: InsertProps & { room: RefObject<HTMLElement | null> }) {
  const stage = useStage()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const line = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const { $from, empty } = state.selection
      return empty && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0 ? $from.pos : null
    },
  })
  const tool = useTool(editor, button, line !== null)
  const shown = line !== null && (tool.shown || open)

  useLayoutEffect(() => {
    const box = button.current
    const parent = room.current
    if (line === null || !box || !parent) return
    const place = () => {
      if (line > editor.state.doc.content.size) return
      const { top, bottom } = editor.view.coordsAtPos(line)
      box.style.top = `${Math.round((top + bottom) / 2 - parent.getBoundingClientRect().top - box.offsetHeight / 2)}px`
    }
    place()
    // A picture over it that arrives late moves the line.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place)
    observer?.observe(parent)
    return () => observer?.disconnect()
  }, [editor, room, line, shown])

  if (!shown) return null
  const item = (label: string, onSelect: () => void) => (
    <DropdownMenu.Item key={label} className="st-item" onSelect={onSelect}>
      {label}
    </DropdownMenu.Item>
  )
  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenu.Trigger
        ref={button}
        className="st-line-menu"
        aria-label="Sumar aquí"
        data-magnetic="light"
        data-cursor-label="Sumar aquí"
        onBlur={tool.onBlur}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={stage}>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={12}
          className="st-menu"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            // Unless a dialog just took it.
            if (!stage?.querySelector("[role=dialog]")) editor.commands.focus()
          }}
        >
          {item("Sección", () => editor.commands.setHeading({ level: 2 }))}
          {item("Subsección", () => editor.commands.setHeading({ level: 3 }))}
          {item("Cita", () => editor.commands.setNode("quote"))}
          {item("Separador", () => insertSeparator(editor))}
          <DropdownMenu.Separator className="st-menu-line" />
          {FILES.map(([kind, label]) => item(label, () => onFile(kind, gapAtCursor(editor.state))))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
