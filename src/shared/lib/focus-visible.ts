/** Whether a focused control was reached with the keyboard and not by pressing it: what the browser draws a ring for. */
export function focusedByKeyboard(el: Element): boolean {
  try {
    return el.matches(":focus-visible")
  } catch {
    return true
  }
}
