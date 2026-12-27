const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])"
// Anything that takes over the screen: a dialog (Radix sets role and aria-modal), or the intro layer replaying
// over the sky, which marks itself with `data-blocks-shortcuts`.
const MODAL = "[role='dialog'], [role='alertdialog'], [aria-modal='true'], dialog[open], [data-blocks-shortcuts]"
/** Widgets that move with the arrow keys themselves. */
const MOVES_WITH_ARROWS = ["slider", "spinbutton", "listbox", "option", "menu", "menubar", "tab", "radio", "radiogroup", "grid", "tree"]
  .map((role) => `[role='${role}']`)
  .concat("audio", "video")
  .join(", ")

/** True while the page's own keys must be left alone: the visitor is typing, or something modal is open. */
export function shortcutsBlocked(doc: Document): boolean {
  const active = doc.activeElement
  if (active && active !== doc.body && active.matches(EDITABLE)) return true
  return doc.querySelector(MODAL) !== null
}

/** True while a focused control needs the arrow keys. A button or a link does not. */
export function arrowsTaken(doc: Document): boolean {
  return !!doc.activeElement?.closest(MOVES_WITH_ARROWS)
}
