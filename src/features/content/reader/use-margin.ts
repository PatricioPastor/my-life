import { useLayoutEffect, useState, type RefObject } from "react"
import { marginFor, stackCards, type Margin } from "./margin-layout"

export interface PlacedCard {
  id: string
  /** The line of its phrase, and its own top, from the top of the text. */
  phrase: number
  top: number
}
export interface MarginLayout extends Margin {
  cards: PlacedCard[]
  /** Where the last card ends: the text is at least this tall, so what follows it stays clear. */
  height: number
}

/** From the foot of a line's box up to the underline of a phrase in it, for the hairline to carry on from it. */
const UNDERLINE = 5

/** `[data-phrase]` in the text and `[data-card]` in the margin, measured from the top of `text`. */
function measure(text: HTMLElement, margin: Margin): MarginLayout {
  const top = text.getBoundingClientRect().top
  const phrases = [...text.querySelectorAll<HTMLElement>("[data-phrase]")]
  const cardOf = (id: string) => text.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`)
  const found = phrases.flatMap((phrase) => {
    const id = phrase.dataset.phrase!
    const card = cardOf(id)
    // Its first line: a phrase may run over several.
    const line = phrase.getClientRects()[0] ?? phrase.getBoundingClientRect()
    return card ? [{ id, phrase: Math.round(line.bottom - top) - UNDERLINE, height: card.offsetHeight }] : []
  })
  const tops = stackCards(found.map((f) => f.phrase), found.map((f) => f.height))
  const cards = found.map(({ id, phrase }, i) => ({ id, phrase, top: tops[i]! }))
  return { ...margin, cards, height: found.length === 0 ? 0 : tops.at(-1)! + found.at(-1)!.height }
}

const same = (a: MarginLayout | null, b: MarginLayout | null) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The margin beside a text: null when there is no room for one, or nothing to put in it. Measured before the first
 * paint, and again whenever the room, the text or a card changes size.
 */
export function useMargin(
  room: RefObject<HTMLElement | null>,
  text: RefObject<HTMLElement | null>,
  enabled: boolean,
  /** What is drawn: another one has other phrases and other cards. */
  body: unknown,
): MarginLayout | null {
  const [layout, setLayout] = useState<MarginLayout | null>(null)
  const wide = layout !== null

  useLayoutEffect(() => {
    if (!enabled) return
    const update = () => {
      const margin = room.current && marginFor(room.current.clientWidth)
      const next = margin && text.current ? measure(text.current, margin) : null
      setLayout((now) => (same(now, next) ? now : next))
    }
    update()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update)
    if (room.current) observer?.observe(room.current)
    if (text.current) observer?.observe(text.current)
    for (const card of text.current?.querySelectorAll("[data-card]") ?? []) observer?.observe(card)
    // A font that arrives late can move a phrase to another line without changing the height of the text.
    document.fonts?.addEventListener("loadingdone", update)
    return () => {
      observer?.disconnect()
      document.fonts?.removeEventListener("loadingdone", update)
    }
    // Once there is a margin its cards are drawn, and only then can they be measured.
  }, [room, text, enabled, body, wide])

  return enabled ? layout : null
}
