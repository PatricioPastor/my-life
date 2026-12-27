import type { Box, Space } from "./calm-spot"
import type { ShipSky, ShipView } from "./pilot"

/** Everything a visitor may want to press or read. */
const MATTERS = [
  "a", "button", "input", "textarea", "select", "h1", "h2", "h3", "h4", "p", "li", "blockquote", "figure", "img", "video",
  "[role='status']", "[role='alert']", "[role='dialog']", "[data-card]", "[data-stars] span", "[data-orb-tag]",
].join()
/** What is drawn for the eyes only and is a word all the same. */
const WORDS = "[data-stars], [data-orb-tag]"
const UNSEEN = "[inert], [hidden], [data-ship-ui]"

interface Holder {
  scroller: HTMLElement
  /** It is in what scrolls, and holds still. */
  sticky: boolean
}

/** Reads where everything that matters is on the screen, in one pass that writes nothing. One reader for each view. */
export function createBoxReader(stage: HTMLElement): (space: Space) => Box[] {
  const holders = new Map<Element, Holder | null>()
  function holderOf(el: Element | null): Holder | null {
    if (!el || el === stage) return null
    const known = holders.get(el)
    if (known !== undefined) return known
    const { overflowY, position } = getComputedStyle(el)
    const found: Holder | null =
      overflowY === "auto" || overflowY === "scroll" ? { scroller: el as HTMLElement, sticky: false } : holderOf(el.parentElement)
    const holder = found && position === "sticky" ? { ...found, sticky: true } : found
    holders.set(el, holder)
    return holder
  }

  return ({ width, height }) => {
    const boxes: Box[] = []
    const columns = new Set<string>()
    const areas = new Map<HTMLElement, Box | null>()
    const bar = stage.querySelector("[data-ship-back]")?.getBoundingClientRect().bottom ?? 0
    /** Where a page that scrolls shows its text; null when it all fits. */
    const areaOf = (scroller: HTMLElement) => {
      let area = areas.get(scroller)
      if (area === undefined) {
        const r = scroller.getBoundingClientRect()
        const scrolls = scroller.scrollHeight > scroller.clientHeight + 1
        area = scrolls ? { left: r.left, right: r.right, top: Math.max(r.top, bar), bottom: Math.min(r.bottom, height) } : null
        areas.set(scroller, area)
      }
      return area
    }
    for (const el of stage.querySelectorAll<HTMLElement>(MATTERS)) {
      if (el.closest(UNSEEN) || (el.closest("[aria-hidden='true']") && !el.closest(WORDS))) continue
      const r = el.getBoundingClientRect()
      if (r.width <= 2 || r.height <= 2 || r.right <= 0 || r.left >= width) continue
      const holder = holderOf(el)
      const area = holder && !holder.sticky ? areaOf(holder.scroller) : null
      if (area) {
        const [left, right] = [Math.round(r.left), Math.round(r.right)]
        const key = `${left} ${right}`
        if (columns.has(key)) continue
        columns.add(key)
        boxes.push({ left, right, top: area.top, bottom: area.bottom })
      } else if (r.bottom > 0 && r.top < height) boxes.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })
    }
    return boxes
  }
}

/** The panel that explains a star opens in this corner. */
export const explained = ({ width, height }: Space): Box => ({ left: width - 348, top: height - 132, right: width, bottom: height })

/** All that the ship keeps clear of in a view, as `read` finds it. */
export function obstaclesIn(view: ShipView, sky: ShipSky, read: ReturnType<typeof createBoxReader>, space: Space): Box[] {
  const boxes = read(space)
  if (view.kind !== "sky") return boxes
  boxes.push(...sky.drawn(space))
  if (typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches) boxes.push(explained(space))
  return boxes
}
