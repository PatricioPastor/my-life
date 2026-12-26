/** The reading column (DESIGN.md): never wider. */
export const COLUMN = 640
/** What the margin holds, and the room the hairline crosses, on a wide screen and on a small laptop. */
const WIDE = { gap: 72, card: 300 }
const SMALL = { gap: 48, card: 240 }
/** The least room between two cards. */
export const CARD_GAP = 28

export interface Margin {
  gap: number
  card: number
}

/** The margin that fits beside the column in `width` px, or null when there is no room and phrases open in the text. */
export function marginFor(width: number): Margin | null {
  if (width >= COLUMN + WIDE.gap + WIDE.card) return WIDE
  const card = width - COLUMN - SMALL.gap
  return card >= SMALL.card ? { gap: SMALL.gap, card: Math.min(card, WIDE.card) } : null
}

/** Where each card goes: level with its phrase, or as close under it as the card above leaves. */
export function stackCards(anchors: readonly number[], heights: readonly number[]): number[] {
  let free = 0
  return anchors.map((anchor, i) => {
    const top = Math.max(anchor, free)
    free = top + heights[i]! + CARD_GAP
    return top
  })
}
