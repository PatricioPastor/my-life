/** The ships a visitor can choose: words and numbers only. Their shapes live in models.ts, which loads with the engine. */
export const SHIP_IDS = ["ballena", "grillo", "mula", "aro"] as const
export type ShipId = (typeof SHIP_IDS)[number]

/** How a ship flies. Speeds in px per second, turns in radians per second. */
export interface Handling {
  /** Forward push, and what the engines still give when they only correct the course. */
  thrust: number
  /** Share of the speed lost per second while gliding. */
  drag: number
  maxSpeed: number
  /** Fastest turn, and how quickly it is reached: a heavy ship starts and ends its turns late. */
  turnRate: number
  turnAccel: number
  /** How fast it stops sliding sideways: high is precise, low drifts through the turns. */
  grip: number
  /** The same while it drifts, and how many times faster the nose swings then. */
  slip: number
  swing: number
  brake: number
  /** Lean at the fastest turn. */
  bank: number
  /** What a bump or a kick has to move. */
  mass: number
}

/** The voice of its engine. */
export interface Timbre {
  /** Pitch of the engine at rest (Hz) and how far it rises at full speed. */
  base: number
  rise: number
  wave: "sawtooth" | "triangle" | "square"
  /** Second voice, as a ratio of the first. */
  second: number
  /** Brightness of the engine (Hz) and share of air in it. */
  tone: number
  air: number
}

export interface ShipInfo {
  id: ShipId
  name: string
  /** One line of character. */
  line: string
  handling: Handling
  timbre: Timbre
}

export const SHIPS: Record<ShipId, ShipInfo> = {
  ballena: {
    id: "ballena",
    name: "Ballena",
    line: "Ancha y noble. Tarda en frenar.",
    handling: { thrust: 700, drag: 1.6, maxSpeed: 400, turnRate: 3.4, turnAccel: 18, grip: 3.2, slip: 0.9, swing: 1.8, brake: 620, bank: 0.62, mass: 1.35 },
    timbre: { base: 52, rise: 30, wave: "sawtooth", second: 1.5, tone: 420, air: 0.5 },
  },
  grillo: {
    id: "grillo",
    name: "Grillo",
    line: "Pequeña y curiosa. Gira en un instante.",
    handling: { thrust: 1020, drag: 2.2, maxSpeed: 430, turnRate: 5, turnAccel: 34, grip: 5.6, slip: 1.1, swing: 1.8, brake: 980, bank: 0.78, mass: 0.75 },
    timbre: { base: 86, rise: 62, wave: "triangle", second: 2.01, tone: 760, air: 0.3 },
  },
  mula: {
    id: "mula",
    name: "Mula",
    line: "Dos motores y ninguna prisa.",
    handling: { thrust: 620, drag: 1.25, maxSpeed: 450, turnRate: 3, turnAccel: 14, grip: 2.8, slip: 0.9, swing: 1.8, brake: 560, bank: 0.5, mass: 1.6 },
    timbre: { base: 43, rise: 26, wave: "square", second: 1.007, tone: 330, air: 0.42 },
  },
  aro: {
    id: "aro",
    name: "Aro",
    line: "Más que volar, se desliza.",
    handling: { thrust: 680, drag: 1.2, maxSpeed: 420, turnRate: 4.2, turnAccel: 22, grip: 1.9, slip: 0.6, swing: 1.75, brake: 700, bank: 0.7, mass: 1 },
    timbre: { base: 65, rise: 49, wave: "triangle", second: 1.26, tone: 540, air: 0.6 },
  },
}

export const DEFAULT_SHIP: ShipId = "ballena"
export const isShipId = (value: unknown): value is ShipId => SHIP_IDS.includes(value as ShipId)
