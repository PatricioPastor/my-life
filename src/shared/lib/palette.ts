/** The site's own colors, by role. */
export const PALETTE = {
  /** The background everywhere: a night with a breath of violet, so the galaxies grow out of it. */
  void: "#0B0613",
  /** Porcelain: text and the white-hot sparkle cores. */
  ink: "#FBFEF9",
  /** School Bus Yellow: UI details only, never a star, gas or ring color. */
  signal: "#FFC600",
} as const

/**
 * What the sky is made of. From violet dark to a core that is nearly white, and the cold arm that catches the light. The
 * stars, their names and places, the portal's rings, the ship's sparks and the light in the rocks are these too.
 */
export const NEBULA = {
  dusk: "#2A1640",
  plum: "#4B2560",
  orchid: "#74408A",
  magenta: "#B80F78",
  hot: "#E63BAA",
  blush: "#F9B4F5",
  pearl: "#F4EEFC",
  night: "#2F4C8C",
  ice: "#BFD0F5",
  cyan: "#74DCE8",
  /** Sparks, debris and one planet, and never a field. */
  amber: "#F2A35E",
  coral: "#EF5A5A",
} as const

/** Star colors in shader index order: the sparkle tint is the position in this list. */
export const STAR_COLORS = ["ice", "cyan", "blush", "pearl"] as const satisfies readonly (keyof typeof NEBULA)[]

export type StarColorKey = (typeof STAR_COLORS)[number]

export const STAR_TINT: Record<StarColorKey, number> = { ice: 0, cyan: 1, blush: 2, pearl: 3 }

/** The ship's embers: with the rocks' gold, the only warm light close to the visitor. Nothing else reads this or EMBER_GAS. */
export const PORTAL = {
  /** Sunflower Gold, Sunlit Clay, Sandy Brown, Bronze Spice. */
  rings: ["#FFC15E", "#F7B05B", "#F7934C", "#CC5803"],
  coffee: "#1F1300",
  /** Coffee Bean at a third of its brightness per channel. */
  deep: "#0A0600",
} as const

/** From coffee to gold. Dusk is Coffee Bean mixed 30% toward Bronze Spice. */
export const EMBER_GAS = {
  haze: PORTAL.coffee,
  dusk: "#532801",
  wine: PORTAL.rings[3],
  crimson: PORTAL.rings[2],
  hot: PORTAL.rings[0],
} as const

/** The rocks: dark slate, from its shadow to where the light falls on it. The ship is always lighter. */
export const MINERAL = ["#1C2230", "#2C3546", "#414D61", "#59667C", "#738198", "#8E9BB1", "#A9B4C6"] as const
/** What they are worth: threads and specks of gold in the slate, from a glimmer to full. Duller than `signal`. */
export const GOLD = ["#5A4626", "#94722F", "#CB9D42", "#F0CB74"] as const

/**
 * A portal that opens in the sky: a green with all its light, from the rim to a core that is nearly white.
 * Nothing else is this green.
 */
export const WARP = { deep: "#0B3B26", moss: "#15803F", leaf: "#3FDC6B", lime: "#B4F96F", core: "#F5FFE2" } as const
