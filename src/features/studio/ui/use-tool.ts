import type { Editor } from "@tiptap/core"
import { useEffect, useState, type FocusEvent, type RefObject } from "react"

/**
 * A tool of the text: there while it has something to do (`wanted`) and the focus is in the text or in the tool. The step
 * from one to the other has to be seen whole: a tool that goes away when the text loses the focus would never get it.
 */
export function useTool(editor: Editor, box: RefObject<HTMLElement | null>, wanted: boolean) {
  const [held, setHeld] = useState(false)
  const inBox = (target: EventTarget | null) => target instanceof Node && box.current?.contains(target) === true
  useEffect(() => {
    const onFocus = () => setHeld(true)
    const onBlur = ({ event }: { event: globalThis.FocusEvent }) =>
      setHeld(event.relatedTarget instanceof Node && box.current?.contains(event.relatedTarget) === true)
    editor.on("focus", onFocus)
    editor.on("blur", onBlur)
    return () => {
      editor.off("focus", onFocus)
      editor.off("blur", onBlur)
    }
  }, [editor, box])
  // Tab goes from the text to its tool. On its own it would go to the first player inside the text.
  useEffect(() => {
    if (!wanted) return
    const text = editor.view.dom
    const onKey = (event: KeyboardEvent) => {
      const first = box.current?.matches("button") ? box.current : box.current?.querySelector("button")
      if (event.key !== "Tab" || event.shiftKey || event.target !== text || !first) return
      event.preventDefault()
      first.focus({ preventScroll: true })
    }
    text.addEventListener("keydown", onKey)
    return () => text.removeEventListener("keydown", onKey)
  }, [editor, box, wanted])
  /** For the box: the focus left it, and not for the text (which says so itself). */
  const onBlur = (event: FocusEvent) => {
    if (!inBox(event.relatedTarget)) setHeld(false)
  }
  return { shown: wanted && held, onBlur }
}
