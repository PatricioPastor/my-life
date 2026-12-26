interface BubblePlace {
  /** Where the selected words start. */
  words: number
  /** The tools' own width. */
  width: number
  column: { left: number; right: number }
  screen: number
  /** A screen with a margin beside the text, or close to it. */
  roomy: boolean
}

/** Room left on each side of a small screen. */
const EDGE = 12

/** How far from the left the tools go: from the words on, inside the column where there may be cards beside it. */
export function bubbleLeft({ words, width, column, screen, roomy }: BubblePlace): number {
  const [from, to] = roomy ? [column.left, column.right] : [EDGE, screen - EDGE]
  return Math.max(from, Math.min(Math.max(from, words), to - width))
}
