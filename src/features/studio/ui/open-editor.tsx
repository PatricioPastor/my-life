"use client"

import dynamic from "next/dynamic"
import type { EntryEditorProps } from "./entry-editor"

/**
 * The editor and its library, in a file of their own that only this page asks for. Never drawn on the server: what it
 * shows depends on this device (the copy of an unsaved text, the room, the pointer).
 */
const EntryEditor = dynamic(() => import("./entry-editor").then((module) => module.EntryEditor), {
  ssr: false,
  loading: () => (
    <p role="status" className="st-opening">
      Abriendo la entrada
    </p>
  ),
})

export function OpenEditor(props: EntryEditorProps) {
  return <EntryEditor {...props} />
}
